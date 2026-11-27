'use strict';
// Picks a vibrant accent color for a game from a small BGRA bitmap (what nativeImage.toBitmap() returns).

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, s, l];
}

function hslToHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}

const NEUTRAL = '#7fb5ff';

// data: bytes in B, G, R, A order. Saturated, mid-bright pixels count the most; hues are averaged as angles.
function accentFromBitmap(data) {
  let wSum = 0, x = 0, y = 0, sSum = 0, lSum = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [h, s, l] = rgbToHsl(data[i + 2], data[i + 1], data[i]);
    const w = s * s * (1 - Math.abs(2 * l - 1));
    if (w <= 0) continue;
    const rad = (h * Math.PI) / 180;
    x += Math.cos(rad) * w; y += Math.sin(rad) * w;
    sSum += s * w; lSum += l * w; wSum += w;
  }
  if (wSum < 0.5) return NEUTRAL; // grayscale art
  const hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return hslToHex(hue, clamp(sSum / wSum, 0.6, 0.92), clamp(lSum / wSum, 0.52, 0.66));
}

module.exports = { accentFromBitmap, hslToHex, rgbToHsl, NEUTRAL };
