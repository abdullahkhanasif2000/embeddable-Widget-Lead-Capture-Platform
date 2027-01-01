# Build log — AI usage

This file is the honest record the brief asks for. **Edit it so it stays true**: add your own notes as you
read, run and change the code.

## How this code was produced

The first version of this repository — source, tests, and the first draft of every document including this
one — was written by an AI coding agent (Lovable) in one session, working from the capstone brief. I chose
the lane (Node.js + Express), the real target (Discord) and the delivery format; the agent made the design
decisions listed below. It ran the test suite and a live `curl` walkthrough against mock adapters, and
pasted that real output into `EVIDENCE.md`.

## Decisions the AI made (check that you agree and can explain each one)

- SQLite through Node's built-in `node:sqlite` instead of an npm package, so there is nothing to compile.
- The job store is a SQLite table polled by a worker process, instead of BullMQ + Redis.
- Templates instead of an AI model for variant text.
- A `community` platform that maps to Discord, with a 500-character profile.
- Discord is treated as **not idempotent**: an attempt whose outcome is unknown is never retried
  automatically; the slot goes to `needs_review`. This favours "never two posts" over "always posted".
- `PUBLISH_DELAY_MS` exists only so Probe 5 can be demonstrated by hand.

## Where the AI was wrong during the build, and what changed

- **Test command.** The first `npm test` was `node --test test/`. On Node 24 that fails ("Cannot find module
  .../test"). Changed to the glob `"test/*.test.js"`.
- **Re-scheduling a cancelled slot.** The first version deleted the cancelled slot row and inserted a new
  one. That would break as soon as the cancelled slot had history rows pointing at it (foreign key).
  Changed to reopening the existing slot, and added a test for it.
- **Hashtag choice.** The first keyword picker counted only paragraph text, ignoring list items and
  headings, so body words were under-counted. It now counts the whole body. The tags are still mechanical
  (for the sample post: "#Retries #Duplicate"); edit them in review.
- **Lost work.** The agent's scratch workspace was wiped twice mid-build and the files had to be recreated
  and re-tested. Nothing in the repository depends on that, but it is why the evidence timestamps are late.

## What was NOT verified

- **Discord:** the agent tested only against a local stand-in server. I later sent one real message with my
  own webhook (2026-12-31); see `EVIDENCE.md` section 4b.
- **Docker was not run.** `Dockerfile` and `docker-compose.yml` were written but never built. `npm start`
  was run and works.
- URL ingestion was tested against one small local HTML page, not against real blogs.

## Later additions

- `capstone.yaml` and `LICENSE` were added with help from Claude (AI). No source code was changed.

## My own notes

- ## My own notes

- I used AI tools to build this project. Claude also added `capstone.yaml` and
  `LICENSE`, and helped update `EVIDENCE.md` and this log.
- I ran the project on my Windows 10 laptop with Node 26.15.1. All 28 tests passed.
- I created my own Discord webhook, approved the community variant, scheduled it
  and confirmed that the message appeared in my channel.
- Problems I hit: I first ran `npm install` outside the project folder, and my
  first `curl` commands failed because the server was not running.

