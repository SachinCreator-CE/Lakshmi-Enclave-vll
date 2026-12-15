// Baseline JPEG encoder (sequential DCT, Huffman), pure JavaScript, no dependencies.
// encodeJPEG(rgb, w, h, quality = 82) -> Buffer
//   rgb: Uint8Array (or Buffer) of w*h*3 bytes, row 0 at the top.
//   Output: JFIF, 3 components YCbCr, 4:2:0 chroma subsampling, IJG-scaled
//   standard quantisation tables, standard (Annex K) Huffman tables.
// Deterministic: same input always gives the same bytes.

// ---- standard tables (natural / row-major order) ----
const STD_LUMA_Q = [
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];
const STD_CHROMA_Q = [
  17, 18, 24, 47, 99, 99, 99, 99,
  18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99,
];
// ZIGZAG[k] = natural index of the k-th coefficient in zigzag order
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10,
  17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34,
  27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46,
  53, 60, 61, 54, 47, 55, 62, 63,
];

const DC_LUMA_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_LUMA_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const DC_CHROMA_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_CHROMA_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_LUMA_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_LUMA_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];
const AC_CHROMA_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const AC_CHROMA_VALS = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
  0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26,
  0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5,
  0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
  0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
];

// Build symbol -> {code, length} lookup (canonical Huffman, JPEG Annex C).
function buildHuff(bits, vals) {
  const code = new Uint16Array(256);
  const size = new Uint8Array(256);
  let c = 0, k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < bits[len - 1]; i++) {
      const sym = vals[k++];
      code[sym] = c;
      size[sym] = len;
      c++;
    }
    c <<= 1;
  }
  return { code, size };
}
const H_DC_L = buildHuff(DC_LUMA_BITS, DC_LUMA_VALS);
const H_AC_L = buildHuff(AC_LUMA_BITS, AC_LUMA_VALS);
const H_DC_C = buildHuff(DC_CHROMA_BITS, DC_CHROMA_VALS);
const H_AC_C = buildHuff(AC_CHROMA_BITS, AC_CHROMA_VALS);

// DCT basis: COS[u*8+x] = C(u)/2 * cos((2x+1) u pi / 16)
const COS = new Float64Array(64);
for (let u = 0; u < 8; u++) {
  const cu = u === 0 ? Math.SQRT1_2 : 1;
  for (let x = 0; x < 8; x++) COS[u * 8 + x] = (cu / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
}

function scaledQuant(std, quality) {
  let q = quality == null ? 82 : Math.round(Number(quality));
  if (!Number.isFinite(q)) q = 82; // null/NaN/garbage -> the default, not silently quality 1
  if (q < 1) q = 1;
  if (q > 100) q = 100;
  const s = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q;
  const out = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    let v = Math.floor((std[i] * s + 50) / 100);
    if (v < 1) v = 1;
    if (v > 255) v = 255;
    out[i] = v;
  }
  return out;
}

// ---- output byte buffer + entropy bit writer ----
class Out {
  constructor(cap) {
    this.buf = new Uint8Array(cap);
    this.pos = 0;
    this.acc = 0; // bit accumulator (up to 24+ bits held)
    this.nbits = 0;
  }
  ensure(n) {
    if (this.pos + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.pos + n) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.pos));
    this.buf = nb;
  }
  byte(b) { this.ensure(1); this.buf[this.pos++] = b; }
  word(w) { this.ensure(2); this.buf[this.pos++] = (w >> 8) & 255; this.buf[this.pos++] = w & 255; }
  bytes(arr) { this.ensure(arr.length); for (let i = 0; i < arr.length; i++) this.buf[this.pos++] = arr[i]; }
  // write `len` bits (len <= 16) of `val`, MSB first, with 0xFF byte stuffing
  bits(val, len) {
    if (len === 0) return;
    this.acc = (this.acc << len) | (val & ((1 << len) - 1));
    this.nbits += len;
    while (this.nbits >= 8) {
      const b = (this.acc >>> (this.nbits - 8)) & 255;
      this.ensure(2);
      this.buf[this.pos++] = b;
      if (b === 0xff) this.buf[this.pos++] = 0;
      this.nbits -= 8;
    }
    this.acc &= (1 << this.nbits) - 1;
  }
  flushBits() {
    // pad the final partial byte with 1-bits (as libjpeg does)
    if (this.nbits > 0) this.bits((1 << (8 - this.nbits)) - 1, 8 - this.nbits);
  }
}

function writeDHT(out, cls, id, bits, vals) {
  out.word(0xffc4);
  out.word(2 + 1 + 16 + vals.length);
  out.byte((cls << 4) | id);
  out.bytes(bits);
  out.bytes(vals);
}

/**
 * Encode an RGB image as a baseline JFIF JPEG (YCbCr 4:2:0).
 * @param {Uint8Array} rgb  w*h*3 bytes, row-major, row 0 at top
 * @param {number} w        width  (positive integer, <= 65535)
 * @param {number} h        height (positive integer, <= 65535)
 * @param {number} [quality=82] 1..100, IJG scaling of the standard tables
 * @returns {Buffer}
 */
export function encodeJPEG(rgb, w, h, quality = 82) {
  if (!Number.isInteger(w) || !Number.isInteger(h)) throw new Error(`encodeJPEG: size must be integers, got ${w}x${h}`);
  if (w < 1 || h < 1 || w > 65535 || h > 65535) throw new Error(`encodeJPEG: bad size ${w}x${h}`);
  if (!rgb || rgb.length < w * h * 3) throw new Error(`encodeJPEG: rgb needs ${w * h * 3} bytes, got ${rgb ? rgb.length : 0}`);

  const qL = scaledQuant(STD_LUMA_Q, quality);
  const qC = scaledQuant(STD_CHROMA_Q, quality);
  // reciprocal divisors (COS below is the exact JPEG FDCT, so no extra scale is needed)
  const fqL = new Float64Array(64), fqC = new Float64Array(64);
  for (let i = 0; i < 64; i++) { fqL[i] = 1 / qL[i]; fqC[i] = 1 / qC[i]; }

  // ---- colour conversion into padded planes (edge pixels repeated) ----
  const mcuX = Math.ceil(w / 16), mcuY = Math.ceil(h / 16);
  const PW = mcuX * 16, PH = mcuY * 16;
  const Y = new Float32Array(PW * PH);
  const Cb = new Float32Array(PW * PH);
  const Cr = new Float32Array(PW * PH);
  for (let y = 0; y < PH; y++) {
    const sy = y < h ? y : h - 1;
    const row = sy * w * 3;
    const prow = y * PW;
    for (let x = 0; x < w; x++) {
      const i = row + x * 3;
      const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
      const p = prow + x;
      Y[p] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
      Cb[p] = -0.168735892 * r - 0.331264108 * g + 0.5 * b;
      Cr[p] = 0.5 * r - 0.418687589 * g - 0.081312411 * b;
    }
    const last = prow + w - 1;
    for (let x = w; x < PW; x++) { Y[prow + x] = Y[last]; Cb[prow + x] = Cb[last]; Cr[prow + x] = Cr[last]; }
  }
  // 2x2 box-filter chroma subsampling
  const CW = PW >> 1, CH = PH >> 1;
  const Cb2 = new Float32Array(CW * CH), Cr2 = new Float32Array(CW * CH);
  for (let y = 0; y < CH; y++) {
    const r0 = 2 * y * PW, r1 = r0 + PW;
    for (let x = 0; x < CW; x++) {
      const a = r0 + 2 * x, b = r1 + 2 * x;
      Cb2[y * CW + x] = (Cb[a] + Cb[a + 1] + Cb[b] + Cb[b + 1]) * 0.25;
      Cr2[y * CW + x] = (Cr[a] + Cr[a + 1] + Cr[b] + Cr[b + 1]) * 0.25;
    }
  }

  // ---- headers ----
  const out = new Out(Math.max(4096, (w * h) >> 1));
  out.word(0xffd8); // SOI
  // APP0 JFIF 1.01, aspect 1:1, no thumbnail
  out.word(0xffe0); out.word(16);
  out.bytes([0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0]); out.word(1); out.word(1); out.byte(0); out.byte(0);
  // DQT (8-bit, zigzag order)
  out.word(0xffdb); out.word(2 + 2 * 65);
  out.byte(0); for (let k = 0; k < 64; k++) out.byte(qL[ZIGZAG[k]]);
  out.byte(1); for (let k = 0; k < 64; k++) out.byte(qC[ZIGZAG[k]]);
  // SOF0 baseline
  out.word(0xffc0); out.word(8 + 3 * 3);
  out.byte(8); out.word(h); out.word(w); out.byte(3);
  out.byte(1); out.byte(0x22); out.byte(0); // Y  2x2, Q0
  out.byte(2); out.byte(0x11); out.byte(1); // Cb 1x1, Q1
  out.byte(3); out.byte(0x11); out.byte(1); // Cr 1x1, Q1
  // DHT
  writeDHT(out, 0, 0, DC_LUMA_BITS, DC_LUMA_VALS);
  writeDHT(out, 1, 0, AC_LUMA_BITS, AC_LUMA_VALS);
  writeDHT(out, 0, 1, DC_CHROMA_BITS, DC_CHROMA_VALS);
  writeDHT(out, 1, 1, AC_CHROMA_BITS, AC_CHROMA_VALS);
  // SOS
  out.word(0xffda); out.word(6 + 2 * 3); out.byte(3);
  out.byte(1); out.byte(0x00);
  out.byte(2); out.byte(0x11);
  out.byte(3); out.byte(0x11);
  out.byte(0); out.byte(63); out.byte(0);

  // ---- entropy-coded data ----
  const tmp = new Float64Array(64);
  const coefNat = new Int32Array(64); // natural order
  const coef = new Int32Array(64); // zigzag order

  // FDCT + quantise one 8x8 block from plane at (bx,by) with stride; returns zigzag ints in coef
  function fdctQuant(plane, stride, ox, oy, fq) {
    // rows: tmp[y*8+u] = sum_x COS[u,x] * p[y,x]
    for (let y = 0; y < 8; y++) {
      const base = (oy + y) * stride + ox;
      const p0 = plane[base], p1 = plane[base + 1], p2 = plane[base + 2], p3 = plane[base + 3];
      const p4 = plane[base + 4], p5 = plane[base + 5], p6 = plane[base + 6], p7 = plane[base + 7];
      for (let u = 0; u < 8; u++) {
        const c = u * 8;
        tmp[y * 8 + u] = COS[c] * p0 + COS[c + 1] * p1 + COS[c + 2] * p2 + COS[c + 3] * p3 +
          COS[c + 4] * p4 + COS[c + 5] * p5 + COS[c + 6] * p6 + COS[c + 7] * p7;
      }
    }
    // columns: F[v*8+u] = sum_y COS[v,y] * tmp[y,u]
    for (let u = 0; u < 8; u++) {
      const t0 = tmp[u], t1 = tmp[8 + u], t2 = tmp[16 + u], t3 = tmp[24 + u];
      const t4 = tmp[32 + u], t5 = tmp[40 + u], t6 = tmp[48 + u], t7 = tmp[56 + u];
      for (let v = 0; v < 8; v++) {
        const c = v * 8;
        const F = COS[c] * t0 + COS[c + 1] * t1 + COS[c + 2] * t2 + COS[c + 3] * t3 +
          COS[c + 4] * t4 + COS[c + 5] * t5 + COS[c + 6] * t6 + COS[c + 7] * t7;
        const n = v * 8 + u;
        const qv = F * fq[n];
        // round half away from zero
        coefNat[n] = qv < 0 ? -Math.floor(-qv + 0.5) : Math.floor(qv + 0.5);
      }
    }
    for (let k = 0; k < 64; k++) coef[k] = coefNat[ZIGZAG[k]];
  }

  function encodeBlock(prevDC, dcH, acH) {
    // DC
    const diff = coef[0] - prevDC;
    let a = diff < 0 ? -diff : diff;
    let nb = 0;
    while (a) { nb++; a >>= 1; }
    out.bits(dcH.code[nb], dcH.size[nb]);
    if (nb) out.bits(diff < 0 ? diff - 1 : diff, nb);
    // AC
    let run = 0;
    let lastNZ = 63;
    while (lastNZ > 0 && coef[lastNZ] === 0) lastNZ--;
    for (let k = 1; k <= lastNZ; k++) {
      const v = coef[k];
      if (v === 0) { run++; continue; }
      while (run > 15) { out.bits(acH.code[0xf0], acH.size[0xf0]); run -= 16; }
      let av = v < 0 ? -v : v;
      let s = 0;
      while (av) { s++; av >>= 1; }
      const sym = (run << 4) | s;
      out.bits(acH.code[sym], acH.size[sym]);
      out.bits(v < 0 ? v - 1 : v, s);
      run = 0;
    }
    if (lastNZ < 63) out.bits(acH.code[0x00], acH.size[0x00]); // EOB
    return coef[0];
  }

  let dcY = 0, dcCb = 0, dcCr = 0;
  for (let my = 0; my < mcuY; my++) {
    for (let mx = 0; mx < mcuX; mx++) {
      const x0 = mx * 16, y0 = my * 16;
      fdctQuant(Y, PW, x0, y0, fqL); dcY = encodeBlock(dcY, H_DC_L, H_AC_L);
      fdctQuant(Y, PW, x0 + 8, y0, fqL); dcY = encodeBlock(dcY, H_DC_L, H_AC_L);
      fdctQuant(Y, PW, x0, y0 + 8, fqL); dcY = encodeBlock(dcY, H_DC_L, H_AC_L);
      fdctQuant(Y, PW, x0 + 8, y0 + 8, fqL); dcY = encodeBlock(dcY, H_DC_L, H_AC_L);
      fdctQuant(Cb2, CW, mx * 8, my * 8, fqC); dcCb = encodeBlock(dcCb, H_DC_C, H_AC_C);
      fdctQuant(Cr2, CW, mx * 8, my * 8, fqC); dcCr = encodeBlock(dcCr, H_DC_C, H_AC_C);
    }
  }
  out.flushBits();
  out.word(0xffd9); // EOI
  const res = Buffer.allocUnsafeSlow(out.pos); // unpooled, exact size, fully overwritten below
  res.set(out.buf.subarray(0, out.pos));
  return res; // .buffer holds only the JPEG bytes
}

export default encodeJPEG;
