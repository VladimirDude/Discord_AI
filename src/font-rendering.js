'use strict';

const fs = require('fs');
const path = require('path');
const { GlobalFonts } = require('@napi-rs/canvas');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONT_COVERAGE = require('../assets/fonts/coverage.json');
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const FONT_FACES = [
  { family: 'Domain Impact', file: 'Anton-Regular.ttf' },
  { family: 'Domain Sans', file: 'NotoSans-Regular.ttf' },
  { family: 'Domain Georgian', file: 'NotoSansGeorgian-Regular.ttf' },
  { family: 'Domain Armenian', file: 'NotoSansArmenian-Regular.ttf' },
  { family: 'Domain Arabic', file: 'NotoSansArabic-Regular.ttf' },
  { family: 'Domain Hebrew', file: 'NotoSansHebrew-Regular.ttf' },
  { family: 'Domain Linear A', file: 'NotoSansLinearA-Regular.ttf' },
  { family: 'Domain Symbols', file: 'NotoSansSymbols-Regular.ttf' },
  { family: 'Domain Symbols 2', file: 'NotoSansSymbols2-Regular.ttf' },
  { family: 'Domain Math', file: 'NotoSansMath-Regular.ttf' },
];

for (const face of FONT_FACES) {
  const fontPath = path.join(FONT_DIR, face.file);
  if (!fs.existsSync(fontPath)) throw new Error(`Required bundled font is missing: ${fontPath}`);
  if (!GlobalFonts.registerFromPath(fontPath, face.family)) {
    throw new Error(`Unable to register bundled font: ${fontPath}`);
  }
}

const FONT_STACK = '"Domain Impact"';
const UI_FONT = '"Domain Sans"';
const FALLBACK_FAMILIES = FONT_FACES.slice(1).map(({ family }) => family);
const VARIATION_SELECTOR_RE = /^[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]$/u;
const FORMAT_CONTROL_RE = /^\p{Cf}$/u;
const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;

function graphemes(text) {
  return Array.from(GRAPHEME_SEGMENTER.segment(String(text ?? '')), (part) => part.segment);
}

function firstGrapheme(text) {
  return graphemes(text)[0] || '';
}

function familyFromFont(font) {
  const requested = String(font).match(/"([^"]+)"\s*$/)?.[1];
  return FONT_FACES.some(({ family }) => family === requested) ? requested : 'Domain Impact';
}

function hasGlyph(family, codePoint) {
  const ranges = FONT_COVERAGE[family] || [];
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const [start, end] = ranges[mid];
    if (codePoint < start) high = mid - 1;
    else if (codePoint > end) low = mid + 1;
    else return true;
  }
  return false;
}

function significantCodePoints(cluster) {
  return Array.from(cluster)
    .map((character) => ({ character, codePoint: character.codePointAt(0) }))
    .filter(({ character }) => !VARIATION_SELECTOR_RE.test(character) && !FORMAT_CONTROL_RE.test(character))
    .map(({ codePoint }) => codePoint);
}

function supportsCluster(family, cluster) {
  return significantCodePoints(cluster).every((codePoint) => hasGlyph(family, codePoint));
}

function splitFontRuns(text, primaryFamily) {
  const runs = [];
  for (const cluster of graphemes(text)) {
    const family = [primaryFamily, ...FALLBACK_FAMILIES].find((candidate) => supportsCluster(candidate, cluster));
    const resolved = family || primaryFamily;
    // Keep unsupported input out of diagnostic text. A single safe glyph marks
    // only this grapheme, so neighboring text remains intact and measurable.
    const rendered = family ? cluster : '?';
    const last = runs[runs.length - 1];
    if (last && last.family === resolved && last.unsupported === !family) last.text += rendered;
    else runs.push({ family: resolved, text: rendered, unsupported: !family });
  }
  return runs;
}

function fontWithFamily(font, family) {
  const base = font.replace(/\s+"(?:Domain Impact|Domain Sans|Domain Georgian|Domain Armenian|Domain Arabic|Domain Hebrew|Domain Linear A|Domain Symbols(?: 2)?|Domain Math)"(?=\s*$)/, '');
  return `${base} "${family}"`;
}

function measureTextMetrics(ctx, text, font = ctx.font) {
  const originalFont = ctx.font;
  const primaryFamily = familyFromFont(font);
  let width = 0;
  let ascent = 0;
  let descent = 0;
  try {
    for (const run of splitFontRuns(text, primaryFamily)) {
      ctx.font = fontWithFamily(font, run.family);
      const metrics = ctx.measureText(run.text);
      width += metrics.width;
      ascent = Math.max(ascent, metrics.actualBoundingBoxAscent || 0);
      descent = Math.max(descent, metrics.actualBoundingBoxDescent || 0);
    }
  } finally {
    ctx.font = originalFont;
  }
  return { width, ascent, descent };
}

function measureText(ctx, text, font = ctx.font) {
  return measureTextMetrics(ctx, text, font).width;
}

function drawText(ctx, text, x, y, { font = ctx.font, fill = true, stroke = false } = {}) {
  const originalFont = ctx.font;
  const originalDirection = ctx.direction;
  const originalTextAlign = ctx.textAlign;
  const primaryFamily = familyFromFont(font);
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

  try {
    // drawText positions each fallback-font run manually. Leaving center/right
    // alignment active makes Canvas apply that alignment again to every run.
    ctx.textAlign = 'left';
    for (let i = 0; i < runs.length; i += 1) {
      const run = runs[i];
      ctx.font = fontWithFamily(font, run.family);
      if ('direction' in ctx) ctx.direction = RTL_RE.test(run.text) ? 'rtl' : 'ltr';
      if (stroke) ctx.strokeText(run.text, cursor, y);
      if (fill) ctx.fillText(run.text, cursor, y);
      cursor += widths[i];
    }
  } finally {
    ctx.font = originalFont;
    ctx.textAlign = originalTextAlign;
    if ('direction' in ctx) ctx.direction = originalDirection;
  }
}

module.exports = {
  FONT_STACK,
  UI_FONT,
  drawText,
  firstGrapheme,
  graphemes,
  measureText,
  measureTextMetrics,
  splitFontRuns,
};
