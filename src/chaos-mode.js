'use strict';

const DEFAULT_MIN_MESSAGES = 7;
const DEFAULT_MAX_MESSAGES = 14;
const DEFAULT_DELAY_MS = 670;
const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000;

function createChaosBurst({
  minMessages = DEFAULT_MIN_MESSAGES,
  maxMessages = DEFAULT_MAX_MESSAGES,
  delayMs = DEFAULT_DELAY_MS,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  random = Math.random,
  now = Date.now,
  wait = (duration) => new Promise((resolve) => setTimeout(resolve, duration)),
} = {}) {
  const cooldowns = new Map();

  async function trigger({ message, chance = 0, channelAllowed = false, generateText, send }) {
    const guildId = message?.guild?.id;
    const channelId = message?.channel?.id;
    if (!guildId || !channelId || message?.author?.bot) return { triggered: false, sent: 0 };
    if (!channelAllowed || !Number.isFinite(chance) || chance <= 0) return { triggered: false, sent: 0 };
    if (typeof generateText !== 'function' || typeof send !== 'function') {
      throw new TypeError('Chaos mode requires text generation and send functions');
    }

    const key = `${guildId}:${channelId}`;
    const timestamp = now();
    const lastStartedAt = cooldowns.get(key);
    if (lastStartedAt !== undefined && timestamp - lastStartedAt < cooldownMs) {
      return { triggered: false, sent: 0 };
    }
    if (random() * 100 >= chance) return { triggered: false, sent: 0 };

    // Reserve the channel before awaiting generation or delivery, preventing concurrent bursts.
    cooldowns.set(key, timestamp);
    const count = Math.floor(random() * (maxMessages - minMessages + 1)) + minMessages;
    let sent = 0;

    for (let index = 0; index < count; index += 1) {
      try {
        const text = await generateText(guildId);
        if (!text) break;
        await send(text);
        sent += 1;
     } catch (error) {
  console.error("Chaos burst failed:", error?.message ?? String(error));
  break;
  }
      if (index < count - 1) await wait(delayMs);
    }

    return { triggered: true, sent };
  }

  return { trigger, cooldowns };
}

module.exports = { createChaosBurst };
