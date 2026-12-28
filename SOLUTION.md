# Widgetry — Lead Capture Platform

Submission document for the **LeadFlow Connect** build: an embeddable lead-capture platform with a dashboard,
public embed API, and proof tooling.

- Live app: https://just-lead-flow-hub.base44.app
- Stack: Base44 (TanStack Start + React 19 + Tailwind) on Cloudflare Workers, Base44 entities for data
- Owner area is behind sign-in; the embed API is public and cross-origin

---

## 1. What it does

1. A signed-in owner creates a **widget** (signup form, contact form, or CTA popover) and picks its fields,
   button text, accent colour, and delay.
2. The dashboard gives a one-line **embed snippet** to paste on any website.
3. Visitors submit the embedded form on the customer site; the lead is validated, de-duplicated, geo-tagged,
   stored, and the owner is emailed.
4. The owner sees totals, leads per day, per-widget counts, a country breakdown, and the raw lead table.

Screens: **Landing** (`/`), **Dashboard** (`/dashboard`), **Widget detail** (`/widgets/:id`),
**Proof lab** (`/proof`, admin-only switches), **Test site** (`/test-site`), **Account** (`/settings/account`).

---

## 2. Embed contract

```html
<script src="https://just-lead-flow-hub.base44.app/api/public-routes/widget/v1.js?id=WIDGET_ID"></script>
```

The bundle is versioned and immutable (`/widget/v1.js`, cached 1 year). It fetches the widget's public
configuration and posts submissions back to the app; both endpoints send CORS headers and answer preflight.

### Public endpoints

| Method | Path | Purpose | Caching |
| --- | --- | --- | --- |
| `GET` | `/api/public-routes/widget/v1.js` | Versioned embed bundle | `immutable`, 1 year |
| `GET` | `/api/public-routes/config/:id` | Public widget config (never owner data) | `max-age=60`, `ETag`, `304` support |
| `POST` | `/api/public-routes/submissions` | Lead intake | none |
| `OPTIONS` | all of the above | CORS preflight | — |

### Submission request

```json
{
  "widget_id": "…",
  "data": { "email": "lead@example.com" },
  "website": "",
  "idempotency_key": "optional-client-key",
  "page_url": "https://customer.example/pricing"
}
```

### Status codes

| Code | Meaning |
| --- | --- |
| `201` | Lead stored — `{ ok: true, id }` |
| `200` | Honeypot hit (silently dropped) or duplicate idempotency key — `{ ok: true }` |
| `400` | Body is not valid JSON |
| `404` | Unknown or inactive widget |
| `413` | Body over 8 KB |
| `422` | Schema or field validation failed — `{ fields: { email: "Invalid email" } }` |
| `429` | Rate limited — `Retry-After` header |
| `500` | Unexpected error |

---

## 3. Data model

| Entity | Holds | Access rules |
| --- | --- | --- |
| `Widget` | name, type, title, description, fields, button text, theme colour, delay, active | read/update/delete: creator or admin; create: signed-in users |
| `Submission` | widget_id, owner_id, payload, source_url, ip, geo (country/city/provider), idempotency_key, notify_status | read/delete: owner or admin; writes via server only |
| `SystemSetting` | proof switches: geo provider A/B, geo mock, email failure | admin only |
| `RateLimitHit` | fixed-window counters (`key`, `count`, `window_start`) | admin only |

Every owner query is scoped by the caller's user id in the server function **and** by row-level security, so one
owner can never read or delete another's widgets or leads.

---

## 4. Server-side design

**Owner API** — TanStack server functions in `src/lib/server-fns.js`, each wrapped in the `requireUser`
middleware (anonymous callers get `401`):

`listWidgets` · `getWidget` · `createWidget` · `updateWidget` · `deleteWidget` · `deleteAccount` ·
`listSubmissions` · `getStats` · `getSettings` · `updateSettings`

Each one re-checks ownership before touching a record. `deleteWidget` removes the widget and its leads;
`deleteAccount` removes all of the caller's widgets and leads.

**Public API** — server routes under `src/routes/api/public-routes/`, which stay reachable on a private app:
`config/:id`, `widget/:file`, `submissions`. Logic lives in `src/lib/*.server.js`.

**Submission pipeline** (in order):
size check → IP rate limit (8/min) → JSON parse → zod schema → widget lookup → honeypot (silent drop) →
per-widget limit (60/min) → per-field validation → idempotency → geo enrichment → store →
owner email in `waitUntil` (failure only flips `notify_status`).

**Geo enrichment** tries provider A, then provider B, then gives up; a lead is always stored even when both
fail, and the provider that answered is recorded.

---

## 5. Verified results

Run against the app on 2026-12-27 (sandbox dev server, same code as the published app). Test widget and all
test leads were deleted afterwards.

| Check | Result |
| --- | --- |
| Valid lead | `201 { ok: true, id }` and the record stored with the validated payload |
| Duplicate `idempotency_key` | `200 { duplicate: true }`, no second record |
| Invalid email | `422` with `fields.email = "Invalid email"` |
| Honeypot field filled | `200 { ok: true }`, nothing stored (10 stored leads, bot address absent) |
| Burst past the IP limit | `429 { error: "rate_limited" }` |
| Owner notification | `notify_status = "sent"` on every stored lead |
| Geo enrichment with a loopback IP | geo fields empty, lead still stored (fail-open) |
| Owner server function without a session | `401 Unauthorized` |
| Owner server function with the wrong method | `405 expected GET method` |
| Config + versioned bundle endpoints | `200` with CORS headers; preflight `204` (checked earlier in the build) |

---

## 6. File map

```
base44/entities/            Widget, Submission, SystemSetting, RateLimitHit, User
src/routes/index.jsx        Landing
src/routes/_authed/         dashboard, widgets/:id, proof, settings/account (behind sign-in)
src/routes/test-site.jsx    Customer-site simulation
src/routes/api/public-routes/  config/:id, widget/:file, submissions
src/lib/server-fns.js       Owner server functions
src/lib/submission.server.js   Intake pipeline
src/lib/geo.server.js       Provider A → B → none
src/lib/notify.server.js    Owner email + notify_status
src/lib/rate-limit.server.js   Fixed-window limiter in the database
src/lib/public-http.server.js  CORS, JSON helpers, client IP
src/lib/widget-bundle.js    Embed script (v1)
src/components/             AppShell (web) / NativeShell (store builds), dashboard, proof, auth
```

---

## 7. Demo path

1. Sign in, open **Dashboard**, create a widget, copy the snippet.
2. Open **Test site** and load the widget — it behaves exactly like a customer page.
3. Open **Proof lab** to fire malformed, oversized, honeypot and burst requests and to flip the geo/email
   failure switches (admins only).
4. Submissions appear on the dashboard with geo, source URL, and notification status.

---

## 8. Known limitations

- The rate limiter is a database fixed window (Workers keep no memory between requests). Truly parallel
  requests can overshoot the window before counters settle; sequential bursts are blocked as shown above.
- Email is sent through the platform mailer to the widget owner; delivery depends on that service.
- Geo enrichment needs a real client IP. Local/loopback traffic stores an empty location.
- No background job queue: the email side effect runs after the response and records its outcome.
