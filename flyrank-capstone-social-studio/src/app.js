import express from 'express';
import { HttpError, notFound } from './errors.js';
import { PROFILES } from './platforms/profiles.js';
import { ingestPost, getPost, listPosts } from './services/ingest.js';
import { generateVariants } from './services/generator.js';
import { createVariant, editVariant, approveVariant, rejectVariant, getVariant, listVariants } from './services/review.js';
import { scheduleVariant, listSlots, getSlot, cancelSlot, resolveSlot } from './services/scheduler.js';
import { publishSlot, listHistory, listPublications } from './services/publish.js';
import { renderDashboard, renderMockPost } from './views/dashboard.js';

const id = (req) => {
  const n = Number(req.params.id);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'invalid_id', `"${req.params.id}" is not a valid id.`);
  return n;
};
// Express 4 does not catch errors from async handlers by itself.
const wrap = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);

export function createApp(ctx) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (req, res) => res.json({ ok: true }));

  app.get('/platforms', (req, res) => res.json({
    profiles: PROFILES,
    routes: ctx.publishers.routes,
    adapters: ctx.publishers.adapters,
  }));

  // --- 1. ingestion ---
  app.post('/posts', wrap(async (req, res) => res.status(201).json(await ingestPost(ctx, req.body))));
  app.get('/posts', (req, res) => res.json(listPosts(ctx)));
  app.get('/posts/:id', wrap((req, res) => res.json(getPost(ctx, id(req)))));

  // --- 2. variants ---
  app.post('/posts/:id/generate', wrap((req, res) => res.status(201).json(generateVariants(ctx, id(req), req.body?.platforms))));
  app.post('/posts/:id/variants', wrap((req, res) => res.status(201).json(createVariant(ctx, id(req), req.body))));
  app.get('/variants', (req, res) => res.json(listVariants(ctx, { postId: req.query.post_id, status: req.query.status })));
  app.get('/variants/:id', wrap((req, res) => res.json(getVariant(ctx, id(req)))));

  // --- 3. review ---
  app.patch('/variants/:id', wrap((req, res) => res.json(editVariant(ctx, id(req), req.body))));
  app.post('/variants/:id/approve', wrap((req, res) => res.json(approveVariant(ctx, id(req)))));
  app.post('/variants/:id/reject', wrap((req, res) => res.json(rejectVariant(ctx, id(req), req.body))));

  // --- 5. scheduling ---
  app.post('/variants/:id/schedule', wrap((req, res) => {
    const { slot, created } = scheduleVariant(ctx, id(req), req.body);
    res.status(created ? 201 : 200).json(slot);
  }));
  app.get('/slots', (req, res) => res.json(listSlots(ctx)));
  app.get('/slots/:id', wrap((req, res) => res.json(getSlot(ctx, id(req)))));
  app.post('/slots/:id/cancel', wrap((req, res) => res.json(cancelSlot(ctx, id(req)))));
  app.post('/slots/:id/resolve', wrap((req, res) => res.json(resolveSlot(ctx, id(req), req.body))));
  // Publish now / retry by hand. Calling it twice still makes one post.
  app.post('/slots/:id/publish', wrap(async (req, res) => res.json(await publishSlot(ctx, id(req), { trigger: 'manual', workerId: 'api' }))));

  // --- history ---
  app.get('/history', (req, res) => res.json(listHistory(ctx, { slotId: req.query.slot_id })));
  app.get('/publications', (req, res) => res.json(listPublications(ctx)));

  // --- mock platform previews ---
  app.get('/mock/posts', (req, res) => res.json(ctx.db.prepare('SELECT * FROM mock_posts ORDER BY id DESC').all()));
  app.get('/mock/posts/:id', wrap((req, res) => {
    const post = ctx.db.prepare('SELECT * FROM mock_posts WHERE id = ?').get(id(req));
    if (!post) throw notFound('Mock post', req.params.id);
    res.type('html').send(renderMockPost(post));
  }));

  app.get('/', (req, res) => res.type('html').send(renderDashboard({
    routes: ctx.publishers.routes,
    variants: listVariants(ctx),
    slots: listSlots(ctx),
    history: listHistory(ctx),
  })));

  app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: `No route for ${req.method} ${req.path}.` } }));

  // Every error leaves as { error: { code, message, details } }.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'invalid_json', message: 'The request body is not valid JSON.' } });
    }
    console.error(err);
    return res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong on the server.' } });
  });

  return app;
}
