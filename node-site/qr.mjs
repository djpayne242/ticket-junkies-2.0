// Self-contained QR Code generator (byte mode, error correction level M, versions 1–10)
// plus PNG and SVG renderers. No external dependencies.
import zlib from 'node:zlib';
import fs from 'node:fs';

// v3.0.14: error correction level H (30 %) so the TicketJunkies logo can sit in the middle; level M (no logo) only when the text is too long for H
const ECL = {
  H: { ecc: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28], blocks: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8], fmt: 2 },
  M: { ecc: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], blocks: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5], fmt: 0 },
};

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}
function rsDivisor(degree) {
  const r = new Array(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = gfMul(r[j], root);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return r;
}
function rsRemainder(data, divisor) {
  const r = divisor.map(() => 0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    divisor.forEach((c, i) => { r[i] ^= gfMul(c, f); });
  }
  return r;
}
function rawDataModules(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (ver >= 7) r -= 36;
  }
  return r;
}
const dataCodewords = (ver, E) => Math.floor(rawDataModules(ver) / 8) - E.ecc[ver] * E.blocks[ver];
function alignmentPositions(ver) {
  if (ver === 1) return [];
  const num = Math.floor(ver / 7) + 2;
  const step = Math.ceil((ver * 4 + 4) / (num * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < num; pos -= step) result.splice(1, 0, pos);
  return result;
}
const bit = (x, i) => ((x >>> i) & 1) !== 0;

/** QR matrix (boolean[][]). The array also carries .ecl ('H' or 'M'); only 'H' codes get the logo. */
export function qrMatrix(text, level) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  const fits = (E) => { for (let v = 1; v <= 10; v++) if (4 + (v <= 9 ? 8 : 16) + bytes.length * 8 <= dataCodewords(v, E) * 8) return v; return 0; };
  let eclKey = level === 'M' ? 'M' : 'H';
  if (!fits(ECL[eclKey])) eclKey = 'M';
  const E = ECL[eclKey];
  const ver = fits(E);
  if (!ver) throw new Error('QR payload too long');

  // --- data bit stream ---
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const capBits = dataCodewords(ver, E) * 8;
  push(0, Math.min(4, capBits - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // --- error correction + interleave ---
  const numBlocks = E.blocks[ver];
  const eccLen = E.ecc[ver];
  const rawCodewords = Math.floor(rawDataModules(ver) / 8);
  const numShort = numBlocks - (rawCodewords % numBlocks);
  const shortLen = Math.floor(rawCodewords / numBlocks);
  const div = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const len = shortLen - eccLen + (i < numShort ? 0 : 1);
    const dat = data.slice(k, k + len);
    k += len;
    const ecc = rsRemainder(dat, div);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const codewords = [];
  for (let i = 0; i < blocks[0].length; i++) {
    blocks.forEach((blk, j) => { if (i !== shortLen - eccLen || j >= numShort) codewords.push(blk[i]); });
  }

  // --- module grid ---
  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const setF = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true; };

  for (let i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      const x = cx + dx, y = cy + dy;
      if (x >= 0 && x < size && y >= 0 && y < size) setF(x, y, d !== 2 && d !== 4);
    }
  }
  const ap = alignmentPositions(ver);
  const last = ap.length - 1;
  for (let i = 0; i < ap.length; i++) for (let j = 0; j < ap.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setF(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const drawFormat = (mask) => {
    const d = (E.fmt << 3) | mask;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((d << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) setF(8, i, bit(b, i));
    setF(8, 7, bit(b, 6)); setF(8, 8, bit(b, 7)); setF(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) setF(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) setF(8, size - 15 + i, bit(b, i));
    setF(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), c = Math.floor(i / 3);
      setF(a, c, bit(b, i)); setF(c, a, bit(b, i));
    }
  }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const up = ((right + 1) & 2) === 0;
      const y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < codewords.length * 8) { mod[y][x] = bit(codewords[i >>> 3], 7 - (i & 7)); i++; }
    }
  }

  // --- masking: pick lowest penalty ---
  const maskFn = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const applyMask = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && maskFn[m](x, y)) mod[y][x] = !mod[y][x]; };
  const penalty = () => {
    let p = 0, dark = 0;
    for (let a = 0; a < size; a++) {
      for (const horiz of [true, false]) {
        let run = 1;
        for (let b = 1; b < size; b++) {
          const cur = horiz ? mod[a][b] : mod[b][a];
          const prev = horiz ? mod[a][b - 1] : mod[b - 1][a];
          if (cur === prev) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
        }
      }
    }
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = mod[y][x];
      if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
    }
    for (const row of mod) for (const c of row) if (c) dark++;
    p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return p;
  };
  let best = 0, bestP = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(m); drawFormat(m);
    const p = penalty();
    if (p < bestP) { bestP = p; best = m; }
    applyMask(m);
  }
  applyMask(best); drawFormat(best);
  mod.ecl = eclKey;
  return mod;
}

// ---------- logo in the middle ----------
let LOGO = null;
/** The TicketJunkies logo (qr-logo.json): { w, h, rgba (raw), png (Buffer) }, or null if the file is missing. */
export function qrLogo() {
  if (LOGO === null) {
    try { const j = JSON.parse(fs.readFileSync(new URL('./qr-logo.json', import.meta.url), 'utf8')); LOGO = { w: j.w, h: j.h, rgba: zlib.inflateSync(Buffer.from(j.rgba, 'base64')), png: Buffer.from(j.png, 'base64') }; }
    catch { LOGO = false; }
  }
  return LOGO || null;
}
/** The square (in modules, from the top-left of the code) kept white for the logo, or null when this code has no logo. */
export function qrLogoBox(m) {
  if (!m || m.ecl !== 'H' || !qrLogo()) return null;
  const n = m.length; let s = Math.round(n * 0.24); if ((n - s) % 2) s++;
  return { x: (n - s) / 2, y: (n - s) / 2, s, pad: 0.45 };
}

// ---------- renderers ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** RGB pixels of the code (with the logo in the middle): { px, rgb } */
export function qrRgb(text, scale = 8, margin = 4) {
  const m = qrMatrix(text);
  const n = m.length;
  const px = (n + margin * 2) * scale;
  const rgb = Buffer.alloc(px * px * 3, 255);
  const box = qrLogoBox(m), L = box && qrLogo();
  for (let y = 0; y < px; y++) {
    const my = Math.floor(y / scale) - margin;
    for (let x = 0; x < px; x++) {
      const mx = Math.floor(x / scale) - margin;
      if (box && mx >= box.x && mx < box.x + box.s && my >= box.y && my < box.y + box.s) continue;
      if (my >= 0 && my < n && mx >= 0 && mx < n && m[my][mx]) rgb.fill(0, (y * px + x) * 3, (y * px + x) * 3 + 3);
    }
  }
  if (box) {
    const x0 = (margin + box.x + box.pad) * scale, y0 = (margin + box.y + box.pad) * scale, side = (box.s - box.pad * 2) * scale;
    for (let y = Math.floor(y0); y < Math.ceil(y0 + side); y++) for (let x = Math.floor(x0); x < Math.ceil(x0 + side); x++) {
      const lx = Math.min(L.w - 1, Math.max(0, Math.floor(((x + 0.5 - x0) / side) * L.w))), ly = Math.min(L.h - 1, Math.max(0, Math.floor(((y + 0.5 - y0) / side) * L.h)));
      const li = (ly * L.w + lx) * 4, a = L.rgba[li + 3] / 255, o = (y * px + x) * 3;
      for (let k = 0; k < 3; k++) rgb[o + k] = Math.round(L.rgba[li + k] * a + 255 * (1 - a));
    }
  }
  return { px, rgb };
}
export function qrPng(text, scale = 8, margin = 4) {
  const { px, rgb } = qrRgb(text, scale, margin);
  const raw = Buffer.alloc((px * 3 + 1) * px);
  for (let y = 0; y < px; y++) rgb.copy(raw, y * (px * 3 + 1) + 1, y * px * 3, (y + 1) * px * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(px, 0); ihdr.writeUInt32BE(px, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function qrSvg(text, margin = 4) {
  const m = qrMatrix(text);
  const n = m.length + margin * 2;
  const box = qrLogoBox(m);
  let path = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark && !(box && x >= box.x && x < box.x + box.s && y >= box.y && y < box.y + box.s)) path += `M${x + margin} ${y + margin}h1v1h-1z`; }));
  const logo = box ? `<image x="${margin + box.x + box.pad}" y="${margin + box.y + box.pad}" width="${box.s - box.pad * 2}" height="${box.s - box.pad * 2}" href="data:image/png;base64,${qrLogo().png.toString('base64')}" preserveAspectRatio="xMidYMid meet"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${path}" fill="#000"/>${logo}</svg>`;
}
