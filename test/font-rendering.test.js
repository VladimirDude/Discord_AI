'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const meme = require('../src/meme');
const tierlistUnicodeNames = require('./fixtures/tierlist-unicode-display-names.json');
const { drawText, graphemes, splitFontRuns } = require('../src/font-rendering');
const { calculateImageLayout, drawImageLayout, normalizeCanvasSize, MAX_CANVAS_PIXELS } = require('../src/rendering-utils');

function renderGlyph(value, family = 'Domain Sans') {
  const canvas = createCanvas(128, 104);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.font = `72px "${family}"`;
  drawText(ctx, value, 12, 82);
  return Buffer.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

function assertGlyphIsNotMissing(value, family) {
  const rendered = renderGlyph(value, family);
  const missing = renderGlyph('\u{10ffff}', family);
  assert.notDeepEqual(rendered, missing, `${family} rendered ${value} as a missing-glyph box`);
  assert.ok(rendered.some((channel, index) => index % 4 === 0 && channel < 245), `${value} rendered no dark pixels`);
}

function pngDimensions(buffer) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'expected a PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function rasterize(buffer) {
  const image = await loadImage(buffer);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return { image, ctx };
}

function pixel(ctx, x, y) {
  return Array.from(ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data).slice(0, 3);
}

function countPixels(ctx, x, y, width, height, predicate) {
  const data = ctx.getImageData(x, y, width, height).data;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (predicate(data[i], data[i + 1], data[i + 2], data[i + 3])) count += 1;
  }
  return count;
}

function cropPixels(ctx, x, y, width, height) {
  return Buffer.from(ctx.getImageData(x, y, width, height).data);
}

function solidPng(width, height, color) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  return canvas.toBuffer('image/png');
}

async function withFetch(handler, callback) {
  const original = global.fetch;
  global.fetch = handler;
  try {
    return await callback();
  } finally {
    global.fetch = original;
  }
}

function fakeResponse(buffer, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => String(buffer?.length || 0) },
    arrayBuffer: async () => Uint8Array.from(buffer || []).buffer,
  };
}

test('bundled fonts render Latin, Armenian, Cyrillic, Greek, math, combining and decorative glyphs', () => {
  for (const [value, family] of [
    ['A', 'Domain Impact'],
    ['Ұ', 'Domain Sans'],
    ['ა', 'Domain Sans'],
    ['Ա', 'Domain Sans'],
    ['Б', 'Domain Sans'],
    ['Ω', 'Domain Sans'],
    ['שָׁלוֹם', 'Domain Sans'],
    ['سلام', 'Domain Sans'],
    ['𐙚', 'Domain Sans'],
    ['𝙎', 'Domain Sans'],
    ['∑', 'Domain Sans'],
    ['e\u0301', 'Domain Sans'],
    ['©\uFE0F', 'Domain Sans'],
  ]) {
    assertGlyphIsNotMissing(value, family);
  }

  assert.deepEqual(graphemes('e\u0301👩‍🔬✈️'), ['e\u0301', '👩‍🔬', '✈️']);
  assert.deepEqual(splitFontRuns('Ұა', 'Domain Sans'), [
    { family: 'Domain Sans', text: 'Ұ', unsupported: false },
    { family: 'Domain Georgian', text: 'ა', unsupported: false },
  ]);
  assert.equal(splitFontRuns('ა', 'Domain Georgian')[0].family, 'Domain Georgian');
  assert.equal(splitFontRuns('سلام', 'Domain Sans')[0].family, 'Domain Arabic');
  assert.equal(splitFontRuns('שָׁלוֹם', 'Domain Sans')[0].family, 'Domain Hebrew');
  assert.equal(splitFontRuns('𐙚', 'Domain Sans')[0].family, 'Domain Linear A');
  const unsupported = splitFontRuns('🧪', 'Domain Sans');
  assert.equal(unsupported.length, 1);
  assert.equal(unsupported[0].unsupported, true);
  assert.equal(unsupported[0].text, '?');
  assert.doesNotMatch(unsupported[0].text, /U\+/);
  assert.deepEqual(renderGlyph('🧪'), renderGlyph('?'), 'unsupported grapheme falls back to one safe glyph');

  assert.deepEqual(splitFontRuns('A\u{10ffff}B', 'Domain Sans').map((run) => run.text), ['A', '?', 'B']);
});

test('drawText applies center and right alignment once across font runs and restores canvas state', () => {
  const canvas = createCanvas(600, 160);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.font = '48px "Domain Sans"';
  ctx.textBaseline = 'middle';

  const inkBounds = (y) => {
    const { data } = ctx.getImageData(0, y - 35, canvas.width, 70);
    let minX = canvas.width;
    let maxX = -1;
    for (let py = 0; py < 70; py += 1) {
      for (let px = 0; px < canvas.width; px += 1) {
        const offset = (py * canvas.width + px) * 4;
        if (data[offset] < 80 && data[offset + 1] < 80 && data[offset + 2] < 80) {
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
        }
      }
    }
    return { minX, maxX };
  };

  ctx.textAlign = 'center';
  drawText(ctx, 'CENTER', 300, 30);
  const centered = inkBounds(30);
  assert.ok(Math.abs((centered.minX + centered.maxX) / 2 - 300) <= 3, `centered ink bounds: ${JSON.stringify(centered)}`);
  assert.equal(ctx.textAlign, 'center', 'center alignment is restored');

  ctx.textAlign = 'right';
  drawText(ctx, 'AԱБΩ', 300, 110);
  const rightAligned = inkBounds(110);
  assert.ok(Math.abs(rightAligned.maxX - 300) <= 5, `right-aligned ink bounds: ${JSON.stringify(rightAligned)}`);
  assert.equal(ctx.textAlign, 'right', 'right alignment is restored');
});

test('tierlist layout scales to its grid and keeps Unicode names centered inside cells', async () => {
  const empty = await rasterize(await meme.generateTierlist({ entries: [], guildName: 'x'.repeat(300) }));
  const one = await rasterize(await meme.generateTierlist({
    entries: [{ displayName: 'MMMM', avatarUrl: null }],
    guildName: 'Unicode Guild',
  }));
  const many = await rasterize(await meme.generateTierlist({
    entries: Array.from({ length: 8 }, (_, index) => ({
      displayName: index === 0 ? 'Long username e\u0301 👩‍🚀 𝙎' : `Member ${index}`,
      avatarUrl: null,
    })),
    caption: 'A caption centered beneath the rows',
    guildName: 'A very long Unicode guild name ԱԲԳΔ '.repeat(8),
  }));

  assert.equal(empty.image.width, 348, 'empty list stays compact');
  assert.equal(one.image.width, 348, 'one-member list uses one cell');
  assert.equal(many.image.width, 542, 'eight members use a wider two-column grid');
  assert.equal(many.image.height, 668, 'tierlist fits Discord preview bounds more efficiently');

  const titleData = empty.ctx.getImageData(0, 26, empty.image.width, 44).data;
  let titleMinX = empty.image.width;
  let titleMaxX = -1;
  for (let y = 0; y < 44; y += 1) {
    for (let x = 0; x < empty.image.width; x += 1) {
      const offset = (y * empty.image.width + x) * 4;
      if (titleData[offset] > 220 && titleData[offset + 1] > 220 && titleData[offset + 2] > 220) {
        titleMinX = Math.min(titleMinX, x);
        titleMaxX = Math.max(titleMaxX, x);
      }
    }
  }
  assert.ok(titleMaxX >= titleMinX, 'title rendered');
  assert.ok(Math.abs((titleMinX + titleMaxX) / 2 - empty.image.width / 2) <= 2, 'title is centered on the canvas');

  // User labels use #dbdee1; the placeholder avatar initials are white. Scan
  // only the five label strips and confirm the name stays under its avatar.
  const labelPixels = [];
  for (let row = 0; row < 5; row += 1) {
    const y = 100 + row * 92 + 72;
    const { data } = one.ctx.getImageData(0, y, one.image.width, 16);
    for (let py = 0; py < 16; py += 1) {
      for (let px = 0; px < one.image.width; px += 1) {
        const offset = (py * one.image.width + px) * 4;
        if (data[offset] > 205 && data[offset] < 230 && data[offset + 1] > 205 && data[offset + 1] < 235 && data[offset + 2] > 205 && data[offset + 2] < 235) {
          labelPixels.push(px);
        }
      }
    }
  }
  assert.ok(labelPixels.length > 0, 'username rendered');
  const labelCenter = (Math.min(...labelPixels) + Math.max(...labelPixels)) / 2;
  assert.ok(Math.abs(labelCenter - 226) <= 4, `username is centered under avatar (center ${labelCenter})`);

  const footerTop = one.image.height - 28;
  const footerData = one.ctx.getImageData(0, footerTop, one.image.width, 24).data;
  let footerMinX = one.image.width;
  let footerMaxX = -1;
  for (let y = 0; y < 24; y += 1) {
    for (let x = 0; x < one.image.width; x += 1) {
      const offset = (y * one.image.width + x) * 4;
      if (footerData[offset] < 150 && footerData[offset + 1] < 170 && footerData[offset + 2] > 150) {
        footerMinX = Math.min(footerMinX, x);
        footerMaxX = Math.max(footerMaxX, x);
      }
    }
  }
  assert.ok(footerMaxX >= footerMinX, 'footer rendered');
  assert.ok(footerMinX >= 10 && footerMaxX <= one.image.width - 10, 'footer fits within the canvas');
  assert.ok(Math.abs(footerMaxX - (one.image.width - 10)) <= 4, 'footer is right-aligned');
});

test('tierlist keeps synthetic multilingual names intact and uses the rich emoji renderer', async () => {
  const requested = [];
  const fixture = tierlistUnicodeNames.map((displayName) => ({ displayName, avatarUrl: null }));
  const png = await withFetch(async (url) => {
    requested.push(String(url));
    return fakeResponse(solidPng(48, 48, '#ffc83d'));
  }, () => meme.generateTierlist({
    entries: fixture,
    caption: 'Georgian ა, combining e\u0301 and emoji 🧑‍🚀',
    guildName: 'Synthetic multilingual fixture',
  }));

  assert.ok(pngDimensions(png).width >= 542, 'fixture uses the expanded tierlist grid');
  assert.ok(requested.some((url) => url.endsWith('/1f9d1-200d-1f680.png')), 'ZWJ emoji uses the existing Twemoji image path');
  assert.ok(requested.includes('https://cdn.discordapp.com/emojis/123456789012345678.png'), 'custom emoji path remains available');
  for (const name of tierlistUnicodeNames) {
    assert.equal(graphemes(name).join(''), name, 'source display name survives grapheme segmentation unchanged');
    assert.ok(splitFontRuns(name, 'Domain Sans').every((run) => !/\[U\+|\{U\+/u.test(run.text)), 'font fallback never emits codepoint placeholders');
  }

  const georgian = await rasterize(await meme.generateTierlist({
    entries: [{ displayName: 'ა', avatarUrl: null }],
  }));
  const replacement = await rasterize(await meme.generateTierlist({
    entries: [{ displayName: '?', avatarUrl: null }],
  }));
  assert.notDeepEqual(
    cropPixels(georgian.ctx, 124, 172, 198, 18),
    cropPixels(replacement.ctx, 124, 172, 198, 18),
    'tierlist renders Georgian with its bundled glyph instead of substituting a fallback',
  );
});

test('Linear A and Georgian render as real glyphs in quote and vs display names', async () => {
  const linearA = String.fromCodePoint(0x1065a);
  const quote = (displayName) => meme.generateQuoteCard({ displayName, timestamp: '12:34 PM', quote: 'Quote text' });
  const chat = (displayName) => meme.generateChatScreenshot({
    channelName: 'general',
    messages: [{ displayName, timestamp: '12:34 PM', content: 'Message text' }],
  });
  for (const [displayName, placeholder] of [[linearA, '[U+1065A]'], ['ა', '[U+10D0]']]) {
    const actualQuote = await rasterize(await quote(displayName));
    const placeholderQuote = await rasterize(await quote(placeholder));
    assert.ok(countPixels(actualQuote.ctx, 195, 55, 640, 60, (r, g, b) => r > 180 && g > 180 && b > 180) > 4);
    assert.notDeepEqual(
      cropPixels(actualQuote.ctx, 195, 55, 640, 60),
      cropPixels(placeholderQuote.ctx, 195, 55, 640, 60),
      'quote display name renders as a glyph, not a codepoint placeholder',
    );

    const actualChat = await rasterize(await chat(displayName));
    const placeholderChat = await rasterize(await chat(placeholder));
    assert.ok(countPixels(actualChat.ctx, 84, 74, 420, 30, (r, g, b) => r > 170 && g > 170 && b > 170) > 4);
    assert.notDeepEqual(
      cropPixels(actualChat.ctx, 84, 74, 420, 30),
      cropPixels(placeholderChat.ctx, 84, 74, 420, 30),
      '/vs display name renders as a glyph, not a codepoint placeholder',
    );
  }
});

test('image layout preserves aspect ratio, centers cover crops and clips at frame boundaries', () => {
  const frame = { x: 40, y: 20, width: 120, height: 80 };
  const landscapeCover = calculateImageLayout(400, 100, frame, { mode: 'cover' });
  assert.deepEqual(landscapeCover.clip, { x: 40, y: 20, width: 120, height: 80 });
  assert.equal(landscapeCover.sw, 150);
  assert.equal(landscapeCover.sx, 125);
  assert.equal(landscapeCover.dw, 120);
  assert.equal(landscapeCover.dh, 80);

  const portraitContain = calculateImageLayout(100, 400, frame, { mode: 'contain' });
  assert.equal(portraitContain.dw, 20);
  assert.equal(portraitContain.dh, 80);
  assert.equal(portraitContain.dx, 90);
  assert.equal(portraitContain.dy, 20);
  assert.equal(calculateImageLayout(1, 1, frame, { mode: 'cover' }).dw, 120);
  assert.ok(calculateImageLayout(100_000, 1, frame, { mode: 'cover' }));
  assert.equal(calculateImageLayout(0, 0, frame), null);

  const canvas = createCanvas(220, 120);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const source = createCanvas(400, 20);
  const sourceCtx = source.getContext('2d');
  sourceCtx.fillStyle = '#ff00ff';
  sourceCtx.fillRect(0, 0, source.width, source.height);
  drawImageLayout(ctx, source, frame, { mode: 'cover' });
  assert.deepEqual(pixel(ctx, 30, 60), [0, 0, 0]);
  assert.deepEqual(pixel(ctx, 45, 60), [255, 0, 255]);
  assert.deepEqual(pixel(ctx, 165, 60), [0, 0, 0]);

  const bounded = normalizeCanvasSize(9000, 9000, 900, 600);
  assert.ok(bounded.width <= 4096 && bounded.height <= 4096);
  assert.ok(bounded.width * bounded.height <= MAX_CANVAS_PIXELS);
});

test('demotivational poster clips wide media to the frame and sizes captions below it', async () => {
  const source = solidPng(1600, 80, '#21c5e4');
  const url = 'https://assets.test/extreme-landscape.png';
  const longTitle = `A TITLE WITH MIXED SCRIPTS Հայերեն Кириллица Ω e\u0301\n${'LONGWORD'.repeat(16)}`;
  const poster = await withFetch(async (requestUrl) => {
    assert.equal(String(requestUrl), url);
    return fakeResponse(source);
  }, () => meme.generateDemotivational({
    imageUrl: url,
    title: longTitle,
    subtitle: 'A subtitle placed after the complete headline',
  }));

  const { width, height } = pngDimensions(poster);
  assert.equal(width, 820);
  assert.ok(height > 700, `poster did not expand to fit captions: ${height}`);
  const { ctx } = await rasterize(poster);
  assert.deepEqual(pixel(ctx, 15, 300), [0, 0, 0], 'cover crop escaped beyond its frame');
  assert.ok(pixel(ctx, 27, 300).every((channel) => channel > 220), 'outer image border is missing');
  assert.deepEqual(pixel(ctx, 410, 300), [33, 197, 228]);
  assert.deepEqual(pixel(ctx, 800, 300), [0, 0, 0], 'image extended past the right border');
  assert.deepEqual(pixel(ctx, 410, 590), [0, 0, 0], 'headline overlaps the image frame');
  assert.ok(countPixels(ctx, 80, 600, 660, 165, (r, g, b) => r > 210 && g > 210 && b > 210) > 250);
  assert.ok(countPixels(ctx, 80, 770, 660, Math.max(1, height - 790), (r, g, b) => r > 120 && g > 120 && b > 120) > 30);
});

test('poster media accepts tiny, portrait and square sources and rejects over-limit dimensions gracefully', async () => {
  const images = new Map([
    ['https://assets.test/tiny.png', solidPng(1, 1, '#d020a0')],
    ['https://assets.test/portrait.png', solidPng(40, 160, '#20b0a0')],
    ['https://assets.test/square.png', solidPng(96, 96, '#d08020')],
    ['https://assets.test/oversized.png', solidPng(4600, 4600, '#ff0000')],
  ]);
  await withFetch(async (url) => fakeResponse(images.get(String(url))), async () => {
    for (const [name, color] of [
      ['tiny', [208, 32, 160]],
      ['portrait', [32, 176, 160]],
      ['square', [208, 128, 32]],
    ]) {
      const output = await meme.generateDemotivational({ imageUrl: `https://assets.test/${name}.png`, title: name });
      const { ctx } = await rasterize(output);
      assert.deepEqual(pixel(ctx, 410, 300), color, `${name} source was not drawn inside the poster frame`);
    }

    const oversized = await meme.generateDemotivational({ imageUrl: 'https://assets.test/oversized.png', title: 'Safe fallback' });
    const { ctx } = await rasterize(oversized);
    assert.notDeepEqual(pixel(ctx, 410, 300), [255, 0, 0], 'over-limit media should use the fallback background');
  });
});

test('all image generators handle long text, newlines, unbroken words and extreme canvas requests', async () => {
  const longName = `${'𝙎𝙩𝙖𝙧'.repeat(48)} Հայերեն Кириллица Ω`;
  const longUrl = `https://example.test/${'unbroken-token-'.repeat(96)}`;
  const longLine = `${'longcaption'.repeat(72)} e\u0301 Ω`;
  const outputs = [
    ['meme', await meme.generateMeme({
      topText: 'short title',
      bottomText: `${longUrl}\n${longLine}`,
      width: 768,
      height: 512,
    })],
    ['quote', await meme.generateQuoteCard({
      displayName: longName,
      timestamp: '12:34 PM',
      quote: `First line\nSecond line: ${longLine}`,
      width: 960,
      height: 420,
    })],
    ['chat /vs', await meme.generateChatScreenshot({
      channelName: `${longName} vs ${longName}`,
      messages: Array.from({ length: 4 }, (_, index) => ({
        displayName: longName,
        timestamp: `12:3${index} PM`,
        content: `${index ? longUrl : 'short'}\n${longLine}`,
      })),
    })],
    ['comic', await meme.generateComic({
      left: { displayName: longName, text: `${longUrl}\n${longLine}` },
      right: { displayName: longName, text: longLine },
    })],
    ['wrapped', await meme.generateWrapped({
      guildName: longName,
      totalMessages: Number.MAX_SAFE_INTEGER,
      topEmojis: ['★', 'Ω', 'Հայերեն'],
      leaderboard: Array.from({ length: 9 }, (_, index) => ({
        displayName: longName,
        count: index * 1_000_000,
      })),
    })],
    ['bounded meme canvas', await meme.generateMeme({ width: 9000, height: 9000 })],
  ];

  for (const [name, buffer] of outputs) {
    const dimensions = pngDimensions(buffer);
    assert.ok(buffer.length > 1000, `${name} returned an unexpectedly small image`);
    assert.ok(dimensions.width <= 4096 && dimensions.height <= 4096, `${name} exceeded the canvas side limit`);
    assert.ok(dimensions.width * dimensions.height <= MAX_CANVAS_PIXELS, `${name} exceeded the pixel budget`);
  }

  const vs = await rasterize(outputs[2][1]);
  const timestampInk = countPixels(vs.ctx, vs.image.width - 180, 78, 140, 28, (r, g, b) => r > 110 || g > 110 || b > 110);
  assert.ok(timestampInk > 8, 'long display name obscured the right-aligned timestamp');
});

test('normal and custom emoji keep grapheme sequences intact and use image renderers', async () => {
  const custom = '<:domain_test_emoji:987654321012345678>';
  const sequences = ['👩‍🔬', '🇺🇸', '1️⃣', '👍🏽', '❤️', custom];
  const requested = [];
  const source = solidPng(24, 12, '#ff40c0');
  const output = await withFetch(async (url) => {
    requested.push(String(url));
    return fakeResponse(source);
  }, () => meme.generateQuoteCard({ quote: sequences.join(' ') }));
  pngDimensions(output);
  assert.ok(requested.includes('https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f469-200d-1f52c.png'));
  assert.ok(requested.includes('https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f1fa-1f1f8.png'));
  assert.ok(requested.includes('https://cdn.discordapp.com/emojis/987654321012345678.png'));
  assert.ok(requested.length <= sequences.length, 'repeated emoji generated duplicate requests');
});

test('invalid or unavailable source media falls back without aborting image generation', async () => {
  await withFetch(async () => fakeResponse(Buffer.from('not an image')), async () => {
    const poster = await meme.generateDemotivational({ imageUrl: 'https://assets.test/bad.png', title: 'Fallback', subtitle: 'Still renders' });
    const memeImage = await meme.generateMeme({ imageUrl: 'https://assets.test/bad.png', topText: 'Fallback' });
    assert.ok(pngDimensions(poster).height > 500);
    pngDimensions(memeImage);
  });

  await withFetch(async () => { throw new Error('offline'); }, async () => {
    const poster = await meme.generateDemotivational({ imageUrl: 'https://assets.test/offline.png' });
    assert.ok(pngDimensions(poster).height > 500);
  });
});

test('registered-font rendering works on headless Linux without Fontconfig', { skip: process.platform !== 'linux' }, () => {
  const code = "require('./src/meme').generateQuoteCard({displayName:'\\u0531\\u0576\\u0578\\u0582\\u0576 \\u041a\\u0438\\u0440\\u0438\\u043b\\u043b\\u0438\\u0446\\u0430',quote:'e\\u0301 Ω 𝙎 ★'}).then(b=>{if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')process.exit(1)}).catch(()=>process.exit(1))";
  const env = { ...process.env, FONTCONFIG_FILE: '/dev/null' };
  delete env.DISPLAY;
  delete env.WAYLAND_DISPLAY;
  const result = spawnSync(process.execPath, ['-e', code], { cwd: process.cwd(), env, timeout: 20_000 });
  assert.equal(result.status, 0, result.stderr.toString() || result.error?.message);
});
