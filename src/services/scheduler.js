import { HttpError, notFound } from '../errors.js';
import { now, transaction } from '../db.js';
import { getVariant } from './review.js';
import { publishSlot } from './publish.js';

export function getSlot(ctx, id) {
  const slot = ctx.db.prepare('SELECT * FROM slots WHERE id = ?').get(id);
  if (!slot) throw notFound('Slot', id);
  return slot;
}

// The calendar: every slot with its variant and, once published, its live link.
export function listSlots(ctx) {
  return ctx.db.prepare(`
    SELECT s.*, v.platform, v.post_id, v.status AS variant_status, p.url AS published_url, p.adapter AS published_via
    FROM slots s JOIN variants v ON v.id = s.variant_id
    LEFT JOIN publications p ON p.idempotency_key = s.idempotency_key
    ORDER BY s.scheduled_at, s.id`).all();
}

// Put an APPROVED variant into a calendar slot. Anything else is refused with a 4xx.
export function scheduleVariant(ctx, variantId, body = {}) {
  let when;
  if (body.in_seconds !== undefined) {
    const seconds = Number(body.in_seconds);
    if (!Number.isFinite(seconds) || seconds < 0) throw new HttpError(422, 'invalid_time', '"in_seconds" must be a number of 0 or more.');
    when = new Date(Date.now() + seconds * 1000);
  } else {
    when = new Date(body.scheduled_at);
    if (!body.scheduled_at || Number.isNaN(when.getTime())) {
      throw new HttpError(422, 'invalid_time', 'Send "scheduled_at" as an ISO time (e.g. 2026-01-31T09:00:00Z) or "in_seconds".');
    }
    if (when.getTime() < Date.now() - 60_000) throw new HttpError(422, 'invalid_time', '"scheduled_at" is in the past.');
  }
  when.setMilliseconds(0);
  const scheduledAt = when.toISOString();

  return transaction(ctx.db, () => {
    const variant = getVariant(ctx, variantId);
    const same = ctx.db.prepare("SELECT * FROM slots WHERE variant_id = ? AND scheduled_at = ? AND status != 'cancelled'").get(variantId, scheduledAt);
    if (same) return { slot: same, created: false }; // scheduling the same slot twice is a no-op

    if (variant.status !== 'approved') {
      throw new HttpError(409, 'variant_not_approved',
        `Variant ${variantId} is '${variant.status}'. Only approved variants can be scheduled.`);
    }
    const open = ctx.db.prepare("SELECT id, scheduled_at FROM slots WHERE variant_id = ? AND status IN ('pending','in_progress','needs_review')").get(variantId);
    if (open) {
      throw new HttpError(409, 'variant_already_scheduled',
        `Variant ${variantId} already has slot ${open.id} at ${open.scheduled_at}. Cancel it before choosing another time.`);
    }
    const cancelled = ctx.db.prepare("SELECT id FROM slots WHERE variant_id = ? AND scheduled_at = ? AND status = 'cancelled'").get(variantId, scheduledAt);
    if (cancelled) {
      // Same variant, same time, previously cancelled: reopen that slot (its key is already taken).
      ctx.db.prepare("UPDATE slots SET status = 'pending', note = NULL, next_attempt_at = ? WHERE id = ?").run(scheduledAt, cancelled.id);
      return { slot: getSlot(ctx, cancelled.id), created: true };
    }
    // One key per variant + slot. It follows the slot through every retry.
    const key = `variant-${variantId}@${scheduledAt}`;
    const result = ctx.db
      .prepare("INSERT INTO slots (variant_id, scheduled_at, idempotency_key, status, next_attempt_at, created_at) VALUES (?, ?, ?, 'pending', ?, ?)")
      .run(variantId, scheduledAt, key, scheduledAt, now());
    return { slot: getSlot(ctx, Number(result.lastInsertRowid)), created: true };
  });
}

export function cancelSlot(ctx, id) {
  const done = ctx.db.prepare("UPDATE slots SET status = 'cancelled', note = 'Cancelled by a person.' WHERE id = ? AND status = 'pending'").run(id);
  const slot = getSlot(ctx, id);
  if (done.changes !== 1) throw new HttpError(409, 'slot_not_cancellable', `Slot ${id} is '${slot.status}' and cannot be cancelled.`);
  return slot;
}

// Crash recovery. A slot left 'in_progress' belongs to a worker that died.
// What happens next depends on how far that worker got (see docs/DESIGN.md).
export function recoverStale(ctx, { ownWorkerId } = {}) {
  const cutoff = new Date(Date.now() - ctx.config.lockTtlMs).toISOString();
  const stale = ctx.db.prepare(
    "SELECT * FROM slots WHERE status = 'in_progress' AND (locked_at <= ? OR locked_by = ?)").all(cutoff, ownWorkerId ?? '');
  const recovered = [];
  for (const slot of stale) {
    transaction(ctx.db, () => {
      const at = now();
      const last = ctx.db.prepare("SELECT * FROM publish_attempts WHERE slot_id = ? AND status IN ('claimed','sending') ORDER BY id DESC LIMIT 1").get(slot.id);
      const publication = ctx.db.prepare('SELECT 1 FROM publications WHERE idempotency_key = ?').get(slot.idempotency_key);
      const closeAttempt = (status, error) => {
        if (last) ctx.db.prepare('UPDATE publish_attempts SET status = ?, error = ?, finished_at = ? WHERE id = ?').run(status, error, at, last.id);
      };
      let outcome;
      if (publication) {
        // The post was recorded; only the bookkeeping was cut short.
        closeAttempt('interrupted', 'Worker stopped after the post was recorded.');
        ctx.db.prepare("UPDATE slots SET status = 'published', locked_by = NULL, locked_at = NULL WHERE id = ?").run(slot.id);
        ctx.db.prepare("UPDATE variants SET status = 'published', updated_at = ? WHERE id = ?").run(at, slot.variant_id);
        outcome = 'published';
      } else if (!last || last.status === 'claimed') {
        // Nothing left the building: safe to try again.
        closeAttempt('interrupted', 'Worker stopped before sending. Safe to retry.');
        outcome = 'pending';
      } else if (ctx.publishers.byName(last.adapter)?.idempotent) {
        // Mid-send, but the platform ignores a repeated key: safe to try again.
        closeAttempt('interrupted', 'Worker stopped while sending. The adapter is idempotent, so retrying is safe.');
        outcome = 'pending';
      } else {
        // Mid-send to a platform with no idempotency key: a retry could double-post.
        closeAttempt('unknown', 'Worker stopped while sending. The post may or may not exist.');
        outcome = 'needs_review';
      }
      if (outcome === 'pending') {
        ctx.db.prepare("UPDATE slots SET status = 'pending', locked_by = NULL, locked_at = NULL, next_attempt_at = ? WHERE id = ?").run(at, slot.id);
      } else if (outcome === 'needs_review') {
        ctx.db.prepare("UPDATE slots SET status = 'needs_review', locked_by = NULL, locked_at = NULL, note = ? WHERE id = ?")
          .run('Outcome unknown after a crash. Check the channel, then call /slots/:id/resolve.', slot.id);
      }
      recovered.push({ slot_id: slot.id, outcome });
    });
  }
  return recovered;
}

// A person settles a slot whose outcome could not be known automatically.
export function resolveSlot(ctx, id, { outcome, url } = {}) {
  if (!['posted', 'not_posted'].includes(outcome)) {
    throw new HttpError(422, 'invalid_outcome', '"outcome" must be "posted" or "not_posted".');
  }
  return transaction(ctx.db, () => {
    const slot = getSlot(ctx, id);
    if (slot.status !== 'needs_review') throw new HttpError(409, 'slot_not_in_review', `Slot ${id} is '${slot.status}', not 'needs_review'.`);
    const at = now();
    const last = ctx.db.prepare("SELECT * FROM publish_attempts WHERE slot_id = ? AND status = 'unknown' ORDER BY id DESC LIMIT 1").get(id);
    if (outcome === 'posted') {
      ctx.db.prepare('INSERT INTO publications (idempotency_key, slot_id, variant_id, adapter, external_id, url, published_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
        .run(slot.idempotency_key, id, slot.variant_id, last?.adapter || 'unknown', url || null, at);
      if (last) ctx.db.prepare("UPDATE publish_attempts SET status = 'success', url = ?, error = 'Confirmed by a person after an unknown outcome.', finished_at = ? WHERE id = ?").run(url || null, at, last.id);
      ctx.db.prepare("UPDATE slots SET status = 'published', note = NULL WHERE id = ?").run(id);
      ctx.db.prepare("UPDATE variants SET status = 'published', updated_at = ? WHERE id = ?").run(at, slot.variant_id);
    } else {
      if (last) ctx.db.prepare("UPDATE publish_attempts SET status = 'failed', error = 'A person confirmed the post does not exist.', finished_at = ? WHERE id = ?").run(at, last.id);
      ctx.db.prepare("UPDATE slots SET status = 'pending', note = NULL, next_attempt_at = ? WHERE id = ?").run(at, id);
    }
    return getSlot(ctx, id);
  });
}

// One pass of the worker: recover crashed slots, then publish everything that is due.
export async function runDue(ctx, { workerId = ctx.config.workerId, shouldStop = () => false } = {}) {
  const recovered = recoverStale(ctx);
  const due = ctx.db.prepare("SELECT id FROM slots WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at, id").all(now());
  const results = [];
  for (const { id } of due) {
    if (shouldStop()) break;
    try {
      const result = await publishSlot(ctx, id, { trigger: 'scheduler', workerId });
      results.push({ slot_id: id, ok: true, duplicate: result.duplicate, url: result.publication.url });
    } catch (err) {
      results.push({ slot_id: id, ok: false, error: err.message });
    }
  }
  return { recovered, results };
}
