// Downscale a Radiance .hdr (RGBE) by 2x with a box filter in linear space.
// Usage: node scripts/hdr-downscale.mjs in.hdr out.hdr
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inPath, outPath] = process.argv;
const buf = readFileSync(inPath);

// --- header ---
let p = 0;
const line = () => { const s = p; while (buf[p] !== 0x0a) p++; return buf.toString('latin1', s, p++); };
const header = [];
for (let l = line(); l !== ''; l = line()) header.push(l);
const [, hs, , ws] = line().trim().split(/\s+/);
const H = +hs, W = +ws;

// --- decode (new-style RLE scanlines) to float RGB ---
const img = new Float32Array(W * H * 3);
const scan = new Uint8Array(W * 4);
for (let y = 0; y < H; y++) {
  if (buf[p] !== 2 || buf[p + 1] !== 2 || ((buf[p + 2] << 8) | buf[p + 3]) !== W) throw new Error('unsupported scanline at ' + y);
  p += 4;
  for (let c = 0; c < 4; c++) {
    let x = 0;
    while (x < W) {
      let n = buf[p++];
      if (n > 128) { n -= 128; const v = buf[p++]; while (n--) scan[c * W + x++] = v; }
      else while (n--) scan[c * W + x++] = buf[p++];
    }
  }
  for (let x = 0; x < W; x++) {
    const e = scan[3 * W + x], f = e ? Math.pow(2, e - 136) : 0, o = (y * W + x) * 3;
    img[o] = scan[x] * f; img[o + 1] = scan[W + x] * f; img[o + 2] = scan[2 * W + x] * f;
  }
}

// --- 2x box downscale ---
const w = W >> 1, h = H >> 1;
const out = [];
const enc = Buffer.from(`#?RADIANCE\n# 2x downscale of ${inPath.split('/').pop()}\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`, 'latin1');
out.push(enc);
const row = new Uint8Array(w * 4);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const o = ((2 * y + dy) * W + 2 * x + dx) * 3;
      r += img[o]; g += img[o + 1]; b += img[o + 2];
    }
    r /= 4; g /= 4; b /= 4;
    const m = Math.max(r, g, b);
    if (m < 1e-32) { row[x] = row[w + x] = row[2 * w + x] = row[3 * w + x] = 0; continue; }
    const e = Math.ceil(Math.log2(m) + 1e-9);
    const s = 256 / Math.pow(2, e);
    row[x] = Math.min(255, r * s); row[w + x] = Math.min(255, g * s); row[2 * w + x] = Math.min(255, b * s); row[3 * w + x] = e + 128;
  }
  // RLE encode each channel
  const bytes = [2, 2, w >> 8, w & 255];
  for (let c = 0; c < 4; c++) {
    const ch = row.subarray(c * w, c * w + w);
    let i = 0;
    while (i < w) {
      let run = 1;
      while (i + run < w && run < 127 && ch[i + run] === ch[i]) run++;
      if (run >= 4) { bytes.push(128 + run, ch[i]); i += run; continue; }
      let j = i; // literal block until a run of 4 starts
      while (j < w && j - i < 128 && !(j + 3 < w && ch[j] === ch[j + 1] && ch[j] === ch[j + 2] && ch[j] === ch[j + 3])) j++;
      bytes.push(j - i, ...ch.subarray(i, j));
      i = j;
    }
  }
  out.push(Buffer.from(bytes));
}
writeFileSync(outPath, Buffer.concat(out));
console.log(`${inPath} ${W}x${H} -> ${outPath} ${w}x${h}`);
