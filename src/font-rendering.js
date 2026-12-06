'use strict';

const fs = require('fs');
const path = require('path');
const { GlobalFonts } = require('@napi-rs/canvas');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONT_COVERAGE = require('../assets/fonts/coverage.json');

const FONT_FACES = [
  { family: 'Domain Impact', file: 'Anton-Regular.ttf' },
  { family: 'Domain Sans', file: 'NotoSans-Regular.ttf' },
  { family: 'Domain Armenian', file: 'NotoSansArmenian-Regular.ttf' },
  { family: 'Domain Symbols', file: 'NotoSansSymbols-Regular.ttf' },
  { family: 'Domain Symbols 2', file: 'NotoSansSymbols2-Regular.ttf' },
  { family: 'Domain Math', file: 'NotoSansMath-Regular.ttf' },
];

for (const face of FONT_FACES) {
  const fontPath = path.join(FONT_DIR, face.file);
  if (!fs.existsSync(fontPath)) {
    throw new Error(`Required bundled font is missing: ${fontPath}`);
  }
  if (!GlobalFonts.registerFromPath(fontPath, face.family)) {
    throw new Error(`Unable to register bundled font: ${fontPath}`);
  }
}

const FONT_STACK = '"Domain Impact"';
const UI_FONT = '"Domain Sans"';
const FALLBACK_FAMILIES = FONT_FACES.slice(1).map(({ family }) => family);

function splitFontRuns(text, primaryFamily) {
  const runs = [];
  let previousFamily = primaryFamily;

  for (const character of String(text ?? '')) {
    const codePoint = character.codePointAt(0);
    let family = primaryFamily;
    if (!FONT_COVERAGE[primaryFamily].some(([start, end]) => codePoint >= start && codePoint <= end)) {
      family = FALLBACK_FAMILIES.find((candidate) =>
        FONT_COVERAGE[candidate].some(([start, end]) => codePoint >= start && codePoint <= end),
      ) || primaryFamily;
    }

    // Combining marks belong with their preceding base character.
    if (/\p{Mark}/u.test(character)) family = previousFamily;
    if (runs.length && runs[runs.length - 1].family === family) {
      runs[runs.length - 1].text += character;
    } else {
      runs.push({ family, text: character });
    }
    previousFamily = family;
  }

  return runs;
}

function fontWithFamily(font, family) {
  return `${font.replace(/\s+"(?:Domain Impact|Domain Sans|Domain Armenian|Domain Symbols(?: 2)?|Domain Math)"(?=\s*$)/, '')} "${family}"`;
}

function measureText(ctx, text, font = ctx.font) {
  const originalFont = ctx.font;
  const primaryFamily = /"Domain Sans"\s*$/.test(font) ? 'Domain Sans' : 'Domain Impact';
  const width = splitFontRuns(text, primaryFamily).reduce((total, run) => {
    ctx.font = fontWithFamily(font, run.family);
    return total + ctx.measureText(run.text).width;
  }, 0);
  ctx.font = originalFont;
  return width;
}

function drawText(ctx, text, x, y, { font = ctx.font, fill = true, stroke = false } = {}) {
  const originalFont = ctx.font;
  const primaryFamily = /"Domain Sans"\s*$/.test(font) ? 'Domain Sans' : 'Domain Impact';
  const runs = splitFontRuns(text, primaryFamily);
  const widths = runs.map((run) => {
    ctx.font = fontWithFamily(font, run.family);
    return ctx.measureText(run.text).width;
  });
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const align = ctx.textAlign;
  let cursor = x;
  if (align === 'center') cursor -= totalWidth / 2;
  else if (align === 'right' || align === 'end') cursor -= totalWidth;

  runs.forEach((run, index) => {
    ctx.font = fontWithFamily(font, run.family);
    if (stroke) ctx.strokeText(run.text, cursor, y);
    if (fill) ctx.fillText(run.text, cursor, y);
    cursor += widths[index];
  });
  ctx.font = originalFont;
}

module.exports = { FONT_STACK, UI_FONT, drawText, measureText };
