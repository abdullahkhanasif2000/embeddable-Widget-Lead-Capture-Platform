# Social Media Studio

Turn one blog post into a social campaign. The service makes one version ("variant") of the post per
platform, enforces each platform's rules in code, lets a person approve, edit or reject each variant, and
publishes every approved variant at its scheduled time — **once, and only once**, even under retries and
worker crashes.

FlyRank internship · backend track · capstone. Node.js + Express + SQLite. Real target: **Discord**.
Mock targets: X, LinkedIn, Instagram.

## Architecture

```text
[blog post: URL or Markdown]
        |
        v
  ingest + store ───────> variant generator ───────> constraint validation
  (posts table =          (templates; reads the       (length, hashtags, tone;
   source of truth)        stored post by id)          a bad variant is never stored)
        |
        v
  review workflow:  draft ──> approved | rejected          (edit => back to draft)
        |
        v   only 'approved' may be scheduled (else 409)
  slots table = calendar + durable job store
        |
        v
  worker (separate process, polls the slots table)
    claim slot atomically ─> write-ahead attempt ─> publish ─> ledger
        |
        v
  SocialPublisher interface   <── PUBLISH_ROUTES picks the adapter per platform
    ├── DiscordPublisher          (real: your own webhook)
    ├── MockXPublisher            (records to mock_posts, serves a preview)
    ├── MockLinkedInPublisher
    └── MockInstagramPublisher
        |
        v
  publish history (publish_attempts) + ledger (publications): one slot = one post
```

More detail, including the data model and the crash-recovery table: [docs/DESIGN.md](docs/DESIGN.md).

## Run it

You need **Node.js 22.13 or newer** (it uses Node's built-in SQLite), or Docker.

```bash
cp .env.example .env        # then set DISCORD_WEBHOOK_URL (see "Discord setup")
npm install
npm start                   # API on http://localhost:3000 + the scheduler worker
```

Or with Docker:

```bash
cp .env.example .env
docker compose up --build
```

Seed sample data (in a second terminal):

```bash
npm run seed                                   # or: docker compose exec api node scripts/seed.js
```

This stores `samples/sample-post.md` and generates one draft variant per platform.
Open <http://localhost:3000> for the calendar, the publish history and the variants.

Without a `.env` file the service still runs: every platform is routed to a mock adapter.

### Discord setup (free, no card)

1. Create your own Discord server (the **+** button in Discord).
2. Server Settings → Integrations → Webhooks → **New Webhook** → pick a channel → **Copy Webhook URL**.
3. Paste it into `.env` as `DISCORD_WEBHOOK_URL=...`. Keep `PUBLISH_ROUTES=community:discord,...`.

The `community` platform is the one that goes to Discord.

## Walkthrough (the six acceptance probes)

The ids below assume a fresh database (delete `data/studio.db` to start over). On a fresh database the
four variants of post 1 are: 1 = x, 2 = linkedin, 3 = instagram, 4 = community.

```bash
J='content-type: application/json'

# PROBE 1 — ingest a post, generate variants (each one passes its profile)
curl -s -X POST localhost:3000/posts -H "$J" \
  -d '{"markdown":"# My Post\n\nA first paragraph with enough words to be a real post. A second sentence follows it.\n\n- Point one\n- Point two","source_url":"https://example.com/my-post"}'
curl -s -X POST localhost:3000/posts/1/generate          # -> { variants: [...], blocked: [] }
#   a URL works too:  -d '{"url":"https://example.com/some-article"}'

# PROBE 2 — a variant that breaks a rule is blocked, and the error names the rule
curl -s -X POST localhost:3000/posts/1/variants -H "$J" \
  -d '{"platform":"x","text":"BUY NOW!!! THE BEST POST EVER WRITTEN"}'          # -> 422

# PROBE 3 — an unapproved variant cannot be scheduled
curl -s -X POST localhost:3000/variants/4/schedule -H "$J" -d '{"in_seconds":120}'   # -> 409

# PROBE 4 — approve, schedule two minutes out, watch it land in Discord
curl -s localhost:3000/variants?status=draft             # find the id of the "community" variant
curl -s -X POST localhost:3000/variants/4/approve
curl -s -X POST localhost:3000/variants/4/schedule -H "$J" -d '{"in_seconds":120}'
curl -s localhost:3000/publications                      # after 2 min: "url" links to the live message

# Repeat a publish by hand: still one post
curl -s -X POST localhost:3000/slots/1/publish           # -> "duplicate": true, nothing sent
```

### PROBE 5 — kill the worker mid-publish

Run the API and the worker in separate terminals so you can kill only the worker.
`PUBLISH_DELAY_MS` makes the worker pause between claiming a slot and sending it, so you have time.

```bash
npm run api                                    # terminal 1
PUBLISH_DELAY_MS=15000 npm run worker          # terminal 2

# terminal 3: approve and schedule a variant a few seconds out
curl -s -X POST localhost:3000/variants/1/approve
curl -s -X POST localhost:3000/variants/1/schedule -H 'content-type: application/json' -d '{"in_seconds":2}'
curl -s localhost:3000/slots                   # wait until the slot says "in_progress"

# terminal 2: press Ctrl+C twice or `kill -9` the worker, then start it again
npm run worker                                 # logs: "recovered":[{"slot_id":1,"outcome":"pending"}]

curl -s 'localhost:3000/history?slot_id=1'     # one "interrupted", exactly one "success"
```

With Docker: `docker compose kill worker`, then `docker compose up -d worker`.

The automated version of this probe really kills a worker process with `SIGKILL` mid-batch:
`npm test` → "PROBE 5: a worker killed mid-batch and restarted leaves exactly one post per slot".

### PROBE 6 — swap the adapter in configuration

Edit one line in `.env` and restart. No code changes.

```bash
# before
PUBLISH_ROUTES=community:discord,x:mock_x,linkedin:mock_linkedin,instagram:mock_instagram
# after
PUBLISH_ROUTES=community:mock_x,x:mock_x,linkedin:mock_linkedin,instagram:mock_instagram
```

The same `community` campaign now publishes through `MockXPublisher`; its preview is at the `url` in
`/publications`.

## Tests

```bash
npm test
```

28 tests cover the scary cases: blocked variant, refused schedule, duplicate publish, concurrent publish,
retry after failure, timeout with unknown outcome, three crash points, a real `kill -9`, and the adapter swap.

## Configuration

Every variable is listed with a safe placeholder in [.env.example](.env.example). Secrets (the webhook URL)
live only in `.env`, which is git-ignored.

## Known limitations

- **Discord cannot deduplicate.** If the worker dies or the request times out in the instant between sending
  to Discord and recording the result, the system cannot know whether the message exists. It does not guess:
  the slot becomes `needs_review` and a person settles it with
  `POST /slots/:id/resolve {"outcome":"posted"|"not_posted"}`. The guarantee is "never two posts", at the
  price of an occasional manual check. Mock adapters dedupe by key, so they recover automatically.
- A slot stranded by a *different* worker id is recovered only after `LOCK_TTL_MS` (60 s by default). A worker
  restarting under the same `WORKER_ID` recovers its own slots immediately. `LOCK_TTL_MS` must stay larger
  than `HTTP_TIMEOUT_MS + PUBLISH_DELAY_MS`.
- Run one worker per `WORKER_ID`. Several workers with different ids are safe (the claim is atomic).
- Variant text comes from templates, so it is plain. URL ingestion uses a simple HTML-to-text pass and will
  not handle pages that render their article with JavaScript.
- One slot per variant at a time. To publish the same text again, generate a new variant.
- No authentication on the API: it is meant to run locally.
