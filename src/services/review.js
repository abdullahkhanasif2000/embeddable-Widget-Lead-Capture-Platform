import { HttpError, notFound } from '../errors.js';
import { now, transaction } from '../db.js';
import { assertValid } from './validation.js';
import { getPost } from './ingest.js';

export function getVariant(ctx, id) {
  const variant = ctx.db.prepare('SELECT * FROM variants WHERE id = ?').get(id);
  if (!variant) throw notFound('Variant', id);
  return variant;
}

export function listVariants(ctx, { postId, status } = {}) {
  const where = [];
  const args = [];
  if (postId) { where.push('post_id = ?'); args.push(postId); }
  if (status) { where.push('status = ?'); args.push(status); }
  return ctx.db.prepare(`SELECT * FROM variants ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC`).all(...args);
}

// A person writes a variant by hand. It is validated before it is stored.
export function createVariant(ctx, postId, { platform, text } = {}) {
  const post = getPost(ctx, postId);
  assertValid(platform, text);
  const at = now();
  const result = ctx.db
    .prepare("INSERT INTO variants (post_id, platform, text, status, origin, created_at, updated_at) VALUES (?, ?, ?, 'draft', 'manual', ?, ?)")
    .run(post.id, platform, text, at, at);
  return getVariant(ctx, Number(result.lastInsertRowid));
}

function cancelOpenSlots(ctx, variantId, note) {
  ctx.db.prepare("UPDATE slots SET status = 'cancelled', note = ? WHERE variant_id = ? AND status = 'pending'").run(note, variantId);
}

// Editing sends the variant back to draft: changed text needs a fresh approval.
export function editVariant(ctx, id, { text } = {}) {
  return transaction(ctx.db, () => {
    const variant = getVariant(ctx, id);
    if (variant.status === 'published') {
      throw new HttpError(409, 'variant_published', `Variant ${id} is already published and cannot be edited.`);
    }
    if (ctx.db.prepare("SELECT 1 FROM slots WHERE variant_id = ? AND status IN ('in_progress','needs_review')").get(id)) {
      throw new HttpError(409, 'publish_in_progress', `Variant ${id} is being published right now and cannot be edited.`);
    }
    assertValid(variant.platform, text);
    ctx.db.prepare("UPDATE variants SET text = ?, status = 'draft', rejection_reason = NULL, updated_at = ? WHERE id = ?").run(text, now(), id);
    cancelOpenSlots(ctx, id, 'Cancelled: the variant was edited and needs approval again.');
    return getVariant(ctx, id);
  });
}

export function approveVariant(ctx, id) {
  return transaction(ctx.db, () => {
    const variant = getVariant(ctx, id);
    if (!['draft', 'rejected'].includes(variant.status)) {
      throw new HttpError(409, 'invalid_transition', `Variant ${id} is '${variant.status}' and cannot be approved.`);
    }
    assertValid(variant.platform, variant.text); // rules may have changed since it was written
    ctx.db.prepare("UPDATE variants SET status = 'approved', rejection_reason = NULL, updated_at = ? WHERE id = ?").run(now(), id);
    return getVariant(ctx, id);
  });
}

export function rejectVariant(ctx, id, { reason } = {}) {
  return transaction(ctx.db, () => {
    const variant = getVariant(ctx, id);
    if (!['draft', 'approved'].includes(variant.status)) {
      throw new HttpError(409, 'invalid_transition', `Variant ${id} is '${variant.status}' and cannot be rejected.`);
    }
    if (ctx.db.prepare("SELECT 1 FROM slots WHERE variant_id = ? AND status IN ('in_progress','needs_review')").get(id)) {
      throw new HttpError(409, 'publish_in_progress', `Variant ${id} is being published right now and cannot be rejected.`);
    }
    ctx.db.prepare("UPDATE variants SET status = 'rejected', rejection_reason = ?, updated_at = ? WHERE id = ?").run(reason || null, now(), id);
    cancelOpenSlots(ctx, id, 'Cancelled: the variant was rejected.');
    return getVariant(ctx, id);
  });
}
