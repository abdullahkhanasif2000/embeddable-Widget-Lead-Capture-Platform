import { getPost } from './ingest.js';
import { validateVariant, countChars } from './validation.js';
import { PROFILES, PLATFORMS } from '../platforms/profiles.js';
import { HttpError } from '../errors.js';
import { now } from '../db.js';

const STOPWORDS = new Set(('about above after again against also among because been before being below between both cannot could does doing down during each from further have having here into itself just more most much must only other over same should some such than that their theirs them then there these they this those through under until very were what when where which while will with would your yours yourself every never always still even make makes made once many like need needs using used want wants take takes give gives know going really thing things first second third post posts blog').split(' '));
const FILLER_TAGS = ['Blog', 'Learning', 'Tech', 'Tips', 'Insights', 'Ideas', 'HowTo', 'Knowledge', 'Community', 'Reading'];

function stripMarkdown(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_~>]/g, '')
    .replace(/!/g, '.')
    .replace(/[ \t]+/g, ' ');
}

const sentencesOf = (text) => (text.match(/[^.?]+[.?]+(?=\s|$)|[^.?]+$/g) || []).map((s) => s.trim()).filter((s) => s.length > 15);

function truncate(text, max) {
  if (countChars(text) <= max) return text;
  const cut = [...text].slice(0, max - 1).join('');
  const atWord = cut.lastIndexOf(' ') > max * 0.6 ? cut.slice(0, cut.lastIndexOf(' ')) : cut;
  return `${atWord.replace(/[\s,;:.—-]+$/, '')}…`;
}

// A title written in capitals would break the "no shouting" tone rule, so soften it.
function calm(title) {
  const letters = title.match(/\p{L}/gu) || [];
  const upper = letters.filter((ch) => ch !== ch.toLowerCase()).length;
  if (letters.length === 0 || upper / letters.length <= 0.3) return title;
  const lower = title.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function keywords(title, body) {
  const scores = new Map();
  const count = (text, weight) => {
    for (const word of text.toLowerCase().match(/\p{L}{4,}/gu) || []) {
      if (!STOPWORDS.has(word)) scores.set(word, (scores.get(word) || 0) + weight);
    }
  };
  count(title, 3);
  count(body, 1);
  const tags = [...scores.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));
  for (const filler of FILLER_TAGS) if (!tags.includes(filler)) tags.push(filler);
  return tags;
}

// Pull the building blocks out of the stored post. Nothing here invents facts.
export function outline(post) {
  const lines = post.content.split('\n');
  const bodyLines = lines.filter((l) => !/^#\s+/.test(l));
  const bullets = bodyLines.filter((l) => /^\s*([-*+]|\d+\.)\s+/.test(l))
    .map((l) => stripMarkdown(l.replace(/^\s*([-*+]|\d+\.)\s+/, '')).trim()).filter((l) => l.length > 3);
  const headings = bodyLines.filter((l) => /^#{2,6}\s+/.test(l)).map((l) => stripMarkdown(l.replace(/^#+\s+/, '')).trim());
  const prose = stripMarkdown(bodyLines.filter((l) => !/^\s*([-*+]|\d+\.|#{1,6})\s+/.test(l)).join('\n'));
  const sentences = sentencesOf(prose.replace(/\n+/g, ' '));
  const points = (bullets.length >= 2 ? bullets : headings.length >= 2 ? headings : sentences.slice(2, 5))
    .slice(0, 3).map((p) => truncate(p.replace(/[.\s]+$/, ''), 140));
  const title = calm(stripMarkdown(post.title).trim());
  return { title, sentences, points, tags: keywords(title, stripMarkdown(bodyLines.join('\n'))), url: post.source_url };
}

const hashtags = (tags, n) => tags.slice(0, n).map((t) => `#${t}`).join(' ');

const TEMPLATES = {
  x(o) {
    const tail = `${o.url ? `\n${o.url}` : ''}\n${hashtags(o.tags, 2)}`;
    const hook = o.sentences[0] ? `${o.title}: ${o.sentences[0]}` : o.title;
    return truncate(hook, PROFILES.x.maxLength - countChars(tail)) + tail;
  },
  linkedin(o) {
    const parts = [o.title, o.sentences.slice(0, 3).join(' ')];
    if (o.points.length > 0) parts.push(`Key takeaways:\n${o.points.map((p) => `• ${p}`).join('\n')}`);
    parts.push(o.url ? `What has your experience been? The full post is here: ${o.url}` : 'What has your experience been? The full post is on our blog.');
    parts.push(hashtags(o.tags, 4));
    return parts.filter(Boolean).join('\n\n');
  },
  instagram(o) {
    const parts = [`✨ ${o.title}`, o.sentences.slice(0, 2).join(' ')];
    if (o.points.length > 0) parts.push(o.points.map((p) => `👉 ${p}`).join('\n'));
    parts.push('Full post: link in bio.');
    parts.push(hashtags(o.tags, 8));
    return parts.filter(Boolean).join('\n\n');
  },
  community(o) {
    const tail = `${o.url ? `\n\n${o.url}` : ''}\n${hashtags(o.tags, 2)}`;
    const head = `📣 New post: ${o.title}`;
    const room = PROFILES.community.maxLength - countChars(head) - countChars(tail) - 2;
    const lead = o.sentences[0] && room > 40 ? `\n\n${truncate(o.sentences[0], room)}` : '';
    return head + lead + tail;
  },
};

// Make one draft variant per platform from the STORED post (looked up by id).
// A variant that breaks its constraint profile is not stored: it is returned in "blocked".
export function generateVariants(ctx, postId, platforms) {
  const post = getPost(ctx, postId); // the only input: the stored source of truth
  const targets = platforms && platforms.length > 0 ? platforms : PLATFORMS.filter((p) => ctx.config.routes[p]);
  for (const platform of targets) {
    if (!PROFILES[platform]) {
      throw new HttpError(422, 'unknown_platform', `Unknown platform "${platform}". Known platforms: ${PLATFORMS.join(', ')}.`);
    }
  }
  const o = outline(post);
  const variants = [];
  const blocked = [];
  for (const platform of targets) {
    const text = TEMPLATES[platform](o);
    const violations = validateVariant(platform, text);
    if (violations.length > 0) {
      blocked.push({ platform, text, violations });
      continue;
    }
    const at = now();
    const result = ctx.db
      .prepare("INSERT INTO variants (post_id, platform, text, status, origin, created_at, updated_at) VALUES (?, ?, ?, 'draft', 'generated', ?, ?)")
      .run(post.id, platform, text, at, at);
    variants.push(ctx.db.prepare('SELECT * FROM variants WHERE id = ?').get(Number(result.lastInsertRowid)));
  }
  return { variants, blocked };
}
