import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeContext, tempDbPath, SAMPLE, count } from './helpers.js';
import { createContext } from '../src/context.js';
import { ingestPost } from '../src/services/ingest.js';
import { generateVariants } from '../src/services/generator.js';
import { approveVariant } from '../src/services/review.js';
import { scheduleVariant, runDue, recoverStale } from '../src/services/scheduler.js';

async function campaign(ctx, platforms) {
  const post = await ingestPost(ctx, { markdown: SAMPLE, source_url: 'https://example.com/post' });
  const { variants } = generateVariants(ctx, post.id, platforms);
  return variants.map((v) => {
    approveVariant(ctx, v.id);
    return scheduleVariant(ctx, v.id, { in_seconds: 0 }).slot;
  });
}

// Put a slot in the exact state a killed worker leaves behind.
function leaveCrashed(ctx, slot, attemptStatus, adapter) {
  const longAgo = new Date(Date.now() - 10 * 60_000).toISOString();
  ctx.db.prepare("UPDATE slots SET status = 'in_progress', locked_by = 'dead-worker', locked_at = ?, attempts = 1 WHERE id = ?").run(longAgo, slot.id);
  ctx.db.prepare("INSERT INTO publish_attempts (slot_id, idempotency_key, adapter, trigger, status, started_at) VALUES (?, ?, ?, 'scheduler', ?, ?)")
    .run(slot.id, slot.idempotency_key, adapter, attemptStatus, longAgo);
}

test('crash BEFORE the send: the slot is retried and posts exactly once', async () => {
  const { ctx, fake } = makeContext();
  const [slot] = await campaign(ctx, ['community']);
  leaveCrashed(ctx, slot, 'claimed', 'fake_real');

  const pass = await runDue(ctx);
  assert.deepEqual(pass.recovered, [{ slot_id: slot.id, outcome: 'pending' }]);
  assert.equal(fake.sent.length, 1);
  const statuses = ctx.db.prepare('SELECT status FROM publish_attempts WHERE slot_id = ? ORDER BY id').all(slot.id).map((a) => a.status);
  assert.deepEqual(statuses, ['interrupted', 'success']);
});

test('crash AFTER the send on an idempotent adapter: the retry does not make a second post', async () => {
  const { ctx } = makeContext();
  const [slot] = await campaign(ctx, ['x']);
  // The dead worker had already delivered the post to the platform...
  await ctx.publishers.forPlatform('x').publish({ idempotencyKey: slot.idempotency_key, text: 'delivered before the crash' });
  // ...but died before recording the result.
  leaveCrashed(ctx, slot, 'sending', 'mock_x');

  await runDue(ctx);
  assert.equal(count(ctx, 'SELECT count(*) AS n FROM mock_posts'), 1, 'the platform holds one post, not two');
  assert.equal(count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'success'"), 1);
  assert.equal(ctx.db.prepare('SELECT status FROM slots WHERE id = ?').get(slot.id).status, 'published');
});

test('crash DURING the send on a non-idempotent adapter: held for a person, never re-sent', async () => {
  const { ctx, fake } = makeContext();
  const [slot] = await campaign(ctx, ['community']);
  leaveCrashed(ctx, slot, 'sending', 'fake_real');

  await runDue(ctx);
  await runDue(ctx);
  assert.equal(fake.sent.length, 0, 'the worker did not guess');
  assert.equal(ctx.db.prepare('SELECT status FROM slots WHERE id = ?').get(slot.id).status, 'needs_review');
  assert.equal(ctx.db.prepare('SELECT status FROM publish_attempts WHERE slot_id = ?').get(slot.id).status, 'unknown');
});

test('a slot locked by a live worker is left alone until its lock expires', async () => {
  const { ctx, fake } = makeContext();
  const [slot] = await campaign(ctx, ['community']);
  ctx.db.prepare("UPDATE slots SET status = 'in_progress', locked_by = 'other-worker', locked_at = ? WHERE id = ?").run(new Date().toISOString(), slot.id);
  assert.deepEqual(recoverStale(ctx), []);
  await runDue(ctx);
  assert.equal(fake.sent.length, 0);
});

// ---- the real thing: kill -9 a worker process mid-batch, start a new one ----

function startWorker(dbPath, delayMs) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/worker.js', import.meta.url))], {
    env: {
      ...process.env,
      DB_PATH: dbPath,
      PUBLISH_ROUTES: 'x:mock_x,linkedin:mock_linkedin,instagram:mock_instagram',
      PUBLISH_DELAY_MS: String(delayMs),
      POLL_INTERVAL_MS: '100',
      WORKER_ID: 'worker-1',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk; });
  return { child, log: () => log };
}

async function waitFor(check, what, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

test('PROBE 5: a worker killed mid-batch and restarted leaves exactly one post per slot', async () => {
  const dbPath = tempDbPath();
  const routes = { x: 'mock_x', linkedin: 'mock_linkedin', instagram: 'mock_instagram' };
  const ctx = createContext({ config: { dbPath, routes } });
  const slots = await campaign(ctx, ['x', 'linkedin', 'instagram']);
  assert.equal(slots.length, 3);

  // Worker 1 publishes slot 1, then is killed while it holds slot 2 (800 ms pause before each send).
  const first = startWorker(dbPath, 800);
  await waitFor(() => count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'success'") === 1
    && count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'claimed'") === 1, 'worker 1 to be mid-batch');
  first.child.kill('SIGKILL');
  await new Promise((resolve) => first.child.once('exit', resolve));

  assert.equal(count(ctx, "SELECT count(*) AS n FROM slots WHERE status = 'in_progress'"), 1, 'one slot is stranded mid-publish');
  assert.equal(count(ctx, "SELECT count(*) AS n FROM slots WHERE status = 'pending'"), 1, 'one slot was never started');

  // Worker 2 starts on the same database and finishes the batch.
  const second = startWorker(dbPath, 0);
  try {
    await waitFor(() => count(ctx, "SELECT count(*) AS n FROM slots WHERE status = 'published'") === 3, 'worker 2 to finish the batch');
  } finally {
    second.child.kill('SIGTERM');
    await new Promise((resolve) => second.child.once('exit', resolve));
  }

  assert.match(second.log(), /"recovered":\[\{"slot_id":\d+,"outcome":"pending"\}\]/);
  assert.equal(count(ctx, 'SELECT count(*) AS n FROM mock_posts'), 3, 'three slots, three posts');
  assert.equal(count(ctx, 'SELECT count(*) AS n FROM publications'), 3);
  for (const slot of slots) {
    assert.equal(count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE slot_id = ? AND status = 'success'", slot.id), 1,
      `slot ${slot.id} has exactly one successful post`);
  }
  assert.equal(count(ctx, "SELECT count(*) AS n FROM publish_attempts WHERE status = 'interrupted'"), 1, 'the interrupted attempt is in the history');
});
