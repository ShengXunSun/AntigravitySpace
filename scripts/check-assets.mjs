import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const root = resolve(process.cwd(), 'web', 'public', 'assets', 'companion');

function readPngAlpha(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error(`${filePath}: missing PNG signature`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  if (colorType !== 6 || bitDepth !== 8) {
    throw new Error(`${filePath}: expected 8-bit RGBA (colorType 6), got colorType=${colorType} bitDepth=${bitDepth}`);
  }
  const idats = [];
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idats.push(buf.subarray(offset + 8, offset + 8 + length));
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idats));
  const bpp = 4;
  const stride = width * bpp;
  const decoded = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? decoded[y * stride + x - bpp] : 0;
      const u = y > 0 ? decoded[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? decoded[(y - 1) * stride + x - bpp] : 0;
      let val = v;
      if (filter === 1) val = (v + a) & 255;
      else if (filter === 2) val = (v + u) & 255;
      else if (filter === 3) val = (v + ((a + u) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + u - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - u);
        const pc = Math.abs(p - c);
        val = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c)) & 255;
      }
      decoded[y * stride + x] = val;
    }
  }
  let transparent = 0;
  for (let i = 3; i < decoded.length; i += 4) {
    if (decoded[i] === 0) transparent += 1;
  }
  return { width, height, colorType, transparentPct: (transparent / (width * height)) * 100 };
}

function readJpegSize(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new Error(`${filePath}: missing JPEG SOI marker`);
  }
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    const len = buf.readUInt16BE(offset + 2);
    offset += 2 + len;
  }
  throw new Error(`${filePath}: could not locate JPEG SOF marker`);
}

const checks = [
  { name: 'kotone-default.png', kind: 'png', maxBytes: 3 * 1024 * 1024, minTransparentPct: 15 },
  { name: 'dorm-day.jpg', kind: 'jpg', maxBytes: 2 * 1024 * 1024 },
  { name: 'dorm-night.jpg', kind: 'jpg', maxBytes: 2 * 1024 * 1024 },
];

for (const item of checks) {
  const full = resolve(root, item.name);
  const bytes = statSync(full).size;
  if (bytes > item.maxBytes) {
    throw new Error(`${item.name}: ${bytes} bytes exceeds limit ${item.maxBytes}`);
  }
  if (item.kind === 'png') {
    const info = readPngAlpha(full);
    if (info.transparentPct < item.minTransparentPct) {
      throw new Error(`${item.name}: transparentPct=${info.transparentPct.toFixed(2)}% below ${item.minTransparentPct}%`);
    }
    console.log(`OK ${item.name} ${info.width}x${info.height} RGBA colorType=${info.colorType} transparent=${info.transparentPct.toFixed(2)}% bytes=${bytes}`);
  } else {
    const info = readJpegSize(full);
    console.log(`OK ${item.name} ${info.width}x${info.height} JPEG bytes=${bytes}`);
  }
}
