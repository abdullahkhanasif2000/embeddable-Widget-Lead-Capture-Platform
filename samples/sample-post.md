# Why Retries Create Duplicate Posts and How Idempotency Fixes It

Every publishing system eventually sends the same message twice. A request times out, the client retries, and the first request had already succeeded. Readers see two identical posts and the brand looks careless.

The fix is not to stop retrying. Retries are how a system recovers from real network failures. The fix is to make a retry safe, so that sending the same request again has the same effect as sending it once.

## How an idempotency key works

- Give every scheduled post one unique key built from the variant and its time slot
- Record the key in a ledger before you treat the post as done
- When a retry arrives with a key the ledger already holds, return the first result instead of posting again

## What to do when you cannot know

Some platforms give you no way to check whether a message arrived. When a worker stops in the middle of a send, the honest answer is that the outcome is unknown. A careful system pauses that one post and asks a person, because a missing post is easy to fix and a duplicate post is not.

Durable scheduling completes the picture. Keep the job list in a database, not in memory, and a restarted worker simply continues where the last one stopped.
