'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domain-smoke-'));
process.env.BRAIN_DB_PATH = path.join(tmpDir, 'brain.db');
process.env.DISCORD_TOKEN = process.env.DISCORD_TOKEN || 'x';

const brain = require('../src/brain');
const meme = require('../src/meme');

function assert(cond, label) {
  if (!cond) throw new Error(`FAIL: ${label}`);
  console.log(`PASS: ${label}`);
}

async function main() {
  const guildId = '111';
  brain.addAllowedChannel(guildId, '222');

  const sentences = [
    'yo the bot finally said something coherent today',
    'nobody expected that chaos in the middle of the night',
    'the vc was loud and the memes were absolutely free',
    'bruh i cannot even with this channel right now',
    'someone clip that because it was totally unhinged',
    'this server has become a certified mess and i love it',
    'the trigrams are learning fast and it shows lol',
    'when the punchline lands nobody can deny it fr',
  ];
  const seedMessages = [];
  for (let i = 0; i < 120; i += 1) {
    seedMessages.push({
      authorId: `user${(i % 4) + 1}`,
      content: `${sentences[i % sentences.length]} ${['lol', 'bruh', 'fr', 'no cap', '💀', '😭'][i % 6]}`,
      createdAt: Date.now() - (120 - i) * 30000,
      messageId: `m${i}`,
    });
  }
  brain.learnMessages(guildId, '222', seedMessages);
  assert(brain.getStats(guildId).messages > 0, 'learned seed messages');

  const check = brain.validateFilterPattern('bad[word');
  assert(!check.ok && /invalid regex/i.test(check.error), 'invalid regex rejected');
  const ok = brain.validateFilterPattern('casino');
  assert(ok.ok && ok.pattern === 'casino', 'valid regex accepted');

  brain.addFilter(guildId, 'casino');
  let filters = brain.listFilters(guildId);
  assert(filters.length === 1 && filters[0].pattern === 'casino', 'filter added and listed');
  assert(brain.matchesFilter(guildId, 'welcome to the CASINO night'), 'filter matches case-insensitively');
  assert(!brain.matchesFilter(guildId, 'welcome to the party'), 'filter does not over-match');

  const blockedLearned = brain.learnMessage(guildId, '222', 'user1', 'casino night tonight', Date.now(), 'blocked-1');
  assert(blockedLearned === false, 'learnMessage blocks filtered content');

  let filterHits = 0;
  for (let i = 0; i < 10; i += 1) {
    const text = brain.generateText(guildId);
    if (!text) continue;
    if (brain.matchesFilter(guildId, text)) filterHits += 1;
  }
  assert(filterHits === 0, 'generateText never returns filtered output');

  assert(brain.removeFilter(guildId, filters[0].id), 'filter removed by id');
  assert(!brain.removeFilter(guildId, 9999), 'removing missing filter returns false');

  brain.addFilter(guildId, 'zebra');
  brain.addFilter(guildId, 'dragon');
  filters = brain.listFilters(guildId);
  assert(filters.length === 2, 'two filters listed');
  const cleared = brain.clearFilters(guildId);
  assert(cleared === 2 && brain.listFilters(guildId).length === 0, 'clear removes all filters');

  const members = [
    { id: 'user1', displayName: 'Alice', username: 'alice' },
    { id: 'user2', displayName: 'Bob', username: 'bob' },
    { id: 'user3', displayName: 'Carol', username: 'carol' },
    { id: 'user4', displayName: 'Dave', username: 'dave' },
  ];
  const story = brain.generateStory(guildId, members, null);
  assert(typeof story === 'string' && story.length > 0, 'story generated');
  const paragraphs = story.split('\n\n');
  assert(paragraphs.length === 3, `story has 3 paragraphs (got ${paragraphs.length})`);
  assert(/^(Meanwhile|Suddenly|But then|Later that day|In the end|Eventually|When the chaos settled|Long ago|One fateful night|In the ancient archives)/.test(paragraphs[0]), 'paragraph 1 has opener');
  assert(/^(Meanwhile|Suddenly|But then|Later that day)/.test(paragraphs[1]), 'paragraph 2 has transition');
  assert(/^(In the end|Eventually|When the chaos settled)/.test(paragraphs[2]), 'paragraph 3 has closer');

  const storyFiltered = (() => {
    brain.addFilter(guildId, 'never-gonna');
    const s = brain.generateStory(guildId, members, null);
    const result = s === null || !brain.matchesFilter(guildId, s);
    brain.clearFilters(guildId);
    return result;
  })();
  assert(storyFiltered, 'story generation respects filters');

  const entries = members.slice(0, 8).map((m) => ({
    displayName: m.displayName,
    avatarUrl: null,
  }));
  const png = await meme.generateTierlist({
    entries,
    caption: 'the verdict of the people',
    guildName: 'Smoke Test',
  });
  assert(
    Buffer.isBuffer(png) &&
      png.length > 1000 &&
      png.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
    'tierlist PNG rendered',
  );
  fs.writeFileSync(path.join(tmpDir, 'tierlist.png'), png);

  console.log('\nALL SMOKE TESTS PASSED');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});