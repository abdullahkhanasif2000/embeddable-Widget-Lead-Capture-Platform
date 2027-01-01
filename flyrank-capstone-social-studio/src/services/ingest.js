import { HttpError, notFound } from '../errors.js';
import { now } from '../db.js';

const MIN_CONTENT = 50;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}
const stripTags = (s) => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

// Turn an HTML page into simple Markdown: title, headings, list items, paragraphs.
export function htmlToMarkdown(html) {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripTags((og && og[1]) || (h1 && h1[1]) || (titleTag && titleTag[1]) || '');

  let body = (html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)
    || html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)
    || html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)
    || [null, html])[1];
  body = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|nav|header|footer|aside|form|noscript|svg|figure)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<h1[^>]*>[\s\S]*?<\/h1>/gi, '')
    .replace(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/gi, (_, t) => `\n\n## ${stripTags(t)}\n\n`)
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${stripTags(t)}`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|ul|ol|blockquote|pre|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  const content = decodeEntities(body)
    .split('\n').map((line) => line.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { title, content };
}

function titleFromMarkdown(markdown) {
  const heading = markdown.match(/^#\s+(.+)$/m);
  if (heading) return heading[1].trim();
  const firstLine = markdown.split('\n').find((l) => l.trim() !== '') || '';
  return firstLine.replace(/^#+\s*/, '').trim().slice(0, 120);
}

async function fetchPost(url, timeoutMs) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(422, 'invalid_url', `"${url}" is not a valid URL.`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new HttpError(422, 'invalid_url', 'Only http and https URLs can be ingested.');
  }
  let res;
  try {
    res = await fetch(parsed, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'social-media-studio/1.0', accept: 'text/html,text/markdown,text/plain' },
    });
  } catch (err) {
    throw new HttpError(502, 'fetch_failed', `Could not fetch ${url}: ${err.cause?.code || err.message}.`);
  }
  if (!res.ok) throw new HttpError(502, 'fetch_failed', `Could not fetch ${url}: the site answered ${res.status}.`);
  const text = await res.text();
  const type = res.headers.get('content-type') || '';
  if (type.includes('html') || /^\s*<(!doctype|html)/i.test(text)) return htmlToMarkdown(text);
  return { title: titleFromMarkdown(text), content: text.trim() };
}

// Accept a post as a URL or as pasted Markdown and store it.
// The stored row is the single source of truth for generation.
export async function ingestPost(ctx, body = {}) {
  const hasUrl = typeof body.url === 'string' && body.url.trim() !== '';
  const hasMarkdown = typeof body.markdown === 'string' && body.markdown.trim() !== '';
  if (hasUrl === hasMarkdown) {
    throw new HttpError(422, 'invalid_post', 'Send exactly one of "url" or "markdown".');
  }

  let title;
  let content;
  let sourceUrl = null;
  if (hasUrl) {
    sourceUrl = body.url.trim();
    ({ title, content } = await fetchPost(sourceUrl, ctx.config.httpTimeoutMs));
  } else {
    content = body.markdown.trim();
    title = titleFromMarkdown(content);
    // Optional link back to where the post is published.
    if (typeof body.source_url === 'string' && body.source_url.trim() !== '') sourceUrl = body.source_url.trim();
  }
  if (typeof body.title === 'string' && body.title.trim() !== '') title = body.title.trim();

  if (!title) throw new HttpError(422, 'invalid_post', 'Could not find a title. Send one in "title".');
  if (content.length < MIN_CONTENT) {
    throw new HttpError(422, 'invalid_post', `The post has ${content.length} characters of content; at least ${MIN_CONTENT} are needed.`);
  }

  const result = ctx.db
    .prepare('INSERT INTO posts (source_type, source_url, title, content, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(hasUrl ? 'url' : 'markdown', sourceUrl, title, content, now());
  return getPost(ctx, Number(result.lastInsertRowid));
}

export function getPost(ctx, id) {
  const post = ctx.db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!post) throw notFound('Post', id);
  return post;
}

export function listPosts(ctx) {
  return ctx.db.prepare('SELECT id, source_type, source_url, title, length(content) AS content_length, created_at FROM posts ORDER BY id DESC').all();
}
