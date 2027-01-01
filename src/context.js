import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createPublishers } from './publishers/index.js';

// Everything the services need, built once per process (or once per test).
export function createContext(overrides = {}) {
  const config = { ...loadConfig(), ...(overrides.config || {}) };
  const db = overrides.db || openDb(config.dbPath);
  const publishers = createPublishers({ db, config, extraFactories: overrides.extraFactories });
  return { config, db, publishers };
}
