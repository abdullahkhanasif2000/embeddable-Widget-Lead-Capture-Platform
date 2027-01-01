import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { makeContext, startApi, SAMPLE } from './helpers.js';
import { validateVariant } from '../src/services/validation.js';

test('PROBE 1: an ingested post yields one valid draft variant per configured platform', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const post = await api.call('POST', '/posts', { markdown: SAMPLE, source_url: 'https://example.com/post' });
    assert.equal(post.status, 201);
    assert.equal(post.body.title, 'Why Retries Create Duplicate Posts');

    const gen = await api.call('POST', `/posts/${post.body.id}/generate`);
    assert.equal(gen.status, 201);
    assert.deepEqual(gen.body.blocked, []);
    assert.deepEqual(gen.body.variants.map((v) => v.platform).sort(), ['community', 'instagram', 'linkedin', 'x']);
    for (const v of gen.body.variants) {
      assert.equal(v.status, 'draft');
      assert.deepEqual(validateVariant(v.platform, v.text), [], `${v.platform} variant must pass its profile`);
    }
    const texts = new Set(gen.body.variants.map((v) => v.text));
    assert.equal(texts.size, 4, 'each platform gets a different text');
  } finally {
    await api.close();
  }
});

test('generation reads only the stored post', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const post = await api.call('POST', '/posts', { markdown: SAMPLE });
    // Change the stored row directly: the next generation must reflect the store, nothing else.
    ctx.db.prepare('UPDATE posts SET title = ? WHERE id = ?').run('A Title That Only Exists In The Database', post.body.id);
    const gen = await api.call('POST', `/posts/${post.body.id}/generate`, { platforms: ['x'] });
    assert.match(gen.body.variants[0].text, /A Title That Only Exists In The Database/);
    // The generate endpoint accepts no post content at all.
    const ignored = await api.call('POST', `/posts/${post.body.id}/generate`, { platforms: ['x'], markdown: '# Injected', title: 'Injected' });
    assert.doesNotMatch(ignored.body.variants[0].text, /Injected/);
  } finally {
    await api.close();
  }
});

test('a post can be ingested from a URL', async () => {
  const html = `<html><head><title>Site | Durable Scheduling Explained</title></head><body><nav>Home About</nav>
    <article><h1>Durable Scheduling Explained</h1><p>A durable scheduler keeps its job list in a database &amp; survives a crash.</p>
    <ul><li>Store every job</li><li>Claim before you work</li></ul><script>alert(1)</script></article></body></html>`;
  const site = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(html); }).listen(0);
  await new Promise((resolve) => site.once('listening', resolve));
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const url = `http://127.0.0.1:${site.address().port}/post`;
    const post = await api.call('POST', '/posts', { url });
    assert.equal(post.status, 201);
    assert.equal(post.body.source_type, 'url');
    assert.equal(post.body.source_url, url);
    assert.equal(post.body.title, 'Durable Scheduling Explained');
    assert.match(post.body.content, /keeps its job list in a database & survives a crash/);
    assert.match(post.body.content, /- Store every job/);
    assert.doesNotMatch(post.body.content, /alert|Home About/);
  } finally {
    await api.close();
    site.close();
  }
});

test('ingestion refuses a body with neither or both of url and markdown', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    assert.equal((await api.call('POST', '/posts', {})).status, 422);
    assert.equal((await api.call('POST', '/posts', { url: 'https://a.test', markdown: SAMPLE })).status, 422);
  } finally {
    await api.close();
  }
});
