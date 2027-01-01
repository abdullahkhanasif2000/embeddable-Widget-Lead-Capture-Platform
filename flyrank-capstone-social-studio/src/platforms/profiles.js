// Constraint profiles: the rules each platform's variant must obey.
// These are data. src/services/validation.js is the code that enforces them.
export const PROFILES = {
  x: {
    label: 'X (short post)',
    tone: 'Punchy and plain. One idea, no shouting, no hype.',
    maxLength: 280,
    hashtags: { min: 1, max: 2 },
    maxExclamations: 1,
    maxUppercaseRatio: 0.3,
    bannedPhrases: ['click here', 'buy now', 'guaranteed', 'you won\'t believe'],
  },
  linkedin: {
    label: 'LinkedIn (long post)',
    tone: 'Professional and informative. No emoji, no slang, no hard sell.',
    minLength: 150,
    maxLength: 3000,
    hashtags: { min: 3, max: 5 },
    maxExclamations: 1,
    maxEmoji: 0,
    maxUppercaseRatio: 0.3,
    bannedPhrases: ['lol', 'omg', 'gonna', 'wanna', 'click here', 'buy now', 'guaranteed'],
  },
  instagram: {
    label: 'Instagram (caption)',
    tone: 'Warm and visual. Uses emoji; links do not work in captions, so none are allowed.',
    maxLength: 2200,
    hashtags: { min: 5, max: 10 },
    minEmoji: 1,
    maxExclamations: 3,
    noUrls: true,
    bannedPhrases: ['buy now', 'guaranteed'],
  },
  community: {
    label: 'Community channel (Discord)',
    tone: 'Friendly announcement. Short, with a link back to the post.',
    maxLength: 500,
    hashtags: { min: 0, max: 3 },
    maxExclamations: 2,
    maxUppercaseRatio: 0.3,
    bannedPhrases: ['@everyone', '@here', 'buy now', 'guaranteed'],
  },
};

export const PLATFORMS = Object.keys(PROFILES);
