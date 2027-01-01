// The scheduler worker. Its job store is the `slots` table, so it can be
// killed at any moment and started again without losing or repeating work.
import { createContext } from './context.js';
import { recoverStale, runDue } from './services/scheduler.js';

const ctx = createContext();
const { workerId, pollIntervalMs } = ctx.config;
const log = (event, data = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), worker: workerId, event, ...data }));

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopping = true; });

// Anything this worker id still holds was left behind by a previous run of it.
const startup = recoverStale(ctx, { ownWorkerId: workerId });
log('started', { routes: ctx.config.routes, recovered: startup });

while (!stopping) {
  try {
    const { recovered, results } = await runDue(ctx, { workerId, shouldStop: () => stopping });
    for (const r of recovered) log('recovered', r);
    for (const r of results) log(r.ok ? 'published' : 'publish_failed', r);
  } catch (err) {
    log('error', { message: err.message });
  }
  await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
}
log('stopped');
