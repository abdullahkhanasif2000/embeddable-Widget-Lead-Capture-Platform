import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext } from '../src/context.js';
import { createApp } from '../src/app.js';
import { SocialPublisher, PublishError } from '../src/publishers/SocialPublisher.js';

export const SAMPLE = `# Why Retries Create Duplicate Posts

Every publishing system eventually sends the same message twice. A request times out and the client retries. Readers see two identical posts.

- Give every scheduled post one unique key
- Record the key in a ledger
- Return the first result when a retry arrives
`;

export const tempDbPath = () => join(mkdtempSync(join(tmpdir(), 'studio-')), 'test.db');

// A stand-in for a real platform with NO idempotency support (like Discord).
// It counts every post it "sends" so tests can prove nothing went out twice.
export class CountingPublisher extends SocialPublisher {
  name = 'fake_real';
  idempotent = false;
  sent = [];
  failNext = null;
  async publish({ idempotencyKey, text }) {
    if (this.failNext) {
      const error = this.failNext;
      this.failNext = null;
      if (error.deliverAnyway) this.sent.push({ idempotencyKey, text });
      throw new PublishError(error.message, error);
    }
    this.sent.push({ idempotencyKey, text });
    return { externalId: `fake-${this.sent.length}`, url: `https://example.test/messages/${this.sent.length}` };
  }
}

export function makeContext(config = {}) {
  const fake = new CountingPublisher();
  const ctx = createContext({
    config: {
      dbPath: ':memory:',
      routes: { x: 'mock_x', linkedin: 'mock_linkedin', instagram: 'mock_instagram', community: 'fake_real' },
      maxAttempts: 3,
      retryBackoffMs: 0,
      publishDelayMs: 0,
      lockTtlMs: 60000,
      ...config,
    },
    extraFactories: { fake_real: () => fake },
  });
  return { ctx, fake };
}

// Start the real Express app on a random port and return a tiny JSON client.
export async function startApi(ctx) {
  const server = createApp(ctx).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  return { base, call, close: () => new Promise((resolve) => server.close(resolve)) };
}

export const count = (ctx, sql, ...args) => ctx.db.prepare(sql).get(...args).n;
