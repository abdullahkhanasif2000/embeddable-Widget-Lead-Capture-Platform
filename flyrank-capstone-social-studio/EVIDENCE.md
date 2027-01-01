# Evidence

One proof per requirement. Two kinds of proof are used:

- **Test output** — from `npm test` (28 tests, all passing; full output at the end of this file).
- **Command transcript** — real `curl` calls against the running service (`npm start`, default mock routing,
  port 3111 on the machine that produced them).

The real-Discord run for Probe 4 is in section 4b.

## 1. Ingestion — a post enters as a URL or Markdown, is stored, and generation reads only the store

```text
✔ PROBE 1: an ingested post yields one valid draft variant per configured platform (116.434827ms)
✔ generation reads only the stored post (27.337032ms)
✔ a post can be ingested from a URL (19.480276ms)
```

`generation reads only the stored post` changes the stored row directly in the database and shows that the
next generation reflects it, and that extra content sent to `/posts/:id/generate` is ignored.

```text
$ npm run seed
Stored post 1: "Why Retries Create Duplicate Posts and How Idempotency Fixes It"
  variant 1  x          draft  (196 chars)
  variant 2  linkedin   draft  (693 chars)
  variant 3  instagram  draft  (574 chars)
  variant 4  community  draft  (209 chars)
```

## 2. Constraint profiles enforced by code — a bad variant is blocked (Probe 2)

```text
$ curl -s -w '\nHTTP %{http_code}' -X POST localhost:3111/posts/1/variants -H 'content-type: application/json' -d '{"platform":"x","text":"BUY NOW!!! THE BEST POST EVER WRITTEN"}'
{"error":{"code":"constraint_violation","message":"Variant blocked: it breaks the x constraint profile (hashtag_count, tone_max_exclamations, tone_no_shouting, tone_banned_phrase).","details":{"platform":"x","violations":[{"rule":"hashtag_count","message":"Text has 0 hashtag(s); x needs between 1 and 2.","limit":"1-2","actual":0},{"rule":"tone_max_exclamations","message":"Text has 3 exclamation mark(s); the x tone allows at most 1.","limit":1,"actual":3},{"rule":"tone_no_shouting","message":"100% of the letters are capitals; the x tone allows at most 30%.","limit":0.3,"actual":1},{"rule":"tone_banned_phrase","message":"Text uses phrase(s) the x tone bans: \"buy now\".","limit":"none","actual":["buy now"]}]}}}
HTTP 422
```

The response is `422`, names all four broken rules (`hashtag_count`, `tone_max_exclamations`,
`tone_no_shouting`, `tone_banned_phrase`) and the variant is not stored.

```text
✔ PROBE 2: a rule-breaking variant is blocked with an error naming the rule, and is never stored (127.365607ms)
✔ an edit that breaks a rule is blocked and the old text stays (31.053763ms)
✔ each rule in the profiles is enforced (19.352721ms)
```

## 3. Review workflow — only approved variants can be scheduled (Probe 3)

Draft variant, schedule attempt refused with a 4xx and a message:

```text
$ curl -s -w '\nHTTP %{http_code}' -X POST localhost:3111/variants/1/schedule -H 'content-type: application/json' -d '{"in_seconds":120}'
{"error":{"code":"variant_not_approved","message":"Variant 1 is 'draft'. Only approved variants can be scheduled."}}
HTTP 409
```

After approval the same request succeeds:

```text
$ curl -s -w '\nHTTP %{http_code}' -X POST localhost:3111/variants/1/approve
{"id":1,"post_id":1,"platform":"x","text":"Why Retries Create Duplicate Posts and How Idempotency Fixes It: Every publishing system eventually sends the same message twice.\nhttps://example.com/blog/idempotent-publishing\n#Retries #Duplicate","status":"approved","origin":"generated","rejection_reason":null,"created_at":"2026-12-28T06:35:47.839Z","updated_at":"2026-12-28T06:35:47.891Z"}
HTTP 200

$ curl -s -w '\nHTTP %{http_code}' -X POST localhost:3111/variants/1/schedule -H 'content-type: application/json' -d '{"in_seconds":2}'
{"id":1,"variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z","idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","status":"pending","next_attempt_at":"2026-12-28T06:35:49.000Z","attempts":0,"locked_by":null,"locked_at":null,"note":null,"created_at":"2026-12-28T06:35:47.899Z"}
HTTP 201
```

```text
✔ PROBE 3: scheduling an unapproved variant is refused with a 4xx and a message (97.183548ms)
✔ an approved variant can be scheduled; the same slot twice is one slot (35.181357ms)
✔ editing an approved, scheduled variant sends it back to draft and cancels its slot (10.721398ms)
✔ an unapproved variant is never published, even if its slot is forced through (11.208197ms)
```

## 4. Adapter layer — one interface, one real platform, mocks; a swap is configuration only (Probe 6)

```text
✔ PROBE 6: swapping the adapter is a configuration change only (3.644965ms)
✔ business logic never imports a concrete adapter (0.923597ms)
✔ a mock adapter records the post and serves a preview (17.281239ms)
✔ the Discord adapter sends one webhook call and returns a link to the message (8.229787ms)
```

- `PROBE 6` runs the identical campaign code twice, changing only `routes` (`community: fake_real` →
  `community: mock_x`), and asserts the second run published through `mock_x` without touching the first adapter.
- `business logic never imports a concrete adapter` reads every file in `src/services/`, `src/app.js`,
  `src/worker.js` and `src/server.js` and fails if any of them mentions a concrete adapter.
- The Discord test runs `DiscordPublisher` against a local stand-in HTTP server and checks the exact request
  (`POST <webhook>?wait=true`, body `{content, allowed_mentions}`) and the returned message link.
  It does not contact Discord.

### 4b. Real target (Probe 4) — Discord

Run on the repository owner's Windows laptop on 2026-12-31, with `community:discord` and a real webhook.
Variant 4 was approved, scheduled 30 seconds ahead, and published by the scheduler.

```text
> curl http://localhost:3000/history        (excerpt; "..." marks omitted text)
[{"id":1,"slot_id":1,"idempotency_key":"variant-4@2026-12-31T09:28:33.000Z","adapter":"discord",
"trigger":"scheduler",..."status":"success","external_id":"1588126715647885434",...
"error":null,"started_at":"2026-12-31T09:28:33.322Z",..."platform":"community","variant_id":4,
"scheduled_at":"2026-12-31T09:28:33.000Z"}]
```

The message in the Discord channel:

![Discord message published by the scheduler](docs/discord-proof.png)

## 5. Idempotent publish — the same variant and slot never post twice

The scheduler published slot 1 at its time. Two further publish calls for the same slot send nothing and
return the first post (`"duplicate": true`):

```text
$ curl -s localhost:3111/slots/1
{"id":1,"variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z","idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","status":"published","next_attempt_at":"2026-12-28T06:35:49.000Z","attempts":1,"locked_by":null,"locked_at":null,"note":null,"created_at":"2026-12-28T06:35:47.899Z"}

$ curl -s -w '\nHTTP %{http_code}' -X POST localhost:3111/slots/1/publish
{"duplicate":true,"slot":{"id":1,"variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z","idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","status":"published","next_attempt_at":"2026-12-28T06:35:49.000Z","attempts":1,"locked_by":null,"locked_at":null,"note":null,"created_at":"2026-12-28T06:35:47.899Z"},"publication":{"idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","slot_id":1,"variant_id":1,"adapter":"mock_x","external_id":"mock_x-1","url":"http://localhost:3111/mock/posts/1","published_at":"2026-12-28T06:35:49.181Z"}}
HTTP 200

$ curl -s -w '\nHTTP %{http_code}' -X POST localhost:3111/slots/1/publish
{"duplicate":true,"slot":{"id":1,"variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z","idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","status":"published","next_attempt_at":"2026-12-28T06:35:49.000Z","attempts":1,"locked_by":null,"locked_at":null,"note":null,"created_at":"2026-12-28T06:35:47.899Z"},"publication":{"idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","slot_id":1,"variant_id":1,"adapter":"mock_x","external_id":"mock_x-1","url":"http://localhost:3111/mock/posts/1","published_at":"2026-12-28T06:35:49.181Z"}}
HTTP 200
```

The history for that slot shows one `success` and two `duplicate_skipped`; the mock platform holds one post:

```text
$ curl -s 'localhost:3111/history?slot_id=1'
[{"id":3,"slot_id":1,"idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","adapter":"mock_x","trigger":"manual","status":"duplicate_skipped","external_id":"mock_x-1","url":"http://localhost:3111/mock/posts/1","error":"Already published. Nothing was sent.","started_at":"2026-12-28T06:35:51.931Z","finished_at":"2026-12-28T06:35:51.931Z","platform":"x","variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z"},{"id":2,"slot_id":1,"idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","adapter":"mock_x","trigger":"manual","status":"duplicate_skipped","external_id":"mock_x-1","url":"http://localhost:3111/mock/posts/1","error":"Already published. Nothing was sent.","started_at":"2026-12-28T06:35:51.920Z","finished_at":"2026-12-28T06:35:51.920Z","platform":"x","variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z"},{"id":1,"slot_id":1,"idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","adapter":"mock_x","trigger":"scheduler","status":"success","external_id":"mock_x-1","url":"http://localhost:3111/mock/posts/1","error":null,"started_at":"2026-12-28T06:35:49.179Z","finished_at":"2026-12-28T06:35:49.181Z","platform":"x","variant_id":1,"scheduled_at":"2026-12-28T06:35:49.000Z"}]

$ curl -s localhost:3111/mock/posts
[{"id":1,"adapter":"mock_x","idempotency_key":"variant-1@2026-12-28T06:35:49.000Z","text":"Why Retries Create Duplicate Posts and How Idempotency Fixes It: Every publishing system eventually sends the same message twice.\nhttps://example.com/blog/idempotent-publishing\n#Retries #Duplicate","created_at":"2026-12-28T06:35:49.180Z"}]
```

```text
✔ idempotent publish: repeated publish calls for one slot make exactly one post (60.674126ms)
✔ idempotent publish: two concurrent publish calls make exactly one post (51.86299ms)
✔ a definite failure is retried and still ends as one post (2.349604ms)
✔ a timeout on a non-idempotent platform is never retried automatically (11.65668ms)
```

## 6. Durable scheduling — a worker restart mid-batch continues with zero duplicates (Probe 5)

```text
✔ PROBE 5: a worker killed mid-batch and restarted leaves exactly one post per slot (1119.69521ms)
✔ crash BEFORE the send: the slot is retried and posts exactly once (26.148222ms)
✔ crash AFTER the send on an idempotent adapter: the retry does not make a second post (4.840959ms)
✔ crash DURING the send on a non-idempotent adapter: held for a person, never re-sent (1.211456ms)
✔ a slot locked by a live worker is left alone until its lock expires (1.245894ms)
```

`PROBE 5` starts a real worker process on a three-slot batch, waits until it has published one slot and is
holding the second, kills it with `SIGKILL`, starts a second worker on the same database file, and asserts:
three slots published, three posts on the mock platforms, exactly one `success` attempt per slot, one
`interrupted` attempt in the history.

## 7. Publish history — every attempt is recorded and visible

See the `/history` transcript in section 5. The same data is shown as a table at `GET /` (the HTML view),
with a link to each live or mock post. Attempt results recorded: `success`, `failed`, `unknown`,
`interrupted`, `duplicate_skipped`, `blocked`.

## 8. Secrets clean

```text
$ cat .gitignore
node_modules/
.env
data/*.db
data/*.db-*
*.log
```

The only secret is `DISCORD_WEBHOOK_URL`. It is read from the environment in `src/config.js` and appears
nowhere else. `.env.example` lists every variable with placeholder values.

## 9. README

`README.md` has the description, the architecture diagram, run and seed steps, the probe walkthrough and
known limitations.

## Full test output

```text
> flyrank-capstone-social-studio@1.0.0 test
> node --test --test-concurrency=1 "test/*.test.js"

✔ PROBE 1: an ingested post yields one valid draft variant per configured platform (116.434827ms)
✔ generation reads only the stored post (27.337032ms)
✔ a post can be ingested from a URL (19.480276ms)
✔ ingestion refuses a body with neither or both of url and markdown (20.182142ms)
✔ PROBE 2: a rule-breaking variant is blocked with an error naming the rule, and is never stored (127.365607ms)
✔ an edit that breaks a rule is blocked and the old text stays (31.053763ms)
✔ each rule in the profiles is enforced (19.352721ms)
✔ an unknown platform is refused (10.937054ms)
✔ PROBE 3: scheduling an unapproved variant is refused with a 4xx and a message (97.183548ms)
✔ an approved variant can be scheduled; the same slot twice is one slot (35.181357ms)
✔ editing an approved, scheduled variant sends it back to draft and cancels its slot (10.721398ms)
✔ a cancelled slot can be scheduled again at the same time after re-approval (11.266399ms)
✔ an unapproved variant is never published, even if its slot is forced through (11.208197ms)
✔ invalid review transitions are refused (15.124229ms)
✔ idempotent publish: repeated publish calls for one slot make exactly one post (60.674126ms)
✔ idempotent publish: two concurrent publish calls make exactly one post (51.86299ms)
✔ a definite failure is retried and still ends as one post (2.349604ms)
✔ a failure that cannot succeed later is not retried (1.261774ms)
✔ a timeout on a non-idempotent platform is never retried automatically (11.65668ms)
✔ PROBE 6: swapping the adapter is a configuration change only (3.644965ms)
✔ business logic never imports a concrete adapter (0.923597ms)
✔ a mock adapter records the post and serves a preview (17.281239ms)
✔ the Discord adapter sends one webhook call and returns a link to the message (8.229787ms)
✔ crash BEFORE the send: the slot is retried and posts exactly once (26.148222ms)
✔ crash AFTER the send on an idempotent adapter: the retry does not make a second post (4.840959ms)
✔ crash DURING the send on a non-idempotent adapter: held for a person, never re-sent (1.211456ms)
✔ a slot locked by a live worker is left alone until its lock expires (1.245894ms)
✔ PROBE 5: a worker killed mid-batch and restarted leaves exactly one post per slot (1119.69521ms)
ℹ tests 28
ℹ suites 0
ℹ pass 28
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3133.195017
```
