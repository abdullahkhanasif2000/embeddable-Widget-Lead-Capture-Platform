import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { makeContext, startApi, SAMPLE, count } from './helpers.js';
import { ingestPost } from '../src/services/ingest.js';
import { generateVariants } from '../src/services/generator.js';
import { approveVariant } from '../src/services/review.js';
import { scheduleVariant, runDue } from '../src/services/scheduler.js';
import { publishSlot } from '../src/services/publish.js';
import { DiscordPublisher } from '../src/publishers/discord.js';

// The same business-logic calls every test uses: ingest -> generate -> approve -> schedule (due now).
async function campaign(ctx, platforms) {
  const post = await ingestPost(ctx, { markdown: SAMPLE, source_url: 'https://example.com/post' });
  const { variants } = generateVariants(ctx, post.id, platforms);
  return variants.map((v) => {
    approveVariant(ctx, v.id);
    return scheduleVariant(ctx, v.id, { in_seconds: 0 }).slot;
  });
}

test('idempotent publish: repeated publish calls for one slot make exactly one post', async () => {
  const { ctx, fake } = makeContext();
  const api = await startApi(ctx);
  try {
    const [slot] = await campaign(ctx, ['community']);
    const first = await api.call('POST', `/slots/${slot.id}/publish`);
    const second = await api.call('POST', `/slots/${slot.id}/publish`);
    const third = await api.call('POST', `/slots/${slot.id}/publish`);

    assert.equal(first.status, 200);
    assert.equal(first.body.duplicate, false);
    assert.equal(second.body.duplicate, true);
    assert.equal(third.body.duplicate, true);
    assert.equal(second.body.publication.url, first.body.publication.url, 'a repeat returns the first post');

    assert.equal(fake.sent.length, 1, 'the platform received exactly one post');
    assert.equal(count(ctx, 'SELECT count(*) AS n FROM publications'), 1);
    const history = (await api.call('GET', `/history?slot_id=${slot.id}`)).body.map((a) => a.status).sort();
    assert.deepEqual(history, ['duplicate_skipped', 'duplicate_skipped', 'success']);
    assert.equal((await api.call('GET', `/variants/${slot.variant_id}`)).body.status, 'published');
  } finally {
    await api.close();
  }
});

test('idempotent publish: two concurrent publish calls make exactly one post', async () => {
  const { ctx, fake } = makeContext({ publishDelayMs: 50 });
  const [slot] = await campaign(ctx, ['community']);
  const results = await Promise.allSettled([
    publishSlot(ctx, slot.id, { workerId: 'a' }),
    publishSlot(ctx, slot.id, { workerId: 'b' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'one caller wins the claim');
  assert.equal(results.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal(fake.sent.length, 1);
  assert.equal(count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'success'"), 1);
});

test('a definite failure is retried and still ends as one post', async () => {
  const { ctx, fake } = makeContext();
  const [slot] = await campaign(ctx, ['community']);
  fake.failNext = { message: 'rate limited', retryable: true, ambiguous: false };

  const firstPass = await runDue(ctx);
  assert.equal(firstPass.results[0].ok, false);
  assert.equal(ctx.db.prepare('SELECT status FROM slots WHERE id = ?').get(slot.id).status, 'pending');

  const secondPass = await runDue(ctx);
  assert.equal(secondPass.results[0].ok, true);
  assert.equal(fake.sent.length, 1);
  const statuses = ctx.db.prepare('SELECT status FROM publish_attempts WHERE slot_id = ? ORDER BY id').all(slot.id).map((a) => a.status);
  assert.deepEqual(statuses, ['failed', 'success']);
});

test('a failure that cannot succeed later is not retried', async () => {
  const { ctx, fake } = makeContext();
  const [slot] = await campaign(ctx, ['community']);
  fake.failNext = { message: 'message rejected', retryable: false, ambiguous: false };
  await runDue(ctx);
  await runDue(ctx);
  assert.equal(fake.sent.length, 0);
  assert.equal(ctx.db.prepare('SELECT status FROM slots WHERE id = ?').get(slot.id).status, 'failed');
});

test('a timeout on a non-idempotent platform is never retried automatically', async () => {
  const { ctx, fake } = makeContext();
  const [slot] = await campaign(ctx, ['community']);
  // The platform received the post, but the reply was lost: the classic duplicate-maker.
  fake.failNext = { message: 'timeout', retryable: true, ambiguous: true, deliverAnyway: true };

  await runDue(ctx);
  await runDue(ctx);
  await runDue(ctx);
  assert.equal(fake.sent.length, 1, 'no blind retry, so no duplicate');
  assert.equal(ctx.db.prepare('SELECT status FROM slots WHERE id = ?').get(slot.id).status, 'needs_review');

  // A person checks the channel, sees the post, and confirms it.
  const api = await startApi(ctx);
  try {
    const resolved = await api.call('POST', `/slots/${slot.id}/resolve`, { outcome: 'posted', url: 'https://example.test/messages/1' });
    assert.equal(resolved.body.status, 'published');
    assert.equal(count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'success'"), 1);
    assert.equal(fake.sent.length, 1);
  } finally {
    await api.close();
  }
});

test('PROBE 6: swapping the adapter is a configuration change only', async () => {
  // Same code path, two configurations.
  const real = makeContext({ routes: { community: 'fake_real' } });
  const [realSlot] = await campaign(real.ctx, ['community']);
  await runDue(real.ctx);
  assert.equal(real.fake.sent.length, 1);
  assert.equal(real.ctx.db.prepare('SELECT adapter FROM publications WHERE slot_id = ?').get(realSlot.id).adapter, 'fake_real');

  const swapped = makeContext({ routes: { community: 'mock_x' } });
  const [mockSlot] = await campaign(swapped.ctx, ['community']);
  await runDue(swapped.ctx);
  assert.equal(swapped.fake.sent.length, 0, 'the real adapter was not touched');
  const publication = swapped.ctx.db.prepare('SELECT * FROM publications WHERE slot_id = ?').get(mockSlot.id);
  assert.equal(publication.adapter, 'mock_x');
  assert.match(publication.url, /\/mock\/posts\/1$/);
  assert.equal(count(swapped.ctx, "SELECT count(*) AS n FROM mock_posts WHERE adapter = 'mock_x'"), 1);
});

test('business logic never imports a concrete adapter', () => {
  const files = [
    ...readdirSync(new URL('../src/services/', import.meta.url)).map((f) => `../src/services/${f}`),
    '../src/app.js', '../src/worker.js', '../src/server.js',
  ];
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /publishers\/(discord|mock)|Discord|MockX|MockLinkedIn|mock_x|mock_linkedin/, `${file} must not know a concrete adapter`);
  }
});

test('a mock adapter records the post and serves a preview', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const [slot] = await campaign(ctx, ['linkedin']);
    const res = await api.call('POST', `/slots/${slot.id}/publish`);
    assert.equal(res.body.publication.adapter, 'mock_linkedin');
    const mock = (await api.call('GET', '/mock/posts')).body;
    assert.equal(mock.length, 1);
    assert.equal(mock[0].idempotency_key, slot.idempotency_key);
    const preview = await fetch(`${api.base}/mock/posts/${mock[0].id}`);
    assert.equal(preview.status, 200);
    assert.match(await preview.text(), /Mock post preview/);
  } finally {
    await api.close();
  }
});

test('the Discord adapter sends one webhook call and returns a link to the message', async () => {
  const calls = [];
  let status = 200;
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET') return res.end(JSON.stringify({ id: '1', guild_id: '999' }));
      res.statusCode = status;
      return res.end(JSON.stringify(status === 200 ? { id: '555', channel_id: '777' } : { message: 'nope' }));
    });
  }).listen(0);
  await new Promise((resolve) => stub.once('listening', resolve));
  const config = { discordWebhookUrl: `http://127.0.0.1:${stub.address().port}/api/webhooks/1/token`, httpTimeoutMs: 2000 };
  try {
    const discord = new DiscordPublisher({ config });
    const result = await discord.publish({ idempotencyKey: 'k', text: 'Hello #world' });
    assert.deepEqual(result, { externalId: '555', url: 'https://discord.com/channels/999/777/555' });
    const post = calls.find((c) => c.method === 'POST');
    assert.equal(post.url, '/api/webhooks/1/token?wait=true');
    assert.deepEqual(post.body, { content: 'Hello #world', allowed_mentions: { parse: [] } });
    assert.equal(calls.filter((c) => c.method === 'POST').length, 1);

    status = 400;
    await assert.rejects(discord.publish({ text: 'x' }), (err) => err.retryable === false && err.ambiguous === false);
    status = 503;
    await assert.rejects(discord.publish({ text: 'x' }), (err) => err.ambiguous === true);

    const unset = new DiscordPublisher({ config: { discordWebhookUrl: '', httpTimeoutMs: 2000 } });
    await assert.rejects(unset.publish({ text: 'x' }), /DISCORD_WEBHOOK_URL is not set/);
  } finally {
    stub.close();
  }
});
