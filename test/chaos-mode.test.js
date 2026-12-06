'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const test = require('node:test');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domain-chaos-tests-'));
const dbPath = path.join(tempDir, 'legacy-brain.db');
const legacyDb = new Database(dbPath);
legacyDb.exec(`
  CREATE TABLE settings (
    guild_id TEXT PRIMARY KEY,
    react_chance REAL NOT NULL DEFAULT 3,
    updated_at INTEGER NOT NULL
  );
  INSERT INTO settings (guild_id, react_chance, updated_at) VALUES ('legacy-guild', 8, 1);
`);
legacyDb.close();
process.env.BRAIN_DB_PATH = dbPath;

const brain = require('../src/brain');
const { createChaosBurst } = require('../src/chaos-mode');

test.after(() => {
  brain.db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.BRAIN_DB_PATH;
});

function makeMessage(guildId = 'guild-a', channelId = 'channel-a', bot = false) {
  return {
    guild: guildId ? { id: guildId } : null,
    channel: { id: channelId },
    author: { bot },
  };
}

test('chaos chance migrates to existing settings as disabled and preserves reaction settings', () => {
  assert.equal(brain.getChaosChance('legacy-guild'), 0);
  assert.equal(brain.getReactChance('legacy-guild'), 8);
  assert.equal(brain.getChaosChance('new-guild'), 0);

  brain.setChaosChance('legacy-guild', 4);
  assert.equal(brain.getChaosChance('legacy-guild'), 4);
  assert.equal(brain.getReactChance('legacy-guild'), 8);
  assert.equal(brain.getStats('legacy-guild').chaosChance, 4);
});

test('chaos bursts require both an enabled setting and an authorized channel', async () => {
  let randomCalls = 0;
  let sends = 0;
  const chaos = createChaosBurst({ random: () => { randomCalls += 1; return 0; } });
  const common = {
    message: makeMessage(),
    generateText: () => 'synthetic line',
    send: async () => { sends += 1; },
  };

  assert.deepEqual(await chaos.trigger({ ...common, chance: 0, channelAllowed: true }), { triggered: false, sent: 0 });
  assert.deepEqual(await chaos.trigger({ ...common, chance: 100, channelAllowed: false }), { triggered: false, sent: 0 });
  assert.equal(randomCalls, 0);
  assert.equal(sends, 0);
});

test('chaos bursts use bounded message counts and one cooldown per guild channel', async () => {
  let time = 50_000;
  const sent = [];
  const waits = [];
  const chaos = createChaosBurst({
    minMessages: 2,
    maxMessages: 4,
    delayMs: 20,
    cooldownMs: 100,
    random: () => 0,
    now: () => time,
    wait: async (duration) => { waits.push(duration); },
  });
  const input = (guildId, channelId) => ({
    message: makeMessage(guildId, channelId),
    chance: 1,
    channelAllowed: true,
    generateText: (id) => `generated for ${id}`,
    send: async (text) => { sent.push({ guildId, channelId, text }); },
  });

  assert.deepEqual(await chaos.trigger(input('guild-a', 'channel-a')), { triggered: true, sent: 2 });
  assert.deepEqual(waits, [20]);
  assert.deepEqual(await chaos.trigger(input('guild-a', 'channel-a')), { triggered: false, sent: 0 });
  assert.deepEqual(await chaos.trigger(input('guild-a', 'channel-b')), { triggered: true, sent: 2 });
  assert.deepEqual(await chaos.trigger(input('guild-b', 'channel-a')), { triggered: true, sent: 2 });

  time += 100;
  assert.deepEqual(await chaos.trigger(input('guild-a', 'channel-a')), { triggered: true, sent: 2 });
  assert.equal(sent.length, 8);
});

test('chance misses do not consume cooldown, and concurrent messages cannot start duplicate bursts', async () => {
  let randomValue = 0.9;
  let releaseSend;
  let sends = 0;
  const chaos = createChaosBurst({
    minMessages: 1,
    maxMessages: 1,
    random: () => randomValue,
    wait: async () => {},
  });
  const input = {
    message: makeMessage(),
    chance: 1,
    channelAllowed: true,
    generateText: () => 'synthetic line',
    send: () => {
      sends += 1;
      return new Promise((resolve) => { releaseSend = resolve; });
    },
  };

  assert.deepEqual(await chaos.trigger(input), { triggered: false, sent: 0 });
  randomValue = 0;
  const firstBurst = chaos.trigger(input);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await chaos.trigger(input), { triggered: false, sent: 0 });
  assert.equal(sends, 1);
  releaseSend();
  assert.deepEqual(await firstBurst, { triggered: true, sent: 1 });
});

test('bot and direct-message events are ignored', async () => {
  const chaos = createChaosBurst({ random: () => 0 });
  let sends = 0;
  const base = {
    chance: 100,
    channelAllowed: true,
    generateText: () => 'synthetic line',
    send: async () => { sends += 1; },
  };

  assert.deepEqual(await chaos.trigger({ ...base, message: makeMessage('guild-a', 'channel-a', true) }), { triggered: false, sent: 0 });
  assert.deepEqual(await chaos.trigger({ ...base, message: makeMessage(null) }), { triggered: false, sent: 0 });
  assert.equal(sends, 0);
});
