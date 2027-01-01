// The ONLY file that knows which concrete adapters exist.
// Business logic asks for "the publisher for platform X" and gets a SocialPublisher.
import { DiscordPublisher } from './discord.js';
import { MockXPublisher, MockLinkedInPublisher, MockInstagramPublisher, MockCommunityPublisher } from './mock.js';

const FACTORIES = {
  discord: (deps) => new DiscordPublisher(deps),
  mock_x: (deps) => new MockXPublisher(deps),
  mock_linkedin: (deps) => new MockLinkedInPublisher(deps),
  mock_instagram: (deps) => new MockInstagramPublisher(deps),
  mock_community: (deps) => new MockCommunityPublisher(deps),
};

export function createPublishers({ db, config, extraFactories = {} }) {
  const factories = { ...FACTORIES, ...extraFactories };
  const instances = new Map();

  for (const [platform, adapter] of Object.entries(config.routes)) {
    if (!factories[adapter]) {
      throw new Error(`PUBLISH_ROUTES maps "${platform}" to unknown adapter "${adapter}". Known adapters: ${Object.keys(factories).join(', ')}.`);
    }
  }

  function byName(name) {
    if (!factories[name]) return null;
    if (!instances.has(name)) instances.set(name, factories[name]({ db, config }));
    return instances.get(name);
  }

  return {
    routes: config.routes,
    adapters: Object.keys(factories),
    byName,
    /** @returns {import('./SocialPublisher.js').SocialPublisher | null} */
    forPlatform(platform) {
      const name = config.routes[platform];
      return name ? byName(name) : null;
    },
  };
}
