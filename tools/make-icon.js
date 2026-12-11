#!/usr/bin/env node
'use strict';

// Génère l'icône de l'application (build/icon.ico) et l'aperçu PNG du renderer.
// Aucune dépendance : rasterisation SDF avec suréchantillonnage 4x4.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZES = [16, 24, 32, 48, 64, 128, 256];
const SAMPLES = 4;
const OUT_DIR = path.join(__dirname, '..', 'build');
const PREVIEW = path.join(__dirname, '..', 'src', 'renderer', 'assets', 'icon.png');

const BACKGROUND_TOP = [0x16, 0x25, 0x30];
const BACKGROUND_BOTTOM = [0x09, 0x12, 0x18];
const BORDER = [0x22, 0x45, 0x59];
const PLAY_TOP = [0x3a, 0xd2, 0xff];
const PLAY_BOTTOM = [0x00, 0x9e, 0xd6];

function mix(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function roundedBoxDistance(x, y, cx, cy, halfX, halfY, radius) {
  const qx = Math.abs(x - cx) - halfX + radius;
  const qy = Math.abs(y - cy) - halfY + radius;
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - radius;
}

function insideTriangle(x, y, ax, ay, bx, by, cx, cy) {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNegative && hasPositive);
}

function sample(u, v) {
  const distance = roundedBoxDistance(u, v, 0.5, 0.5, 0.5, 0.5, 0.225);
  if (distance > 0) {
    return [0, 0, 0, 0];
  }

  let color = mix(BACKGROUND_TOP, BACKGROUND_BOTTOM, v);
  const glow = Math.max(0, 1 - Math.hypot(u - 0.28, v - 0.18) / 0.62);
  color = mix(color, [0x1d, 0x7f, 0xa8], glow * glow * 0.18);

  if (distance > -0.014) {
    const borderBlend = Math.min(1, (-distance) / 0.014);
    color = mix(BORDER, color, borderBlend);
  }

  if (insideTriangle(u, v, 0.405, 0.285, 0.405, 0.715, 0.705, 0.5)) {
    const playColor = mix(PLAY_TOP, PLAY_BOTTOM, Math.min(1, Math.max(0, (v - 0.285) / 0.43)));
    color = playColor;
  }

  return [color[0], color[1], color[2], 255];
}

function raster(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const step = 1 / (size * SAMPLES);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const u = (x * SAMPLES + sx + 0.5) * step;
          const v = (y * SAMPLES + sy + 0.5) * step;
          const pixel = sample(u, v);
          const alpha = pixel[3] / 255;
          r += pixel[0] * alpha;
          g += pixel[1] * alpha;
          b += pixel[2] * alpha;
          a += pixel[3];
        }
      }

      const count = SAMPLES * SAMPLES;
      const alpha = a / count;
      const offset = (y * size + x) * 4;

      if (alpha > 0) {
        const weight = a / 255;
        rgba[offset] = Math.round(r / weight);
        rgba[offset + 1] = Math.round(g / weight);
        rgba[offset + 2] = Math.round(b / weight);
        rgba[offset + 3] = Math.round(alpha);
      }
    }
  }

  return rgba;
}

function bmpEntry(rgba, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(size * size * 4, 20);

  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const src = ((size - 1 - y) * size + x) * 4;
      const dst = (y * size + x) * 4;
      pixels[dst] = rgba[src + 2];
      pixels[dst + 1] = rgba[src + 1];
      pixels[dst + 2] = rgba[src];
      pixels[dst + 3] = rgba[src + 3];
    }
  }

  const maskRow = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRow * size, 0);
  return Buffer.concat([header, pixels, mask]);
}

function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(16 * images.length);
  let offset = 6 + directory.length;
  const payloads = [];

  images.forEach((image, index) => {
    const entry = index * 16;
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, entry);
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, entry + 1);
    directory.writeUInt8(0, entry + 2);
    directory.writeUInt8(0, entry + 3);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(image.data.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += image.data.length;
    payloads.push(image.data);
  });

  return Buffer.concat([header, directory, ...payloads]);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function buildPng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.writeUInt8(8, 8);
  ihdr.writeUInt8(6, 9);
  ihdr.writeUInt8(0, 10);
  ihdr.writeUInt8(0, 11);
  ihdr.writeUInt8(0, 12);

  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(path.dirname(PREVIEW), { recursive: true });

const images = SIZES.map((size) => ({ size, data: bmpEntry(raster(size), size) }));
fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), buildIco(images));
fs.writeFileSync(PREVIEW, buildPng(raster(256), 256));

const ico = fs.statSync(path.join(OUT_DIR, 'icon.ico'));
console.log(`icon.ico : ${(ico.size / 1024).toFixed(1)} Ko (${SIZES.join(', ')})`);
console.log(`aperçu PNG : ${path.relative(process.cwd(), PREVIEW)}`);
