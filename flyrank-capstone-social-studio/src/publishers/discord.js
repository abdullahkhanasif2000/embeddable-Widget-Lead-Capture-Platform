import { SocialPublisher, PublishError } from './SocialPublisher.js';

const DEFINITELY_NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);

// The real target: a Discord webhook that you own.
// Discord webhooks have no idempotency key, so idempotent = false: the scheduler
// never blindly re-sends an attempt whose outcome is unknown.
export class DiscordPublisher extends SocialPublisher {
  name = 'discord';
  idempotent = false;

  constructor({ config }) {
    super();
    this.webhookUrl = config.discordWebhookUrl;
    this.timeoutMs = config.httpTimeoutMs;
    this.guildId = undefined;
  }

  async publish({ text }) {
    if (!/^https?:\/\/.+\/webhooks\/[^/]+\/[^/]+/.test(this.webhookUrl) || this.webhookUrl.includes('replace-with-your')) {
      throw new PublishError('DISCORD_WEBHOOK_URL is not set. Put your webhook URL in .env.', { retryable: false });
    }
    const url = new URL(this.webhookUrl);
    url.searchParams.set('wait', 'true'); // ask Discord to return the created message

    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // allowed_mentions: a post can never ping @everyone, whatever its text says.
        body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const code = err.cause?.code;
      throw new PublishError(`Discord request failed: ${code || err.name}.`, { ambiguous: !DEFINITELY_NOT_SENT.has(code) });
    }

    if (res.status === 429) throw new PublishError('Discord rate limit reached (429).');
    if (res.status >= 500) {
      throw new PublishError(`Discord answered ${res.status}; the message may or may not exist.`, { ambiguous: true });
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new PublishError(`Discord rejected the message (${res.status}): ${detail}`, { retryable: false });
    }

    let message;
    try {
      message = await res.json();
    } catch {
      throw new PublishError('Discord accepted the request but its reply could not be read.', { ambiguous: true });
    }
    const guildId = await this.#guild();
    return {
      externalId: String(message.id),
      url: guildId ? `https://discord.com/channels/${guildId}/${message.channel_id}/${message.id}` : null,
    };
  }

  // The message link needs the server id, which the webhook itself reports.
  async #guild() {
    if (this.guildId !== undefined) return this.guildId;
    try {
      const res = await fetch(this.webhookUrl, { signal: AbortSignal.timeout(this.timeoutMs) });
      this.guildId = res.ok ? (await res.json()).guild_id || null : null;
    } catch {
      return null; // try again next time; the post itself already succeeded
    }
    return this.guildId;
  }
}
