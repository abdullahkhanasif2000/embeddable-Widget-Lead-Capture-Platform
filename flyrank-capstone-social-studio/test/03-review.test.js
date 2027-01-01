import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeContext, startApi, SAMPLE, count } from './helpers.js';

async function setup() {
  const { ctx, fake } = makeContext();
  const api = await startApi(ctx);
  const post = await api.call('POST', '/posts', { markdown: SAMPLE });
  const gen = await api.call('POST', `/posts/${post.body.id}/generate`, { platforms: ['x'] });
  return { ctx, fake, api, variant: gen.body.variants[0] };
}

test('PROBE 3: scheduling an unapproved variant is refused with a 4xx and a message', async () => {
  const { ctx, api, variant } = await setup();
  try {
    const draft = await api.call('POST', `/variants/${variant.id}/schedule`, { in_seconds: 120 });
    assert.equal(draft.status, 409);
    assert.equal(draft.body.error.code, 'variant_not_approved');
    assert.match(draft.body.error.message, /is 'draft'. Only approved variants can be scheduled/);

    await api.call('POST', `/variants/${variant.id}/reject`, { reason: 'Off brand' });
    const rejected = await api.call('POST', `/variants/${variant.id}/schedule`, { in_seconds: 120 });
    assert.equal(rejected.status, 409);
    assert.match(rejected.body.error.message, /is 'rejected'/);

    assert.equal(count(ctx, 'SELECT count(*) AS n FROM slots'), 0, 'no slot was created');
  } finally {
    await api.close();
  }
});

test('an approved variant can be scheduled; the same slot twice is one slot', async () => {
  const { ctx, api, variant } = await setup();
  try {
    assert.equal((await api.call('POST', `/variants/${variant.id}/approve`)).body.status, 'approved');
    const when = new Date(Date.now() + 120_000).toISOString();
    const first = await api.call('POST', `/variants/${variant.id}/schedule`, { scheduled_at: when });
    const again = await api.call('POST', `/variants/${variant.id}/schedule`, { scheduled_at: when });
    assert.equal(first.status, 201);
    assert.equal(again.status, 200);
    assert.equal(again.body.id, first.body.id);
    assert.equal(count(ctx, 'SELECT count(*) AS n FROM slots'), 1);

    const other = await api.call('POST', `/variants/${variant.id}/schedule`, { in_seconds: 9999 });
    assert.equal(other.status, 409);
    assert.equal(other.body.error.code, 'variant_already_scheduled');
  } finally {
    await api.close();
  }
});

test('editing an approved, scheduled variant sends it back to draft and cancels its slot', async () => {
  const { api, variant } = await setup();
  try {
    await api.call('POST', `/variants/${variant.id}/approve`);
    const slot = await api.call('POST', `/variants/${variant.id}/schedule`, { in_seconds: 120 });
    const edited = await api.call('PATCH', `/variants/${variant.id}`, { text: 'A rewritten post that still follows the rules. #retries' });
    assert.equal(edited.body.status, 'draft');
    assert.equal((await api.call('GET', `/slots/${slot.body.id}`)).body.status, 'cancelled');
  } finally {
    await api.close();
  }
});

test('a cancelled slot can be scheduled again at the same time after re-approval', async () => {
  const { ctx, api, variant } = await setup();
  try {
    await api.call('POST', `/variants/${variant.id}/approve`);
    const when = new Date(Date.now() + 120_000).toISOString();
    const first = await api.call('POST', `/variants/${variant.id}/schedule`, { scheduled_at: when });
    assert.equal((await api.call('POST', `/slots/${first.body.id}/cancel`)).body.status, 'cancelled');
    const again = await api.call('POST', `/variants/${variant.id}/schedule`, { scheduled_at: when });
    assert.equal(again.status, 201);
    assert.equal(again.body.status, 'pending');
    assert.equal(count(ctx, 'SELECT count(*) AS n FROM slots'), 1, 'the slot is reopened, not duplicated');
  } finally {
    await api.close();
  }
});

test('an unapproved variant is never published, even if its slot is forced through', async () => {
  const { ctx, api, variant } = await setup();
  try {
    await api.call('POST', `/variants/${variant.id}/approve`);
    const slot = await api.call('POST', `/variants/${variant.id}/schedule`, { in_seconds: 120 });
    // Simulate a bug or a manual database edit that un-approves the variant behind the workflow's back.
    ctx.db.prepare("UPDATE variants SET status = 'draft' WHERE id = ?").run(variant.id);
    const res = await api.call('POST', `/slots/${slot.body.id}/publish`);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'variant_not_approved');
    assert.equal(count(ctx, 'SELECT count(*) AS n FROM mock_posts'), 0);
    assert.equal(count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'blocked'"), 1);
  } finally {
    await api.close();
  }
});

test('invalid review transitions are refused', async () => {
  const { api, variant } = await setup();
  try {
    await api.call('POST', `/variants/${variant.id}/approve`);
    assert.equal((await api.call('POST', `/variants/${variant.id}/approve`)).status, 409);
    assert.equal((await api.call('POST', '/variants/9999/approve')).status, 404);
  } finally {
    await api.close();
  }
});
