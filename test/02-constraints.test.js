import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeContext, startApi, SAMPLE, count } from './helpers.js';
import { validateVariant } from '../src/services/validation.js';

const rules = (platform, text) => validateVariant(platform, text).map((v) => v.rule);

test('PROBE 2: a rule-breaking variant is blocked with an error naming the rule, and is never stored', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const post = await api.call('POST', '/posts', { markdown: SAMPLE });
    const tooLong = `${'word '.repeat(70)}#one`; // 354 characters; X allows 280
    const res = await api.call('POST', `/posts/${post.body.id}/variants`, { platform: 'x', text: tooLong });

    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, 'constraint_violation');
    assert.match(res.body.error.message, /max_length/);
    assert.deepEqual(res.body.error.details.violations.map((v) => v.rule), ['max_length']);
    assert.equal(res.body.error.details.violations[0].limit, 280);
    assert.equal(count(ctx, 'SELECT count(*) AS n FROM variants'), 0, 'the blocked variant never reaches review');
  } finally {
    await api.close();
  }
});

test('an edit that breaks a rule is blocked and the old text stays', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const post = await api.call('POST', '/posts', { markdown: SAMPLE });
    const ok = await api.call('POST', `/posts/${post.body.id}/variants`, { platform: 'x', text: 'Retries are fine when they are safe. #idempotency' });
    assert.equal(ok.status, 201);
    const bad = await api.call('PATCH', `/variants/${ok.body.id}`, { text: 'No hashtags here at all.' });
    assert.equal(bad.status, 422);
    assert.deepEqual(bad.body.error.details.violations.map((v) => v.rule), ['hashtag_count']);
    assert.equal((await api.call('GET', `/variants/${ok.body.id}`)).body.text, 'Retries are fine when they are safe. #idempotency');
  } finally {
    await api.close();
  }
});

test('each rule in the profiles is enforced', () => {
  assert.deepEqual(rules('x', 'A calm short post. #one'), []);
  assert.deepEqual(rules('x', 'Three tags. #one #two #three'), ['hashtag_count']);
  assert.deepEqual(rules('x', 'Wow! Really! #one'), ['tone_max_exclamations']);
  assert.deepEqual(rules('x', 'THIS IS SHOUTING AT YOU #one'), ['tone_no_shouting']);
  assert.deepEqual(rules('x', 'Click here for the post. #one'), ['tone_banned_phrase']);
  assert.deepEqual(rules('x', '   '), ['not_empty']);

  const body = 'A professional paragraph about durable scheduling and why it matters to teams. '.repeat(3);
  assert.deepEqual(rules('linkedin', `${body}#a #b #c`), []);
  assert.deepEqual(rules('linkedin', 'Too short. #a #b #c'), ['min_length']);
  assert.deepEqual(rules('linkedin', `${body}🚀 #a #b #c`), ['tone_max_emoji']);
  assert.deepEqual(rules('linkedin', `${body}We are gonna ship. #a #b #c`), ['tone_banned_phrase']);

  assert.deepEqual(rules('instagram', '✨ A caption. #a #b #c #d #e'), []);
  assert.deepEqual(rules('instagram', 'A caption with no emoji. #a #b #c #d #e'), ['tone_min_emoji']);
  assert.deepEqual(rules('instagram', '✨ Read https://example.com #a #b #c #d #e'), ['no_urls']);

  assert.deepEqual(rules('community', '📣 New post https://example.com/a#section'), [], 'a URL fragment is not a hashtag');
  assert.deepEqual(rules('community', 'Hello @everyone, new post.'), ['tone_banned_phrase']);
});

test('an unknown platform is refused', async () => {
  const { ctx } = makeContext();
  const api = await startApi(ctx);
  try {
    const post = await api.call('POST', '/posts', { markdown: SAMPLE });
    const res = await api.call('POST', `/posts/${post.body.id}/variants`, { platform: 'tiktok', text: 'hi #a' });
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, 'unknown_platform');
  } finally {
    await api.close();
  }
});
