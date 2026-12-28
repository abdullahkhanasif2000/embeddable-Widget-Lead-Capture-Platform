// Fixed-window counter stored in the RateLimitHit entity (Workers keep no memory between requests).
export async function hit(svc, key, limit, windowSec) {
  try {
    const w = Math.floor(Date.now() / (windowSec * 1000));
    const k = `${key}:${w}`;
    const found = await svc.entities.RateLimitHit.filter({ key: k }, { limit: 1 });
    const rec = found.items[0];
    if (!rec) {
      await svc.entities.RateLimitHit.create({ key: k, count: 1, window_start: w });
      if (Math.random() < 0.02) {
        await svc.entities.RateLimitHit.deleteMany({ window_start: { $lt: w - 2 } });
      }
      return { allowed: true };
    }
    if (rec.count >= limit) return { allowed: false, retryAfter: windowSec };
    await svc.entities.RateLimitHit.update(rec.id, { count: rec.count + 1 });
    return { allowed: true };
  } catch {
    return { allowed: true }; // limiter failure must not take the endpoint down
  }
}