# Design — Social Media Studio

## Problem

A marketing team has one blog post and wants a campaign: one version of the post per social platform, each
obeying that platform's rules, each approved by a person, each published at a chosen time **exactly once** —
even when a request is retried or the worker dies half-way through a batch.

## Data model (SQLite)

```text
posts (id, source_type url|markdown, source_url, title, content, created_at)
  └─< variants (id, post_id, platform, text, status draft|approved|rejected|published, origin, rejection_reason)
        └─< slots (id, variant_id, scheduled_at, idempotency_key UNIQUE, status, next_attempt_at,
        │          attempts, locked_by, locked_at, note)          UNIQUE (variant_id, scheduled_at)
        │     └─< publish_attempts (id, slot_id, idempotency_key, adapter, trigger, status,
        │                           external_id, url, error, started_at, finished_at)   ← publish history
        └── publications (idempotency_key PRIMARY KEY, slot_id, variant_id, adapter, external_id, url)
                                                                                         ← exactly-once ledger
mock_posts (id, adapter, idempotency_key UNIQUE, text, created_at)                      ← what mocks "posted"
```

- `posts` is the source of truth. The generator takes a post **id** and reads the row; it accepts no content.
- `slots` is the durable job store. There is no in-memory queue to lose.
- `publications` has the idempotency key as its primary key, so a second success for one slot cannot be stored.

Slot status: `pending → in_progress → published`, or `failed`, `needs_review`, `cancelled`.

Attempt status: `claimed → sending → success | failed | unknown`, plus `interrupted` (worker died),
`duplicate_skipped` (repeat call, nothing sent) and `blocked` (variant no longer approved or valid).

## Constraint profiles

| Platform  | Length     | Hashtags | Tone rules enforced by code                                        |
|-----------|------------|----------|--------------------------------------------------------------------|
| x         | ≤ 280      | 1–2      | ≤ 1 exclamation mark, ≤ 30% capitals, banned hype phrases          |
| linkedin  | 150–3000   | 3–5      | no emoji, ≤ 1 exclamation mark, ≤ 30% capitals, banned slang       |
| instagram | ≤ 2200     | 5–10     | ≥ 1 emoji, no links, ≤ 3 exclamation marks, banned phrases         |
| community | ≤ 500      | 0–3      | ≤ 2 exclamation marks, ≤ 30% capitals, no `@everyone` / `@here`    |

Profiles are data (`src/platforms/profiles.js`); `src/services/validation.js` enforces them. Validation runs
when a variant is generated, written by hand, edited, approved, and once more immediately before publishing.

## The SocialPublisher interface

```js
class SocialPublisher {
  name;                 // adapter name used in PUBLISH_ROUTES and in the history
  idempotent;           // does the platform itself ignore a repeated idempotency key?
  async publish({ idempotencyKey, text, platform, variantId, slotId })
    // -> { externalId, url }   or throws PublishError({ retryable, ambiguous })
}
```

`PUBLISH_ROUTES` maps a content platform to an adapter name (`community:discord,x:mock_x,...`).
Only `src/publishers/index.js` knows concrete adapters. Business logic calls
`ctx.publishers.forPlatform(variant.platform).publish(...)`.

## API surface

| Method | Path                       | Purpose                                                        |
|--------|----------------------------|----------------------------------------------------------------|
| POST   | `/posts`                   | Ingest `{url}` or `{markdown, source_url?, title?}`            |
| GET    | `/posts`, `/posts/:id`     | Read stored posts                                              |
| POST   | `/posts/:id/generate`      | One draft variant per platform (`{platforms?}`)                |
| POST   | `/posts/:id/variants`      | Hand-written variant `{platform, text}` — validated            |
| GET    | `/variants`, `/variants/:id` | Read variants (`?post_id=&status=`)                          |
| PATCH  | `/variants/:id`            | Edit `{text}` — validated, returns to `draft`                  |
| POST   | `/variants/:id/approve`    | draft/rejected → approved                                      |
| POST   | `/variants/:id/reject`     | draft/approved → rejected `{reason?}`                          |
| POST   | `/variants/:id/schedule`   | `{scheduled_at}` or `{in_seconds}` — approved variants only    |
| GET    | `/slots`, `/slots/:id`     | The calendar                                                   |
| POST   | `/slots/:id/publish`       | Publish now / retry by hand (idempotent)                       |
| POST   | `/slots/:id/cancel`        | Cancel a pending slot                                          |
| POST   | `/slots/:id/resolve`       | Settle a `needs_review` slot `{outcome: posted|not_posted, url?}` |
| GET    | `/history`, `/publications`| Publish history (`?slot_id=`) and the ledger                   |
| GET    | `/mock/posts`, `/mock/posts/:id` | What the mocks recorded, and an HTML preview             |
| GET    | `/platforms`               | Profiles and current adapter routing                           |
| GET    | `/`                        | Read-only HTML view: calendar, history, variants               |

Errors are always `{ "error": { "code", "message", "details" } }`.

## How exactly-once works

1. **One key per variant + slot**: `variant-<id>@<scheduled_at>`, stored on the slot, `UNIQUE`.
2. **Atomic claim**: `UPDATE slots SET status='in_progress' WHERE id=? AND status='pending'`. One caller wins.
3. **Write-ahead attempt**: an attempt row is written as `claimed`, then flipped to `sending` immediately
   before the network call. After a crash, that row says how far the dead worker got.
4. **Ledger**: success is recorded in one transaction — `publications` row, attempt `success`, slot and
   variant `published`. A repeat call finds the ledger row and returns it (`duplicate: true`).
5. **Recovery** of a slot stranded `in_progress` (its lock is older than `LOCK_TTL_MS`, or it belongs to the
   restarting worker's own id):

   | Dead worker got as far as…           | Action                                                        |
   |--------------------------------------|---------------------------------------------------------------|
   | `claimed` (nothing sent)             | Back to `pending`. Safe retry.                                |
   | `sending`, adapter is idempotent     | Back to `pending`. The platform ignores the repeated key.     |
   | `sending`, adapter is not idempotent | `needs_review`. A person checks the channel and resolves it.  |

The last row is the honest part. A Discord webhook has no idempotency key and no way to ask "did my message
arrive?". If the worker dies in the milliseconds between sending and recording, software cannot know the
outcome. Retrying risks a duplicate; so the system refuses to guess and holds that single slot.
A missing post is cheap to fix. A duplicate post is not. The same rule applies to timeouts and 5xx answers.

## Explicit non-goals

- **No AI text generation.** Variants come from templates that only rearrange text already in the stored
  post. The graded part is enforcement, and templates cannot invent a statistic.
- No image generation, analytics, engagement tracking, user accounts, or real X / LinkedIn / Instagram posting.
- No Redis. The job store is a SQLite table; one small process polls it. That is enough for this load and
  keeps "a stranger can run it" true.
