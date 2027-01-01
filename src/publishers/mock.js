import { SocialPublisher } from './SocialPublisher.js';
import { now } from '../db.js';

// A mock adapter does not call a real platform. It records what it WOULD post
// in the mock_posts table and returns a link to a preview page.
// The UNIQUE idempotency_key column makes it natively idempotent.
export class MockPublisher extends SocialPublisher {
  idempotent = true;

  constructor(name, { db, config }) {
    super();
    this.name = name;
    this.db = db;
    this.baseUrl = config.publicBaseUrl;
  }

  async publish({ idempotencyKey, text }) {
    this.db.prepare('INSERT OR IGNORE INTO mock_posts (adapter, idempotency_key, text, created_at) VALUES (?, ?, ?, ?)')
      .run(this.name, idempotencyKey, text, now());
    const row = this.db.prepare('SELECT id FROM mock_posts WHERE idempotency_key = ?').get(idempotencyKey);
    return { externalId: `${this.name}-${row.id}`, url: `${this.baseUrl}/mock/posts/${row.id}` };
  }
}

export class MockXPublisher extends MockPublisher {
  constructor(deps) { super('mock_x', deps); }
}
export class MockLinkedInPublisher extends MockPublisher {
  constructor(deps) { super('mock_linkedin', deps); }
}
export class MockInstagramPublisher extends MockPublisher {
  constructor(deps) { super('mock_instagram', deps); }
}
export class MockCommunityPublisher extends MockPublisher {
  constructor(deps) { super('mock_community', deps); }
}
