'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createCanvas } = require('@napi-rs/canvas');
const meme = require('../src/meme');
const { FONT_STACK, UI_FONT, drawText } = require('../src/font-rendering');

function renderGlyph(character, family) {
  const canvas = createCanvas(112, 96);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.font = `72px "${family}"`;
  drawText(ctx, character, 12, 78);
  return Buffer.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

function assertGlyphIsNotMissing(character, family) {
  const rendered = renderGlyph(character, family);
  const missingGlyph = renderGlyph('\u{10ffff}', family);
  assert.notDeepEqual(rendered, missingGlyph, `${family} rendered ${character} as the missing-glyph box`);
  assert.ok(rendered.some((value, index) => index % 4 === 0 && value < 245), `${character} rendered no dark pixels`);
}

function assertPng(buffer, command) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${command} did not return a PNG`);
  assert.ok(buffer.length > 1000, `${command} returned an unexpectedly small PNG`);
}

test('bundled font rendering draws Latin, Armenian, Cyrillic and Unicode symbols instead of tofu', () => {
  for (const [character, family] of [
    ['A', 'Domain Impact'],
    ['Ա', 'Domain Sans'],
    ['Б', 'Domain Sans'],
    ['★', 'Domain Sans'],
    ['→', 'Domain Sans'],
    ['∑', 'Domain Sans'],
  ]) {
    assertGlyphIsNotMissing(character, family);
  }
});

test('every image generator renders multilingual content to a PNG', async () => {
  const outputs = [
    ['meme', await meme.generateMeme({
      topText: 'WHEN ԲՈՒՆ Armenian Кириллица ★',
      bottomText: 'LATIN symbols →',
      width: 768,
      height: 512,
    })],
    ['quote', await meme.generateQuoteCard({
      displayName: 'Անուն Кириллица',
      quote: 'Latin Հայերեն Кириллица ★ ∑ →',
    })],
    ['demotivational', await meme.generateDemotivational({
      title: 'Հայերեն Кириллица ★',
      subtitle: 'Latin text →',
    })],
    ['chat screenshot', await meme.generateChatScreenshot({
      channelName: 'Հայերեն',
      messages: [{ displayName: 'Кириллица', content: 'Latin Հայերեն ★ ∑' }],
    })],
    ['comic', await meme.generateComic({
      left: { title: 'Հայերեն', text: 'Latin Кириллица ★' },
      right: { title: 'Кириллица', text: 'Հայերեն →' },
    })],
    ['wrapped', await meme.generateWrapped({
      guildName: 'Հայերեն Кириллица',
      totalMessages: 125,
      leaderboard: [{ displayName: 'Հայերեն Кириллица', count: 20 }],
    })],
  ];

  for (const [command, buffer] of outputs) assertPng(buffer, command);
});

test('custom Discord emoji still uses the existing image renderer', async () => {
  const originalFetch = global.fetch;
  let requestedUrl = '';
  const emoji = createCanvas(16, 16);
  const emojiCtx = emoji.getContext('2d');
  emojiCtx.fillStyle = '#ff00ff';
  emojiCtx.fillRect(0, 0, 16, 16);
  const emojiPng = emoji.toBuffer('image/png');

  global.fetch = async (url) => {
    requestedUrl = String(url);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from(emojiPng).buffer,
    };
  };

  try {
    const output = await meme.generateQuoteCard({ quote: 'custom <:party:123456789>' });
    assertPng(output, 'custom emoji quote');
    assert.equal(requestedUrl, 'https://cdn.discordapp.com/emojis/123456789.png');
  } finally {
    global.fetch = originalFetch;
  }
});
