'use strict';

const MAX_CANVAS_SIDE = 4096;
const MAX_CANVAS_PIXELS = 12_000_000;
const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
const MAX_MEDIA_PIXELS = 20_000_000;

function normalizeCanvasSize(width, height, defaultWidth, defaultHeight, minWidth = 320, minHeight = 240) {
  let w = Number.isFinite(Number(width)) ? Math.round(Number(width)) : defaultWidth;
  let h = Number.isFinite(Number(height)) ? Math.round(Number(height)) : defaultHeight;
  w = Math.max(minWidth, Math.min(MAX_CANVAS_SIDE, w));
  h = Math.max(minHeight, Math.min(MAX_CANVAS_SIDE, h));
  const scale = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (w * h)));
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)) };
}

function calculateImageLayout(sourceWidth, sourceHeight, frame, options = {}) {
  const sw = Number(sourceWidth);
  const sh = Number(sourceHeight);
  const padding = Math.max(0, Number(options.padding) || 0);
  const x = Number(frame.x) + padding;
  const y = Number(frame.y) + padding;
  const width = Number(frame.width) - 2 * padding;
  const height = Number(frame.height) - 2 * padding;
  if (![sw, sh, x, y, width, height].every(Number.isFinite) || sw <= 0 || sh <= 0 || width <= 0 || height <= 0) return null;

  const rawAlignX = Number(options.alignX ?? 0.5);
  const rawAlignY = Number(options.alignY ?? 0.5);
  const alignX = Number.isFinite(rawAlignX) ? Math.max(0, Math.min(1, rawAlignX)) : 0.5;
  const alignY = Number.isFinite(rawAlignY) ? Math.max(0, Math.min(1, rawAlignY)) : 0.5;
  const mode = options.mode === 'contain' ? 'contain' : 'cover';
  const sourceRatio = sw / sh;
  const frameRatio = width / height;

  if (mode === 'contain') {
    const scale = Math.min(width / sw, height / sh);
    const drawWidth = sw * scale;
    const drawHeight = sh * scale;
    return {
      sx: 0, sy: 0, sw, sh,
      dx: x + (width - drawWidth) * alignX,
      dy: y + (height - drawHeight) * alignY,
      dw: drawWidth, dh: drawHeight,
      clip: { x, y, width, height },
    };
  }

  let cropWidth = sw;
  let cropHeight = sh;
  if (sourceRatio > frameRatio) cropWidth = sh * frameRatio;
  else cropHeight = sw / frameRatio;
  const sx = (sw - cropWidth) * alignX;
  const sy = (sh - cropHeight) * alignY;
  return {
    sx, sy, sw: cropWidth, sh: cropHeight,
    dx: x, dy: y, dw: width, dh: height,
    clip: { x, y, width, height },
  };
}

function drawImageLayout(ctx, image, frame, options = {}) {
  if (!image || !Number.isFinite(image.width) || !Number.isFinite(image.height)) return null;
  const layout = calculateImageLayout(image.width, image.height, frame, options);
  if (!layout) return null;
  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.clip.x, layout.clip.y, layout.clip.width, layout.clip.height);
  ctx.clip();
  ctx.drawImage(image, layout.sx, layout.sy, layout.sw, layout.sh, layout.dx, layout.dy, layout.dw, layout.dh);
  ctx.restore();
  return layout;
}

module.exports = {
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_PIXELS,
  calculateImageLayout,
  drawImageLayout,
  normalizeCanvasSize,
};
