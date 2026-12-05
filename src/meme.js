'use strict';

const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts, setTextRenderer } = require('@napi-rs/canvas');

if (typeof setTextRenderer === 'function') {
  try {
    setTextRenderer('system');
  } catch {
    /* renderer unavailable in this build; fall back to system font resolution */
  }
}

const EMOJI_FALLBACK_FAMILY = 'EmojiFallback';
const ARMENIAN_FALLBACK_FAMILY = 'ArmenianFallback';
const SYMBOL_FALLBACK_FAMILY = 'SymbolFallback';

const FALLBACK_FONT_PATHS = {
  [EMOJI_FALLBACK_FAMILY]: [
    '/System/Library/Fonts/Apple Color Emoji.ttc',
    '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
  ],
  [ARMENIAN_FALLBACK_FAMILY]: [
    path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansArmenian-Regular.ttf'),
    '/System/Library/Fonts/NotoSansArmenian.ttc',
    '/System/Library/Fonts/Supplemental/Mshtakan.ttc',
  ],
  [SYMBOL_FALLBACK_FAMILY]: [
    path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansSymbols2-Regular.ttf'),
    '/System/Library/Fonts/Apple Symbols.ttf',
    '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
    '/System/Library/Fonts/Supplemental/CJKSymbolsFallback.ttc',
  ],
};

for (const [family, fontPaths] of Object.entries(FALLBACK_FONT_PATHS)) {
  for (const fontPath of fontPaths) {
    try {
      if (fs.existsSync(fontPath)) {
        GlobalFonts.registerFromPath(fontPath, family);
      }
    } catch (error) {
      console.error(`Failed to register font ${fontPath} as ${family}:`, error.message);
    }
  }
}

const FALLBACK_FONT_URLS = [
  {
    family: ARMENIAN_FALLBACK_FAMILY,
    filename: 'NotoSansArmenian-Regular.ttf',
    url: 'https://github.com/googlefonts/noto-fonts/raw/main/hinted/ttf/NotoSansArmenian/NotoSansArmenian-Regular.ttf',
  },
  {
    family: SYMBOL_FALLBACK_FAMILY,
    filename: 'NotoSansSymbols2-Regular.ttf',
    url: 'https://github.com/googlefonts/noto-fonts/raw/main/hinted/ttf/NotoSansSymbols2/NotoSansSymbols2-Regular.ttf',
  },
];

function registerFallbackFonts() {
  const fontsDir = path.join(__dirname, '..', 'assets', 'fonts');
  try {
    const timer = setTimeout(async () => {
      for (const entry of FALLBACK_FONT_URLS) {
        try {
          const res = await fetch(entry.url, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) continue;
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length === 0) continue;
          fs.mkdirSync(fontsDir, { recursive: true });
          const localPath = path.join(fontsDir, entry.filename);
          fs.writeFileSync(localPath, buf);
          GlobalFonts.registerFromPath(localPath, entry.family);
        } catch {
          /* best-effort; the system fonts above already cover these glyphs */
        }
      }
    }, 0);
    if (timer && typeof timer.unref === 'function') timer.unref();
  } catch {
    /* best-effort */
  }
}

registerFallbackFonts();

const FONT_STACK = `Impact, "Arial Black", "Helvetica Neue", "Arial Unicode", "${ARMENIAN_FALLBACK_FAMILY}", "${SYMBOL_FALLBACK_FAMILY}", "${EMOJI_FALLBACK_FAMILY}", sans-serif`;
const UI_FONT = `"Helvetica Neue", Arial, "Segoe UI", "Arial Unicode", "${ARMENIAN_FALLBACK_FAMILY}", "${SYMBOL_FALLBACK_FAMILY}", "${EMOJI_FALLBACK_FAMILY}", sans-serif`;

const EMOJI_MODIFIER_PATTERN = '(?:\\uFE0F|\\p{Emoji_Modifier})*';
const EMOJI_BASE_PATTERN = `\\p{Extended_Pictographic}${EMOJI_MODIFIER_PATTERN}`;
const EMOJI_ZWJ_PATTERN = `${EMOJI_BASE_PATTERN}(?:\\u200D${EMOJI_BASE_PATTERN})*`;
const EMOJI_SEQ_PATTERN = `(?:${EMOJI_ZWJ_PATTERN}|[\\u{1F1E6}-\\u{1F1FF}]{2})`;
const KEYCAP_PATTERN = '[0-9#*]\\uFE0F?\\u20E3';
const RICH_TOKEN_RE = new RegExp(
  `<a?:[a-zA-Z0-9_]+:\\d+>|${KEYCAP_PATTERN}|${EMOJI_SEQ_PATTERN}`,
  'gu',
);
const KEYCAP_RE = /^[0-9#*]\uFE0F?\u20E3$/;

const emojiImageCache = new Map();

async function fetchImage(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'DiscordMemeBot/1.0 (+https://discord.com)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Failed to fetch image (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return loadImage(buf);
}

function drawCoverAt(ctx, img, x, y, width, height) {
  const scale = Math.max(width / img.width, height / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

function drawCover(ctx, img, width, height) {
  drawCoverAt(ctx, img, 0, 0, width, height);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawFallback(ctx, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#3a3a3a');
  gradient.addColorStop(1, '#101010');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function drawFallbackAt(ctx, x, y, width, height) {
  const gradient = ctx.createLinearGradient(x, y, x + width, y + height);
  gradient.addColorStop(0, '#3a3a3a');
  gradient.addColorStop(1, '#101010');
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, width, height);
}

function drawAvatar(ctx, img, x, y, size, name, ringColor = '#5865f2') {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (img) {
    drawCoverAt(ctx, img, x, y, size, size);
  } else {
    const gradient = ctx.createLinearGradient(x, y, x + size, y + size);
    gradient.addColorStop(0, '#5865f2');
    gradient.addColorStop(1, '#4752c4');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(size * 0.42)}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initial = (String(name || '?').trim()[0] || '?').toUpperCase();
    ctx.fillText(initial, x + size / 2, y + size / 2 + 2);
  }
  ctx.restore();

  if (ringColor) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }
}

function isEmojiToken(token) {
  if (!token) return false;
  if (token.startsWith('<')) return true;
  if (KEYCAP_RE.test(token)) return true;
  if (/\p{Extended_Pictographic}/u.test(token)) return true;
  if (/[\u{1F1E6}-\u{1F1FF}]/u.test(token)) return true;
  return false;
}

function toTwemojiCodePoint(token) {
  return [...token]
    .map((ch) => ch.codePointAt(0))
    .filter((cp) => cp !== 0xfe0f)
    .map((cp) => cp.toString(16))
    .join('-');
}

function emojiUrlFor(token) {
  const custom = token.match(/^<a?:([a-zA-Z0-9_]+):(\d+)>$/);
  if (custom) return `https://cdn.discordapp.com/emojis/${custom[2]}.png`;
  const code = toTwemojiCodePoint(token);
  if (!code) return null;
  return `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/${code}.png`;
}

async function loadEmojiImage(token) {
  const url = emojiUrlFor(token);
  if (!url) return null;
  if (!emojiImageCache.has(url)) {
    const promise = (async () => {
      try {
        return await fetchImage(url);
      } catch {
        return null;
      }
    })();
    emojiImageCache.set(url, promise);
  }
  return emojiImageCache.get(url);
}

async function loadEmojiImages(text) {
  const tokens = new Set();
  const source = String(text == null ? '' : text);
  RICH_TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = RICH_TOKEN_RE.exec(source)) !== null) {
    if (isEmojiToken(match[0])) tokens.add(match[0]);
  }

  const images = new Map();
  await Promise.all(
    [...tokens].map(async (token) => {
      const img = await loadEmojiImage(token);
      if (img) images.set(token, img);
    }),
  );
  return images;
}

function splitAtoms(text, uppercaseText) {
  const source = String(text == null ? '' : text);
  const atoms = [];
  let index = 0;
  let pendingSpace = false;

  while (index < source.length) {
    const whitespace = /^\s+/.exec(source.slice(index));
    if (whitespace) {
      pendingSpace = true;
      index += whitespace[0].length;
      continue;
    }

    RICH_TOKEN_RE.lastIndex = index;
    const emojiMatch = RICH_TOKEN_RE.exec(source);
    if (emojiMatch && emojiMatch.index === index) {
      const token = emojiMatch[0];
      atoms.push({ type: 'emoji', value: token, spaceBefore: pendingSpace });
      pendingSpace = false;
      index += token.length;
      continue;
    }

    let end = index;
    while (end < source.length) {
      if (/\s/.test(source[end])) break;
      RICH_TOKEN_RE.lastIndex = end;
      const nextEmoji = RICH_TOKEN_RE.exec(source);
      if (nextEmoji && nextEmoji.index === end) break;
      end += 1;
    }
    if (end === index) end += 1;

    let value = source.slice(index, end);
    if (uppercaseText) value = value.toUpperCase();
    atoms.push({ type: 'text', value, spaceBefore: pendingSpace });
    pendingSpace = false;
    index = end;
  }

  return atoms;
}

function measureAtoms(ctx, atoms, fontSize) {
  const emojiSize = Math.max(12, Math.round(fontSize * 1.05));
  for (const atom of atoms) {
    if (atom.type === 'emoji') {
      atom.width = emojiSize + Math.round(fontSize * 0.08);
      atom.height = emojiSize;
    } else {
      atom.width = ctx.measureText(atom.value).width;
      atom.height = fontSize;
    }
  }
  return atoms;
}

function layoutAtoms(ctx, atoms, maxWidth) {
  const spaceWidth = ctx.measureText(' ').width;
  const lines = [];
  let current = { atoms: [], width: 0 };

  for (const atom of atoms) {
    const gap = current.atoms.length > 0 && atom.spaceBefore ? spaceWidth : 0;
    if (current.atoms.length > 0 && current.width + gap + atom.width > maxWidth) {
      lines.push(current);
      current = { atoms: [], width: 0 };
    }
    const actualGap = current.atoms.length > 0 && atom.spaceBefore ? spaceWidth : 0;
    current.atoms.push({ atom, gap: actualGap });
    current.width += actualGap + atom.width;
  }

  if (current.atoms.length > 0 || lines.length === 0) lines.push(current);
  return lines;
}

function drawRichLines(ctx, lines, options) {
  const {
    x,
    y,
    lineHeight,
    maxWidth,
    align = 'left',
    color = '#ffffff',
    stroke = true,
    strokeScale = 0.14,
    fontSize,
    font,
    emojiImages,
  } = options;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.font = font;
  const strokeWidth = Math.max(3, Math.round(fontSize * strokeScale));

  lines.forEach((line, lineIndex) => {
    let cursor;
    if (align === 'center') cursor = x + (maxWidth - line.width) / 2;
    else if (align === 'right') cursor = x + maxWidth - line.width;
    else cursor = x;

    const centerY = y + lineIndex * lineHeight + lineHeight / 2;

    for (const { atom, gap } of line.atoms) {
      cursor += gap;
      if (atom.type === 'emoji') {
        const img = emojiImages ? emojiImages.get(atom.value) : null;
        if (img) {
          const size = atom.height;
          ctx.drawImage(img, cursor, centerY - size / 2, size, size);
        } else {
          if (stroke) {
            ctx.lineWidth = strokeWidth;
            ctx.strokeStyle = '#000000';
            ctx.strokeText(atom.value, cursor, centerY);
          }
          ctx.fillStyle = color;
          ctx.fillText(atom.value, cursor, centerY);
        }
        cursor += atom.width;
      } else {
        if (stroke) {
          ctx.lineWidth = strokeWidth;
          ctx.strokeStyle = '#000000';
          ctx.strokeText(atom.value, cursor, centerY);
        }
        ctx.fillStyle = color;
        ctx.fillText(atom.value, cursor, centerY);
        cursor += atom.width;
      }
    }
  });

  ctx.restore();
}

async function drawRichTextBlock(ctx, text, options) {
  const {
    x,
    y,
    maxWidth,
    maxHeight,
    initialSize = 96,
    minSize = 16,
    step = 2,
    fontFamily = FONT_STACK,
    weight = 'bold',
    italic = false,
    lineHeightFactor = 1.16,
    color = '#ffffff',
    align = 'center',
    verticalAlign = 'center',
    uppercaseText = false,
    stroke = true,
    strokeScale = 0.14,
    maxLines = null,
  } = options;

  const source = String(text == null ? '' : text);
  if (!source.trim()) return { lines: 0, size: 0, height: 0 };

  const emojiImages = await loadEmojiImages(source);
  const fontFor = (size) => `${italic ? 'italic ' : ''}${weight} ${size}px ${fontFamily}`;

  let chosen = null;
  for (let size = initialSize; size >= minSize; size -= step) {
    const font = fontFor(size);
    ctx.font = font;
    const atoms = measureAtoms(ctx, splitAtoms(source, uppercaseText), size);
    const lines = layoutAtoms(ctx, atoms, maxWidth);
    const lineHeight = Math.round(size * lineHeightFactor);
    if (lines.length * lineHeight <= maxHeight && (!maxLines || lines.length <= maxLines)) {
      chosen = { size, font, lines, lineHeight };
      break;
    }
  }

  if (!chosen) {
    const size = minSize;
    const font = fontFor(size);
    ctx.font = font;
    const atoms = measureAtoms(ctx, splitAtoms(source, uppercaseText), size);
    const lines = layoutAtoms(ctx, atoms, maxWidth);
    const lineHeight = Math.round(size * lineHeightFactor);
    chosen = { size, font, lines, lineHeight };
  }

  let { size, font, lines, lineHeight } = chosen;

  const limit = maxLines || Math.max(1, Math.floor(maxHeight / lineHeight));
  if (lines.length > limit) {
    lines = lines.slice(0, limit);
    const lastLine = lines[lines.length - 1];
    ctx.font = font;
    const ellipsisWidth = ctx.measureText('\u2026').width;
    while (lastLine.atoms.length > 0 && lastLine.width + ellipsisWidth > maxWidth) {
      const removed = lastLine.atoms.pop();
      lastLine.width -= removed.gap + removed.atom.width;
    }
    lastLine.atoms.push({
      atom: {
        type: 'text',
        value: '\u2026',
        width: ellipsisWidth,
        height: size,
        spaceBefore: false,
      },
      gap: 0,
    });
    lastLine.width += ellipsisWidth;
  }

  const blockHeight = lines.length * lineHeight;
  let startY = y;
  if (verticalAlign === 'bottom') startY = y + maxHeight - blockHeight;
  else if (verticalAlign === 'center') startY = y + Math.max(0, (maxHeight - blockHeight) / 2);

  drawRichLines(ctx, lines, {
    x,
    y: startY,
    lineHeight,
    maxWidth,
    align,
    color,
    stroke,
    strokeScale,
    fontSize: size,
    font,
    emojiImages,
  });

  return { lines: lines.length, size, height: blockHeight };
}

async function drawImpact(ctx, text, width, height, position) {
  if (!text) return;
  const maxWidth = width * 0.92;
  const maxHeight = height * 0.44;
  const regionTop = position === 'top' ? height * 0.04 : height * 0.52;

  await drawRichTextBlock(ctx, text, {
    x: (width - maxWidth) / 2,
    y: regionTop,
    maxWidth,
    maxHeight,
    initialSize: 96,
    minSize: 26,
    step: 4,
    fontFamily: FONT_STACK,
    weight: 'bold',
    lineHeightFactor: 1.08,
    color: '#ffffff',
    align: 'center',
    verticalAlign: position === 'top' ? 'top' : 'bottom',
    uppercaseText: true,
    stroke: true,
    strokeScale: 0.14,
  });
}

async function generateMeme({
  imageUrl,
  topText,
  bottomText,
  width = 768,
  height = 768,
} = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, width, height);

  if (imageUrl) {
    try {
      const img = await fetchImage(imageUrl);
      drawCover(ctx, img, width, height);
    } catch {
      drawFallback(ctx, width, height);
    }
  } else {
    drawFallback(ctx, width, height);
  }

  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, 'rgba(0,0,0,0.35)');
  shade.addColorStop(0.25, 'rgba(0,0,0,0)');
  shade.addColorStop(0.75, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  await drawImpact(ctx, topText, width, height, 'top');
  await drawImpact(ctx, bottomText, width, height, 'bottom');

  return canvas.toBuffer('image/png');
}

async function generateQuoteCard({
  avatarUrl,
  displayName = 'Unknown',
  timestamp = '',
  quote = '',
  width = 960,
  height = 420,
} = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#313338');
  background.addColorStop(1, '#1e1f22');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  roundRectPath(ctx, 24, 24, width - 48, height - 48, 28);
  ctx.fillStyle = 'rgba(43,45,49,0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, 24, 24, 8, height - 48, 4);
  ctx.fillStyle = '#5865f2';
  ctx.fill();
  ctx.restore();

  const avatarX = 72;
  const avatarY = 60;
  const avatarSize = 96;

  let avatarImg = null;
  if (avatarUrl) {
    try {
      avatarImg = await fetchImage(avatarUrl);
    } catch {
      avatarImg = null;
    }
  }
  drawAvatar(ctx, avatarImg, avatarX, avatarY, avatarSize, displayName);

  const textX = avatarX + avatarSize + 32;
  const textWidth = width - textX - 72;

  await drawRichTextBlock(ctx, displayName || 'Unknown', {
    x: textX,
    y: avatarY + 8,
    maxWidth: textWidth,
    maxHeight: 52,
    initialSize: 36,
    minSize: 16,
    step: 2,
    fontFamily: UI_FONT,
    weight: 'bold',
    lineHeightFactor: 1.12,
    color: '#ffffff',
    align: 'left',
    verticalAlign: 'top',
    stroke: true,
    strokeScale: 0.12,
  });

  await drawRichTextBlock(ctx, timestamp || '', {
    x: textX,
    y: avatarY + 46,
    maxWidth: textWidth,
    maxHeight: 40,
    initialSize: 21,
    minSize: 12,
    step: 1,
    fontFamily: UI_FONT,
    weight: '500',
    lineHeightFactor: 1.15,
    color: '#949ba4',
    align: 'left',
    verticalAlign: 'top',
    stroke: true,
    strokeScale: 0.12,
  });

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 190);
  ctx.lineTo(width - 72, 190);
  ctx.stroke();
  ctx.restore();

  const quoteText = `\u201C${String(quote || '').trim()}\u201D`;
  const quoteTop = 214;
  const quoteMaxHeight = height - quoteTop - 60;
  const quoteMaxWidth = width - 144;

  await drawRichTextBlock(ctx, quoteText, {
    x: 72,
    y: quoteTop,
    maxWidth: quoteMaxWidth,
    maxHeight: quoteMaxHeight,
    initialSize: 30,
    minSize: 18,
    step: 2,
    fontFamily: UI_FONT,
    weight: '500',
    italic: true,
    lineHeightFactor: 1.35,
    color: '#dbdee1',
    align: 'left',
    verticalAlign: 'top',
    stroke: true,
    strokeScale: 0.14,
  });

  return canvas.toBuffer('image/png');
}

async function drawPosterLine(ctx, text, width, top, maxHeight, options) {
  const value = String(text || '').trim();
  if (!value) return;

  const { size, minSize, weight, family, color, italic = false } = options;
  const maxWidth = width * 0.86;

  await drawRichTextBlock(ctx, value, {
    x: (width - maxWidth) / 2,
    y: top,
    maxWidth,
    maxHeight,
    initialSize: size,
    minSize,
    step: 2,
    fontFamily: family,
    weight,
    italic,
    lineHeightFactor: 1.16,
    color,
    align: 'center',
    verticalAlign: 'center',
    stroke: true,
    strokeScale: 0.14,
  });
}

async function generateDemotivational({
  imageUrl,
  title = '',
  subtitle = '',
  width = 820,
  height = 1020,
} = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  const margin = 30;
  const frameW = width - margin * 2;
  const frameH = Math.round(frameW * 0.72);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(margin - 4, margin - 4, frameW + 8, frameH + 8);
  ctx.fillStyle = '#000000';
  ctx.fillRect(margin, margin, frameW, frameH);

  if (imageUrl) {
    try {
      const img = await fetchImage(imageUrl);
      drawCoverAt(ctx, img, margin, margin, frameW, frameH);
    } catch {
      drawFallbackAt(ctx, margin, margin, frameW, frameH);
    }
  } else {
    drawFallbackAt(ctx, margin, margin, frameW, frameH);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(margin + 1, margin + 1, frameW - 2, frameH - 2);

  const textTop = margin + frameH + 34;
  const textBottom = height - margin;
  const gap = 18;
  const titleHeight = Math.round((textBottom - textTop - gap) * 0.56);
  const subtitleHeight = textBottom - textTop - gap - titleHeight;

  await drawPosterLine(ctx, title, width, textTop, titleHeight, {
    size: 66,
    minSize: 22,
    weight: 'bold',
    family: FONT_STACK,
    color: '#ffffff',
  });

  await drawPosterLine(ctx, subtitle, width, textTop + titleHeight + gap, subtitleHeight, {
    size: 38,
    minSize: 16,
    weight: 'italic',
    family: UI_FONT,
    color: '#e3e5e8',
  });

  return canvas.toBuffer('image/png');
}

async function generateChatScreenshot({
  messages = [],
  channelName = 'general',
  width = 900,
} = {}) {
  const headerHeight = 56;
  const horizontalPadding = 24;
  const avatarSize = 48;
  const rowHeight = 108;
  const topPadding = 20;
  const bottomPadding = 24;
  const list = Array.isArray(messages) ? messages : [];
  const height = headerHeight + topPadding + list.length * rowHeight + bottomPadding;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#313338';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, width, headerHeight);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#80848e';
  ctx.font = `bold 28px ${UI_FONT}`;
  ctx.fillText('#', horizontalPadding, headerHeight / 2 + 1);

  ctx.fillStyle = '#f2f3f5';
  ctx.font = `bold 22px ${UI_FONT}`;
  ctx.fillText(channelName, horizontalPadding + 22, headerHeight / 2 + 1);

  let y = headerHeight + topPadding;

  for (const message of list) {
    let avatarImg = null;
    if (message.avatarUrl) {
      try {
        avatarImg = await fetchImage(message.avatarUrl);
      } catch {
        avatarImg = null;
      }
    }

    drawAvatar(ctx, avatarImg, horizontalPadding, y + 2, avatarSize, message.displayName, null);

    const textX = horizontalPadding + avatarSize + 16;
    const maxWidth = width - textX - horizontalPadding;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `bold 20px ${UI_FONT}`;
    ctx.fillStyle = message.color || '#f2f3f5';
    ctx.fillText(message.displayName || 'Unknown', textX, y);
    const nameWidth = ctx.measureText(message.displayName || 'Unknown').width;

    if (message.timestamp) {
      ctx.font = `500 14px ${UI_FONT}`;
      ctx.fillStyle = '#949ba4';
      ctx.fillText(message.timestamp, textX + nameWidth + 12, y + 4);
    }

    await drawRichTextBlock(ctx, message.content || '', {
      x: textX,
      y: y + 28,
      maxWidth,
      maxHeight: rowHeight - 36,
      initialSize: 20,
      minSize: 16,
      step: 1,
      fontFamily: UI_FONT,
      weight: '400',
      lineHeightFactor: 1.3,
      color: '#dbdee1',
      align: 'left',
      verticalAlign: 'top',
      stroke: false,
      maxLines: 3,
    });

    y += rowHeight;
  }

  return canvas.toBuffer('image/png');
}

async function generateComic({ left = {}, right = {}, width = 1040, height = 560 } = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#1e1f22');
  background.addColorStop(1, '#313338');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.fillStyle = '#f2f3f5';
  ctx.font = `bold 30px ${UI_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('SERVER COMIC', 36, 46);
  ctx.restore();

  const margin = 32;
  const gap = 24;
  const top = 82;
  const panelW = (width - margin * 2 - gap) / 2;
  const panelH = height - top - margin;
  const panels = [
    { data: left, x: margin, accent: '#5865f2', label: 'SETUP' },
    { data: right, x: margin + panelW + gap, accent: '#57f287', label: 'PUNCHLINE' },
  ];

  for (const panel of panels) {
    ctx.save();
    roundRectPath(ctx, panel.x, top, panelW, panelH, 22);
    ctx.fillStyle = 'rgba(43,45,49,0.96)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, panel.x, top, panelW, 8, 4);
    ctx.fillStyle = panel.accent;
    ctx.fill();
    ctx.restore();

    const data = panel.data || {};
    const avatarSize = 76;
    let avatarImg = null;
    if (data.avatarUrl) {
      try {
        avatarImg = await fetchImage(data.avatarUrl);
      } catch {
        avatarImg = null;
      }
    }
    drawAvatar(ctx, avatarImg, panel.x + 24, top + 28, avatarSize, data.displayName, panel.accent);

    const infoX = panel.x + 24 + avatarSize + 16;
    const infoW = panelW - 48 - avatarSize - 16;

    await drawRichTextBlock(ctx, data.displayName || 'Unknown', {
      x: infoX,
      y: top + 30,
      maxWidth: infoW,
      maxHeight: 34,
      initialSize: 26,
      minSize: 14,
      step: 1,
      fontFamily: UI_FONT,
      weight: 'bold',
      lineHeightFactor: 1.1,
      color: '#ffffff',
      align: 'left',
      verticalAlign: 'top',
      stroke: false,
    });

    await drawRichTextBlock(ctx, panel.label, {
      x: infoX,
      y: top + 68,
      maxWidth: infoW,
      maxHeight: 22,
      initialSize: 16,
      minSize: 12,
      step: 1,
      fontFamily: UI_FONT,
      weight: '600',
      lineHeightFactor: 1.1,
      color: panel.accent,
      align: 'left',
      verticalAlign: 'top',
      stroke: false,
    });

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(panel.x + 24, top + 126);
    ctx.lineTo(panel.x + panelW - 24, top + 126);
    ctx.stroke();
    ctx.restore();

    await drawRichTextBlock(ctx, data.text || '...', {
      x: panel.x + 28,
      y: top + 144,
      maxWidth: panelW - 56,
      maxHeight: panelH - 144 - 24,
      initialSize: 30,
      minSize: 16,
      step: 2,
      fontFamily: UI_FONT,
      weight: '500',
      lineHeightFactor: 1.28,
      color: '#dbdee1',
      align: 'left',
      verticalAlign: 'center',
      stroke: false,
    });
  }

  return canvas.toBuffer('image/png');
}

function rankColor(index) {
  return ['#f1c40f', '#b0b8c4', '#cd7f32', '#5865f2', '#5865f2'][index] || '#5865f2';
}

async function generateWrapped({
  guildName = 'Server',
  totalMessages = 0,
  topEmojis = [],
  leaderboard = [],
  width = 1000,
  height = 900,
} = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#0f1014');
  background.addColorStop(0.5, '#16171d');
  background.addColorStop(1, '#0b0c10');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.8, 60, 20, width * 0.8, 60, 420);
  glow.addColorStop(0, 'rgba(88,101,242,0.35)');
  glow.addColorStop(1, 'rgba(88,101,242,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  await drawRichTextBlock(ctx, 'SERVER BRAIN WRAPPED', {
    x: 60,
    y: 46,
    maxWidth: width - 120,
    maxHeight: 72,
    initialSize: 54,
    minSize: 28,
    step: 2,
    fontFamily: FONT_STACK,
    weight: 'bold',
    lineHeightFactor: 1.04,
    color: '#ffffff',
    align: 'left',
    verticalAlign: 'top',
    stroke: true,
    strokeScale: 0.12,
  });

  await drawRichTextBlock(ctx, `${guildName} \u2022 ${totalMessages} messages learned`, {
    x: 60,
    y: 122,
    maxWidth: width - 120,
    maxHeight: 34,
    initialSize: 22,
    minSize: 14,
    step: 1,
    fontFamily: UI_FONT,
    weight: '500',
    lineHeightFactor: 1.1,
    color: '#949ba4',
    align: 'left',
    verticalAlign: 'top',
    stroke: false,
  });

  if (Array.isArray(topEmojis) && topEmojis.length > 0) {
    await drawRichTextBlock(ctx, `Top emojis:  ${topEmojis.join('  ')}`, {
      x: 60,
      y: 168,
      maxWidth: width - 120,
      maxHeight: 46,
      initialSize: 26,
      minSize: 16,
      step: 1,
      fontFamily: UI_FONT,
      weight: '500',
      lineHeightFactor: 1.1,
      color: '#dbdee1',
      align: 'left',
      verticalAlign: 'top',
      stroke: false,
    });
  }

  const rows = Array.isArray(leaderboard) ? leaderboard.slice(0, 5) : [];
  const maxCount = rows.length ? Math.max(...rows.map((row) => Number(row.count) || 0), 1) : 1;
  const rowTop = 244;
  const rowHeight = 116;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const y = rowTop + index * rowHeight;
    const color = rankColor(index);
    const rowH = rowHeight - 16;

    ctx.save();
    roundRectPath(ctx, 60, y, width - 120, rowH, 18);
    ctx.fillStyle = 'rgba(43,45,49,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `bold 42px ${UI_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${row.rank || index + 1}`, 82, y + rowH / 2);
    ctx.restore();

    let avatarImg = null;
    if (row.avatarUrl) {
      try {
        avatarImg = await fetchImage(row.avatarUrl);
      } catch {
        avatarImg = null;
      }
    }
    drawAvatar(ctx, avatarImg, 162, y + 14, 60, row.displayName, color);

    await drawRichTextBlock(ctx, row.displayName || 'Unknown', {
      x: 238,
      y: y + 16,
      maxWidth: width - 238 - 200,
      maxHeight: 32,
      initialSize: 24,
      minSize: 14,
      step: 1,
      fontFamily: UI_FONT,
      weight: 'bold',
      lineHeightFactor: 1.1,
      color: '#f2f3f5',
      align: 'left',
      verticalAlign: 'top',
      stroke: false,
    });

    ctx.save();
    ctx.fillStyle = '#949ba4';
    ctx.font = `500 16px ${UI_FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Number(row.count) || 0} msgs`, width - 84, y + 30);
    ctx.restore();

    const barX = 238;
    const barY = y + 58;
    const barW = width - barX - 84;
    const barH = 14;

    ctx.save();
    roundRectPath(ctx, barX, barY, barW, barH, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.restore();

    const fillW = Math.max(8, Math.round(barW * ((Number(row.count) || 0) / maxCount)));
    ctx.save();
    roundRectPath(ctx, barX, barY, fillW, barH, 7);
    const barGradient = ctx.createLinearGradient(barX, 0, barX + fillW, 0);
    barGradient.addColorStop(0, color);
    barGradient.addColorStop(1, '#5865f2');
    ctx.fillStyle = barGradient;
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = '#949ba4';
  ctx.font = `500 18px ${UI_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Domain \u2022 trained on your server', 60, height - 46);
  ctx.restore();

  return canvas.toBuffer('image/png');
}

module.exports = {
  generateMeme,
  generateQuoteCard,
  generateDemotivational,
  generateChatScreenshot,
  generateComic,
  generateWrapped,
};
