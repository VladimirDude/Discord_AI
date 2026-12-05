'use strict';

const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const meme = require('../src/meme');

const outDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(outDir, { recursive: true });

async function renderAndProbe(label, producer, probeRegions) {
  const buffer = await producer();
  const outPath = path.join(outDir, `${label}.png`);
  fs.writeFileSync(outPath, buffer);

  const img = await loadImage(buffer);
  const c = createCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);

  let inkPixels = 0;
  const samples = probeRegions || [{ x: 0, y: 0, w: img.width, h: img.height }];
  for (const region of samples) {
    const data = ctx.getImageData(
      Math.max(0, region.x),
      Math.max(0, region.y),
      Math.max(1, Math.min(region.w, img.width - region.x)),
      Math.max(1, Math.min(region.h, img.height - region.y)),
    );
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      const lum = px[i] + px[i + 1] + px[i + 2];
      if (a > 10 && lum > 30) inkPixels += 1;
    }
  }

  return { label, outPath, width: img.width, height: img.height, inkPixels };
}

async function main() {
  const results = [];

  const memePng = await renderAndProbe(
    'glyph_meme',
    () =>
      meme.generateMeme({
        topText: 'Բարև աշխարհ',
        bottomText: '★ ✦ ♛ ➔ symbols',
      }),
  );
  results.push(memePng);

  const quotePng = await renderAndProbe(
    'glyph_quote',
    () =>
      meme.generateQuoteCard({
        displayName: 'Արամ',
        timestamp: 'just now',
        quote: 'Բարև աշխարհ ★ ✦ ♛ ➔ 💀 🔥',
      }),
  );
  results.push(quotePng);

  const comicPng = await renderAndProbe(
    'glyph_comic',
    () =>
      meme.generateComic({
        left: { displayName: 'ԲԻԿ', text: 'Ես եմ գալ ինչպես 💀' },
        right: { displayName: 'ԴՐԱԿ', text: '✦ ➔ ♛ ... 🔥' },
      }),
  );
  results.push(comicPng);

  const wrappedPng = await renderAndProbe(
    'glyph_wrapped',
    () =>
      meme.generateWrapped({
        guildName: 'Արև',
        totalMessages: 1337,
        topEmojis: ['💀', '🔥'],
        leaderboard: [
          { rank: 1, displayName: 'Արամ', avatarUrl: null, count: 500 },
          { rank: 2, displayName: 'ԲԻԿ', avatarUrl: null, count: 420 },
        ],
      }),
  );
  results.push(wrappedPng);

  const chatPng = await renderAndProbe(
    'glyph_vs',
    () =>
      meme.generateChatScreenshot({
        channelName: 'Արև vs Դրակ',
        messages: [
          { displayName: 'Արամ', content: 'Բարև ★ ✦ ♛ ➔ 💀', color: '#57f287' },
          { displayName: 'ԲԻԿ', content: 'Ոչ 🔥 ...', color: '#eb459e' },
        ],
      }),
  );
  results.push(chatPng);

  let allOk = true;
  for (const r of results) {
    const ok = r.inkPixels > 0;
    allOk = allOk && ok;
    console.log(
      `${ok ? 'OK ' : 'FAIL'} ${r.label}: ${r.width}x${r.height} inkPixels=${r.inkPixels} -> ${path.relative(process.cwd(), r.outPath)}`,
    );
  }

  console.log(`\n${allOk ? 'ALL RENDERED (non-blank)' : 'SOME RENDERED BLANK'}`);
  process.exit(allOk ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
