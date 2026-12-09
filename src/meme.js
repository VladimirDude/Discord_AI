'use strict';

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const {
  FONT_STACK,
  UI_FONT,
  drawText,
  firstGrapheme,
  graphemes,
  measureText,
  measureTextMetrics,
} = require('./font-rendering');
const {
  MAX_CANVAS_SIDE,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_PIXELS,
  drawImageLayout,
  normalizeCanvasSize,
} = require('./rendering-utils');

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
const MAX_TEXT_GRAPHEMES = 4096;
const MAX_EMOJI_IMAGES_PER_BLOCK = 12;
const MAX_CHAT_ROWS = 24;

async function fetchImage(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'DiscordMemeBot/1.0 (+https://discord.com)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Failed to fetch image (${res.status})`);
  const contentLength = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_MEDIA_BYTES) {
    throw new Error('Image exceeds the download size limit');
  }

  let buf;
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MEDIA_BYTES) {
        await reader.cancel();
        throw new Error('Image exceeds the download size limit');
      }
      chunks.push(Buffer.from(value));
    }
    buf = Buffer.concat(chunks, total);
  } else {
    buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_MEDIA_BYTES) throw new Error('Image exceeds the download size limit');
  }

  const image = await loadImage(buf);
  if (!image.width || !image.height || image.width * image.height > MAX_MEDIA_PIXELS) {
    throw new Error('Image dimensions exceed the rendering limit');
  }
  return image;
}

function drawCoverAt(ctx, img, x, y, width, height, options = {}) {
  return drawImageLayout(ctx, img, { x, y, width, height }, { ...options, mode: 'cover' });
}

function drawCover(ctx, img, width, height) {
  return drawCoverAt(ctx, img, 0, 0, width, height);
}

function createBoundedCanvas(width, height, defaultWidth, defaultHeight, minWidth, minHeight) {
  const size = normalizeCanvasSize(width, height, defaultWidth, defaultHeight, minWidth, minHeight);
  return { canvas: createCanvas(size.width, size.height), ...size };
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
    const initial = (firstGrapheme(String(name || '?').trim()) || '?').toUpperCase();
    drawText(ctx, initial, x + size / 2, y + size / 2 + 2);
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
  const tokenPattern = new RegExp(RICH_TOKEN_RE.source, 'gu');
  let match;
  while ((match = tokenPattern.exec(source)) !== null) {
    if (isEmojiToken(match[0])) tokens.add(match[0]);
  }

  const images = new Map();
  await Promise.all(
    [...tokens].slice(0, MAX_EMOJI_IMAGES_PER_BLOCK).map(async (token) => {
      const img = await loadEmojiImage(token);
      if (img) images.set(token, img);
    }),
  );
  return images;
}

const TEXT_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function limitedText(value, limit = MAX_TEXT_GRAPHEMES) {
  let text;
  try {
    text = String(value ?? '');
  } catch {
    text = '[invalid text]';
  }
  const parts = graphemes(text);
  return parts.length > limit ? `${parts.slice(0, limit - 1).join('')}…` : text;
}

function splitAtoms(text, uppercaseText = false) {
  const source = limitedText(text);
  const segments = Array.from(TEXT_SEGMENTER.segment(source));
  const tokenPattern = new RegExp(RICH_TOKEN_RE.source, 'gu');
  const emojiMatches = Array.from(source.matchAll(tokenPattern), (match) => ({
    index: match.index,
    end: match.index + match[0].length,
    value: match[0],
  }));
  const atoms = [];
  let pendingSpace = false;
  let word = '';
  let emojiIndex = 0;
  const flushWord = () => {
    if (!word) return;
    const value = uppercaseText ? word.toUpperCase() : word;
    atoms.push({ type: 'text', value, spaceBefore: pendingSpace });
    pendingSpace = false;
    word = '';
  };

  for (let index = 0; index < segments.length; index += 1) {
    const part = segments[index];
    while (emojiIndex < emojiMatches.length && emojiMatches[emojiIndex].index < part.index) emojiIndex += 1;
    const emoji = emojiMatches[emojiIndex];
    if (emoji && emoji.index === part.index) {
      flushWord();
      atoms.push({ type: 'emoji', value: emoji.value, spaceBefore: pendingSpace });
      pendingSpace = false;
      emojiIndex += 1;
      while (index + 1 < segments.length && segments[index + 1].index < emoji.end) index += 1;
      continue;
    }

    if (/[\r\n]/u.test(part.segment)) {
      flushWord();
      atoms.push({ type: 'break' });
      pendingSpace = false;
    } else if (/^\s+$/u.test(part.segment)) {
      flushWord();
      pendingSpace = true;
    } else {
      word += part.segment;
    }
  }
  flushWord();
  return atoms;
}

function measureAtoms(ctx, atoms, fontSize, maxWidth, emojiImages) {
  const emojiSize = Math.max(8, Math.min(maxWidth, Math.round(fontSize * 1.05)));
  for (const atom of atoms) {
    if (atom.type === 'break') continue;
    if (atom.type === 'emoji' && emojiImages.has(atom.value)) {
      atom.width = emojiSize + Math.round(fontSize * 0.08);
      atom.height = emojiSize;
    } else if (atom.type === 'emoji') {
      atom.width = measureText(ctx, atom.value);
      atom.height = fontSize;
    } else {
      atom.clusters = graphemes(atom.value);
      atom.width = measureText(ctx, atom.value);
      atom.height = fontSize;
    }
  }
  return atoms;
}

function layoutAtoms(ctx, atoms, maxWidth, emojiImages) {
  const spaceWidth = measureText(ctx, ' ');
  const lines = [];
  let current = { atoms: [], width: 0 };
  let endedWithBreak = false;
  const finishLine = () => {
    lines.push(current);
    current = { atoms: [], width: 0 };
  };
  const append = (atom, gap = 0) => {
    current.atoms.push({ atom, gap });
    current.width += gap + atom.width;
  };

  for (const atom of atoms) {
    if (atom.type === 'break') {
      finishLine();
      endedWithBreak = true;
      continue;
    }
    endedWithBreak = false;
    const gap = current.atoms.length > 0 && atom.spaceBefore ? spaceWidth : 0;
    if (current.atoms.length > 0 && current.width + gap + atom.width > maxWidth) finishLine();
    const nextGap = current.atoms.length > 0 && atom.spaceBefore ? spaceWidth : 0;

    if (atom.type === 'text' && atom.width > maxWidth) {
      for (const cluster of atom.clusters || graphemes(atom.value)) {
        const piece = { type: 'text', value: cluster, width: measureText(ctx, cluster), height: atom.height };
        const pieceGap = current.atoms.length > 0 ? 0 : nextGap;
        if (current.atoms.length > 0 && current.width + piece.width > maxWidth) finishLine();
        append(piece, current.atoms.length > 0 ? 0 : pieceGap);
      }
    } else {
      append(atom, nextGap);
    }
  }
  if (current.atoms.length > 0 || lines.length === 0 || endedWithBreak) finishLine();
  return lines;
}

function lineHeightFor(ctx, font, size, factor, stroke, strokeScale) {
  const metrics = measureTextMetrics(ctx, 'Ágj', font);
  const strokePad = stroke ? Math.max(3, size * strokeScale) : 0;
  return Math.ceil(Math.max(size * factor, metrics.ascent + metrics.descent + strokePad + 2));
}

function addEllipsis(ctx, line, font, maxWidth, size) {
  const ellipsisWidth = measureText(ctx, '…', font);
  while (line.atoms.length && line.width + ellipsisWidth > maxWidth) {
    const removed = line.atoms.pop();
    line.width -= removed.gap + removed.atom.width;
  }
  line.atoms.push({ atom: { type: 'text', value: '…', width: ellipsisWidth, height: size }, gap: 0 });
  line.width += ellipsisWidth;
}

async function prepareTextBlock(ctx, text, options = {}) {
  const x = Number(options.x) || 0;
  const y = Number(options.y) || 0;
  const maxWidth = Math.max(1, Math.min(MAX_CANVAS_SIDE, Number(options.maxWidth) || 1));
  const maxHeight = Math.max(1, Math.min(MAX_CANVAS_SIDE, Number(options.maxHeight) || MAX_CANVAS_SIDE));
  const initialSize = Math.max(8, Math.min(256, Number(options.initialSize) || 24));
  const minSize = Math.max(8, Math.min(initialSize, Number(options.minSize) || 12));
  const step = Math.max(1, Math.round(Number(options.step) || 1));
  const fontFamily = options.fontFamily || FONT_STACK;
  const weight = options.weight || 'bold';
  const italic = Boolean(options.italic);
  const lineHeightFactor = Math.max(1, Number(options.lineHeightFactor) || 1.16);
  const stroke = options.stroke !== false;
  const strokeScale = Math.max(0, Math.min(0.5, Number(options.strokeScale) || 0.14));
  const source = limitedText(text);
  if (!source.trim()) return { x, y, maxWidth, maxHeight, lines: [], size: 0, height: 0, font: '', emojiImages: new Map(), ...options };

  const emojiImages = await loadEmojiImages(source);
  const atomsSource = splitAtoms(source, Boolean(options.uppercaseText));
  const fontFor = (size) => `${italic ? 'italic ' : ''}${weight} ${size}px ${fontFamily}`;
  let chosen = null;

  for (let size = initialSize; size >= minSize; size -= step) {
    const font = fontFor(size);
    ctx.font = font;
    const atoms = measureAtoms(ctx, atomsSource.map((atom) => ({ ...atom })), size, maxWidth, emojiImages);
    const lines = layoutAtoms(ctx, atoms, maxWidth, emojiImages);
    const lineHeight = lineHeightFor(ctx, font, size, lineHeightFactor, stroke, strokeScale);
    const height = lines.length * lineHeight;
    const lineLimit = options.maxLines ? Math.max(1, Math.floor(options.maxLines)) : Infinity;
    if (options.overflow === 'expand' || (height <= maxHeight && lines.length <= lineLimit)) {
      chosen = { size, font, lines, lineHeight, height };
      break;
    }
  }

  if (!chosen) {
    const size = minSize;
    const font = fontFor(size);
    ctx.font = font;
    const atoms = measureAtoms(ctx, atomsSource.map((atom) => ({ ...atom })), size, maxWidth, emojiImages);
    const lines = layoutAtoms(ctx, atoms, maxWidth, emojiImages);
    const lineHeight = lineHeightFor(ctx, font, size, lineHeightFactor, stroke, strokeScale);
    chosen = { size, font, lines, lineHeight, height: lines.length * lineHeight };
  }

  let { size, font, lines, lineHeight, height } = chosen;
  const lineLimit = options.maxLines
    ? Math.max(1, Math.floor(options.maxLines))
    : options.overflow === 'expand'
      ? Infinity
      : Math.max(1, Math.floor(maxHeight / lineHeight));
  if (lines.length > lineLimit) {
    lines = lines.slice(0, lineLimit);
    const lastLine = lines[lines.length - 1];
    ctx.font = font;
    addEllipsis(ctx, lastLine, font, maxWidth, size);
    height = lines.length * lineHeight;
  }

  return {
    x, y, maxWidth, maxHeight, lines, size, font, lineHeight, height,
    emojiImages,
    align: options.align || 'center',
    verticalAlign: options.verticalAlign || 'center',
    color: options.color || '#ffffff',
    stroke,
    strokeScale,
  };
}

function drawPreparedTextBlock(ctx, plan) {
  if (!plan.lines?.length) return { lines: 0, size: 0, height: 0 };
  let startY = plan.y;
  if (plan.verticalAlign === 'bottom') startY += Math.max(0, plan.maxHeight - plan.height);
  else if (plan.verticalAlign === 'center') startY += Math.max(0, (plan.maxHeight - plan.height) / 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plan.x, plan.y, plan.maxWidth, Math.min(plan.maxHeight, MAX_CANVAS_SIDE));
  ctx.clip();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.font = plan.font;
  const strokeWidth = Math.max(3, Math.round(plan.size * plan.strokeScale));

  plan.lines.forEach((line, lineIndex) => {
    let cursor = plan.x;
    if (plan.align === 'center') cursor += (plan.maxWidth - line.width) / 2;
    else if (plan.align === 'right') cursor += plan.maxWidth - line.width;
    const centerY = startY + lineIndex * plan.lineHeight + plan.lineHeight / 2;

    for (const { atom, gap } of line.atoms) {
      cursor += gap;
      if (atom.type === 'emoji' && plan.emojiImages.has(atom.value)) {
        const img = plan.emojiImages.get(atom.value);
        drawImageLayout(ctx, img, { x: cursor, y: centerY - atom.height / 2, width: atom.width, height: atom.height }, { mode: 'contain' });
      } else {
        if (plan.stroke) {
          ctx.lineWidth = strokeWidth;
          ctx.strokeStyle = '#000000';
          drawText(ctx, atom.value, cursor, centerY, { fill: false, stroke: true });
        }
        ctx.fillStyle = plan.color;
        drawText(ctx, atom.value, cursor, centerY);
      }
      cursor += atom.width;
    }
  });
  ctx.restore();
  return { lines: plan.lines.length, size: plan.size, height: plan.height, width: plan.maxWidth };
}

async function drawRichTextBlock(ctx, text, options) {
  const plan = await prepareTextBlock(ctx, text, options);
  return drawPreparedTextBlock(ctx, plan);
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
  const bounded = createBoundedCanvas(width, height, 768, 768);
  const { canvas } = bounded;
  width = bounded.width;
  height = bounded.height;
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
  const bounded = createBoundedCanvas(width, height, 960, 420, 480, 320);
  const { canvas } = bounded;
  width = bounded.width;
  height = bounded.height;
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
    y: 62,
    maxWidth: textWidth,
    maxHeight: 54,
    initialSize: 30,
    minSize: 14,
    step: 1,
    fontFamily: UI_FONT,
    weight: 'bold',
    lineHeightFactor: 1.12,
    color: '#ffffff',
    align: 'left',
    verticalAlign: 'top',
    stroke: false,
    maxLines: 2,
  });

  await drawRichTextBlock(ctx, timestamp || '', {
    x: textX,
    y: 122,
    maxWidth: textWidth,
    maxHeight: 24,
    initialSize: 16,
    minSize: 12,
    step: 1,
    fontFamily: UI_FONT,
    weight: '500',
    lineHeightFactor: 1.15,
    color: '#949ba4',
    align: 'left',
    verticalAlign: 'top',
    stroke: false,
    maxLines: 1,
  });

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(72, 174);
  ctx.lineTo(width - 72, 174);
  ctx.stroke();
  ctx.restore();

  const quoteText = `\u201C${String(quote || '').trim()}\u201D`;
  const quoteTop = 196;
  const quoteMaxHeight = height - quoteTop - 42;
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

async function generateDemotivational({
  imageUrl,
  title = '',
  subtitle = '',
  width = 820,
  height,
} = {}) {
  width = normalizeCanvasSize(width, 300, 820, 300, 480, 300).width;

  const margin = 30;
  const frameW = width - margin * 2;
  const frameH = Math.round(frameW * 0.72);
  const textX = margin + frameW * 0.07;
  const textWidth = frameW * 0.86;
  const titleY = margin + frameH + 30;
  const measureCtx = createCanvas(16, 16).getContext('2d');
  const titlePlan = await prepareTextBlock(measureCtx, title, {
    x: textX,
    y: titleY,
    maxWidth: textWidth,
    maxHeight: MAX_CANVAS_SIDE,
    initialSize: 62,
    minSize: 62,
    fontFamily: FONT_STACK,
    weight: 'bold',
    lineHeightFactor: 1.14,
    color: '#ffffff',
    align: 'center',
    verticalAlign: 'top',
    stroke: true,
    strokeScale: 0.12,
    maxLines: 14,
    overflow: 'expand',
  });
  const titleGap = titlePlan.lines.length ? 16 : 0;
  const subtitleY = titleY + titlePlan.height + titleGap;
  const subtitlePlan = await prepareTextBlock(measureCtx, subtitle, {
    x: textX,
    y: subtitleY,
    maxWidth: textWidth,
    maxHeight: MAX_CANVAS_SIDE,
    initialSize: 34,
    minSize: 34,
    fontFamily: UI_FONT,
    weight: 'italic',
    lineHeightFactor: 1.2,
    color: '#e3e5e8',
    align: 'center',
    verticalAlign: 'top',
    stroke: false,
    maxLines: 10,
    overflow: 'expand',
  });
  const bottomMargin = 34;
  const contentHeight = subtitleY + subtitlePlan.height + bottomMargin;
  const requestedHeight = Number.isFinite(Number(height)) ? Math.max(0, Number(height)) : 0;
  const finalSize = normalizeCanvasSize(width, Math.max(contentHeight, requestedHeight), width, contentHeight, 480, 300);
  height = finalSize.height;
  const canvas = createCanvas(finalSize.width, finalSize.height);
  width = finalSize.width;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(margin - 5, margin - 5, frameW + 10, frameH + 10);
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
  ctx.strokeRect(margin, margin, frameW, frameH);

  titlePlan.maxHeight = titlePlan.height;
  subtitlePlan.maxHeight = subtitlePlan.height;
  drawPreparedTextBlock(ctx, titlePlan);
  drawPreparedTextBlock(ctx, subtitlePlan);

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
  const rowHeight = 124;
  const topPadding = 20;
  const bottomPadding = 24;
  const sourceMessages = Array.isArray(messages) ? messages : [];
  const list = sourceMessages.slice(0, MAX_CHAT_ROWS);
  const moreCount = Math.max(0, sourceMessages.length - list.length);
  const rawHeight = headerHeight + topPadding + list.length * rowHeight + (moreCount ? 44 : 0) + bottomPadding;
  const bounded = createBoundedCanvas(width, rawHeight, 900, headerHeight + topPadding + bottomPadding, 480, 240);
  const { canvas } = bounded;
  width = bounded.width;
  const height = bounded.height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#313338';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, width, headerHeight);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#80848e';
  ctx.font = `bold 28px ${UI_FONT}`;
  drawText(ctx, '#', horizontalPadding, headerHeight / 2 + 1);
  ctx.fillStyle = '#f2f3f5';
  await drawRichTextBlock(ctx, channelName, {
    x: horizontalPadding + 22,
    y: 4,
    maxWidth: width - horizontalPadding * 2 - 22,
    maxHeight: headerHeight - 8,
    initialSize: 22,
    minSize: 12,
    fontFamily: UI_FONT,
    weight: 'bold',
    align: 'left',
    verticalAlign: 'center',
    stroke: false,
    maxLines: 1,
  });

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
    const timestampWidth = message.timestamp ? Math.min(144, Math.max(72, width * 0.18)) : 0;
    const nameWidth = Math.max(40, maxWidth - timestampWidth - (timestampWidth ? 12 : 0));
    ctx.fillStyle = message.color || '#f2f3f5';
    await drawRichTextBlock(ctx, message.displayName || 'Unknown', {
      x: textX,
      y,
      maxWidth: nameWidth,
      maxHeight: 25,
      initialSize: 20,
      minSize: 12,
      fontFamily: UI_FONT,
      weight: 'bold',
      align: 'left',
      verticalAlign: 'top',
      stroke: false,
      maxLines: 1,
    });

    if (message.timestamp) {
      await drawRichTextBlock(ctx, message.timestamp, {
        x: textX + maxWidth - timestampWidth,
        y: y + 2,
        maxWidth: timestampWidth,
        maxHeight: 22,
        initialSize: 14,
        minSize: 10,
        fontFamily: UI_FONT,
        weight: '500',
        align: 'right',
        verticalAlign: 'top',
        color: '#949ba4',
        stroke: false,
        maxLines: 1,
      });
    }

    await drawRichTextBlock(ctx, message.content || '', {
      x: textX,
      y: y + 31,
      maxWidth,
      maxHeight: rowHeight - 42,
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

  if (moreCount) {
    await drawRichTextBlock(ctx, `… ${moreCount} additional messages omitted`, {
      x: horizontalPadding,
      y: height - bottomPadding - 38,
      maxWidth: width - horizontalPadding * 2,
      maxHeight: 30,
      initialSize: 16,
      minSize: 12,
      fontFamily: UI_FONT,
      weight: '400',
      color: '#949ba4',
      align: 'center',
      verticalAlign: 'center',
      stroke: false,
      maxLines: 1,
    });
  }

  return canvas.toBuffer('image/png');
}

async function generateComic({ left = {}, right = {}, width = 1040, height = 560 } = {}) {
  const bounded = createBoundedCanvas(width, height, 1040, 560, 640, 400);
  const { canvas } = bounded;
  width = bounded.width;
  height = bounded.height;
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
  drawText(ctx, 'SERVER COMIC', 36, 46);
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
      maxHeight: Math.max(1, panelH - 168),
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
  const rows = Array.isArray(leaderboard)
    ? leaderboard.filter((row) => row && typeof row === 'object').slice(0, 5)
    : [];
  const rowTop = 244;
  const rowHeight = 116;
  const requiredHeight = rowTop + rows.length * rowHeight + 60;
  const bounded = createBoundedCanvas(width, Math.max(Number(height) || 0, requiredHeight), 1000, 900, 480, 500);
  const { canvas } = bounded;
  width = bounded.width;
  height = bounded.height;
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

  const countOf = (row) => {
    try {
      const value = Number(row.count);
      return Number.isFinite(value) ? Math.max(0, Math.min(value, 1_000_000_000_000)) : 0;
    } catch {
      return 0;
    }
  };
  const maxCount = rows.length ? Math.max(...rows.map(countOf), 1) : 1;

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
    drawText(ctx, `#${row.rank || index + 1}`, 82, y + rowH / 2);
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
      maxWidth: Math.max(24, width - 238 - 190),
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
    drawText(ctx, `${countOf(row).toLocaleString()} msgs`, width - 84, y + 30);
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

    const fillW = Math.max(8, Math.round(barW * (countOf(row) / maxCount)));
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
  drawText(ctx, 'Domain \u2022 trained on your server', 60, height - 46);
  ctx.restore();

  return canvas.toBuffer('image/png');
}

const TIER_COLORS = {
  S: '#FF7F7F',
  A: '#FFBF7F',
  B: '#FFDF7F',
  C: '#FFFF7F',
  F: '#7FFF7F',
};
const TIER_ORDER = ['S', 'A', 'B', 'C', 'F'];
const TIER_BG = '#1A1A1E';

function parseHexColor(hex) {
  const value = hex.replace('#', '');
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function tierTextColor(hex) {
  const { r, g, b } = parseHexColor(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#1A1A1E' : '#ffffff';
}

function distributeRows(entries, rowCount) {
  const rows = Array.from({ length: rowCount }, () => []);
  const shuffled = shuffleEntries([...entries]);
  let index = 0;
  for (const entry of shuffled) {
    rows[index % rowCount].push(entry);
    index += 1;
  }
  return rows;
}

function shuffleEntries(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const swap = Math.floor(Math.random() * (i + 1));
    [list[i], list[swap]] = [list[swap], list[i]];
  }
  return list;
}

async function generateTierlist({
  entries = [],
  caption = '',
  guildName = '',
  width = 0,
} = {}) {
  const labelWidth = 104;
  const rowGap = 6;
  const avatarSize = 64;
  const cellWidth = 184;
  const cellGap = 10;
  const padding = 20;
  const headerHeight = 80;
  const captionHeight = 88;

  const rows = distributeRows(entries.slice(0, 8), TIER_ORDER.length);
  const maxPerRow = Math.max(1, ...rows.map((row) => row.length));
  const gridWidth = labelWidth + maxPerRow * (cellWidth + cellGap) + cellGap;
  const rowHeight = avatarSize + rowGap * 2 + 16;
  const contentWidth = padding * 2 + gridWidth;
  const requestedWidth = Number(width);
  const canvasWidth = Math.min(
    MAX_CANVAS_SIDE,
    Math.max(contentWidth, Number.isFinite(requestedWidth) && requestedWidth > 0 ? requestedWidth : contentWidth),
  );
  const canvasHeight =
    headerHeight + TIER_ORDER.length * rowHeight + padding * 2 + captionHeight;

  const bounded = createBoundedCanvas(canvasWidth, canvasHeight, canvasWidth, canvasHeight, 320, 400);
  const { canvas } = bounded;
  width = bounded.width;
  const height = bounded.height;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = TIER_BG;
  ctx.fillRect(0, 0, width, height);

  const centerX = width / 2;
  const gridLeft = centerX - gridWidth / 2;
  const gridTop = padding + headerHeight;

  const subtitle = guildName ? `${guildName} • the people have spoken` : 'the people have spoken';
  await drawRichTextBlock(ctx, 'SERVER TIER LIST', {
    x: padding,
    y: padding + 2,
    maxWidth: width - padding * 2,
    maxHeight: 44,
    initialSize: 40,
    minSize: 24,
    fontFamily: FONT_STACK,
    weight: 'bold',
    align: 'center',
    verticalAlign: 'center',
    color: '#f2f3f5',
    stroke: false,
    maxLines: 1,
  });
  await drawRichTextBlock(ctx, subtitle, {
    x: padding,
    y: padding + 46,
    maxWidth: width - padding * 2,
    maxHeight: 24,
    initialSize: 18,
    minSize: 12,
    fontFamily: UI_FONT,
    weight: '500',
    align: 'center',
    verticalAlign: 'center',
    color: '#949ba4',
    stroke: false,
    maxLines: 1,
  });

  const images = new Map();
  const uniqueEntries = rows.flat();
  await Promise.all(
    uniqueEntries.map(async (entry) => {
      if (!entry || !entry.avatarUrl) return;
      try {
        images.set(entry.avatarUrl, await fetchImage(entry.avatarUrl));
      } catch {
        /* avatar fetch failures fall back to initials */
      }
    }),
  );

  TIER_ORDER.forEach((tier, rowIndex) => {
    const color = TIER_COLORS[tier];
    const y = gridTop + rowIndex * rowHeight;
    const members = rows[rowIndex];

    ctx.save();
    roundRectPath(ctx, gridLeft, y, labelWidth - 6, rowHeight, 10);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = tierTextColor(color);
    ctx.font = `bold 52px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawText(ctx, tier, gridLeft + (labelWidth - 6) / 2, y + rowHeight / 2);

    const cellStartX = gridLeft + labelWidth;

    ctx.save();
    roundRectPath(ctx, cellStartX, y, gridWidth - labelWidth, rowHeight, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    members.forEach((entry, cellIndex) => {
      const x = cellStartX + cellGap + cellIndex * (cellWidth + cellGap);
      const img = entry.avatarUrl ? images.get(entry.avatarUrl) : null;
      drawAvatar(
        ctx,
        img,
        x + (cellWidth - avatarSize) / 2,
        y + 7,
        avatarSize,
        entry.displayName || 'Unknown',
        null,
      );

      if (entry.displayName) {
        ctx.save();
        ctx.fillStyle = '#dbdee1';
        ctx.font = `600 16px ${UI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        const username = truncateLabelToWidth(ctx, entry.displayName, cellWidth - 14);
        drawText(ctx, username, x + cellWidth / 2, y + rowHeight - 2);
        ctx.restore();
      }
    });
  });

  if (caption && caption.trim()) {
    const captionTop = gridTop + TIER_ORDER.length * rowHeight + padding;
    await drawRichTextBlock(ctx, `\u201C${String(caption).trim()}\u201D`, {
      x: padding,
      y: captionTop,
      maxWidth: width - padding * 2,
      maxHeight: captionHeight - padding,
      initialSize: 28,
      minSize: 16,
      step: 1,
      fontFamily: UI_FONT,
      weight: 'italic',
      lineHeightFactor: 1.3,
      color: '#dbdee1',
      align: 'center',
      verticalAlign: 'top',
      stroke: false,
      maxLines: 3,
      overflow: 'expand',
    });
  }

  const footer = 'Domain • trained on your server';
  const footerMaxWidth = width - padding;
  let footerSize = 16;
  ctx.fillStyle = '#5865f2';
  ctx.font = `500 ${footerSize}px ${UI_FONT}`;
  while (footerSize > 10 && measureText(ctx, footer) > footerMaxWidth) {
    footerSize -= 1;
    ctx.font = `500 ${footerSize}px ${UI_FONT}`;
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  drawText(ctx, footer, width - padding / 2, height - 8);

  return canvas.toBuffer('image/png');
}

function truncateLabelToWidth(ctx, value, maxWidth) {
  const clusters = graphemes(String(value || '').trim());
  const source = clusters.join('');
  if (measureText(ctx, source) <= maxWidth) return source;
  const ellipsis = '…';
  const ellipsisWidth = measureText(ctx, ellipsis);
  let shortened = '';
  for (const cluster of clusters) {
    if (measureText(ctx, shortened + cluster) + ellipsisWidth > maxWidth) break;
    shortened += cluster;
  }
  return `${shortened}${ellipsis}`;
}

module.exports = {
  generateMeme,
  generateQuoteCard,
  generateDemotivational,
  generateChatScreenshot,
  generateComic,
  generateWrapped,
  generateTierlist,
};
