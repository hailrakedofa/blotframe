'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
// zlib.crc32 is bundled with Node 22.2 and newer.
const B = require('../src/core.js');

const u32 = n => { const a = Buffer.alloc(4); a.writeUInt32BE(n); return a; };
const le = n => { const a = Buffer.alloc(4); a.writeUInt32LE(n); return a; };
const chunk = (tag, content = Buffer.alloc(0)) => {
  const data = Buffer.concat([Buffer.from(tag), content]);
  return Buffer.concat([u32(content.length), data, u32(zlib.crc32(data))]);
};
const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const ihdr = (w = 1, h = 1, type = 6) => chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8,type,0,0,0])]));
const px = chunk('IDAT', zlib.deflateSync(Buffer.from([0,1,2,3,255])));
const end = chunk('IEND');
const png = (...parts) => Buffer.concat([signature, ...parts]);
const meta = chunk('tEXt', Buffer.from('Comment\0DO NOT INCLUDE THIS'));
const png1 = png(ihdr(), meta, px, end);

test('boxes are half-open; touching an edge does not cover a pixel', () => {
  const a = B.box(4, 3, 8, 7);
  assert.ok(B.contains(a, { x:8, y:7 }));
  assert.ok(!B.contains(a, { x:12, y:8 }));
  assert.ok(!B.contains(a, { x:11, y:10 }));
  assert.equal(B.intersect(a, B.box(4,2,12,8)), null);
});
test('reverse drag rounds outward and clips to the active crop', () => {
  assert.deepEqual(B.fromPoints({x:11.8,y:9.01}, {x:-10,y:2.8}, B.box(90,50,2,2)), B.box(10,8,2,2));
  assert.equal(B.fromPoints({x:9,y:1},{x:9,y:5},B.box(10,10)),null);
});
test('sizes and coordinates clamp without shrinking valid moved masks', () => {
  assert.deepEqual(B.fit(B.box(8,15,14,-3),B.box(12,12,1,1)), B.box(8,12,5,1));
  assert.deepEqual(B.fit(B.box(0,-3,0,0),B.box(1,1)),B.box(1,1));
});
test('projection preserves order and color, drops areas outside crop, rebases the survivors', () => {
  const masks = [{...B.box(5,7),ink:'black'}, {...B.box(2,3,6,1),ink:'white'}, B.box(2,2,50,1)];
  assert.deepEqual(B.projected(masks, B.box(5,5,2,2)), [
    {...B.box(3,5),ink:'black'}, {...B.box(1,2,4,0),ink:'white'}
  ]);
  assert.equal(masks[0].w,5);
});
test('1,000 deterministic projections agree with independent pixel enumeration', () => {
  let seed = 714;
  const rand = n => ((seed = (Math.imul(1664525,seed)+1013904223) >>> 0) % n);
  for (let trial = 0; trial < 1000; trial++) {
    const crop = B.box(rand(20)+1,rand(20)+1,rand(10),rand(10));
    const masks = Array.from({length:rand(9)}, () => ({
      ...B.box(rand(15)+1,rand(15)+1,rand(30),rand(30)), ink:rand(2) ? 'white' : 'black'
    }));
    let covered = 0;
    const pixels = [];
    for (let y = crop.y; y < crop.y + crop.h; y++) {
      for (let x = crop.x; x < crop.x + crop.w; x++) {
        const m = masks.findLast(m => m.x <= x && x < m.x + m.w && m.y <= y && y < m.y + m.h);
        if (m) covered++;
        pixels.push(...(m ? m.ink === 'white' ? [255,255,255,255] : [20,21,19,255] : [1,2,3,255]));
      }
    }
    assert.equal(B.verifyRows(Uint8Array.from(pixels), crop.w, 0, B.projected(masks, crop)), covered);
  }
});
test('row verification rejects a single wrong redacted channel', () => {
  assert.throws(() => B.verifyRows([20,22,19,255],1,0,[B.box(1,1)]),/covered pixel/);
});
test('row verification rejects hidden transparency even outside a mask', () => {
  assert.throws(() => B.verifyRows([3,4,5,254],1,0,[]),/transparent pixel/);
});
test('strip offsets and overlapping fills are checked in drawing order', () => {
  const masks = [{...B.box(2,2,0,127),ink:'black'}, {...B.box(1,1,1,128),ink:'white'}];
  assert.equal(B.verifyRows([20,21,19,255,255,255,255,255],2,128,masks),2);
  assert.throws(() => B.verifyRows([20,21,19,255,255,255,255,255],2,128,masks.reverse()));
});
test('header inspection reads PNG dimensions, including a typed-array offset', () => {
  const padded = Buffer.concat([Buffer.alloc(17),png1]);
  assert.deepEqual(B.inspect(padded.subarray(17)),{ type:'image/png',w:1,h:1 });
});
test('JPEG frame header is recognized after a metadata segment', () => {
  for (const frame of [0xc0,0xc2]) {
    const bytes = Buffer.from([255,216,255,225,0,4,1,2,255,frame,0,8,8,0,17,1,0,3]);
    assert.deepEqual(B.inspect(bytes),{ type:'image/jpeg',w:256,h:17 });
  }
});
test('truncated JPEG segments do not scan arbitrary bytes as a frame', () => {
  for (const a of [[255,216],[255,216,255,255,255],[255,216,255,225,0,0],[255,216,255,192,0,9,8]]) {
    assert.throws(() => B.inspect(Buffer.from(a)),/damaged/);
  }
});
const webp = (tag, data) => Buffer.concat([Buffer.from('RIFF'), le(data.length + 12 + data.length % 2),
  Buffer.from('WEBP'+tag),le(data.length), data,Buffer.alloc(data.length % 2)]);
test('lossy and lossless WebP headers parse in little endian order', () => {
  assert.deepEqual(B.inspect(webp('VP8 ',Buffer.from([1,1,1,157,1,42,10,1,20,0]))),{type:'image/webp',w:266,h:20});
  assert.deepEqual(B.inspect(webp('VP8L',Buffer.from([47,3,64,0,0]))),{type:'image/webp',w:4,h:2});
});
test('APNG and animated WebP are rejected before decoding', () => {
  assert.throws(() => B.inspect(png(ihdr(),chunk('acTL'),px,end)),/Animated/);
  assert.throws(() => B.inspect(webp('ANIM',Buffer.alloc(6))),/Animated/);
  assert.throws(() => B.inspect(webp('VP8X',Buffer.from([2,0,0,0,0,0,0,0,0,0]))),/Animated/);
});
test('rejects non-images and URL-bearing SVG regardless of file extension', () => {
  for (const invalid of ['GIF89a','<svg><image href="file:x"/></svg>','data:image/png','']) {
    assert.throws(() => B.inspect(Buffer.from(invalid)),/still PNG/);
  }
});
test('limits stop oversized inputs before raster allocation', () => {
  assert.doesNotThrow(() => B.validSize(4000,3000));
  assert.throws(() => B.inspect(png(ihdr(4000,3001),px,end)),/megapixels/);
  assert.throws(() => B.inspect(png(ihdr(8193,1),px,end)),/megapixels/);
  assert.throws(() => B.inspect(png(ihdr(0,1),px,end)),/megapixels/);
  assert.throws(() => B.inspect(Buffer.alloc(24*1024*1024+1)),/24 MiB/);
});
test('PNG checksum agrees with the standard test vector', () => {
  assert.equal(B.crc32(Buffer.from('123456789')),0xcbf43926);
});
test('allowlist drops text, metadata, thumbnails and auxiliary chunks', () => {
  const raw = png(ihdr(),meta,chunk('eXIf',Buffer.from('GPS')),chunk('pHYs',Buffer.alloc(9)),px,chunk('iTXt'),end);
  assert.deepEqual(Buffer.concat(B.cleanPNG(raw,1,1)),png(ihdr(),px,end));
});
test('PNG output checker fails closed on dimensions, palette, extra critical chunks and trailing data', () => {
  for (const file of [png(ihdr(2,1),px,end),png(ihdr(1,1,3),px,end), png(ihdr(),chunk('AAAA'),px,end),
    png(ihdr(),px,end,meta),png(ihdr(),px),png(ihdr(),end),png(px,end),png(ihdr(),ihdr(),px,end)]) {
    assert.throws(() => B.cleanPNG(file,1,1),/structure/);
  }
});
test('a corrupt byte in any PNG output chunk fails closed', () => {
  for(let i=0;i<png1.length;i++){
    const bad = Buffer.from(png1); bad[i] ^= 0x80;
    assert.throws(() => B.cleanPNG(bad,1,1),/structure/);
  }
});
