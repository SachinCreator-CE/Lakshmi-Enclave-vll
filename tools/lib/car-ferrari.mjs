// The client's Ferrari LaFerrari (2013-2016 hybrid hypercar) in Giallo Modena, parked in the stilt car park.
// Drawn in a car frame F = { o, U, V, W } (U forward, V up, W to the car's right, origin on the ground under the
// middle of the car). The main body is one custom loft whose cross-section has a concave top (front wings and rear
// haunches standing above the nose and the engine deck) and wheel arches cut only into its outer part, so the inner
// wall of each arch doubles as the wheel-well liner. Canopy, wheels and trim come from lib/car-kit.mjs.
import { bodyLoft, bodyPatch, wheel } from './car-kit.mjs';

export const SPEC = { name: 'Ferrari LaFerrari', length: 4.702, width: 1.992, height: 1.116, wheelbase: 2.65, colour: 'Giallo Modena yellow' };

export const MATS = { // [name, sRGB colour, roughness, metalness, alpha, emissive colour]
  ferrariPaint: ['LaFerrari Giallo Modena', '#F5C400', 0.18, 0.08],
  ferrariCarbon: ['LaFerrari carbon', '#2C2D31', 0.5, 0.15],
  ferrariGlass: ['LaFerrari tinted glass', '#243442', 0.03, 0.4],
  ferrariMesh: ['LaFerrari tail mesh', '#0D0E0F', 0.85, 0.1],
  ferrariWheel: ['LaFerrari forged wheel', '#4A4D52', 0.3, 0.85],
  ferrariLens: ['LaFerrari lamp lens', '#1E2226', 0.05, 0.3],
  ferrariBadge: ['Ferrari badge yellow', '#FFD200', 0.35, 0.05],
  ferrariBlack: ['Ferrari badge black', '#0A0A0A', 0.35, 0.1],
  ferrariGreen: ['Ferrari badge green', '#11904A', 0.4, 0],
  ferrariWhite: ['Ferrari badge white', '#F4F4F2', 0.4, 0],
  ferrariRed: ['Ferrari badge red', '#D3202A', 0.4, 0],
  ferrariExhaust: ['LaFerrari exhaust tip', '#A29C95', 0.3, 0.9],
  ferrariTail: ['LaFerrari tail lamp', '#C0141B', 0.12, 0, 1, '#5A0508'],
};

const L = 4.702, HL = L / 2;
const UF = 1.351, UR = UF - 2.65;                     // axles: front overhang 1.0 m, rear 1.05 m
const RF = 0.3225, RR = 0.3575;                       // 265/30 ZR19 and 345/30 ZR20
const TF = 1.70, TR = 1.64;                           // tracks
const ARCH = [{ u: UF, axle: RF, r: 0.362, win: 0.68 }, { u: UR, axle: RR, r: 0.398, win: 0.62 }];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Monotone cubic through [[x, y], ...] (x ascending), flat beyond the ends.
function curve(pts) {
  const n = pts.length, X = pts.map(p => p[0]), Y = pts.map(p => p[1]), d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) { m.push(0); continue; }
    const h0 = X[i] - X[i - 1], h1 = X[i + 1] - X[i];
    m.push(3 * (h0 + h1) / ((2 * h1 + h0) / d[i - 1] + (h1 + 2 * h0) / d[i]));
  }
  m.push(d[n - 2]);
  return x => {
    if (x <= X[0]) return Y[0];
    if (x >= X[n - 1]) return Y[n - 1];
    let i = 0; while (x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * Y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
const knots = (us, vs) => curve(us.map((u, k) => [u, vs[k]]));

// ---------------------------------------------------------------- body profiles along the length (tail to nose)
const KU = [-HL, -2.30, -2.2, -2.0, -1.7, -1.3, -0.9, -0.6, -0.3, 0.0, 0.3, 0.6, 0.85, 1.1, 1.35, 1.6, 1.85, 2.05, 2.2, 2.28, 2.33, HL];
const HW = knots(KU, [0.94, 0.95, 0.965, 0.98, 0.99, 0.996, 0.985, 0.965, 0.94, 0.925, 0.92, 0.94, 0.965, 0.985, 0.99, 0.99, 0.975, 0.94, 0.85, 0.72, 0.55, 0.30]);
const SILL = knots(KU, [0.32, 0.30, 0.22, 0.14, 0.12, 0.12, 0.11, 0.105, 0.105, 0.105, 0.105, 0.105, 0.105, 0.11, 0.11, 0.11, 0.11, 0.115, 0.12, 0.125, 0.14, 0.16]);
const VS = knots(KU, [0.60, 0.61, 0.62, 0.63, 0.64, 0.64, 0.62, 0.57, 0.52, 0.48, 0.48, 0.50, 0.52, 0.52, 0.52, 0.52, 0.50, 0.47, 0.42, 0.36, 0.30, 0.24]);
const VF = knots(KU, [0.87, 0.89, 0.905, 0.92, 0.925, 0.915, 0.87, 0.81, 0.75, 0.71, 0.70, 0.71, 0.74, 0.765, 0.775, 0.765, 0.73, 0.68, 0.61, 0.53, 0.44, 0.33]);
const WF = knots(KU, [0.71, 0.72, 0.73, 0.74, 0.75, 0.75, 0.76, 0.77, 0.78, 0.78, 0.78, 0.78, 0.76, 0.74, 0.73, 0.72, 0.71, 0.68, 0.62, 0.52, 0.36, 0.16]);
const VH = knots(KU, [0.80, 0.81, 0.82, 0.83, 0.83, 0.82, 0.80, 0.76, 0.72, 0.70, 0.70, 0.69, 0.67, 0.64, 0.61, 0.58, 0.54, 0.49, 0.44, 0.40, 0.36, 0.30]);
const FWI = knots(KU, [0.28, 0.28, 0.28, 0.28, 0.30, 0.30, 0.30, 0.30, 0.30, 0.30, 0.30, 0.28, 0.24, 0.22, 0.20, 0.20, 0.20, 0.19, 0.17, 0.14, 0.11, 0.08]);
const SPINE = knots([-HL, 0.55, 0.85, 1.35, 2.2, HL], [0, 0, 0.025, 0.035, 0.035, 0.03]);
const SPW = knots([0.6, 0.9, 1.5, 2.0, HL], [0.44, 0.42, 0.29, 0.16, 0.05]); // half-width of the raised centre of the bonnet

function archAt(u) {
  for (const a of ARCH) { const d = u - a.u; if (Math.abs(d) <= a.r) return { v: a.axle + Math.sqrt(a.r * a.r - d * d), win: a.win }; }
  return null;
}
function prof(u) {
  const hw = HW(u), sill = SILL(u), vf = VF(u), wf = Math.min(WF(u), hw - 0.06), a = archAt(u);
  const va = a ? Math.min(Math.max(sill, a.v), vf - 0.03) : sill;
  const tuck = 0.045, rb = clamp((vf - va) * 0.3, 0.008, 0.06);
  const vs = Math.min(Math.max(VS(u), va + rb + 0.006), vf - 0.01);
  const win = a ? a.win : (hw - tuck - rb) * 0.6;
  return { hw, sill, vf, wf, va, tuck, rb, vs, win, vh: VH(u), fwi: FWI(u), spine: SPINE(u), spw: SPW(u) };
}
function innerTop(p, w) {
  const hood = p.vh + p.spine / (1 + Math.exp((w - p.spw) / 0.025));
  return hood + (p.vf - hood) * Math.exp(-(((p.wf - w) / p.fwi) ** 2));
}
// A point of the right half of the body's section at station u: s = 0 bottom centre, 1 top centre. Returns [u, v, w].
function P(u, s) {
  const p = prof(u), cx = p.hw - p.tuck - p.rb;
  let w, v;
  if (s <= 0.07) { w = (p.win - 0.006) * s / 0.07; v = p.sill; }
  else if (s <= 0.10) { const x = (s - 0.07) / 0.03; w = p.win - 0.006 + 0.012 * x; v = lerp(p.sill, p.va, x); }
  else if (s <= 0.16) { const x = (s - 0.10) / 0.06; w = lerp(p.win + 0.006, cx, x); v = p.va; }
  else if (s <= 0.26) { const f = -Math.PI / 2 + (s - 0.16) / 0.10 * Math.PI / 2; w = cx + p.rb * Math.cos(f); v = p.va + p.rb + p.rb * Math.sin(f); }
  else if (s <= 0.42) { const x = (s - 0.26) / 0.16; w = p.hw - p.tuck * (1 - x) ** 2; v = lerp(p.va + p.rb, p.vs, x); }
  else if (s <= 0.66) { const t = (s - 0.42) / 0.24 * Math.PI / 2; w = p.wf + (p.hw - p.wf) * Math.cos(t); v = p.vs + (p.vf - p.vs) * Math.sin(t); }
  else { const x = (s - 0.66) / 0.34; w = p.wf * (1 - x); v = innerTop(p, w); }
  return [u, v, w];
}
// Outward normal of the body at (u, s), right half.
function N(u, s) {
  const h = 1e-4, a = P(u, Math.max(0, s - h)), b = P(u, Math.min(1, s + h));
  const ts = sub(b, a), uu = clamp(u, -HL + 2e-4, HL - 2e-4), tu = sub(P(uu + 1e-4, s), P(uu - 1e-4, s));
  let n = unit(cross(tu, ts));
  const want = [0, -ts[2], ts[1]]; // a section run anticlockwise in (w, v): outward is the tangent turned clockwise
  if (dot(n, want) < 0) n = mul(n, -1);
  if (!isFinite(n[0])) n = unit(want);
  return n;
}
const mirror = (p, side) => [p[0], p[1], p[2] * side];

// Free grid with given normals (rows of [u, v, w]).
function grid(api, mat, F, rows, norms, closed = false) {
  const S = rows.length, K = rows[0].length, verts = rows.flat(), normals = norms.flat(), idx = [];
  for (let s = 0; s < S - 1; s++) for (let k = 0; k < (closed ? K : K - 1); k++) {
    const a = s * K + k, b = s * K + (k + 1) % K, c = (s + 1) * K + (k + 1) % K, d = (s + 1) * K + k;
    idx.push(a, b, c, a, c, d);
  }
  api.mesh(mat, F, verts, normals, idx);
}
// A patch on the body: stations us, s range sr(u) = [s0, s1], `steps` across, lifted `off` metres, on side +1 / -1.
function patch(api, mat, F, us, sr, side, { steps = 4, off = 0.003 } = {}) {
  const rows = [], norms = [];
  for (const u of us) {
    const [s0, s1] = sr(u), r = [], n = [];
    for (let j = 0; j <= steps; j++) { const s = s0 + (s1 - s0) * j / steps, q = N(u, s); r.push(mirror(add(P(u, s), mul(q, off)), side)); n.push(mirror(q, side)); }
    rows.push(r); norms.push(n);
  }
  grid(api, mat, F, rows, norms);
}
// s on the side (between the bottom corner and the shoulder top) where the body reaches height v at station u.
function sAtV(u, v) {
  let a = 0.16, b = 0.66;
  for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (P(u, m)[1] < v) a = m; else b = m; }
  return (a + b) / 2;
}
const span = (a, b, n) => [...Array(n + 1)].map((_, k) => a + (b - a) * k / n);

// A frame on the body surface at (u, s, side): W out of the paint, V along `up` (car coordinates), lifted `off`.
function surfFrame(api, F, u, s, side, up, off = 0) {
  const n = mirror(N(u, s), side), o = add(mirror(P(u, s), side), mul(n, off));
  const V = unit(sub(up, mul(n, dot(up, n)))), U = cross(V, n);
  return carFrame(api, F, o, U, V, n);
}
function carFrame(api, F, o, U, V, W) {
  const w = a => [0, 1, 2].map(i => a[0] * F.U[i] + a[1] * F.V[i] + a[2] * F.W[i]);
  return { o: api.L(F, o[0], o[1], o[2]), U: w(U), V: w(V), W: w(W) };
}
// Convex polygon [[u, w], ...] in plan, from height v0 to v1.
function plan(api, mat, F, poly, v0, v1) { api.prism(mat, api.turn(F, 'U', -Math.PI / 2), poly.map(([u, w]) => [u, -w]), v0, v1); }
// Disc facing forward (dir +1) or back (dir -1) at (u, v, w).
function discU(api, mat, F, u, v, w, r, depth, dir, seg = 20) {
  const G = api.turn(api.frame(F, u, v, w), 'V', dir > 0 ? Math.PI / 2 : -Math.PI / 2);
  api.disc(mat, G, r, 0, depth, seg);
}

// ---------------------------------------------------------------- flat badge shapes (x right, y up)
// An original, simplified rearing-horse outline, about 1 unit wide and 1.2 tall, origin at its middle.
const HORSE = [[0.60, 0.00], [0.50, 0.00], [0.52, 0.10], [0.50, 0.28], [0.42, 0.05], [0.34, 0.05], [0.40, 0.20], [0.44, 0.40],
  [0.40, 0.55], [0.26, 0.52], [0.18, 0.40], [0.13, 0.42], [0.20, 0.58], [0.32, 0.66], [0.20, 0.70], [0.14, 0.60], [0.09, 0.63],
  [0.17, 0.78], [0.33, 0.80], [0.30, 0.92], [0.18, 0.96], [0.14, 1.03], [0.22, 1.10], [0.27, 1.20], [0.31, 1.13], [0.38, 1.10],
  [0.46, 0.92], [0.58, 0.74], [0.68, 0.66], [0.76, 0.80], [0.86, 0.98], [0.88, 0.90], [0.82, 0.72], [0.74, 0.56], [0.68, 0.40],
  [0.62, 0.24], [0.62, 0.08]].map(([x, y]) => [x - 0.48, y - 0.6]);
function earClip(poly) {
  const n = poly.length, area = poly.reduce((s, p, k) => { const q = poly[(k + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), sg = Math.sign(area);
  const idx = [...Array(n).keys()], tris = [];
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => cr(a, b, p) * sg > 0 && cr(b, c, p) * sg > 0 && cr(c, a, p) * sg > 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k - 1 + idx.length) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length], a = poly[i0], b = poly[i1], c = poly[i2];
      if (cr(a, b, c) * sg <= 0) continue;
      if (idx.some(j => j !== i0 && j !== i1 && j !== i2 && inside(poly[j], a, b, c))) continue;
      tris.push(i0, i1, i2); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push(...idx);
  return tris;
}
const HORSE_TRIS = earClip(HORSE);
// Flat shape in a frame's U-V plane at height w, facing +W. pts [[x, y]], scale k, offset (x0, y0).
function flat(api, mat, G, pts, tris, k, x0, y0, w) {
  api.mesh(mat, G, pts.map(([x, y]) => [x0 + x * k, y0 + y * k, w]), pts.map(() => [0, 0, 1]), tris);
}
function horse(api, mat, G, h, x0, y0, w) { flat(api, mat, G, HORSE, HORSE_TRIS, h / 1.22, x0, y0, w); }
// Scuderia Ferrari shield, `h` tall, in frame G (face toward +W).
function shield(api, G, h) {
  const k = h / 0.1, S = [[-0.0375, 0.05], [0.0375, 0.05], [0.0375, 0.0], [0.033, -0.018], [0.022, -0.035], [0, -0.05], [-0.022, -0.035], [-0.033, -0.018], [-0.0375, 0.0]];
  api.prism('ferrariBlack', G, S.map(([x, y]) => [x * k * 1.13, (y + 0.001) * k * 1.1]), -0.004, 0.0025);
  api.prism('ferrariBadge', G, S.map(([x, y]) => [x * k, y * k]), 0.0025, 0.0035);
  const t = 0.075 / 3;
  [['ferrariGreen', -1], ['ferrariWhite', 0], ['ferrariRed', 1]].forEach(([m, j]) =>
    api.box(m, G, (j * t - t / 2) * k, (j * t + t / 2) * k, 0.037 * k, 0.047 * k, 0.0035, 0.0042));
  horse(api, 'ferrariBlack', G, 0.058 * k, 0, -0.004 * k, 0.0042);
}

// ---------------------------------------------------------------- the car
export function build(api, F) {
  // ---- main body: stations along the length, denser at the ends and round the arches
  let us = span(-HL, HL, 36);
  us.push(...[2.346, 2.338, 2.325, 2.31, 2.29, 2.265, 2.235, -2.345, -2.335, -2.32, -2.30]);
  us = us.filter(u => ARCH.every(a => Math.abs(u - a.u) > a.r + 0.02));
  for (const a of ARCH) {
    us.push(a.u - a.r - 0.004, a.u + a.r + 0.004);
    for (let k = 0; k <= 10; k++) us.push(a.u - a.r * Math.cos(k / 10 * Math.PI));
  }
  us = [...new Set(us.map(u => +u.toFixed(5)))].sort((a, b) => a - b);
  const SS = [0, 0.035, 0.07, 0.10, 0.13, 0.16, 0.19, 0.225, 0.26, 0.31, 0.36, 0.42, 0.46, 0.50, 0.54, 0.58, 0.62, 0.66,
    0.70, 0.74, 0.78, 0.82, 0.86, 0.90, 0.94, 0.97, 0.985, 1];
  const ring = u => [...SS.map(s => P(u, s)), ...SS.slice(1, -1).reverse().map(s => mirror(P(u, s), -1))];
  const ringN = u => [...SS.map(s => N(u, s)), ...SS.slice(1, -1).reverse().map(s => mirror(N(u, s), -1))];
  grid(api, 'ferrariPaint', F, us.map(ring), us.map(ringN), true);
  for (const [u, dir] of [[HL, 1], [-HL, -1]]) { // flat end caps
    const r = ring(u), c = r.reduce((s, p) => add(s, mul(p, 1 / r.length)), [0, 0, 0]);
    const rows = [1, 0.66, 0.33, 0.04].map(t => r.map(p => add(c, mul(sub(p, c), t))));
    grid(api, 'ferrariPaint', F, rows, rows.map(row => row.map(() => [dir, 0, 0])), true);
  }
  // floor between the wheels
  api.box('underbody', F, -1.9, 2.0, 0.09, 0.2, -0.6, 0.6);

  // ---- canopy (teardrop, black carbon) with tinted glass
  const ROOF = curve([[-1.15, 0.80], [-1.0, 0.88], [-0.8, 0.98], [-0.55, 1.065], [-0.3, 1.106], [-0.1, 1.116], [0.1, 1.095], [0.3, 1.03], [0.5, 0.93], [0.7, 0.81], [0.86, 0.69]]);
  const CWB = curve([[-1.15, 0.30], [-0.9, 0.50], [-0.6, 0.62], [-0.3, 0.68], [0, 0.70], [0.3, 0.70], [0.6, 0.64], [0.86, 0.46]]);
  const CWT = curve([[-1.15, 0.14], [-0.9, 0.22], [-0.6, 0.28], [-0.3, 0.32], [0, 0.34], [0.3, 0.36], [0.6, 0.38], [0.86, 0.38]]);
  const cab = u => ({ v0: VH(u) - 0.06, v1: ROOF(u), wb: CWB(u), wt: CWT(u), n: 2.5 });
  const cs = span(-1.15, 0.86, 22);
  // The shell is yellow (the door tops rising to the window, and the buttresses behind it); the roof, A-pillars and
  // the window frames are a black carbon skin on it, and the glass lies on that.
  bodyLoft(api, 'ferrariPaint', F, cab, cs, 32);
  const roofLo = u => 0.015 + clamp((-0.6 - u) / 0.55, 0, 1) * 0.74;           // lower edge of the black skin (angle)
  bodyPatch(api, 'ferrariCarbon', F, cab, span(-1.15, 0.86, 26), u => [roofLo(u), Math.PI - roofLo(u)], { steps: 16, offset: 0.002 });
  const te = u => 0.14 + clamp((0.82 - u) / 0.87, 0, 1) * 0.5;               // windscreen's lower side edge (angle)
  bodyPatch(api, 'ferrariGlass', F, cab, span(0.80, -0.05, 9), u => [te(u), Math.PI - te(u)], { steps: 10, offset: 0.004 });
  const sideTop = u => Math.min(te(u) - 0.13, 0.95 - clamp((-0.35 - u) / 0.5, 0, 1) * 0.45);
  const sideLo = u => 0.04 + clamp((-0.25 - u) / 0.6, 0, 1) ** 1.5 * 0.42;     // window sill, rising to a point at the rear
  for (const side of [1, -1]) {
    const sr = u => { const t1 = Math.max(sideTop(u), sideLo(u) + 0.02), t0 = sideLo(u); return side > 0 ? [t0, t1] : [Math.PI - t1, Math.PI - t0]; };
    bodyPatch(api, 'ferrariGlass', F, cab, span(0.45, -0.85, 12), sr, { steps: 4, offset: 0.004 });
  }

  // ---- wheels
  for (const [u, r, rimR, tw, tr] of [[UF, RF, 0.245, 0.265, TF], [UR, RR, 0.258, 0.345, TR]]) for (const side of [1, -1]) {
    let wf = api.frame(F, u, r, side * tr / 2); if (side < 0) wf = api.turn(wf, 'V', Math.PI);
    const cap = wheel(api, wf, { r, width: tw, rimR, spokes: 5, style: 'twin', rim: 'ferrariWheel', caliper: 'ferrariPaint', seg: 32 });
    api.disc('ferrariBadge', cap, 0.024, 0, 0.002, 16);
    horse(api, 'ferrariBlack', cap, 0.03, 0, 0, 0.0025);
  }

  // ---- front: splitter, dark intakes, nose tip, carbon bridges, headlights, plate, badge
  plan(api, 'ferrariCarbon', F, [[2.362, -0.3], [2.362, 0.3], [2.32, 0.64], [2.22, 0.84], [2.08, 0.94], [1.95, 0.94], [1.95, -0.94], [2.08, -0.94], [2.22, -0.84], [2.32, -0.64]], 0.065, 0.105);
  // big dark intakes under the nose, wrapping round the fronts of the wings, and across the nose's front face
  const inTop = u => lerp(0.39, 0.285, clamp((u - 2.2) / (HL - 2.2), 0, 1));
  for (const side of [1, -1]) patch(api, 'gloss', F, span(2.19, HL, 8), u => [sAtV(u, 0.152), sAtV(u, inTop(u))], side, { steps: 4, off: 0.003 });
  api.box('gloss', F, HL - 0.002, HL + 0.003, 0.152, 0.285, -0.29, 0.29);
  plan(api, 'ferrariPaint', F, [[2.362, -0.5], [2.362, 0.5], [2.3, 0.74], [2.2, 0.86], [2.0, 0.9], [2.0, -0.9], [2.2, -0.86], [2.3, -0.74]], 0.105, 0.15);
  for (const side of [1, -1]) {
    plan(api, 'ferrariCarbon', F, [[2.366, 0.1], [2.366, 0.44], [2.318, 0.6], [2.28, 0.6], [2.32, 0.44], [2.32, 0.1]].map(([u, w]) => [u, w * side]), 0.215, 0.232);
    // headlight: slim dark lens on the top-front of the wing, swept back, with a white running-light strip
    // (dense stations: the wing curves fast here, and sparse ones let the paint show through the lens)
    const hl = span(1.56, 2.255, 22);
    const lens = u => { const x = (u - 1.56) / 0.695; return [lerp(0.60, 0.47, x), lerp(0.63, 0.59, x)]; };
    patch(api, 'ferrariLens', F, hl, lens, side, { steps: 4, off: 0.004 });
    patch(api, 'drl', F, span(1.64, 2.235, 16), u => { const [a, b] = lens(u); return [a + (b - a) * 0.07, a + (b - a) * 0.2]; }, side, { steps: 1, off: 0.0055 });
    patch(api, 'headlamp', F, span(2.07, 2.19, 4), u => { const [a, b] = lens(u); return [a + (b - a) * 0.45, a + (b - a) * 0.7]; }, side, { steps: 2, off: 0.005 });
    // dark line along the inner foot of the wing (the hood vents)
    const sW = (u, w) => 0.66 + 0.34 * (1 - w / prof(u).wf);
    patch(api, 'gloss', F, span(0.84, 2.33, 12), u => [sW(u, SPW(u) + 0.016), sW(u, SPW(u) - 0.006)], side, { steps: 1, off: 0.003 });
    patch(api, 'gloss', F, span(1.66, 1.74, 1), u => [sW(u, 0.16), 1], side, { steps: 3, off: 0.003 });
    patch(api, 'gloss', F, span(0.52, 0.92, 5), u => { const x = (u - 0.52) / 0.4; return [sAtV(u, lerp(0.45, 0.585, x)), sAtV(u, lerp(0.615, 0.60, x))]; }, side, { steps: 2, off: 0.0045 }); // door intake slash
  }
  api.box('plate', F, 2.366, 2.374, 0.095, 0.205, -0.25, 0.25);
  { // prancing horse on a small yellow plaque on the nose tip
    const G = surfFrame(api, F, 2.30, 0.99, 1, [-1, 0.4, 0], 0.003);
    api.box('ferrariBadge', G, -0.022, 0.022, -0.03, 0.03, -0.004, 0.0015);
    horse(api, 'ferrariBlack', G, 0.045, 0, 0, 0.002);
  }

  // ---- sides: black sills and door scoops, intakes, shut lines, mirrors, shields
  const scoopTop = curve([[-0.9, 0.57], [-0.6, 0.50], [-0.25, 0.36], [0.2, 0.25], [0.6, 0.22], [0.98, 0.21]]); // black lower door, rising to the rear intake
  for (const side of [1, -1]) {
    patch(api, 'ferrariCarbon', F, span(-0.88, 0.97, 16), u => [0.14, sAtV(u, scoopTop(u))], side, { steps: 4, off: 0.003 });
    patch(api, 'gloss', F, span(-0.88, -0.55, 4), u => [sAtV(u, scoopTop(u) - 0.2), sAtV(u, scoopTop(u) - 0.02)], side, { steps: 3, off: 0.005 });
    patch(api, 'ferrariCarbon', F, span(1.73, 2.08, 5), u => [0.14, sAtV(u, 0.2)], side, { steps: 2, off: 0.003 }); // front sill blade
    patch(api, 'ferrariCarbon', F, span(-2.33, -1.72, 14), u => [0.14, sAtV(u, SILL(u) + 0.1)], side, { steps: 2, off: 0.003 }); // rear lower
    for (const [u0, v0, v1] of [[0.83, scoopTop(0.83), 0.69], [-0.66, scoopTop(-0.66), 0.80]])
      patch(api, 'blackTrim', F, [u0, u0 - 0.012], u => [sAtV(u, v0), Math.min(sAtV(u, v1), 0.62)], side, { steps: 3, off: 0.004 });
    // mirror: yellow pod on a black stalk from the door top
    const mu = 0.50, mw = 0.95 * side;
    api.tube('ferrariCarbon', api.L(F, 0.60, 0.69, 0.82 * side), api.L(F, 0.53, 0.775, 0.915 * side), 0.016, 8);
    bodyLoft(api, 'ferrariPaint', F, u => { const x = (u - (mu - 0.11)) / 0.2; const k = Math.sqrt(Math.max(0.02, 1 - (2 * x - 1) ** 2 * (x > 0.5 ? 1 : 0.6))); return { v0: 0.785 - 0.042 * k, v1: 0.785 + 0.042 * k, wb: 0.075 * k, wt: 0.06 * k, n: 3, w0: mw }; },
      span(mu - 0.11, mu + 0.09, 7), 14);
    // Scuderia Ferrari shield on the wing behind the front wheel
    shield(api, surfFrame(api, F, 0.905, sAtV(0.905, 0.655), side, [0, 1, 0], 0.001), 0.085);
  }

  // ---- engine deck and open tail
  for (const side of [1, -1]) {
    patch(api, 'ferrariGlass', F, span(-1.95, -1.0, 6), () => [0.86, 1], side, { steps: 3, off: 0.004 });
    patch(api, 'ferrariMesh', F, span(-2.33, -2.0, 3), () => [0.83, 1], side, { steps: 3, off: 0.004 });
  }
  { // black mesh tail panel, finely split so its depth stays exact in any renderer
    const rows = span(0.33, 0.68, 3).map(v => span(-0.84, 0.84, 8).map(w => [-2.37, v, w]));
    grid(api, 'ferrariMesh', F, rows, rows.map(r => r.map(() => [-1, 0, 0])));
    api.box('ferrariMesh', F, -2.37, -2.345, 0.675, 0.68, -0.84, 0.84);
  }
  for (const side of [1, -1]) for (const [w, r] of [[0.85, 0.058], [0.69, 0.05]]) {          // twin round lamps each side
    discU(api, 'ferrariCarbon', F, -2.349, 0.745, w * side, r + 0.012, 0.012, -1);
    discU(api, 'ferrariTail', F, -2.356, 0.745, w * side, r, 0.012, -1);
    discU(api, 'taillamp', F, -2.364, 0.745, w * side, r * 0.45, 0.006, -1, 14);
  }
  // active spoiler, raised across the top of the tail
  api.prism('ferrariCarbon', F, [[-2.37, 0.86], [-2.355, 0.90], [-2.12, 0.875], [-2.12, 0.86]], -0.72, 0.72);
  for (const side of [1, -1]) api.box('ferrariCarbon', F, -2.3, -2.2, 0.79, 0.87, side * 0.5 - 0.012, side * 0.5 + 0.012);
  // diffuser with fins, three central exhausts, plate
  api.prism('ferrariCarbon', F, [[-2.365, 0.10], [-2.365, 0.34], [-2.05, 0.34], [-1.95, 0.12], [-2.0, 0.09]], -0.82, 0.82);
  for (const w of [-0.62, -0.38, 0.38, 0.62]) api.prism('ferrariCarbon', F, [[-2.372, 0.08], [-2.372, 0.30], [-2.34, 0.33], [-2.05, 0.12], [-2.05, 0.08]], w - 0.012, w + 0.012);
  for (const w of [-0.13, 0, 0.13]) {
    api.tube('ferrariExhaust', api.L(F, -2.30, 0.43, w), api.L(F, -2.372, 0.43, w), 0.047, 16);
    discU(api, 'gloss', F, -2.374, 0.43, w, 0.036, 0.004, -1, 16);
  }
  api.box('plate', F, -2.378, -2.37, 0.53, 0.64, -0.25, 0.25);
}
