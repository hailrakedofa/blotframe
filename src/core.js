'use strict';

// Coordinates are integer source pixels. Rectangles are half-open, never CSS units.
const Blot = (() => {
  const MAX_BYTES = 24 * 1024 * 1024, MAX_PIXELS = 12000000, MAX_EDGE = 8192, MAX_MASKS = 100;
  const colors = { black: '#141513', white: '#ffffff' };
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const box = (w, h, x = 0, y = 0) => ({ x, y, w, h });
  const right = r => r.x + r.w;
  const bottom = r => r.y + r.h;
  const same = (a, b) => ['x', 'y', 'w', 'h'].every(k => a[k] === b[k]);
  const contains = (r, p) => p.x >= r.x && p.x < right(r) && p.y >= r.y && p.y < bottom(r);
  function intersect(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const w = Math.min(right(a), right(b)) - x, h = Math.min(bottom(a), bottom(b)) - y;
    return w > 0 && h > 0 ? box(w, h, x, y) : null;
  }
  function fromPoints(a, b, bounds) {
    const x = Math.floor(Math.min(a.x, b.x)), y = Math.floor(Math.min(a.y, b.y));
    return intersect(box(Math.ceil(Math.max(a.x, b.x)) - x, Math.ceil(Math.max(a.y, b.y)) - y, x, y), bounds);
  }
  function fit(r, bounds) {
    const w = clamp(Math.round(r.w), 1, bounds.w), h = clamp(Math.round(r.h), 1, bounds.h);
    return box(w, h, clamp(Math.round(r.x), bounds.x, right(bounds) - w),
      clamp(Math.round(r.y), bounds.y, bottom(bounds) - h));
  }
  function projected(masks, crop) {
    return masks.flatMap(m => {
      const part = intersect(m, crop);
      return part ? [{ ...m, ...part, x: part.x - crop.x, y: part.y - crop.y }] : [];
    });
  }
  function validSize(w, h) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 ||
        w > MAX_EDGE || h > MAX_EDGE || w * h > MAX_PIXELS) {
      throw new Error('Use an image up to 12 megapixels and 8,192 px per side.');
    }
  }
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  const pngSignature = a => sig.every((b, i) => a[i] === b);
  const tag = (a, offset) => String.fromCharCode(...a.subarray(offset, offset + 4));
  const data = a => new DataView(a.buffer, a.byteOffset, a.byteLength);
  const bad = () => { throw new Error('This image looks incomplete or damaged. Try another file.'); };
  const animated = () => { throw new Error('Use a still image. Animated files are not supported.'); };

  // Reject SVG, animated containers and obviously oversized dimensions BEFORE decode.
  // A browser image decoder still makes the final decision on malformed files.
  function inspect(a) {
    if (a.length > MAX_BYTES) throw new Error('Choose an image smaller than 24 MiB.');
    const d = data(a);
    const ok = (type, w, h) => { validSize(w, h); return { type, w, h }; };
    if (pngSignature(a)) {
      if (a.length < 45 || d.getUint32(8) !== 13 || tag(a, 12) !== 'IHDR') bad();
      const info = ok('image/png', d.getUint32(16), d.getUint32(20));
      let i = 8, pixels = false;
      while (i + 12 <= a.length) {
        const t = tag(a, i + 4), n = d.getUint32(i);
        if (i + n + 12 > a.length) bad();
        if (t === 'acTL' || t === 'fcTL' || t === 'fdAT') animated();
        if (t === 'IDAT') pixels = true;
        if (t === 'IEND' && pixels && n === 0) return info;
        i += n + 12;
      }
      bad();
    }
    if (a[0] === 255 && a[1] === 216) {
      let i = 2;
      while (i + 3 <= a.length) {
        if (a[i] !== 255) bad();
        while (a[i] === 255) i++;
        const m = a[i++];
        if (m === 0xda || m === 0xd9 || i + 2 > a.length) bad();
        const n = d.getUint16(i);
        if (n < 2 || i + n > a.length) bad();
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
          if (n < 8) bad();
          return ok('image/jpeg', d.getUint16(i + 5), d.getUint16(i + 3));
        }
        i += n;
      }
      bad();
    }
    if (tag(a, 0) === 'RIFF' && tag(a, 8) === 'WEBP') {
      const size = d.getUint32(4, true) + 8;
      if (size > a.length) bad();
      let result;
      for (let i = 12; i + 8 <= size;) {
        const t = tag(a, i), n = d.getUint32(i + 4, true), p = i + 8;
        if (p + n > size) bad();
        if (t === 'ANIM' || t === 'ANMF') animated();
        if (t === 'VP8X') {
          if (n < 10) bad();
          if (a[p] & 2) animated();
          const u24 = j => a[j] | (a[j + 1] << 8) | (a[j + 2] << 16);
          validSize(1 + u24(p + 4), 1 + u24(p + 7));
        }
        if (t === 'VP8 ' && n >= 10) result = ok('image/webp',
          d.getUint16(p + 6, true) & 16383, d.getUint16(p + 8, true) & 16383);
        if (t === 'VP8L' && n >= 5) {
          const wh = d.getUint32(p + 1, true);
          result = ok('image/webp', 1 + (wh & 16383), 1 + ((wh >>> 14) & 16383));
        }
        i = p + n + (n & 1);
      }
      if (result) return result;
      bad();
    }
    throw new Error('Choose a still PNG, JPEG or WebP image. Other formats are not supported.');
  }

  // This parser only sees fresh PNG output from the browser, never input file bytes.
  const table = Uint32Array.from({ length: 256 }, (_, i) => {
    for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
    return i >>> 0;
  });
  function crc32(a) {
    let c = 0xffffffff;
    for (const b of a) c = table[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function cleanPNG(a, w, h) {
    const fail = () => { throw new Error('PNG structure check failed. No file was saved.'); };
    if (!pngSignature(a)) fail();
    const d = data(a), parts = [a.subarray(0, 8)];
    let i = 8, pixels = false, ended = false;
    while (i + 12 <= a.length) {
      const n = d.getUint32(i), t = tag(a, i + 4), j = i + 12 + n;
      if (j > a.length || crc32(a.subarray(i + 4, j - 4)) !== d.getUint32(j - 4)) fail();
      if (i === 8 && t !== 'IHDR') fail();
      if (t === 'IHDR') {
        if (i !== 8 || n !== 13 || d.getUint32(i + 8) !== w || d.getUint32(i + 12) !== h ||
            a[i + 16] !== 8 || ![2, 6].includes(a[i + 17])) fail();
      } else if (t === 'IDAT') pixels = true;
      else if (t === 'IEND') {
        if (n || !pixels || j !== a.length) fail();
        ended = true;
      } else if (!(a[i + 4] & 32)) fail();
      if (['IHDR', 'IDAT', 'IEND'].includes(t)) parts.push(a.subarray(i, j));
      i = j;
    }
    if (!ended) fail();
    return parts;
  }

  // Independent row check on decoded export: all alpha is opaque; last mask wins.
  // Count the union once, even for overlapping masks in different colors.
  function verifyRows(rgba, width, offsetY, masks) {
    const row = new Uint8Array(width);
    let covered = 0;
    for (let i = 0, y = offsetY; i < rgba.length; y++) {
      row.fill(0);
      for (const m of masks) {
        if (y >= m.y && y < bottom(m)) row.fill(m.ink === 'white' ? 2 : 1, m.x, right(m));
      }
      for (let x = 0; x < width; x++, i += 4) {
        if (rgba[i + 3] !== 255) throw new Error('A transparent pixel failed the check. No file was saved.');
        const kind = row[x];
        if (!kind) continue;
        covered++;
        if (rgba[i] !== (kind === 2 ? 255 : 20) || rgba[i + 1] !== (kind === 2 ? 255 : 21) ||
            rgba[i + 2] !== (kind === 2 ? 255 : 19)) {
          throw new Error('A covered pixel failed the check. No file was saved.');
        }
      }
    }
    return covered;
  }

  return { box, clamp, right, bottom, same, contains, intersect, fromPoints, fit, projected, validSize,
    inspect, cleanPNG, crc32, verifyRows, colors, MAX_BYTES, MAX_MASKS };
})();
if (typeof module !== 'undefined') module.exports = Blot;
