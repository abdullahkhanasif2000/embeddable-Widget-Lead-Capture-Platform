import { HttpError, notFound } from '../errors.js';
import { now, transaction } from '../db.js';
import { validateVariant } from './validation.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function recordAttempt(ctx, slot, fields) {
  const at = now();
  ctx.db.prepare(`INSERT INTO publish_attempts (slot_id, idempotency_key, adapter, trigger, status, external_id, url, error, started_at, finished_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(slot.id, slot.idempotency_key, fields.adapter ?? null, fields.trigger, fields.status,
      fields.externalId ?? null, fields.url ?? null, fields.error ?? null, at, at);
}

const publicationFor = (ctx, key) => ctx.db.prepare('SELECT * FROM publications WHERE idempotency_key = ?').get(key);
const slotById = (ctx, id) => ctx.db.prepare('SELECT * FROM slots WHERE id = ?').get(id);

/**
 * Publish one slot through whichever SocialPublisher is configured for its platform.
 * Safe to call any number of times: the slot's idempotency key posts at most once.
 *
 *   1. Already published?            -> return the existing post (duplicate: true).
 *   2. Claim the slot atomically     -> only one caller can win.
 *   3. Guard: variant still approved and still valid.
 *   4. Write-ahead attempt 'claimed' -> then 'sending' right before the network call.
 *   5. publisher.publish(...)
 *   6. One transaction: ledger row + attempt 'success' + slot and variant 'published'.
 */
export async function publishSlot(ctx, slotId, { trigger = 'manual', workerId = 'api' } = {}) {
  const { db, config } = ctx;
  let slot = slotById(ctx, slotId);
  if (!slot) throw notFound('Slot', slotId);

  const duplicate = () => {
    slot = slotById(ctx, slotId);
    const publication = publicationFor(ctx, slot.idempotency_key);
    recordAttempt(ctx, slot, { trigger, adapter: publication.adapter, status: 'duplicate_skipped', externalId: publication.external_id, url: publication.url, error: 'Already published. Nothing was sent.' });
    return { duplicate: true, slot, publication };
  };
  if (slot.status === 'published') return duplicate();

  // --- 2. claim ---
  const claim = db.prepare("UPDATE slots SET status = 'in_progress', locked_by = ?, locked_at = ? WHERE id = ? AND status = 'pending'")
    .run(workerId, now(), slotId);
  if (claim.changes !== 1) {
    slot = slotById(ctx, slotId);
    if (slot.status === 'published') return duplicate();
    throw new HttpError(409, 'slot_not_publishable', `Slot ${slotId} is '${slot.status}' and cannot be published right now.`);
  }
  slot = slotById(ctx, slotId);

  // --- belt and braces: the ledger says this key already went out ---
  if (publicationFor(ctx, slot.idempotency_key)) {
    db.prepare("UPDATE slots SET status = 'published', locked_by = NULL, locked_at = NULL WHERE id = ?").run(slotId);
    return duplicate();
  }

  // --- 3. guards ---
  const variant = db.prepare('SELECT * FROM variants WHERE id = ?').get(slot.variant_id);
  const block = (code, message) => {
    transaction(db, () => {
      recordAttempt(ctx, slot, { trigger, status: 'blocked', error: message });
      db.prepare("UPDATE slots SET status = 'cancelled', locked_by = NULL, locked_at = NULL, note = ? WHERE id = ?").run(message, slotId);
    });
    throw new HttpError(409, code, message);
  };
  if (variant.status !== 'approved') block('variant_not_approved', `Variant ${variant.id} is '${variant.status}'. Only approved variants are published.`);
  const violations = validateVariant(variant.platform, variant.text);
  if (violations.length > 0) block('constraint_violation', `Variant ${variant.id} breaks the ${variant.platform} profile (${violations.map((v) => v.rule).join(', ')}).`);

  const publisher = ctx.publishers.forPlatform(variant.platform);
  if (!publisher) {
    const message = `No adapter is configured for platform "${variant.platform}". Add it to PUBLISH_ROUTES.`;
    transaction(db, () => {
      recordAttempt(ctx, slot, { trigger, status: 'failed', error: message });
      db.prepare("UPDATE slots SET status = 'failed', locked_by = NULL, locked_at = NULL, note = ? WHERE id = ?").run(message, slotId);
    });
    throw new HttpError(409, 'no_adapter', message);
  }

  // --- 4. write-ahead attempt ---
  const attemptId = transaction(db, () => {
    db.prepare('UPDATE slots SET attempts = attempts + 1 WHERE id = ?').run(slotId);
    const row = db.prepare("INSERT INTO publish_attempts (slot_id, idempotency_key, adapter, trigger, status, started_at) VALUES (?, ?, ?, ?, 'claimed', ?)")
      .run(slotId, slot.idempotency_key, publisher.name, trigger, now());
    return Number(row.lastInsertRowid);
  });
  const attemptNumber = slot.attempts + 1;

  if (config.publishDelayMs > 0) await sleep(config.publishDelayMs); // demo window for Probe 5

  db.prepare("UPDATE publish_attempts SET status = 'sending' WHERE id = ?").run(attemptId);

  // --- 5. the one call that leaves the building ---
  let result;
  try {
    result = await publisher.publish({
      idempotencyKey: slot.idempotency_key,
      text: variant.text,
      platform: variant.platform,
      variantId: variant.id,
      slotId,
    });
  } catch (err) {
    const known = typeof err.retryable === 'boolean';
    const ambiguous = known ? err.ambiguous : true; // an unexpected error: assume the worst
    const retryable = known ? err.retryable : false;
    const at = now();
    let status;
    transaction(db, () => {
      if (ambiguous && !publisher.idempotent) {
        // We cannot know whether the post exists, and the platform cannot dedupe. Never guess.
        status = 'needs_review';
        db.prepare("UPDATE publish_attempts SET status = 'unknown', error = ?, finished_at = ? WHERE id = ?").run(err.message, at, attemptId);
        db.prepare("UPDATE slots SET status = 'needs_review', locked_by = NULL, locked_at = NULL, note = ? WHERE id = ?")
          .run('Outcome unknown. Check the channel, then call /slots/:id/resolve.', slotId);
      } else if (retryable && attemptNumber < config.maxAttempts) {
        status = 'pending';
        const next = new Date(Date.now() + config.retryBackoffMs * attemptNumber).toISOString();
        db.prepare("UPDATE publish_attempts SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(err.message, at, attemptId);
        db.prepare("UPDATE slots SET status = 'pending', locked_by = NULL, locked_at = NULL, next_attempt_at = ?, note = ? WHERE id = ?")
          .run(next, `Attempt ${attemptNumber} failed; retrying.`, slotId);
      } else {
        status = 'failed';
        db.prepare("UPDATE publish_attempts SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(err.message, at, attemptId);
        db.prepare("UPDATE slots SET status = 'failed', locked_by = NULL, locked_at = NULL, note = ? WHERE id = ?").run(err.message, slotId);
      }
    });
    throw new HttpError(502, 'publish_failed', `Publish failed (slot is now '${status}'): ${err.message}`);
  }

  // --- 6. record the success exactly once ---
  transaction(db, () => {
    const at = now();
    db.prepare('INSERT INTO publications (idempotency_key, slot_id, variant_id, adapter, external_id, url, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(slot.idempotency_key, slotId, variant.id, publisher.name, result.externalId ?? null, result.url ?? null, at);
    db.prepare("UPDATE publish_attempts SET status = 'success', external_id = ?, url = ?, finished_at = ? WHERE id = ?")
      .run(result.externalId ?? null, result.url ?? null, at, attemptId);
    db.prepare("UPDATE slots SET status = 'published', locked_by = NULL, locked_at = NULL, note = NULL WHERE id = ?").run(slotId);
    db.prepare("UPDATE variants SET status = 'published', updated_at = ? WHERE id = ?").run(at, variant.id);
  });
  return { duplicate: false, slot: slotById(ctx, slotId), publication: publicationFor(ctx, slot.idempotency_key) };
}

export function listHistory(ctx, { slotId } = {}) {
  return ctx.db.prepare(`
    SELECT a.*, v.platform, s.variant_id, s.scheduled_at
    FROM publish_attempts a JOIN slots s ON s.id = a.slot_id JOIN variants v ON v.id = s.variant_id
    ${slotId ? 'WHERE a.slot_id = ?' : ''}
    ORDER BY a.id DESC`).all(...(slotId ? [slotId] : []));
}

export function listPublications(ctx) {
  return ctx.db.prepare('SELECT p.*, v.platform FROM publications p JOIN variants v ON v.id = p.variant_id ORDER BY p.published_at DESC').all();
}
