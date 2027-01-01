// All configuration comes from the environment (.env in development).
try {
  process.loadEnvFile();
} catch {
  // No .env file: fall back to real environment variables and defaults.
}

const DEFAULT_ROUTES = 'community:mock_community,x:mock_x,linkedin:mock_linkedin,instagram:mock_instagram';

function int(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

export function parseRoutes(text) {
  const routes = {};
  for (const pair of String(text).split(',').map((s) => s.trim()).filter(Boolean)) {
    const [platform, adapter] = pair.split(':').map((s) => s.trim());
    if (!platform || !adapter) throw new Error(`PUBLISH_ROUTES entry "${pair}" must look like platform:adapter`);
    routes[platform] = adapter;
  }
  return routes;
}

export function loadConfig(env = process.env) {
  const port = int(env.PORT, 3000);
  return {
    port,
    publicBaseUrl: (env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
    dbPath: env.DB_PATH || './data/studio.db',
    routes: parseRoutes(env.PUBLISH_ROUTES || DEFAULT_ROUTES),
    discordWebhookUrl: env.DISCORD_WEBHOOK_URL || '',
    workerId: env.WORKER_ID || 'worker-1',
    pollIntervalMs: int(env.POLL_INTERVAL_MS, 2000),
    lockTtlMs: int(env.LOCK_TTL_MS, 60000),
    maxAttempts: int(env.MAX_ATTEMPTS, 3),
    retryBackoffMs: int(env.RETRY_BACKOFF_MS, 5000),
    httpTimeoutMs: int(env.HTTP_TIMEOUT_MS, 10000),
    publishDelayMs: int(env.PUBLISH_DELAY_MS, 0),
  };
}
