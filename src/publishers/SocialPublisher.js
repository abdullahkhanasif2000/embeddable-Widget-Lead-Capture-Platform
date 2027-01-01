/**
 * The one seam between the application and every platform.
 *
 * The application only ever calls `publisher.publish(request)`.
 * It never imports a concrete adapter and never checks which platform it is.
 *
 * @typedef {Object} PublishRequest
 * @property {string} idempotencyKey  unique per variant + slot; the same key must never make two posts
 * @property {string} text            the approved, validated variant text
 * @property {string} platform        the content platform the text was written for (x, linkedin, ...)
 * @property {number} variantId
 * @property {number} slotId
 *
 * @typedef {Object} PublishResult
 * @property {string} externalId      the platform's id for the post
 * @property {string|null} url        a link to the live (or mock) post
 */
export class SocialPublisher {
  /** Adapter name used in PUBLISH_ROUTES and in the publish history. */
  name = 'abstract';

  /**
   * True when the platform itself ignores a repeated idempotencyKey.
   * If false, an attempt that may or may not have been delivered is never retried
   * automatically: the slot goes to `needs_review` for a person to decide.
   */
  idempotent = false;

  /**
   * @param {PublishRequest} request
   * @returns {Promise<PublishResult>}
   * @throws {PublishError}
   */
  async publish(request) { // eslint-disable-line no-unused-vars
    throw new Error(`${this.constructor.name} must implement publish()`);
  }
}

export class PublishError extends Error {
  /**
   * @param {string} message
   * @param {{retryable?: boolean, ambiguous?: boolean}} [options]
   *   retryable: trying again later could work.
   *   ambiguous: we cannot tell whether the platform received the post.
   */
  constructor(message, { retryable = true, ambiguous = false } = {}) {
    super(message);
    this.retryable = retryable;
    this.ambiguous = ambiguous;
  }
}
