# Widgetry: embeddable widget & lead-capture platform

Built on Base44 (TanStack Start on Cloudflare Workers) instead of Express + Docker.

## Architecture
```
Owner (signed in)  -> server functions (requireUser, owner-scoped queries + RLS) -> Widget / Submission
Customer site      -> <script src=".../api/public-routes/widget/v1.js?id=ID">   (immutable, cached 1y)
                   -> GET  /api/public-routes/config/ID                          (max-age=60, ETag, CORS)
Visitor            -> POST /api/public-routes/submissions   (CORS + preflight)
   size check -> IP rate limit (8/min) -> JSON parse -> zod validation -> widget lookup
   -> honeypot (silent 200) -> widget rate limit (60/min) -> per-field validation
   -> idempotency key -> geo: provider A -> provider B -> none -> store
   -> owner email via waitUntil (failure only marks notify_status = failed)
Owner              -> dashboard: counts/day, per-widget, geo breakdown, submissions table
```
Layers: `src/lib/*.server.js` (logic), `src/routes/api/public-routes/*` (HTTP), `base44/entities/*` (data + RLS).

## Use
1. Sign in, open **Dashboard**, create a widget, copy the snippet.
2. **Test site** page loads the snippet like a customer page would.
3. **Proof lab** fires malformed, oversized, honeypot and burst requests, and flips geo/email failure switches (admins only).

## Status codes
400 bad JSON, 404 unknown widget, 413 over 8 KB, 422 validation, 429 rate limited (Retry-After), 201 stored.

## Limitations
- Rate limiting is a fixed window kept in the database (Workers have no shared memory); bursts can slightly overshoot.
- Email goes to the widget owner via the platform mailer. No separate migrations/Docker/seed: the platform manages the schema.
- The test site shares the app's origin; true cross-origin works because every public route returns CORS headers. Try it with a local HTML file using the snippet.
- No background job queue; the email side effect runs after the response and records its outcome.
