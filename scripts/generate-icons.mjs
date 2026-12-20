// Generates SomoCode's app icons (PNG + Windows ICO) from an inline vector mark.
// Usage: node scripts/generate-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, 'build');
const resourcesDir = path.join(root, 'resources');
fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(resourcesDir, { recursive: true });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffd98a"/>
      <stop offset="0.46" stop-color="#f5a623"/>
      <stop offset="1" stop-color="#cf6f0a"/>
    </linearGradient>
    <linearGradient id="s" x1="20" y1="16" x2="44" y2="48" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#2a1a08"/>
      <stop offset="1" stop-color="#100a03"/>
    </linearGradient>
    <radialGradient id="sheen" cx="0.28" cy="0.12" r="0.8">
      <stop offset="0" stop-color="#fff" stop-opacity="0.42"/>
      <stop offset="0.55" stop-color="#fff" stop-opacity="0.05"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.12"/>
    </radialGradient>
  </defs>
  <rect x="2.5" y="2.5" width="59" height="59" rx="17.5" fill="url(#g)"/>
  <rect x="2.5" y="2.5" width="59" height="59" rx="17.5" fill="url(#sheen)"/>
  <rect x="3.2" y="3.2" width="57.6" height="57.6" rx="16.8" fill="none" stroke="#fff" stroke-opacity="0.34" stroke-width="1.4"/>
  <path d="M40.5 21.5H27.2c-4.3 0-7.7 2.9-7.7 6.8 0 3.9 3.1 6.3 7.9 6.8l9.2.9c2.8.3 4.4 1.4 4.4 3.1 0 1.8-2 3-5.4 3H21.5"
    fill="none" stroke="url(#s)" stroke-width="7.4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="44.6" cy="41.8" r="3.8" fill="#fff4de"/>
  <circle cx="43.4" cy="40.5" r="1.25" fill="#fff" fill-opacity="0.9"/>
</svg>
`;

fs.writeFileSync(path.join(buildDir, 'icon.svg'), svg, 'utf8');
fs.writeFileSync(path.join(resourcesDir, 'icon.svg'), svg, 'utf8');

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = new Map();
for (const size of sizes) {
  const buf = await sharp(Buffer.from(svg), { density: 384 }).resize(size, size, { fit: 'contain' }).png({ compressionLevel: 9 }).toBuffer();
  pngs.set(size, buf);
}
fs.writeFileSync(path.join(resourcesDir, 'icon.png'), await sharp(Buffer.from(svg), { density: 384 }).resize(512, 512).png().toBuffer());
fs.writeFileSync(path.join(buildDir, 'icon.png'), await sharp(Buffer.from(svg), { density: 384 }).resize(512, 512).png().toBuffer());

async function makeIco(entries) {
  const images = [];
  for (const size of entries) {
    let data;
    if (size === 256) {
      data = pngs.get(size); // PNG-compressed 256px entry (supported since Vista).
    } else {
      const { data: rgba } = await sharp(pngs.get(size)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const andRow = Math.ceil(size / 32) * 4;
      const xor = Buffer.alloc(size * size * 4);
      // XOR bitmap is bottom-up BGRA.
      for (let y = 0; y < size; y++) {
        const srcRow = (size - 1 - y) * size * 4;
        const dstRow = y * size * 4;
        for (let x = 0; x < size; x++) {
          const s = srcRow + x * 4;
          const d = dstRow + x * 4;
          xor[d] = rgba[s + 2];
          xor[d + 1] = rgba[s + 1];
          xor[d + 2] = rgba[s];
          xor[d + 3] = rgba[s + 3];
        }
      }
      const andMask = Buffer.alloc(andRow * size);
      for (let y = 0; y < size; y++) {
        const srcRow = (size - 1 - y) * size * 4;
        for (let x = 0; x < size; x++) {
          if (rgba[srcRow + x * 4 + 3] < 8) {
            andMask[y * andRow + (x >> 3)] |= 0x80 >> (x & 7);
          }
        }
      }
      const header = Buffer.alloc(40);
      header.writeUInt32LE(40, 0);
      header.writeInt32LE(size, 4);
      header.writeInt32LE(size * 2, 8);
      header.writeUInt16LE(1, 12);
      header.writeUInt16LE(32, 14);
      header.writeUInt32LE(0, 16);
      header.writeUInt32LE(xor.length + andMask.length, 20);
      header.writeInt32LE(0, 24);
      header.writeInt32LE(0, 28);
      header.writeUInt32LE(0, 32);
      header.writeUInt32LE(0, 36);
      data = Buffer.concat([header, xor, andMask]);
    }
    images.push({ size, data });
  }
  const count = images.length;
  const dir = Buffer.alloc(6 + count * 16);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(count, 4);
  let offset = dir.length;
  images.forEach((img, i) => {
    const p = 6 + i * 16;
    dir.writeUInt8(img.size >= 256 ? 0 : img.size, p);
    dir.writeUInt8(img.size >= 256 ? 0 : img.size, p + 1);
    dir.writeUInt8(0, p + 2);
    dir.writeUInt8(0, p + 3);
    dir.writeUInt16LE(1, p + 4);
    dir.writeUInt16LE(32, p + 6);
    dir.writeUInt32LE(img.data.length, p + 8);
    dir.writeUInt32LE(offset, p + 12);
    offset += img.data.length;
  });
  return Buffer.concat([dir, ...images.map((i) => i.data)]);
}

const ico = await makeIco(sizes);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);
fs.writeFileSync(path.join(buildDir, 'installerIcon.ico'), ico);
fs.writeFileSync(path.join(buildDir, 'uninstallerIcon.ico'), ico);
console.log(`Generated icon.png (512px) and build/icon.ico (${sizes.join(', ')} px, ${ico.length} bytes)`);
