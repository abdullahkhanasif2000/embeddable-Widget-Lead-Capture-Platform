import { createContext } from './context.js';
import { createApp } from './app.js';

const ctx = createContext();
createApp(ctx).listen(ctx.config.port, () => {
  console.log(`[api] listening on http://localhost:${ctx.config.port}  routes=${JSON.stringify(ctx.config.routes)}`);
});
