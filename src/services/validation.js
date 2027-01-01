import { PROFILES } from '../platforms/profiles.js';
import { HttpError } from '../errors.js';

export const countChars = (text) => [...text].length;
export const findHashtags = (text) => text.match(/(?<![\p{L}\p{N}_/#])#[\p{L}\p{N}_]+/gu) || [];
export const countEmoji = (text) => (text.match(/\p{Extended_Pictographic}/gu) || []).length;
export const findUrls = (text) => text.match(/https?:\/\/\S+|\bwww\.\S+/gi) || [];

function uppercaseRatio(text) {
  const letters = text.replace(/https?:\/\/\S+/gi, '').match(/\p{L}/gu) || [];
  if (letters.length === 0) return 0;
  const upper = letters.filter((ch) => ch !== ch.toLowerCase() && ch === ch.toUpperCase()).length;
  return upper / letters.length;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Returns a list of violations. An empty list means the text obeys the profile.
// Each violation names the broken rule, the limit and the actual value.
export function validateVariant(platform, text) {
  const profile = PROFILES[platform];
  if (!profile) {
    throw new HttpError(422, 'unknown_platform',
      `Unknown platform "${platform}". Known platforms: ${Object.keys(PROFILES).join(', ')}.`);
  }
  const violations = [];
  const add = (rule, message, limit, actual) => violations.push({ rule, message, limit, actual });

  if (typeof text !== 'string' || text.trim() === '') {
    add('not_empty', 'Text must not be empty.', 'non-empty', 0);
    return violations;
  }

  const length = countChars(text);
  if (profile.maxLength && length > profile.maxLength) {
    add('max_length', `Text is ${length} characters; ${platform} allows at most ${profile.maxLength}.`, profile.maxLength, length);
  }
  if (profile.minLength && length < profile.minLength) {
    add('min_length', `Text is ${length} characters; ${platform} needs at least ${profile.minLength}.`, profile.minLength, length);
  }

  const hashtags = findHashtags(text).length;
  if (hashtags < profile.hashtags.min || hashtags > profile.hashtags.max) {
    add('hashtag_count',
      `Text has ${hashtags} hashtag(s); ${platform} needs between ${profile.hashtags.min} and ${profile.hashtags.max}.`,
      `${profile.hashtags.min}-${profile.hashtags.max}`, hashtags);
  }

  if (profile.maxExclamations !== undefined) {
    const marks = (text.match(/!/g) || []).length;
    if (marks > profile.maxExclamations) {
      add('tone_max_exclamations',
        `Text has ${marks} exclamation mark(s); the ${platform} tone allows at most ${profile.maxExclamations}.`,
        profile.maxExclamations, marks);
    }
  }

  if (profile.maxUppercaseRatio !== undefined) {
    const ratio = uppercaseRatio(text);
    if (ratio > profile.maxUppercaseRatio) {
      add('tone_no_shouting',
        `${Math.round(ratio * 100)}% of the letters are capitals; the ${platform} tone allows at most ${Math.round(profile.maxUppercaseRatio * 100)}%.`,
        profile.maxUppercaseRatio, Number(ratio.toFixed(2)));
    }
  }

  const emoji = countEmoji(text);
  if (profile.maxEmoji !== undefined && emoji > profile.maxEmoji) {
    add('tone_max_emoji', `Text has ${emoji} emoji; the ${platform} tone allows at most ${profile.maxEmoji}.`, profile.maxEmoji, emoji);
  }
  if (profile.minEmoji !== undefined && emoji < profile.minEmoji) {
    add('tone_min_emoji', `Text has ${emoji} emoji; the ${platform} tone needs at least ${profile.minEmoji}.`, profile.minEmoji, emoji);
  }

  if (profile.noUrls) {
    const urls = findUrls(text);
    if (urls.length > 0) {
      add('no_urls', `Text contains ${urls.length} link(s); ${platform} does not allow links.`, 0, urls.length);
    }
  }

  const found = (profile.bannedPhrases || []).filter((phrase) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(phrase)}(?![\\p{L}\\p{N}])`, 'iu').test(text));
  if (found.length > 0) {
    add('tone_banned_phrase', `Text uses phrase(s) the ${platform} tone bans: ${found.map((p) => `"${p}"`).join(', ')}.`, 'none', found);
  }

  return violations;
}

// Throws a 422 that names every broken rule. Used before any variant is stored.
export function assertValid(platform, text) {
  const violations = validateVariant(platform, text);
  if (violations.length > 0) {
    throw new HttpError(422, 'constraint_violation',
      `Variant blocked: it breaks the ${platform} constraint profile (${violations.map((v) => v.rule).join(', ')}).`,
      { platform, violations });
  }
}
