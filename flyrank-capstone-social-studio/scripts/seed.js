// Seed step: store the sample post and generate one draft variant per platform.
import { readFileSync } from 'node:fs';
import { createContext } from '../src/context.js';
import { ingestPost } from '../src/services/ingest.js';
import { generateVariants } from '../src/services/generator.js';

const ctx = createContext();
const markdown = readFileSync(new URL('../samples/sample-post.md', import.meta.url), 'utf8');
const post = await ingestPost(ctx, { markdown, source_url: 'https://example.com/blog/idempotent-publishing' });
const { variants, blocked } = generateVariants(ctx, post.id);

console.log(`Stored post ${post.id}: "${post.title}"`);
for (const v of variants) console.log(`  variant ${v.id}  ${v.platform.padEnd(10)} ${v.status}  (${[...v.text].length} chars)`);
for (const b of blocked) console.log(`  BLOCKED ${b.platform}: ${b.violations.map((x) => x.rule).join(', ')}`);
console.log('\nNext: approve one and schedule it, for example');
console.log(`  curl -X POST localhost:${ctx.config.port}/variants/${variants[0]?.id}/approve`);
console.log(`  curl -X POST localhost:${ctx.config.port}/variants/${variants[0]?.id}/schedule -H 'content-type: application/json' -d '{"in_seconds":120}'`);
