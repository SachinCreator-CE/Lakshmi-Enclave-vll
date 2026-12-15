// Toyota Fortuner Legender (2021+, India), the client's car: Pearl White with a gloss-black roof, pillars, spoiler and
// mirror caps. Drawn in a car frame F = { o, U, V, W } (U forward, V up, W to the car's right, origin on the ground under
// the middle of the car), metres. Plates are left blank.
import { loft, surface, ellipseRing, wheel, archBottom, section } from './car-kit.mjs';

export const SPEC = { name: 'Toyota Fortuner Legender', length: 4.795, width: 1.855, height: 1.835, wheelbase: 2.745, colour: 'Pearl White with gloss black roof' };

export const MATS = { // [name, sRGB colour, roughness, metalness, alpha, emissive colour]
  fortunerWhite: ['Fortuner pearl white', '#EEEFEB', 0.28, 0.1],
  fortunerBlack: ['Fortuner gloss black roof', '#0D0E10', 0.1, 0.35],
  fortunerGlass: ['Fortuner glass', '#2C3740', 0.04, 0.25],
  fortunerClad: ['Fortuner black cladding', '#1A1B1D', 0.72, 0],
  fortunerSilver: ['Fortuner silver trim', '#B9BCC0', 0.3, 0.85],
  fortunerRim: ['Fortuner machined alloy', '#D3D6D9', 0.24, 0.9],
  fortunerLens: ['Fortuner lamp lens', '#1F252B', 0.05, 0.3],
  fortunerGrille: ['Fortuner lower grille', '#0F1011', 0.75, 0],
  fortunerSlat: ['Fortuner grille slat', '#3B3E42', 0.25, 0.7],
  fortunerShut: ['Fortuner shut line', '#3A3C3E', 0.8, 0],
  fortunerTailLed: ['Fortuner tail LED', '#E3262D', 0.2, 0, 1, '#7A060A'],
  fortunerRefl: ['Fortuner reflector', '#B0141B', 0.3, 0],
};

// ---------------------------------------------------------------- dimensions
const HL = 2.3975, UF = 1.4575, UR = -1.2875, AX = 0.3875, TYW = 0.265, TRK = 0.7725, ARCH_R = 0.47;
const ARCHES = [{ u: UF, r: ARCH_R }, { u: UR, r: ARCH_R }];
const UFACE = 2.385, URFACE = -2.36, RCF = 0.2, RCR = 0.14, RBF = 0.22; // body face planes and plan corner radii
const BW = 0.898, BWT = 0.875;                                // body half width at sill and shoulder
const ROOF = 1.765;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = x => { const t = clamp(x); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => (a + b - Math.sqrt((a - b) * (a - b) + k * k)) / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const cornerC = (u, uEnd, R) => { // inward plan offset of a rounded end (front if uEnd > 0)
  const d = uEnd > 0 ? u - (uEnd - R) : (uEnd + R) - u;
  return d > 0 ? R - Math.sqrt(Math.max(0, R * R - d * d)) : 0;
};

// ---------------------------------------------------------------- rounded-rectangle sections
// p = { v0, v1, wb, wt, rt, rb, bulge, fc }: side line from (v0 + rb, wb) to (v1 - rt, wt), corner arcs, flat top and bottom.
// The side bulges out by `bulge`: a sine over the whole side, or, with fc (0-1 up the side line), a shoulder crease at fc
// (rounded below it, a straight tuck-in above it).
const bump = (p, f) => (p.fc == null ? Math.sin(Math.PI * f) : f < p.fc ? Math.sin(Math.PI / 2 * f / p.fc) : 1 - (f - p.fc) / (1 - p.fc));
// s in [0, 8): 0 right side, 1 top-right arc, 2 top, 3 top-left arc, 4 left side, 5 bottom-left arc, 6 bottom, 7 bottom-right arc.
function rr(p, s) {
  const k = Math.floor(s) % 8, f = s - Math.floor(s), { v0, v1, wb, wt, rt, rb } = p, bl = p.bulge || 0, H = Math.PI / 2;
  switch (k) {
    case 0: return [lerp(v0 + rb, v1 - rt, f), lerp(wb, wt, f) + bl * bump(p, f)];
    case 1: { const a = f * H; return [v1 - rt + rt * Math.sin(a), wt - rt + rt * Math.cos(a)]; }
    case 2: return [v1, lerp(wt - rt, -(wt - rt), f)];
    case 3: { const a = H + f * H; return [v1 - rt + rt * Math.sin(a), -(wt - rt) + rt * Math.cos(a)]; }
    case 4: return [lerp(v1 - rt, v0 + rb, f), -lerp(wt, wb, f) - bl * bump(p, 1 - f)];
    case 5: { const a = 2 * H + f * H; return [v0 + rb + rb * Math.sin(a), -(wb - rb) + rb * Math.cos(a)]; }
    case 6: return [v0, lerp(-(wb - rb), wb - rb, f)];
    default: { const a = 3 * H + f * H; return [v0 + rb + rb * Math.sin(a), wb - rb + rb * Math.cos(a)]; }
  }
}
const S_RING = [0, 0.25, 0.5, 0.75, 1, 1.33, 1.67, 2, 2.33, 2.67, 3, 3.33, 3.67, 4, 4.25, 4.5, 4.75, 5, 5.5, 6, 7, 7.5];
// Ring samples; with a crease, two samples close either side of it so the smooth normals keep the edge crisp.
function ringS(p) {
  if (p.fc == null) return S_RING;
  const c = p.fc, e = 0.004, top = S_RING.slice(4, 13), bot = S_RING.slice(17);
  return [0, c * 0.5, c - e, c + e, c + (1 - c) * 0.5, ...top, 4, 4 + (1 - c) * 0.5, 5 - c - e, 5 - c + e, 5 - c * 0.5, ...bot];
}
// The right side's half width at height v (side line or corner arcs).
function sideWAt(p, v) {
  const sT = p.v1 - p.rt, sB = p.v0 + p.rb;
  if (v >= sT) { const d = Math.min(v - sT, p.rt); return p.wt - p.rt + Math.sqrt(Math.max(0, p.rt * p.rt - d * d)); }
  if (v <= sB) { const d = Math.min(sB - v, p.rb); return p.wb - p.rb + Math.sqrt(Math.max(0, p.rb * p.rb - d * d)); }
  const f = (v - sB) / (sT - sB); return lerp(p.wb, p.wt, f) + (p.bulge || 0) * bump(p, f);
}
// The top's height at half width w (flat top or corner arcs).
function topVAt(p, w) {
  const a = Math.abs(w) - (p.wt - p.rt); if (a <= 0) return p.v1;
  const d = Math.min(a, p.rt); return p.v1 - p.rt + Math.sqrt(Math.max(0, p.rt * p.rt - d * d));
}
function rrLoft(api, mat, F, pFn, stations, duFn = null) {
  loft(api, mat, F, stations.map(u => {
    const p = pFn(u);
    return { u, pts: ringS(p).map(s => { const [v, w] = rr(p, s); return [v, w, duFn ? duFn(u, v) : 0]; }) };
  }), { capStart: false, capEnd: false });
  const n = stations.length;
  capGrid(api, mat, F, pFn, stations[0], Math.sign(stations[0] - stations[1]), duFn);
  capGrid(api, mat, F, pFn, stations[n - 1], Math.sign(stations[n - 1] - stations[n - 2]), duFn);
}
// An end cap as a fine grid (small triangles keep overlays in front of it, even in an affine depth rasteriser).
function capGrid(api, mat, F, pFn, u, sign, duFn, M = 8, K = 6) {
  const p = pFn(u), rows = range(p.v0, p.v1, M).map(v => { const wv = Math.max(0, sideWAt(p, v) - 0.0005); return range(-wv, wv, K).map(w => [u + (duFn ? duFn(u, v) : 0), v, w]); });
  surface(api, mat, F, rows, [u - sign * 0.5, (p.v0 + p.v1) / 2, 0]);
}

// ---------------------------------------------------------------- body lines
function lowerTop(u) { // top of the lower (white) body: bonnet, belt with the rear-quarter kink
  if (u >= 0.93) { const b = lerp(1.17, 1.07, (u - 0.93) / 1.37); return u > 2.3 ? b - 0.022 * ((u - 2.3) / 0.085) ** 2 : b; }
  const belt = lerp(1.17, 1.205, (0.93 - u) / 1.73);
  return u > -0.8 ? belt : lerp(1.205, 1.29, smooth((-0.8 - u) / 0.25));
}
const lowerP = u => {
  const c = cornerC(u, UFACE, RCF) + cornerC(u, URFACE, RCR);
  let v0 = archBottom(u, ARCHES, 0.47, AX);
  if (u > UF + ARCH_R || u < UR - ARCH_R) v0 = 0.52;
  const v1 = lowerTop(u), crease = 0.995 - 0.012 * u, fc = clamp((crease - v0 - 0.06) / (v1 - v0 - 0.12), 0.25, 0.8);
  return { v0, v1, wb: BW - c, wt: BWT - c, rt: 0.06, rb: 0.06, bulge: 0.032, fc };
};
function roofV(u) {
  const flat = ROOF - 0.015 * clamp((-u - 0.3) / 1.8);
  const ws = 1.175 + 0.8 * (0.93 - u);
  return smin(flat, ws, 0.05);
}
const cabRear = u => (u < -2.15 ? 0.07 * (1 - Math.sqrt(Math.max(0, 1 - ((-2.15 - u) / 0.18) ** 2))) : 0);
const cabP = u => {
  const belt = lowerTop(u), v1 = roofV(u), v0 = belt - 0.07, ws = clamp((u - 0.12) / 0.81), c = cabRear(u);
  return { v0, v1, wb: 0.855 - c, wt: 0.70 + 0.11 * ws - c, rt: Math.min(0.13, (v1 - v0) * 0.45), rb: 0.02, bulge: 0 };
};
const RAKE = 0.11;
const cabDu = (u, v) => { const g = clamp((-1.95 - u) / 0.38); if (!g) return 0; const b = lowerTop(u), r = roofV(u); return RAKE * g * (v - b) / (r - b); };

const fbP = u => { const c = cornerC(u, HL, RBF); return { v0: 0.38, v1: 0.80, wb: 0.895 - c, wt: 0.912 - c, rt: 0.03, rb: 0.06, bulge: 0 }; };
const rbP = u => { const c = cornerC(u, -HL, 0.22); return { v0: 0.43, v1: 0.71, wb: 0.895 - c, wt: 0.912 - c, rt: 0.03, rb: 0.05, bulge: 0 }; };

// ---------------------------------------------------------------- helpers
const range = (a, b, n) => [...Array(n + 1)].map((_, k) => a + (b - a) * k / n);
const cornerStations = (uEnd, R, n) => { const s = Math.sign(uEnd); return range(0, Math.PI / 2, n).map(f => uEnd - s * R + s * R * Math.cos(f)); };
const faceF = (api, F, u0) => api.turn(api.frame(F, u0, 0, 0), 'V', Math.PI / 2);   // U' = -W, V, W' = +U (out of the front)
const rearF = (api, F, u0) => api.turn(api.frame(F, u0, 0, 0), 'V', -Math.PI / 2);  // U' = +W, V, W' = -U (out of the back)
// Convex polygon [[w, v]] standing on a face plane at u0 (front if u0 > 0), from d0 to d1 out of the face.
function facePoly(api, mat, F, u0, pts, d0, d1) {
  const Fr = u0 > 0 ? faceF(api, F, u0) : rearF(api, F, u0), P = pts.map(([w, v]) => [u0 > 0 ? -w : w, v]);
  if (P.length === 4) slab(api, mat, Fr, P, d0, d1); else api.prism(mat, Fr, P, d0, d1);
}
// A four-cornered plate in a frame's U-V plane from d0 to d1 along W: the front face subdivided n x n (small triangles
// for an affine depth rasteriser), four sides, no back.
function slab(api, mat, Fr, P, d0, d1, n = 4) {
  const V = [], N = [], I = [], bl = (a, b) => [0, 1].map(i => lerp(lerp(P[0][i], P[1][i], a), lerp(P[3][i], P[2][i], a), b));
  for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) { const [x, y] = bl(k / n, j / n); V.push([x, y, d1]); N.push([0, 0, 1]); }
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) { const a = j * (n + 1) + k; I.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
  const cx = (P[0][0] + P[1][0] + P[2][0] + P[3][0]) / 4, cy = (P[0][1] + P[1][1] + P[2][1] + P[3][1]) / 4;
  for (let k = 0; k < 4; k++) {
    const p = P[k], q = P[(k + 1) % 4]; let nx = q[1] - p[1], ny = -(q[0] - p[0]); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    if (nx * ((p[0] + q[0]) / 2 - cx) + ny * ((p[1] + q[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
    const b0 = V.length; V.push([p[0], p[1], d0], [q[0], q[1], d0], [q[0], q[1], d1], [p[0], p[1], d1]); for (let i = 0; i < 4; i++) N.push([nx, ny, 0]);
    I.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  }
  api.mesh(mat, Fr, V, N, I);
}
const both = fn => { fn(1); fn(-1); };

// A band standing on a plan outline pts [[u, w, v0, v1]] (one side of the car): outer face, top, bottom and ends.
function planBand(api, mat, F, pts, { depth = 0.02, off = 0.004, side = 1 } = {}) {
  const n = pts.length;
  const N = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let nu = b[1] - a[1], nw = -(b[0] - a[0]); const l = Math.hypot(nu, nw) || 1; nu /= l; nw /= l;
    if (nu * p[0] + nw * p[1] < 0) { nu = -nu; nw = -nw; }
    return [nu, nw];
  });
  const P = pts.map((p, i) => [p[0] + N[i][0] * off, p[1] + N[i][1] * off, p[2], p[3]]);
  const V = [], NN = [], I = [], sw = side, quad = (a, b, c, d) => I.push(a, b, c, a, c, d);
  let b0 = V.length;
  P.forEach((p, i) => { V.push([p[0], p[2], sw * p[1]], [p[0], p[3], sw * p[1]]); NN.push([N[i][0], 0, sw * N[i][1]], [N[i][0], 0, sw * N[i][1]]); });
  for (let i = 0; i < n - 1; i++) quad(b0 + 2 * i, b0 + 2 * i + 2, b0 + 2 * i + 3, b0 + 2 * i + 1);
  for (const [k, sg] of [[3, 1], [2, -1]]) {
    b0 = V.length;
    P.forEach((p, i) => { V.push([p[0], p[k], sw * p[1]], [p[0] - N[i][0] * depth, p[k], sw * (p[1] - N[i][1] * depth)]); NN.push([0, sg, 0], [0, sg, 0]); });
    for (let i = 0; i < n - 1; i++) quad(b0 + 2 * i, b0 + 2 * i + 2, b0 + 2 * i + 3, b0 + 2 * i + 1);
  }
  for (const [i, j] of [[0, 1], [n - 1, n - 2]]) {
    const p = P[i], q = P[j]; let tu = p[0] - q[0], tw = p[1] - q[1]; const l = Math.hypot(tu, tw) || 1; tu /= l; tw /= l;
    const iu = p[0] - N[i][0] * depth, iw = p[1] - N[i][1] * depth; b0 = V.length;
    V.push([p[0], p[2], sw * p[1]], [p[0], p[3], sw * p[1]], [iu, p[3], sw * iw], [iu, p[2], sw * iw]);
    for (let k = 0; k < 4; k++) NN.push([tu, 0, sw * tw]);
    quad(b0, b0 + 1, b0 + 2, b0 + 3);
  }
  api.mesh(mat, F, V, NN, I);
}
// Plan outline (right side) of a rounded-end loft at height v: along the end face from wIn, round the corner, back to uBack.
function outline(pFn, uEnd, R, v, wIn, uBack, n = 8) {
  const s = Math.sign(uEnd), pts = [[uEnd, wIn]], uc = uEnd - s * R, vs = [].concat(v), wAt = u => Math.max(...vs.map(x => sideWAt(pFn(u), x)));
  const wc = wAt(uEnd - s * 1e-4), m = Math.floor((wc - wIn) / 0.1); // split the flat run (small triangles draw right in the sheet)
  for (let k = 1; k <= m; k++) pts.push([uEnd, lerp(wIn, wc, k / (m + 1))]);
  for (let k = 0; k <= n; k++) {
    const u = uc + s * R * Math.cos(k / n * Math.PI / 2);
    if (s * (u - uBack) < -1e-6) break;
    pts.push([u, wAt(u)]);
  }
  if (s * (uc - uBack) > 0.01) pts.push([uBack, wAt(uBack)]);
  return pts;
}
// Outline with heights: v0(t), v1(t), t = 0 at the face end, 1 at the back end (by length).
function withHeights(pts, v0, v1) {
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const T = L[L.length - 1] || 1;
  return pts.map((p, i) => [p[0], p[1], v0(L[i] / T), v1(L[i] / T)]);
}
// A thin strip lying on a loft's right side (mirrored for side -1) along path [[u, v]], half width hw.
function sideStrip(api, mat, F, pFn, path, hw, off, side, duFn) {
  const rows = path.map(([u, v], i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    let tu = b[0] - a[0], tv = b[1] - a[1]; const l = Math.hypot(tu, tv) || 1; tu /= l; tv /= l;
    return [-1, 1].map(k => {
      const uu = u - tv * hw * k, vv = v + tu * hw * k, du = duFn ? duFn(uu, vv) : 0;
      return [uu + du, vv, side * (sideWAt(pFn(uu), vv) + off)];
    });
  });
  const m = path[Math.floor(path.length / 2)];
  surface(api, mat, F, rows, [m[0], m[1], 0]);
}
// Block capitals from thin strokes, on a 4 x 6 grid.
const GLY = {
  F: [[0, 0, 0, 6], [0, 6, 4, 6], [0, 3, 3, 3]],
  O: [[0, 0, 4, 0], [4, 0, 4, 6], [4, 6, 0, 6], [0, 6, 0, 0]],
  R: [[0, 0, 0, 6], [0, 6, 4, 6], [4, 6, 4, 3], [4, 3, 0, 3], [1.8, 3, 4, 0]],
  T: [[0, 6, 4, 6], [2, 6, 2, 0]],
  U: [[0, 6, 0, 0], [0, 0, 4, 0], [4, 0, 4, 6]],
  N: [[0, 0, 0, 6], [0, 6, 4, 0], [4, 0, 4, 6]],
  E: [[0, 0, 0, 6], [0, 6, 4, 6], [0, 3, 3.2, 3], [0, 0, 4, 0]],
  L: [[0, 6, 0, 0], [0, 0, 4, 0]],
  G: [[4, 6, 0, 6], [0, 6, 0, 0], [0, 0, 4, 0], [4, 0, 4, 3], [4, 3, 2, 3]],
  D: [[0, 0, 0, 6], [0, 6, 2.2, 6], [2.2, 6, 4, 4.2], [4, 4.2, 4, 1.8], [4, 1.8, 2.2, 0], [2.2, 0, 0, 0]],
};
function stroke(api, mat, Ff, x1, y1, x2, y2, t, d0, d1) {
  const L = Math.hypot(x2 - x1, y2 - y1) || 1, ex = (x2 - x1) / L * t / 2, ey = (y2 - y1) / L * t / 2;
  api.prism(mat, Ff, [[x1 - ex - ey, y1 - ey + ex], [x2 + ex - ey, y2 + ey + ex], [x2 + ex + ey, y2 + ey - ex], [x1 - ex + ey, y1 - ey - ex]], d0, d1);
}
function text(api, mat, Ff, str, x0, y0, w, h, pitch, t, d0, d1) {
  const sx = w / 4, sy = h / 6;
  [...str].forEach((ch, i) => { for (const [a, b, c, d] of GLY[ch]) stroke(api, mat, Ff, x0 + i * pitch + a * sx, y0 + b * sy, x0 + i * pitch + c * sx, y0 + d * sy, t, d0, d1); });
}
// Toyota emblem: three overlapping ellipses. Fe: origin at the centre, U' across, V up, W' out of the surface.
function toyota(api, mat, Fe, s, d0, d1, seg = 32) {
  const t = 0.12 * s;
  ellipseRing(api, mat, Fe, s, s * 0.66, t, d0, d1, seg);
  ellipseRing(api, mat, api.frame(Fe, 0, -s * 0.12, 0), s * 0.3, s * 0.52, t, d0, d1, seg);
  ellipseRing(api, mat, api.frame(Fe, 0, s * 0.30, 0), s * 0.72, s * 0.27, t, d0, d1, seg);
}

// ---------------------------------------------------------------- the car
export function build(api, F) {
  // ---- lower body (white), cabin (black), bumpers
  const archSt = (uc) => range(uc + ARCH_R, uc - ARCH_R, 16);
  const lowSt = [...cornerStations(UFACE, RCF, 8), 2.02, 1.95, ...archSt(UF), 0.93, 0.6, 0.25, -0.1, -0.45, -0.75,
    ...archSt(UR), -1.85, -1.95, -2.05, -2.15, ...cornerStations(URFACE, RCR, 6).reverse()];
  rrLoft(api, 'fortunerWhite', F, lowerP, lowSt);
  const cabSt = [...range(0.93, 0.05, 11), -0.15, -0.4, -0.65, -0.8, -0.86, -0.92, -0.98, -1.05, -1.3, -1.6, -1.95, -2.05, -2.14, -2.21, -2.26, -2.3, -2.33];
  rrLoft(api, 'fortunerBlack', F, cabP, cabSt, cabDu);
  const fbSt = [1.95, 2.05, HL - RBF, ...cornerStations(HL, RBF, 8).reverse().slice(1)].sort((a, b) => a - b);
  rrLoft(api, 'fortunerWhite', F, fbP, fbSt);
  const rbSt = [-1.77, -1.88, -2.0, -HL + 0.22, ...cornerStations(-HL, 0.22, 7).reverse().slice(1)].sort((a, b) => b - a);
  rrLoft(api, 'fortunerWhite', F, rbP, rbSt);
  api.box('underbody', F, -2.0, 2.15, 0.24, 0.48, -0.66, 0.66);
  api.box('underbody', F, -0.6, 0.4, 0.22, 0.3, -0.25, 0.25); // differential, the lowest point

  // ---- glass
  const IN = [0, 1.3, 0];
  const sideGlass = (u0, u1, n, side) => {
    const rows = range(u0, u1, n).map(u => {
      const p = cabP(u), vb = lowerTop(u) + 0.03, vt = Math.max(vb, p.v1 - 0.065);
      return range(vb, vt, 4).map(v => [u + cabDu(u, v), v, side * (sideWAt(p, v) + 0.004)]);
    });
    surface(api, 'fortunerGlass', F, rows, IN);
  };
  both(s => { sideGlass(0.87, -0.04, 12, s); sideGlass(-0.13, -0.97, 10, s); sideGlass(-1.07, -2.05, 8, s); });
  { // windscreen
    const rows = range(0.91, 0.2, 10).map(u => { const p = cabP(u), we = p.wt - 0.06; return range(-we, we, 8).map(w => [u, topVAt(p, w) + 0.004, w]); });
    surface(api, 'fortunerGlass', F, rows, [0, 1.0, 0]);
  }
  { // tailgate glass on the cabin's raked end cap
    const ue = -2.33, p = cabP(ue), b = lowerTop(ue), r = roofV(ue), k = RAKE / (r - b), nl = Math.hypot(1, k), nu = -1 / nl, nv = k / nl;
    const at = (v, w) => [ue + k * (v - b) + nu * 0.004, v + nv * 0.004, w];
    const vb = b + 0.035, vt = r - 0.08, wb = sideWAt(p, vb) - 0.05, wt = sideWAt(p, vt) - 0.07;
    surface(api, 'fortunerGlass', F, range(vb, vt, 6).map(v => { const w = lerp(wb, wt, (v - vb) / (vt - vb)); return range(-w, w, 8).map(x => at(v, x)); }), [0, 1.4, 0]);
    // wiper and the high-mount stop lamp under the spoiler
    const pw = at(vb + 0.03, 0), q = at(vb + 0.05, 0.42);
    api.tube('blackTrim', api.L(F, pw[0] - 0.006, pw[1], pw[2]), api.L(F, q[0] - 0.006, q[1], q[2]), 0.007, 6);
  }
  // roof spoiler, rails, antenna
  api.prism('fortunerBlack', F, [[-2.12, 1.765], [-2.3, 1.75], [-2.345, 1.714], [-2.3, 1.698], [-2.12, 1.735]], -0.6, 0.6);
  api.box('taillamp', F, -2.31, -2.29, 1.695, 1.705, -0.2, 0.2);
  both(s => api.prism('blackTrim', F, [[0.1, 1.755], [0.0, 1.833], [-1.92, 1.833], [-2.04, 1.75]], s * 0.555, s * 0.585));
  api.prism('fortunerBlack', F, [[-1.82, 1.758], [-2.0, 1.758], [-1.95, 1.815]], -0.022, 0.022);

  // ---- wheels, arches, steps
  for (const [u, side] of [[UF, 1], [UR, 1], [UF, -1], [UR, -1]]) {
    let wf = api.frame(F, u, AX, side * TRK); if (side < 0) wf = api.turn(wf, 'V', Math.PI);
    const cap = wheel(api, wf, { r: AX, width: TYW, rimR: 0.245, spokes: 5, style: 'twin', rim: 'fortunerRim', seg: 32 });
    api.disc('fortunerBlack', cap, 0.024, 0, 0.002, 12);
    api.disc('rimDark', wf, 0.232, TYW / 2 - 0.022 - 0.058, TYW / 2 - 0.022 - 0.05, 24); // dark pockets between the machined spokes
    // black arch cladding: a flared band round the opening
    const V = [], NN = [], I = [], n = 18, r1 = ARCH_R - 0.006, r2 = ARCH_R + 0.06, wi = 0.86, wo = 0.9275;
    const quad = (a, b, c, d) => I.push(a, b, c, a, c, d);
    for (let k = 0; k <= n; k++) {
      const t = -0.22 + (Math.PI + 0.44) * k / n, cu = Math.cos(t), cv = Math.sin(t);
      V.push([u + r1 * cu, AX + r1 * cv, side * wo], [u + r2 * cu, AX + r2 * cv, side * (wo - 0.012)]); NN.push([0, 0, side], [0, 0, side]);
      V.push([u + r2 * cu, AX + r2 * cv, side * (wo - 0.012)], [u + r2 * cu, AX + r2 * cv, side * wi]); NN.push([cu, cv, 0.3 * side], [cu, cv, 0]);
      V.push([u + r1 * cu, AX + r1 * cv, side * wo], [u + r1 * cu, AX + r1 * cv, side * wi]); NN.push([-cu, -cv, 0], [-cu, -cv, 0]);
    }
    for (let k = 0; k < n; k++) for (let j = 0; j < 3; j++) { const a = k * 6 + j * 2, b = a + 6; quad(a, b, b + 1, a + 1); }
    for (const k of [0, n]) { const a = k * 6; const t = -0.22 + (Math.PI + 0.44) * k / n, d = k ? 1 : -1, tn = [-Math.sin(t) * d, Math.cos(t) * d, 0]; V.push(V[a], V[a + 1], V[a + 3]); NN.push(tn, tn, tn); const b0 = V.length - 3; I.push(b0, b0 + 1, b0 + 2); }
    api.mesh('fortunerClad', F, V, NN, I);
  }
  for (const u of [UF, UR]) both(s => { // wheel-well liners (inner walls and roof), so the arches are not see-through
    const semi = range(-0.15, Math.PI + 0.15, 14).map(t => [u + (ARCH_R + 0.01) * Math.cos(t), Math.max(0.25, AX + (ARCH_R + 0.01) * Math.sin(t))]);
    api.prism('underbody', F, semi, s * 0.6, s * 0.62);
    const V = [], N = [], I = [];
    range(-0.15, Math.PI + 0.15, 14).forEach((t, k) => { const cu = Math.cos(t), cv = Math.sin(t), r = ARCH_R - 0.003;
      V.push([u + r * cu, AX + r * cv, s * 0.6], [u + r * cu, AX + r * cv, s * 0.9]); N.push([-cu, -cv, 0], [-cu, -cv, 0]);
      if (k) I.push(2 * k - 2, 2 * k, 2 * k + 1, 2 * k - 2, 2 * k + 1, 2 * k - 1); });
    api.mesh('underbody', F, V, N, I);
  });
  both(s => {
    api.box('fortunerClad', F, -0.8, 0.97, 0.39, 0.44, s * 0.7, s * 0.915);           // side step
    api.box('fortunerSlat', F, -0.78, 0.95, 0.44, 0.445, s * 0.74, s * 0.905);         // its tread strip
    api.box('fortunerClad', F, -0.83, 0.995, 0.47, 0.565, s * 0.8, s * 0.913);         // rocker cladding
  });

  // ---- shut lines, handles, mirrors
  both(s => {
    const sl = (path) => sideStrip(api, 'fortunerShut', F, lowerP, path, 0.003, 0.0015, s);
    sl(range(0.565, lowerTop(0.95) - 0.07, 6).map(v => [0.95, v]));
    sl(range(0.565, lowerTop(-0.09) - 0.065, 6).map(v => [-0.09, v]));
    sl(range(0.79, lowerTop(-0.99) - 0.065, 6).map(v => [-0.99, v]));
    for (const u0 of [0.0, -0.86]) api.box('chrome', F, u0, u0 + 0.15, 1.07, 1.098, s * (sideWAt(lowerP(u0), 1.08) - 0.004), s * (sideWAt(lowerP(u0), 1.08) + 0.014));
    if (s < 0) { // fuel lid, left rear quarter
      const u0 = -1.98, u1 = -1.8, v0 = 0.98, v1 = 1.13;
      sideStrip(api, 'fortunerShut', F, lowerP, [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [u0, v0]], 0.0025, 0.0015, s);
    }
    // mirror: black cap on a stalk, glass to the rear, amber repeater
    const UM = 0.74, Fm = api.turn(api.frame(F, UM, 0, 0), 'V', -s * Math.PI / 2); // U' out of the car, W' = rearward * s
    const mp = x => { const e = clamp((x - 0.9) / 0.03), o = clamp((1.085 - x) / 0.035); const k = Math.min(Math.sqrt(e * (2 - e)), Math.sqrt(o * (2 - o))) * 0.85 + 0.15;
      return { v0: 1.265 - 0.08 * k, v1: 1.265 + 0.075 * k, wb: 0.055 * (0.5 + 0.5 * k), n: 3, w0: s * 0.0 }; };
    loft(api, 'fortunerBlack', Fm, range(0.895, 1.085, 8).map(x => ({ u: x, pts: section(mp(x), 14) })));
    api.box('fortunerBlack', Fm, 0.84, 0.91, 1.2, 1.245, -0.03, 0.03);
    api.box('fortunerGlass', Fm, 0.925, 1.06, 1.215, 1.32, s * 0.045, s * 0.0565);
    api.box('amber', Fm, 0.97, 1.075, 1.195, 1.205, -s * 0.05, -s * 0.025);
  });

  // ---- face
  const FF = faceF(api, F, UFACE);
  facePoly(api, 'gloss', F, UFACE, [[0.5, 0.955], [-0.5, 0.955], [-0.4, 0.8], [0.4, 0.8]], -0.01, 0.012);   // slim upper grille
  for (const v of [0.84, 0.875, 0.91]) facePoly(api, 'fortunerSlat', F, UFACE, [[0.44 - (0.955 - v) * 0.5, v + 0.005], [-0.44 + (0.955 - v) * 0.5, v + 0.005], [-0.44 + (0.955 - v) * 0.5, v], [0.44 - (0.955 - v) * 0.5, v]], 0.012, 0.016);
  toyota(api, 'chrome', api.frame(FF, 0, 0.875, 0), 0.075, 0.014, 0.024, 24);
  text(api, 'fortunerSilver', FF, 'FORTUNER', -0.305, 0.962, 0.046, 0.05, 0.08, 0.0085, 0, 0.004);
  both(s => { // split quad-LED headlamps, swept round the corners, with the light-guide strip along the bottom
    const o = outline(lowerP, UFACE, RCF, [0.868, 1.004], 0.505, UFACE - RCF * 0.95, 8);
    const lo = t => lerp(0.876, 0.902, t), hi = t => lerp(0.962, 1.0, t); // swept up towards the wings
    planBand(api, 'fortunerLens', F, withHeights(o, lo, hi), { off: 0.006, side: s });
    planBand(api, 'chrome', F, withHeights(o, t => lerp(lo(t), hi(t), 0.4), t => lerp(lo(t), hi(t), 0.85)), { off: 0.008, side: s, depth: 0.01 });
    planBand(api, 'drl', F, withHeights(o, t => lo(t) - 0.003, t => lo(t) + 0.016), { off: 0.012, depth: 0.02, side: s });
    planBand(api, 'drl', F, withHeights([o[0], [o[0][0], o[0][1] + 0.014]], () => 0.873, () => 0.94), { off: 0.012, depth: 0.02, side: s });
    for (const f of [0.12, 0.26, 0.5, 0.64]) { // four projector LEDs in two pairs
      const L = [0]; for (let i = 1; i < o.length; i++) L.push(L[i - 1] + Math.hypot(o[i][0] - o[i - 1][0], o[i][1] - o[i - 1][1]));
      const T = L[L.length - 1] * f; let i = 1; while (i < o.length - 1 && L[i] < T) i++;
      const g = (T - L[i - 1]) / (L[i] - L[i - 1] || 1), pu = lerp(o[i - 1][0], o[i][0], g), pw = lerp(o[i - 1][1], o[i][1], g);
      const vc = (lo(f) + hi(f)) / 2 + 0.008, dir = [o[i][1] - o[i - 1][1], -(o[i][0] - o[i - 1][0])], dl = Math.hypot(...dir) || 1;
      const nu = Math.abs(dir[0] / dl), nw = Math.abs(dir[1] / dl);
      api.sphere('headlamp', api.L(F, pu + nu * 0.004, vc, s * (pw + nw * 0.004)), 0.019, 6);
    }
  });
  // front bumper face: big lower grille, plate, fog/indicator housings, silver lip, amber strips
  facePoly(api, 'fortunerGrille', F, HL, [[0.55, 0.75], [-0.55, 0.75], [-0.45, 0.455], [0.45, 0.455]], -0.01, 0.004);
  for (const v of [0.495, 0.537, 0.579, 0.621, 0.663, 0.705]) facePoly(api, 'gloss', F, HL, [[0.53 - (0.74 - v) * 0.33, v + 0.008], [-0.53 + (0.74 - v) * 0.33, v + 0.008], [-0.53 + (0.74 - v) * 0.33, v], [0.53 - (0.74 - v) * 0.33, v]], 0.004, 0.008);
  facePoly(api, 'plate', F, HL, [[0.25, 0.68], [-0.25, 0.68], [-0.25, 0.56], [0.25, 0.56]], 0.008, 0.014);
  both(s => {
    const fo = outline(fbP, HL, RBF, [0.47, 0.765], 0.595, HL - RBF * 0.85, 8);
    planBand(api, 'gloss', F, withHeights(fo, t => lerp(0.47, 0.52, t), t => lerp(0.765, 0.75, t)), { off: 0.004, side: s });
    planBand(api, 'fortunerLens', F, withHeights(fo.slice(1, 5), () => 0.52, () => 0.725), { off: 0.009, side: s });
    planBand(api, 'chrome', F, withHeights(fo.slice(1, 5), () => 0.6, () => 0.606), { off: 0.012, side: s });
    const lo = outline(fbP, HL, RBF, [0.385, 0.435], 0.0, HL - RBF * 1.2, 8);
    planBand(api, 'fortunerSilver', F, withHeights(lo, () => 0.385, () => 0.435), { off: 0.004, side: s });
    const am = outline(fbP, HL, RBF, [0.44, 0.46], 0.42, HL - RBF * 0.35, 6);
    planBand(api, 'amber', F, withHeights(am, () => 0.442, () => 0.458), { off: 0.004, side: s });
  });

  // ---- tail
  const FR = rearF(api, F, URFACE);
  facePoly(api, 'gloss', F, URFACE, [[-0.64, 1.15], [0.64, 1.15], [0.64, 1.235], [-0.64, 1.235]], -0.01, 0.008); // garnish
  toyota(api, 'chrome', api.frame(FR, 0, 1.19, 0), 0.062, 0.008, 0.016, 20);
  facePoly(api, 'plate', F, URFACE, [[-0.26, 0.87], [0.26, 0.87], [0.26, 1.0], [-0.26, 1.0]], 0, 0.006);
  facePoly(api, 'fortunerShut', F, URFACE, [[-0.3, 0.84], [0.3, 0.84], [0.3, 1.03], [-0.3, 1.03]], -0.01, 0.0015); // plate recess
  text(api, 'chrome', FR, 'LEGENDER', 0.33, 0.995, 0.018, 0.022, 0.028, 0.004, 0, 0.004);
  facePoly(api, 'taillamp', F, URFACE, [[-0.38, 0.93], [-0.33, 0.93], [-0.33, 0.95], [-0.38, 0.95]], 0, 0.006);   // rear fog
  both(s => {
    const o = outline(lowerP, URFACE, RCR, [1.148, 1.24], 0.56, URFACE + 0.2, 6);
    planBand(api, 'taillamp', F, withHeights(o, () => 1.148, t => lerp(1.238, 1.24, t)), { off: 0.006, side: s });
    planBand(api, 'fortunerTailLed', F, withHeights(o, () => 1.196, () => 1.204), { off: 0.01, side: s });
    const ro = outline(rbP, -HL, 0.22, [0.5, 0.665], 0.6, -HL + 0.22 * 0.5, 6).slice(2, 5); // slim upright reflector on the corner
    planBand(api, 'fortunerRefl', F, withHeights(ro, () => 0.5, () => 0.665), { off: 0.004, side: s });
    const lo = outline(rbP, -HL, 0.22, [0.43, 0.53], 0.0, -HL + 0.22, 6);
    planBand(api, 'fortunerClad', F, withHeights(lo, () => 0.43, () => 0.53), { off: 0.003, side: s });
    // tailgate shut lines
    facePoly(api, 'fortunerShut', F, URFACE, [[s * 0.66, 0.72], [s * 0.665, 0.72], [s * 0.665, 1.14], [s * 0.66, 1.14]].map(([w, v]) => [w, v]).sort((a, b) => s * (a[0] - b[0])), 0, 0.0015);
  });
  facePoly(api, 'fortunerSilver', F, -HL, [[-0.36, 0.445], [0.36, 0.445], [0.33, 0.52], [-0.33, 0.52]], 0.003, 0.009); // skid plate
  { // exhaust tip under the rear bumper, left side
    const a = api.L(F, -2.2, 0.375, -0.52), b = api.L(F, -2.385, 0.375, -0.52);
    api.tube('brakeDisc', a, b, 0.03, 12); api.disc('underbody', api.turn(api.frame(F, -2.386, 0.375, -0.52), 'V', -Math.PI / 2), 0.024, -0.001, 0.0005, 12);
  }
}
