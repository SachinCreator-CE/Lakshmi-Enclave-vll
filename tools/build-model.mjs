// Build the Lakshmi Enclave 3D model in construction stages (GLB), from the plans extracted from the DWG
// (data/house.raw.json + data/corrections.json) and the structural design (data/structure.json).
// Units: metres. Axes: X = plot x (left to right, seen from the road), Y = up, Z = plot y (rear to road).
// +Z points North (the compass on the stilt plan puts the road on the north side). Origin: rear-left plot corner, road level.
// Writes model/lakshmi-enclave.glb (plain), model/lakshmi-enclave.meshopt.glb (EXT_meshopt_compression),
// model/lakshmi-enclave.meta.json (stages, levels, room label positions) and model/lakshmi-enclave.glb.js (for preview.html).
// Usage: node build-model.mjs [--floors=4]   (floors of flats above the stilt parking; 4 = ground + 3)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { planFloor, key, inBand, cutsIn, junctions } from './lib/plan.mjs';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const arg = n => (process.argv.find(a => a.startsWith(`--${n}=`)) || '').split('=')[1];
const FLOORS = Number(arg('floors') ?? 4);
if (!Number.isInteger(FLOORS) || FLOORS < 1 || FLOORS > 6) throw new Error('--floors must be a whole number from 1 to 6');
const RAW = JSON.parse(readFileSync(here('../data/house.raw.json'), 'utf8'));
const COR = JSON.parse(readFileSync(here('../data/corrections.json'), 'utf8'));
const STR = JSON.parse(readFileSync(here('../data/structure.json'), 'utf8'));

// ---------------------------------------------------------------- dimensions (plan in feet, heights in metres)
const FT = 0.3048;
const parseFt = s => { if (typeof s === 'number') return s; let t = String(s).trim(); const neg = t.startsWith('-'); if (neg) t = t.slice(1); const f = t.match(/(\d+(?:\.\d+)?)'/), i = t.match(/(\d+(?:\.\d+)?)"/); const v = (f ? +f[1] : 0) + (i ? +i[1] / 12 : 0); return neg ? -v : v; };
const PLINTH = STR.levels.plinth, FH = STR.levels.floor_heights[0];
const SLAB = parseFt(STR.slab_types.S1.D) * FT;           // 6" slab
const EXC = parseFt(STR.levels.excavation_depth) * FT;     // footing bottoms
const base = k => PLINTH + k * FH;                         // k = 0 stilt (parking), 1..FLOORS flats from the ground floor up, FLOORS + 1 terrace
const ROOF = base(FLOORS + 1), WALL_H = FH - SLAB;
const HR = 2.75, HL = 3.65;                                // headroom and lift-room wall heights (assumed)
const OUT = { x0: 1.5, x1: 28.3333, y0: 1.5, y1: 39.5 };  // building outer faces
const LIFT = { x0: 12.25, x1: 17.25, y0: 28.5, y1: 32.5 };
const STAIR = { x0: 17.75, x1: 27.8333, y0: 33.0, y1: 39.0 };
const SH = 0.005 / FT;                                     // 5 mm: concrete members sit just inside plaster faces
const PLOT = STR.plot.polygon, [P0, P1, P2, P3] = PLOT;   // rear-left, rear-right, front-right, front-left
const PLAN = { stilt: planFloor(RAW, COR, 'stilt'), typical: planFloor(RAW, COR, 'typical') };
const planAt = k => (k === 0 ? PLAN.stilt : PLAN.typical);
// VLL, 2026-12-14: stilt parking, then one flat on each of the ground, first, second and third floors (G+3), terrace on top.
const ORD = ['ground', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
const LEVEL = k => (k === 0 ? 'Stilt floor' : k > FLOORS ? 'Terrace' : `${ORD[k - 1][0].toUpperCase()}${ORD[k - 1].slice(1)} floor`);
const FLOORS_TEXT = FLOORS === 1 ? 'Stilt parking, a ground floor flat, terrace' : `Stilt parking, ${FLOORS} floors of flats (ground + ${FLOORS - 1}), terrace`;
// Points along the front (road) boundary at plan x, offset in feet towards the road (negative = into the plot).
const fdx = P2[0] - P3[0], fdy = P2[1] - P3[1], fl = Math.hypot(fdx, fdy), nOut = [-fdy / fl, fdx / fl];
const frontAt = (x, off = 0) => { const y = P3[1] + (x - P3[0]) * fdy / fdx; return [x + off * nOut[0], y + off * nOut[1]]; };
// Front elevation as built, measured off VLL's photos of the finished building (2026-12-14). The drawing shows the front wall plain.
const FRONT = OUT.y1;                                       // the front face
const EYEBROW = { x0: 1.0, x1: 13.0, below: [0.55, 0.30], depth: 0.45 / FT }; // brown band under each slab of the sit-out bay (metres below the slab top)
const SITOUT = { x0: 1.997, x1: 11.747, y0: 32.999, y1: 38.999, ceiling: 2.58 }; // sit-out faces (feet) and its false ceiling (m above the floor)
const STILT_HEAD = 2.05;                                    // head of the parking and lobby openings in the front, above the stilt floor
const CLAD_X = 22.85;                                       // grooved cladding from here to the right corner, ground to the headroom top
const SCREEN = 2.5;                                         // timber louvre screen across the front of the sit-out's side opening (feet)
const W1 = { s: 13.375, e: 17.125, sill: 0.45, head: 2.35 }; // headroom window, in line with the lobby windows below
const NAME_BOARD = { text: 'LAKSHMI ENCLAVE # 3/2-2', x: 7.1, width: 2.45, height: 0.21 }; // gold letters on the band over the parking
const GATE = { posts: [1.85, 13.65, 17.3], car: [2.1, 13.4], wicket: [13.9, 17.05], top: 1.8 }; // plan x (feet); top in metres
const DRIVE = [2.0, 13.45];                                 // kerb cut and ramp in front of the car gate

// ---------------------------------------------------------------- geometry
const nodes = new Map(); // name -> { extras, parent, prims: Map(material -> { p, n, i }) }
let current = null, stageName = null, stageNo = 0;
function stage(slug, label, extras = {}) { stageNo++; stageName = `stage-${String(stageNo).padStart(2, '0')}-${slug}`; nodes.set(stageName, { extras: { stage: stageNo, label, ...extras }, parent: null, prims: new Map() }); current = null; }
function part(name, extras = {}) { if (nodes.has(name)) throw new Error(`duplicate part ${name}`); nodes.set(name, { extras: { stage: stageNo, ...extras }, parent: stageName, prims: new Map() }); current = name; }
function acc(mat) { const N = nodes.get(current); if (!N) throw new Error('geometry outside a part'); if (!N.prims.has(mat)) N.prims.set(mat, { p: [], n: [], i: [] }); return N.prims.get(mat); }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = v => Math.hypot(v[0], v[1], v[2]);
const norm = v => { const l = len(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function face(mat, V, nrm) { // convex polygon, one flat normal; triangle winding follows the normal
  const A = acc(mat), b0 = A.p.length / 3;
  for (const v of V) { A.p.push(v[0], v[1], v[2]); A.n.push(nrm[0], nrm[1], nrm[2]); }
  for (let k = 1; k < V.length - 1; k++) {
    const c = cross(sub(V[k], V[0]), sub(V[k + 1], V[0]));
    if (len(c) < 1e-12) continue;
    if (dot(c, nrm) >= 0) A.i.push(b0, b0 + k, b0 + k + 1); else A.i.push(b0, b0 + k + 1, b0 + k);
  }
}
function prism(mat, poly, y0, y1) { // convex [[x, z]] in metres, extruded from y0 to y1
  if (y1 - y0 < 1e-4) return;
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  face(mat, poly.map(([x, z]) => [x, y1, z]), [0, 1, 0]);
  face(mat, poly.map(([x, z]) => [x, y0, z]), [0, -1, 0]);
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
    let nx = b[1] - a[1], nz = -(b[0] - a[0]);
    if (nx * ((a[0] + b[0]) / 2 - cx) + nz * ((a[1] + b[1]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
    face(mat, [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], norm([nx, 0, nz]));
  }
}
const polyF = (mat, P, h0, h1) => prism(mat, P.map(([x, y]) => [x * FT, y * FT]), h0, h1);
function boxF(mat, x0, x1, y0, y1, h0, h1) { // plan feet (either order), heights in metres
  const a = Math.min(x0, x1), b = Math.max(x0, x1), c = Math.min(y0, y1), d = Math.max(y0, y1);
  if (b - a < 1e-4 || d - c < 1e-4) return;
  polyF(mat, [[a, c], [b, c], [b, d], [a, d]], h0, h1);
}
const rectF = (mat, r, h0, h1) => { if (r.x1 - r.x0 > 1e-4 && r.y1 - r.y0 > 1e-4) boxF(mat, r.x0, r.x1, r.y0, r.y1, h0, h1); };
function hexa(mat, c) { // 8 corners in metres: 0-3 bottom ring, 4-7 top ring in the same order
  const ctr = c.reduce((s, p) => [s[0] + p[0] / 8, s[1] + p[1] / 8, s[2] + p[2] / 8], [0, 0, 0]);
  for (const f of [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
    const V = f.map(i => c[i]);
    let n = cross(sub(V[1], V[0]), sub(V[2], V[0]));
    if (len(n) < 1e-12) n = cross(sub(V[2], V[0]), sub(V[3], V[0]));
    n = norm(n);
    const fc = V.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4], [0, 0, 0]);
    if (dot(n, sub(fc, ctr)) < 0) n = n.map(x => -x);
    face(mat, V, n);
  }
}
function bar(mat, p, q, w, h) { // straight member between two points in metres, w wide, h deep
  const d = norm(sub(q, p)); let s = cross(d, [0, 1, 0]); if (len(s) < 1e-6) s = [1, 0, 0]; s = norm(s); const u = norm(cross(s, d));
  const o = (P, a, b) => [P[0] + s[0] * a + u[0] * b, P[1] + s[1] * a + u[1] * b, P[2] + s[2] * a + u[2] * b];
  const W = w / 2, H = h / 2;
  hexa(mat, [o(p, -W, -H), o(p, W, -H), o(q, W, -H), o(q, -W, -H), o(p, -W, H), o(p, W, H), o(q, W, H), o(q, -W, H)]);
}
const P3D = (x, y, h) => [x * FT, h, y * FT];
function segWall(mat, p, q, t, h0, h1) { // wall centred on plan segment p-q (feet), t feet thick
  const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), nx = -dy / L * t / 2, ny = dx / L * t / 2;
  polyF(mat, [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny]], h0, h1);
}
function cylinder(mat, cx, cz, r, y0, y1, seg = 24) { // metres, smooth sides
  const ring = [...Array(seg)].map((_, k) => { const a = k / seg * Math.PI * 2; return [cx + r * Math.cos(a), cz + r * Math.sin(a)]; });
  face(mat, ring.map(([x, z]) => [x, y1, z]), [0, 1, 0]);
  face(mat, ring.map(([x, z]) => [x, y0, z]), [0, -1, 0]);
  const A = acc(mat);
  for (let k = 0; k < seg; k++) {
    const a = ring[k], b = ring[(k + 1) % seg], na = norm([a[0] - cx, 0, a[1] - cz]), nb = norm([b[0] - cx, 0, b[1] - cz]), b0 = A.p.length / 3;
    A.p.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]);
    A.n.push(...na, ...nb, ...nb, ...na);
    A.i.push(b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2);
  }
}
function tube(mat, p, q, r, seg = 12) { // round bar between two points in metres, smooth sides
  const d = norm(sub(q, p)); let s = cross(d, [0, 1, 0]); if (len(s) < 1e-6) s = [1, 0, 0]; s = norm(s); const u = norm(cross(s, d));
  const ring = P => [...Array(seg)].map((_, k) => { const a = k / seg * Math.PI * 2, n = [0, 1, 2].map(i => s[i] * Math.cos(a) + u[i] * Math.sin(a)); return { v: n.map((x, i) => P[i] + x * r), n }; });
  const A = ring(p), B = ring(q), M = acc(mat);
  for (let k = 0; k < seg; k++) {
    const a = A[k], b = A[(k + 1) % seg], c = B[(k + 1) % seg], e = B[k], b0 = M.p.length / 3;
    M.p.push(...a.v, ...b.v, ...c.v, ...e.v); M.n.push(...a.n, ...b.n, ...c.n, ...e.n);
    M.i.push(b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2);
  }
  face(mat, A.map(x => x.v), d.map(x => -x)); face(mat, B.map(x => x.v), d);
}
function sphere(mat, c, r, seg = 12) { // smooth ball, centre in metres
  const M = acc(mat), b0 = M.p.length / 3, rows = seg / 2;
  for (let j = 0; j <= rows; j++) for (let k = 0; k <= seg; k++) {
    const t = j / rows * Math.PI, a = k / seg * Math.PI * 2, n = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
    M.p.push(c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r); M.n.push(...n);
  }
  for (let j = 0; j < rows; j++) for (let k = 0; k < seg; k++) { const a = b0 + j * (seg + 1) + k, b = a + seg + 1; M.i.push(a, a + 1, b, a + 1, b + 1, b); }
}
function stroke(mat, [x1, h1], [x2, h2], w, z0, z1) { // flat bar in the front plane from (x, h) to (x, h) in metres, w wide, standing from z0 to z1
  const L = Math.hypot(x2 - x1, h2 - h1) || 1, dx = (x2 - x1) / L * w / 2, dh = (h2 - h1) / L * w / 2;
  const C = [[x1 - dx - dh, h1 - dh + dx], [x2 + dx - dh, h2 + dh + dx], [x2 + dx + dh, h2 + dh - dx], [x1 - dx + dh, h1 - dh - dx]];
  hexa(mat, [...C.map(([x, h]) => [x, h, z0]), ...C.map(([x, h]) => [x, h, z1])]);
}
const GLYPHS = { // a stroke font for the name board: polylines on a 4 wide, 6 high grid
  A: [[[0, 0], [2, 6], [4, 0]], [[0.7, 2.2], [3.3, 2.2]]],
  C: [[[4, 4.8], [3, 6], [1, 6], [0, 4.8], [0, 1.2], [1, 0], [3, 0], [4, 1.2]]],
  E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3, 3]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[0, 0], [0, 6]]],
  K: [[[0, 0], [0, 6]], [[4, 6], [0, 2]], [[1.4, 3.4], [4, 0]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  M: [[[0, 0], [0, 6], [2, 2.5], [4, 6], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  S: [[[4, 4.8], [3, 6], [1, 6], [0, 4.8], [0, 4], [1, 3], [3, 3], [4, 2], [4, 1.2], [3, 0], [1, 0], [0, 1.2]]],
  V: [[[0, 6], [2, 0], [4, 6]]],
  '#': [[[1.3, 0.6], [1.7, 5.4]], [[2.7, 0.6], [3.1, 5.4]], [[0.4, 2], [4, 2]], [[0.2, 4], [3.8, 4]]],
  2: [[[0, 4.8], [1, 6], [3, 6], [4, 4.8], [4, 4], [0, 0], [4, 0]]],
  3: [[[0, 4.8], [1, 6], [3, 6], [4, 4.8], [4, 4], [3, 3], [1.6, 3]], [[3, 3], [4, 2], [4, 1.2], [3, 0], [1, 0], [0, 1.2]]],
  '/': [[[0.5, 0], [3.5, 6]]],
  '-': [[[0.6, 3], [3.4, 3]]],
};
const glyphW = ch => (ch === ' ' ? 2.4 : ch === 'I' ? 0 : 4);
function rectMinus(o, holes) { // axis-aligned rect minus rect holes, as a list of rects (feet)
  const xs = [...new Set([o.x0, o.x1, ...holes.flatMap(h => [h.x0, h.x1])].filter(x => x >= o.x0 && x <= o.x1))].sort((a, b) => a - b);
  const ys = [...new Set([o.y0, o.y1, ...holes.flatMap(h => [h.y0, h.y1])].filter(y => y >= o.y0 && y <= o.y1))].sort((a, b) => a - b);
  const out = [];
  for (let j = 0; j < ys.length - 1; j++) {
    let run = null;
    for (let i = 0; i < xs.length - 1; i++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
      if (!holes.some(h => cx > h.x0 && cx < h.x1 && cy > h.y0 && cy < h.y1)) { if (run) run.x1 = xs[i + 1]; else run = { x0: xs[i], x1: xs[i + 1], y0: ys[j], y1: ys[j + 1] }; }
      else if (run) { out.push(run); run = null; }
    }
    if (run) out.push(run);
  }
  return out;
}
const shrink = (r, d = SH) => ({ x0: r.x0 + d, x1: r.x1 - d, y0: r.y0 + d, y1: r.y1 - d });
const clip = (r, b) => ({ x0: Math.max(r.x0, b.x0), x1: Math.min(r.x1, b.x1), y0: Math.max(r.y0, b.y0), y1: Math.min(r.y1, b.y1) });
const IN = shrink(OUT);

// ---------------------------------------------------------------- walls and fittings of one floor
function walls(plan, y0) {
  for (const w of plan.walls) {
    const wk = key(w.o, w.c0, w.s);
    const cuts = cutsIn(plan, w).map(c => ({ a: c.a, b: c.b, sill: c.op.sill, head: c.op.head, open: false }));
    for (const p of plan.partial) if (p.wall === wk) cuts.push({ a: p.s, b: p.e, sill: p.height_m, head: p.head_m ?? WALL_H, open: p.head_m == null }); // a low wall, open up to a downstand if head_m is given
    cuts.sort((p, q) => p.a - q.a);
    const piece = (a, b, h0, h1) => { if (b - a < 0.01 || h1 - h0 < 0.005) return; if (w.o === 'h') boxF('wall', a, b, w.c0, w.c1, y0 + h0, y0 + h1); else boxF('wall', w.c0, w.c1, a, b, y0 + h0, y0 + h1); };
    let cur = w.s;
    for (const c of cuts) {
      if (c.a > cur) piece(cur, c.a, 0, WALL_H);
      const a = Math.max(c.a, cur);
      piece(a, c.b, 0, c.sill);
      if (!c.open) piece(a, c.b, c.head, WALL_H);
      cur = Math.max(cur, c.b);
    }
    if (cur < w.e) piece(cur, w.e, 0, WALL_H);
  }
  for (const op of plan.ops) { // lintel and sill infill for openings that sit in a gap between walls
    if (inBand(plan, op)) continue;
    const piece = (h0, h1) => { if (h1 - h0 < 0.005) return; if (op.o === 'h') boxF('wall', op.s, op.e, op.c0, op.c1, y0 + h0, y0 + h1); else boxF('wall', op.c0, op.c1, op.s, op.e, y0 + h0, y0 + h1); };
    piece(0, op.sill); piece(op.head, WALL_H);
  }
  for (const c of junctions(plan)) rectF('wall', c, y0, y0 + WALL_H);
}
const isExterior = op => op.o === 'h' ? (op.c0 <= OUT.y0 + 0.05 || op.c1 >= OUT.y1 - 0.05) : (op.c0 <= OUT.x0 + 0.05 || op.c1 >= OUT.x1 - 0.05);
const outward = op => op.o === 'h' ? (op.c0 <= OUT.y0 + 0.05 ? { face: op.c0, dir: -1 } : { face: op.c1, dir: 1 }) : (op.c0 <= OUT.x0 + 0.05 ? { face: op.c0, dir: -1 } : { face: op.c1, dir: 1 });
function fittings(plan, y0, arcs = []) {
  for (const op of plan.ops) {
    const cm = (op.c0 + op.c1) / 2, w = op.e - op.s, fr = 0.05 / FT;
    const along = (a, b, h0, h1, mat, t, off = 0) => { const tt = t / FT / 2, c = cm + off; if (op.o === 'h') boxF(mat, a, b, c - tt, c + tt, y0 + h0, y0 + h1); else boxF(mat, c - tt, c + tt, a, b, y0 + h0, y0 + h1); };
    if (op.tag === 'WL') { // lift-lobby window as built: six round bars of bare (unpainted) steel, no glass
      for (let k = 1; k <= 6; k++) { const x = op.s + w * k / 7, [px, pz] = op.o === 'h' ? [x, cm] : [cm, x]; cylinder('steel', px * FT, pz * FT, 0.016, y0 + op.sill, y0 + op.head, 10); }
    } else if (op.tag === 'WS') { // staircase window as built: white uPVC frame, two glazed sashes, a steel grill on the inside
      const f = 0.06 / FT, sf = 0.035 / FT, mid = (op.s + op.e) / 2, lo = op.sill + 0.06, hi = op.head - 0.06;
      along(op.s, op.s + f, op.sill, op.head, 'upvc', 0.07); along(op.e - f, op.e, op.sill, op.head, 'upvc', 0.07);
      along(op.s + f, op.e - f, op.sill, lo, 'upvc', 0.07); along(op.s + f, op.e - f, hi, op.head, 'upvc', 0.07);
      for (const [a, b] of [[op.s + f, mid], [mid, op.e - f]]) {
        along(a, a + sf, lo, hi, 'upvc', 0.05); along(b - sf, b, lo, hi, 'upvc', 0.05);
        along(a + sf, b - sf, lo, lo + 0.035, 'upvc', 0.05); along(a + sf, b - sf, hi - 0.035, hi, 'upvc', 0.05);
        along(a + sf, b - sf, lo + 0.035, hi - 0.035, 'glass', 0.008);
      }
      const n = Math.max(2, Math.round(w * FT / 0.11));
      for (let k = 1; k < n; k++) { const x = op.s + w * k / n; along(x - 0.008 / FT, x + 0.008 / FT, op.sill, op.head, 'frame', 0.012, -0.055 / FT); }
    } else if (op.kind === 'window' && op.tag !== 'FG') {
      along(op.s, op.e, op.sill + 0.03, op.head - 0.03, 'glass', 0.012);
      along(op.s, op.s + fr, op.sill, op.head, 'frame', 0.07); along(op.e - fr, op.e, op.sill, op.head, 'frame', 0.07);
      along(op.s, op.e, op.sill, op.sill + 0.05, 'frame', 0.07); along(op.s, op.e, op.head - 0.05, op.head, 'frame', 0.07);
      const n = Math.max(1, Math.ceil(w * FT / 0.95));
      for (let k = 1; k < n; k++) { const x = op.s + w * k / n; along(x - fr / 2, x + fr / 2, op.sill, op.head, 'frame', 0.07); }
    } else if (op.kind === 'grill' && op.tag === 'SS') { // collapsible safety gate at the flat entrance, folded open against the timber screen
      const b = 0.018 / FT, stack = 0.55, n = 12, end = op.e - SCREEN;
      for (let k = 0; k <= n; k++) { const x = end - stack + (stack - b) * k / n; along(x, x + b, 0.02, op.head - 0.04, 'steel', 0.03); }
      along(op.s, end, op.head - 0.04, op.head, 'steel', 0.05); along(end - stack, end, 1.0, 1.04, 'steel', 0.04);
      // As built, the front of this opening is closed by a timber louvre screen, floor to ceiling, on the sit-out side (the lower x side).
      const off = -(op.c1 - op.c0) / 2 - 0.0425 / FT;
      along(end, end + 0.05 / FT, 0.01, SITOUT.ceiling - 0.01, 'timber', 0.09, off); along(op.e - 0.05 / FT, op.e, 0.01, SITOUT.ceiling - 0.01, 'timber', 0.09, off);
      for (let h = 0.05; h < SITOUT.ceiling - 0.08; h += 0.1) along(end, op.e, h, h + 0.07, 'timber', 0.075, off);
    } else if (op.kind === 'window' || op.kind === 'grill') { // FG fabricated grill
      const mat = op.kind === 'grill' ? 'steel' : 'frame', gap = op.kind === 'grill' ? 0.1 : 0.12, b = 0.018 / FT;
      const n = Math.max(2, Math.round(w * FT / gap));
      for (let k = 0; k <= n; k++) { const x = op.s + (w - b) * k / n; along(x, x + b, op.sill, op.head, mat, 0.018); }
      along(op.s, op.e, op.sill, op.sill + 0.04, mat, 0.04); along(op.s, op.e, op.head - 0.04, op.head, mat, 0.04);
      if (op.kind === 'grill') along(op.s, op.e, 1.0, 1.04, mat, 0.04);
    } else if (op.kind === 'door') {
      // A door with a swing arc on the drawing stands open the way the plan draws it (leaf at 90 degrees at the hinge).
      // Doors without one (the sliding lift door) stay shut.
      const swings = arcs.filter(a => { const al = op.o === 'h' ? a.c[0] : a.c[1], pp = op.o === 'h' ? a.c[1] : a.c[0]; return al > op.s - 0.6 && al < op.e + 0.6 && pp > op.c0 - 0.6 && pp < op.c1 + 0.6 && a.r < w + 0.6; });
      const lt = 0.04 / FT, mid = (op.s + op.e) / 2;
      for (const a of swings) {
        const perp = p => (op.o === 'h' ? p[1] : p[0]) - cm, tip = Math.abs(perp(a.ends[0])) > Math.abs(perp(a.ends[1])) ? a.ends[0] : a.ends[1];
        const side = Math.sign(perp(tip)) || 1, al = op.o === 'h' ? a.c[0] : a.c[1], hinge = Math.min(op.e - fr, Math.max(op.s + fr, al));
        const [a0, a1] = al < mid ? [hinge, hinge + lt] : [hinge - lt, hinge], face = side > 0 ? op.c1 : op.c0, p1 = face + side * Math.min(a.r, w - 2 * fr);
        if (op.o === 'h') boxF('door', a0, a1, face, p1, y0, y0 + op.head - 0.05); else boxF('door', face, p1, a0, a1, y0, y0 + op.head - 0.05);
      }
      if (!swings.length) along(op.s + fr, op.e - fr, 0, op.head - 0.05, op.tag === 'DL' ? 'steel' : 'door', 0.04);
      along(op.s, op.s + fr, 0, op.head, 'frame', 0.1); along(op.e - fr, op.e, 0, op.head, 'frame', 0.1); along(op.s, op.e, op.head - 0.05, op.head, 'frame', 0.1);
    }
  }
}
function sunshades(plan, y0) { // 1 ft chajjas over the side and rear windows (assumed; the setbacks are only 1'6" to 2'0")
  for (const op of plan.ops) { // the front windows have brown surrounds instead (as built)
    if (op.kind !== 'window' || op.tag === 'FG' || !isExterior(op) || op.via === 'add') continue;
    const o = outward(op), depth = 0.3 / FT, ext = 0.15 / FT, h0 = y0 + op.head + 0.06, h1 = h0 + 0.075;
    if (op.o === 'h') boxF('trim', op.s - ext, op.e + ext, o.face, o.face + o.dir * depth, h0, h1);
    else boxF('trim', o.face, o.face + o.dir * depth, op.s - ext, op.e + ext, h0, h1);
  }
}
function railings(plan, y0) { // on the low sit-out walls: glass between round steel posts (as built), or a plain steel rail
  for (const p of plan.partial) {
    if (!p.rail) continue;
    const w = plan.walls.find(x => key(x.o, x.c0, x.s) === p.wall); if (!w) continue;
    if (p.rail === 'glass' && w.o === 'h') {
      const cm = (w.c0 + w.c1) / 2, h0 = y0 + p.height_m, top = y0 + 1.05, z = cm * FT, n = 3;
      const xs = [...Array(n + 1)].map((_, k) => p.s + 0.2 + (p.e - p.s - 0.4) * k / n); // 4 posts, 3 panes
      for (const x of xs) cylinder('steel', x * FT, z, 0.022, h0, top, 12);
      for (let k = 0; k < n; k++) boxF('railglass', xs[k] + 0.12, xs[k + 1] - 0.12, cm - 0.02, cm + 0.02, h0 + 0.06, top - 0.07);
      tube('steel', [p.s * FT, top + 0.02, z], [p.e * FT, top + 0.02, z], 0.025);
      for (let r = 1; r <= 4; r++) { const h = h0 + 0.1 + (top - h0 - 0.25) * (r - 1) / 3; tube('steel', [xs[0] * FT, h, z + 0.03], [xs[n] * FT, h, z + 0.03], 0.006, 8); }
      continue;
    }
    const cm = (w.c0 + w.c1) / 2, t = 0.04 / FT, n = Math.max(2, Math.round((p.e - p.s) * FT / 1.0));
    for (let k = 0; k <= n; k++) { const x = p.s + (p.e - p.s - t) * k / n; if (w.o === 'h') boxF('steel', x, x + t, cm - t / 2, cm + t / 2, y0 + p.height_m, y0 + 1.1); else boxF('steel', cm - t / 2, cm + t / 2, x, x + t, y0 + p.height_m, y0 + 1.1); }
    if (w.o === 'h') boxF('steel', p.s, p.e, cm - t, cm + t, y0 + 1.06, y0 + 1.1); else boxF('steel', cm - t, cm + t, p.s, p.e, y0 + 1.06, y0 + 1.1);
  }
}

function finishes(k) { // as built (photos): sit-out false ceilings with downlights and a stone mosaic back wall, dark tiles in the stilt lobby
  const b = base(k);
  if (k === 0) { // stilt lobby: dark tiles on the lift wall, round the lift door
    const dl = PLAN.stilt.ops.find(o => o.tag === 'DL');
    for (const r of rectMinus({ x0: 12.254, x1: 17.254, y0: 0, y1: WALL_H }, dl ? [{ x0: dl.s, x1: dl.e, y0: 0, y1: dl.head }] : [])) boxF('lobbytile', r.x0, r.x1, 32.999, 32.999 + 0.01 / FT, b + r.y0, b + r.y1);
    return;
  }
  if (k > FLOORS) return;
  const S = SITOUT;
  boxF('wall', S.x0 + SH, S.x1 - SH, S.y0 + SH, S.y1 - SH, b + S.ceiling, b + S.ceiling + 0.02);
  for (const f of [1, 3, 5]) cylinder('lamp', (S.x0 + (S.x1 - S.x0) * f / 6) * FT, 36.0 * FT, 0.05, b + S.ceiling - 0.008, b + S.ceiling, 16);
  // split-stone mosaic on the back wall, round the main door and the window (strips 15 cm high, 8 mm joints):
  // seen in the ground floor sit-out; VLL asked for it on every floor (2026-12-14). Each floor gets its own random layout.
  const holes = PLAN.typical.ops.filter(o => o.o === 'h' && Math.abs(o.c1 - S.y0) < 0.05 && o.s < S.x1 && o.e > S.x0).map(o => ({ x0: o.s, x1: o.e, y0: o.sill, y1: o.head }));
  const free = rectMinus({ x0: S.x0, x1: S.x1, y0: 0, y1: S.ceiling }, holes), J = 0.004;
  for (const r of free) boxF('grout', r.x0, r.x1, S.y0, S.y0 + 0.006 / FT, b + r.y0, b + r.y1);
  let seed = 11 + 7 * k; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let h = 0, row = 0; h < S.ceiling - 0.01; h += 0.15, row++) {
    for (let x = S.x0 - (row % 2) * 0.4; x < S.x1;) {
      const wd = (0.16 + 0.16 * rnd()) / FT, mat = ['stone1', 'stone2', 'stone3'][Math.floor(rnd() * 3)];
      const st = { x0: x + J / FT, x1: x + wd - J / FT, y0: h + J, y1: Math.min(h + 0.15, S.ceiling) - J };
      for (const r of free) { const c = clip(st, r); if (c.x1 - c.x0 > 0.01 && c.y1 - c.y0 > 0.005) boxF(mat, c.x0, c.x1, S.y0, S.y0 + 0.014 / FT, b + c.y0, b + c.y1); }
      x += wd;
    }
  }
}

// ---------------------------------------------------------------- structure
const GX = Object.fromEntries(STR.grid.x), GY = Object.fromEntries(STR.grid.y);
const gx = v => (typeof v === 'number' ? v : GX[v]), gy = v => (typeof v === 'number' ? v : GY[v]);
function colRect(c) { const T = STR.column_types[c.type]; let bx = parseFt(T.b), dy = parseFt(T.D); if (c.rotate) [bx, dy] = [dy, bx]; return { x0: c.x - bx / 2, x1: c.x + bx / 2, y0: c.y - dy / 2, y1: c.y + dy / 2 }; }
const footings = [];
for (const c of STR.columns) {
  const F = STR.footing_types[c.footing]; if (!F) continue;
  let L = parseFt(F.L), B = parseFt(F.B); if (c.rotate_footing) [L, B] = [B, L];
  const [ox, oy] = (c.footing_offset || ['0"', '0"']).map(parseFt);
  footings.push({ mark: c.footing, cx: c.x + ox, cy: c.y + oy, L, B, D: parseFt(F.D) * FT });
}
for (const cf of STR.combined_footings) {
  const [a, b] = cf.columns.map(id => STR.columns.find(c => c.id === id));
  const [ox, oy] = (cf.offset || ['0"', '0"']).map(parseFt);
  footings.push({ mark: cf.mark, cx: (a.x + b.x) / 2 + ox, cy: (a.y + b.y) / 2 + oy, L: parseFt(cf.L), B: parseFt(cf.B), D: parseFt(cf.D) * FT, label: cf.label });
}
const footingOf = c => footings.find(f => Math.abs(f.cx - c.x) <= f.L / 2 + 0.01 && Math.abs(f.cy - c.y) <= f.B / 2 + 0.01);
const BEAMS = STR.beam_levels[0].beams; // the typical floors repeat the stilt-roof layout ("same")
function beams(range) { // range(D in metres) -> [bottom, top]
  for (const b of BEAMS) {
    let from = b.from;
    for (const s of b.segments || [{ to: b.to, type: b.type }]) {
      const T = STR.beam_types[s.type || b.type], bw = parseFt(T.b), [h0, h1] = range(parseFt(T.D) * FT);
      const r = b.y !== undefined
        ? { x0: Math.min(gx(from), gx(s.to)), x1: Math.max(gx(from), gx(s.to)), y0: gy(b.y) - bw / 2, y1: gy(b.y) + bw / 2 }
        : { x0: gx(b.x) - bw / 2, x1: gx(b.x) + bw / 2, y0: Math.min(gy(from), gy(s.to)), y1: Math.max(gy(from), gy(s.to)) };
      if (h1 - h0 > 0.005) rectF('concrete', clip(shrink(r), IN), h0, h1);
      from = s.to;
    }
  }
}
const slab = (top, holes) => { for (const r of rectMinus(OUT, holes)) rectF('concrete', r, top - SLAB, top); };
function stairs(k) { // dog-leg: flight A up along +x at the rear half, landing at the right, flight B back along -x
  const b = base(k), T = 10 / 12, R = FH / 20, W = 0.15, gap = 0.1;
  const ym = (STAIR.y0 + STAIR.y1) / 2, xl = STAIR.x0 + 9 * T;
  for (let i = 1; i <= 9; i++) boxF('concrete', STAIR.x0 + (i - 1) * T, STAIR.x0 + i * T, STAIR.y0 + SH, ym - gap, b + (i - 1) * R - W, b + i * R);
  boxF('concrete', xl, STAIR.x1 - SH, STAIR.y0 + SH, STAIR.y1 - SH, b + 10 * R - W, b + 10 * R);
  for (let j = 1; j <= 9; j++) boxF('concrete', xl - j * T, xl - (j - 1) * T, ym + gap, STAIR.y1 - SH, b + (9 + j) * R - W, b + (10 + j) * R);
  const yA = ym - gap - 0.15, yB = ym + gap + 0.15;
  bar('steel', P3D(STAIR.x0, yA, b + R + 0.9), P3D(xl, yA, b + 10 * R + 0.9), 0.045, 0.045);
  bar('steel', P3D(xl, yB, b + 11 * R + 0.9), P3D(STAIR.x0, yB, b + 20 * R + 0.9), 0.045, 0.045);
  for (let i = 1; i <= 9; i += 2) {
    const xa = STAIR.x0 + (i - 0.5) * T, xb = xl - (i - 0.5) * T;
    boxF('steel', xa - 0.04, xa + 0.04, yA - 0.04, yA + 0.04, b + i * R, b + (i + 0.5) * R + 0.9);
    boxF('steel', xb - 0.04, xb + 0.04, yB - 0.04, yB + 0.04, b + (10 + i) * R, b + (10.5 + i) * R + 0.9);
  }
}

// ---------------------------------------------------------------- stages
stage('site', 'The plot');
part('site-surroundings');
polyF('ground', [[-12, -10], [42.33, -10], [42.33, 0], [-12, 0]], -0.3, 0);   // behind the rear boundary
polyF('ground', [[-12, 0], P0, P3, frontAt(-12)], -0.3, 0);                    // left neighbour
polyF('ground', [P1, [42.33, 0], frontAt(42.33), P2], -0.3, 0);                // right neighbour
polyF('paving', [frontAt(-12), frontAt(DRIVE[0]), frontAt(DRIVE[0], 3), frontAt(-12, 3)], -0.3, 0.15);             // footpath
polyF('paving', [frontAt(DRIVE[0]), frontAt(DRIVE[1]), frontAt(DRIVE[1], 3), frontAt(DRIVE[0], 3)], -0.3, 0.02);   // kerb cut at the car gate
polyF('paving', [frontAt(DRIVE[1]), frontAt(42.33), frontAt(42.33, 3), frontAt(DRIVE[1], 3)], -0.3, 0.15);
polyF('road', [frontAt(-12, 3), frontAt(42.33, 3), frontAt(42.33, 33), frontAt(-12, 33)], -0.3, 0);
for (let x = -10; x < 41; x += 20) polyF('marking', [frontAt(x, 17.8), frontAt(x + 10, 17.8), frontAt(x + 10, 18.2), frontAt(x, 18.2)], 0, 0.006);
part('site-plot', { role: 'ground' });
polyF('earth', PLOT, -0.3, 0);

stage('footings', 'Excavation, footings and pedestals');
part('footings');
for (const f of footings) boxF('concrete', f.cx - f.L / 2, f.cx + f.L / 2, f.cy - f.B / 2, f.cy + f.B / 2, -EXC, -EXC + f.D);
part('pedestals');
for (const c of STR.columns) { const f = footingOf(c); rectF('concrete', clip(shrink(colRect(c)), IN), f ? -EXC + f.D : -1.2, PLINTH); }
stage('plinth', 'Plinth beams and parking floor');
part('plinth-beams');
beams(() => [PLINTH - 0.3, PLINTH]);
part('plinth');  // filled and paved 3 cm below the beam tops, so the beam grid still reads
boxF('paving', OUT.x0, OUT.x1, OUT.y0, OUT.y1, 0, PLINTH - 0.03);

for (let k = 0; k <= FLOORS; k++) {
  const top = base(k + 1);
  stage(`frame-L${k}`, `${LEVEL(k)} columns, ${LEVEL(k + 1).toLowerCase()} slab`, { level: k, level_name: LEVEL(k) });
  part(`frame-L${k}`, { level: k });
  for (const c of STR.columns) rectF('concrete', clip(shrink(colRect(c)), IN), base(k), top - SLAB);
  beams(D => [top - D, top - SLAB]);
  slab(top, [LIFT, STAIR]);
  part(`stairs-L${k}`, { level: k });
  stairs(k);
}

stage('headroom', 'Headroom and lift room', { level: FLOORS + 1 });
part('headroom', { level: FLOORS + 1 });
{
  const hw = (x0, x1, y0, y1, h) => boxF('wall', x0, x1, y0, y1, ROOF, ROOF + h), door = [34.5, 37.5];
  hw(11.75, 12.25, 32.5, door[0], HR); hw(11.75, 12.25, door[1], OUT.y1, HR); boxF('wall', 11.75, 12.25, door[0], door[1], ROOF + 2.134, ROOF + HR);
  hw(27.8333, OUT.x1, 32.5, OUT.y1, HR); hw(17.75, 27.8333, 32.5, 33.0, HR);
  hw(12.25, W1.s, 39.0, OUT.y1, HR); hw(W1.e, 27.8333, 39.0, OUT.y1, HR); // front wall, with the lobby window W1 (as built)
  boxF('wall', W1.s, W1.e, 39.0, OUT.y1, ROOF, ROOF + W1.sill); boxF('wall', W1.s, W1.e, 39.0, OUT.y1, ROOF + W1.head, ROOF + HR);
  hw(11.75, 17.75, 28.0, 28.5, HL); hw(11.75, 12.25, 28.5, 32.5, HL); hw(17.25, 17.75, 28.5, 33.0, HL); hw(12.25, 17.25, 32.5, 33.0, HL);
  boxF('concrete', 11.5, OUT.x1, 32.5, OUT.y1, ROOF + HR, ROOF + HR + SLAB);
  boxF('concrete', 11.5, 18.0, 27.75, 33.0, ROOF + HL, ROOF + HL + SLAB);
}

stage('masonry', 'Block walls');
for (let k = 0; k <= FLOORS; k++) {
  part(`masonry-L${k}`, { level: k });
  walls(planAt(k), base(k));
  for (const c of STR.columns) rectF('wall', clip(colRect(c), OUT), base(k), base(k + 1) - SLAB); // plastered columns
  if (k === 0) boxF('wall', 2.004, 11.754, 38.999, 39.499, base(0) + STILT_HEAD, base(1) - SLAB); // downstand over the parking entrance (as built)
}
part('parapet', { level: FLOORS + 1 });
boxF('wall', OUT.x0, OUT.x1, OUT.y0, OUT.y0 + 0.5, ROOF, ROOF + 1.0);
boxF('wall', OUT.x0, OUT.x0 + 0.5, OUT.y0 + 0.5, OUT.y1, ROOF, ROOF + 1.0);
boxF('wall', OUT.x1 - 0.5, OUT.x1, OUT.y0 + 0.5, 32.5, ROOF, ROOF + 1.0);
boxF('wall', OUT.x0 + 0.5, 11.75, OUT.y1 - 0.5, OUT.y1, ROOF, ROOF + 1.0);

stage('facade', 'Facade: eyebrows, window surrounds, cladding, railings, name board');
part('floor-bands'); // on the sides and rear; the front has none (as built), its slab edges are plastered flush
{
  const bp = 0.05 / FT;
  for (let k = 1; k <= FLOORS + 1; k++) {
    const h0 = base(k) - SLAB - 0.05, h1 = base(k) + 0.05;
    boxF('trim', OUT.x0 - bp, OUT.x1 + bp, OUT.y0 - bp, OUT.y0, h0, h1);
    boxF('trim', OUT.x0 - bp, OUT.x0, OUT.y0, OUT.y1, h0, h1); boxF('trim', OUT.x1, OUT.x1 + bp, OUT.y0, OUT.y1, h0, h1);
    boxF('wall', OUT.x0, CLAD_X, FRONT, FRONT + 0.004 / FT, h0, h1);
  }
}
part('eyebrows'); // brown projecting band under each slab across the sit-out bay, white underneath
for (let k = 1; k <= FLOORS + 1; k++) {
  const h0 = base(k) - EYEBROW.below[0], h1 = base(k) - EYEBROW.below[1];
  boxF('brown', EYEBROW.x0, EYEBROW.x1, FRONT, FRONT + EYEBROW.depth, h0 + 0.015, h1);
  boxF('wall', EYEBROW.x0, EYEBROW.x1, FRONT, FRONT + EYEBROW.depth, h0, h0 + 0.015);
}
part('window-surrounds'); // thin brown frames round the lobby windows, deep brown boxes round the staircase windows
{
  const surround = (s, e, sill, head, t, p) => {
    boxF('brown', s - t / FT, s, FRONT, FRONT + p / FT, sill, head); boxF('brown', e, e + t / FT, FRONT, FRONT + p / FT, sill, head);
    boxF('brown', s - t / FT, e + t / FT, FRONT, FRONT + p / FT, sill - t, sill); boxF('brown', s - t / FT, e + t / FT, FRONT, FRONT + p / FT, head, head + t);
  };
  for (let k = 1; k <= FLOORS; k++) for (const op of PLAN.typical.ops) {
    if (op.tag === 'WL') surround(op.s, op.e, base(k) + op.sill, base(k) + op.head, 0.1, 0.03);
    if (op.tag === 'WS') surround(op.s, op.e, base(k) + op.sill, base(k) + op.head, 0.18, 0.2);
  }
  surround(W1.s, W1.e, ROOF + W1.sill, ROOF + W1.head, 0.1, 0.03);
}
part('cladding'); // grooved cladding up the right of the front (30 cm boards, 15 mm grooves), a light panel on the stilt pier
{
  const top = ROOF + HR - 0.05;
  boxF('groove', CLAD_X, OUT.x1, FRONT, FRONT + 0.015 / FT, 0.15, top);
  for (let h = 0.15; h < top - 0.02; h += 0.3) boxF('cladding', CLAD_X, OUT.x1, FRONT, FRONT + 0.03 / FT, h + 0.015, Math.min(h + 0.3, top));
  boxF('cladding', 11.754, 12.254, FRONT, FRONT + 0.01 / FT, base(0), base(0) + STILT_HEAD);
}
part('name-board'); // over the parking entrance: a beige band with the building's name in raised gold letters
{
  const h0 = base(1) - 0.85, h1 = base(1) - 0.55, z = FRONT * FT + 0.03, { text, x, width, height } = NAME_BOARD, GAP = 1.3;
  boxF('band', 1.5, 13.0, FRONT, FRONT + 0.03 / FT, h0, h1);
  const units = [...text].reduce((s, ch) => s + glyphW(ch), 0) + GAP * (text.length - 1);
  const sx = width / units, sy = height / 6, x0 = x * FT - width / 2, b0 = (h0 + h1) / 2 - height / 2;
  let u = 0;
  for (const ch of text) {
    for (const line of GLYPHS[ch] || []) for (let i = 0; i + 1 < line.length; i++) {
      const [p, q] = [line[i], line[i + 1]].map(([gx, gy]) => [x0 + (u + gx) * sx, b0 + gy * sy]);
      stroke('gold', p, q, 0.024, z, z + 0.015);
    }
    u += glyphW(ch) + GAP;
  }
}
part('copings'); // brown copings on the parapet, the headroom and the lift room (as built)
{
  const e = 0.03 / FT, t = ROOF + 1.0, c = (x0, x1, y0, y1) => boxF('brown', x0, x1, y0, y1, t, t + 0.06);
  c(OUT.x0 - e, OUT.x1 + e, OUT.y0 - e, OUT.y0 + 0.5 + e);          // rear
  c(OUT.x0 - e, OUT.x0 + 0.5 + e, OUT.y0 + 0.5 + e, OUT.y1 + e);    // left
  c(OUT.x1 - 0.5 - e, OUT.x1 + e, OUT.y0 + 0.5 + e, 32.5);          // right, up to the headroom
  c(OUT.x0 + 0.5 + e, 11.75, OUT.y1 - 0.5 - e, OUT.y1 + e);         // front, up to the headroom
  const d = 0.05 / FT, band = (x0, x1, y0, y1, h) => boxF('brown', x0, x1, y0, y1, h - 0.05, h + SLAB + 0.05);
  const hr = ROOF + HR, lr = ROOF + HL;                               // roof slabs: headroom 11.5..x1 x 32.5..y1, lift room 11.5..18 x 27.75..33
  band(11.5 - d, OUT.x1 + d, OUT.y1, OUT.y1 + d, hr); band(18.0, OUT.x1 + d, 32.5 - d, 32.5, hr); band(11.5 - d, 11.5, 32.5, OUT.y1, hr); band(OUT.x1, OUT.x1 + d, 32.5, OUT.y1, hr);
  band(11.5 - d, 18.0 + d, 33.0, 33.0 + d, lr); band(11.5 - d, 18.0 + d, 27.75 - d, 27.75, lr); band(11.5 - d, 11.5, 27.75, 33.0, lr); band(18.0, 18.0 + d, 27.75, 33.0, lr);
}
part('sunshades');
for (let k = 0; k <= FLOORS; k++) sunshades(planAt(k), base(k));
part('railings');
for (let k = 0; k <= FLOORS; k++) railings(planAt(k), base(k));
part('water-tank');
boxF('concrete', 22.0, 26.5, 33.0, 37.0, ROOF + HR + SLAB, ROOF + HR + SLAB + 0.15); // set back so it is hidden from the street, as in the photos
cylinder('tank', 24.25 * FT, 35.0 * FT, 0.55, ROOF + HR + SLAB + 0.15, ROOF + HR + SLAB + 1.35);

stage('glazing', 'Floors, ceilings, windows, doors and grills');
for (let k = 0; k <= FLOORS; k++) {
  part(`floor-L${k}`, { level: k }); // tiles in the flats; on the stilt floor a parking finish that covers the plinth-beam grid
  for (const r of rectMinus(OUT, [LIFT, STAIR])) rectF(k === 0 ? 'paving' : 'tile', shrink(r), k === 0 ? PLINTH - 0.03 : base(k), k === 0 ? PLINTH : base(k) + 0.012);
  part(`finish-L${k}`, { level: k }); finishes(k);
  part(`glazing-L${k}`, { level: k }); fittings(planAt(k), base(k), RAW.floors[k === 0 ? 'stilt' : 'typical'].arcs || []);
}
part('glazing-headroom', { level: FLOORS + 1 });
boxF('door', 11.75 - 2.75, 11.75, 34.6, 34.6 + 0.04 / FT, ROOF, ROOF + 2.08); // terrace door, open onto the terrace
for (let k = 1; k <= 6; k++) cylinder('steel', (W1.s + (W1.e - W1.s) * k / 7) * FT, 39.25 * FT, 0.016, ROOF + W1.sill, ROOF + W1.head, 10); // W1 bars, bare steel

stage('landscape', 'Paving, compound wall and gates');
part('paving');
polyF('paving', PLOT, 0, 0.15);
{ // driveway ramp from the road edge up to the parking floor
  const [d0, d1] = DRIVE, A = frontAt(d0, 3), B = frontAt(d1, 3);
  hexa('paving', [P3D(A[0], A[1], -0.1), P3D(B[0], B[1], -0.1), P3D(d1, OUT.y1, -0.1), P3D(d0, OUT.y1, -0.1),
    P3D(A[0], A[1], 0.02), P3D(B[0], B[1], 0.02), P3D(d1, OUT.y1, PLINTH), P3D(d0, OUT.y1, PLINTH)]);
  // the wicket gate (as built): two steps up from the footpath, then a landing level with the stilt floor
  const s0 = GATE.wicket[0] - 0.3, s1 = GATE.wicket[1] + 0.3;
  polyF('paving', [[d1, OUT.y1], [s1, OUT.y1], frontAt(s1, 0), frontAt(d1, 0)], 0.15, PLINTH);
  polyF('paving', [frontAt(s0, 0), frontAt(s1, 0), frontAt(s1, 1.0), frontAt(s0, 1.0)], 0.15, PLINTH);
  polyF('paving', [frontAt(s0, 1.0), frontAt(s1, 1.0), frontAt(s1, 2.0), frontAt(s0, 2.0)], 0.15, 0.3);
}
part('compound-wall');
{
  const inner = (p, q, d) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy); return [[p[0] - dy / L * d, p[1] + dx / L * d], [q[0] - dy / L * d, q[1] + dx / L * d]]; };
  segWall('wall', ...inner(P0, P1, 0.25), 0.5, 0, 1.5);   // rear
  segWall('wall', ...inner(P1, P2, 0.25), 0.5, 0, 1.5);   // right
  segWall('wall', ...inner(P3, P0, 0.25), 0.5, 0, 1.5);   // left
  const [pl, , pr] = GATE.posts;
  segWall('wall', frontAt(P3[0], -0.25), frontAt(pl - 0.25, -0.25), 0.5, 0, GATE.top);  // front, either side of the gates
  segWall('wall', frontAt(pr + 0.25, -0.25), frontAt(P2[0], -0.25), 0.5, 0, GATE.top);
  const strip = (o, h0, h1, mat) => polyF(mat, [frontAt(CLAD_X, 0), frontAt(P2[0], 0), frontAt(P2[0], o), frontAt(CLAD_X, o)], h0, h1);
  strip(0.015 / FT, 0.15, GATE.top, 'groove');            // grooved like the cladding above it
  for (let h = 0.15; h < GATE.top - 0.02; h += 0.3) strip(0.03 / FT, h + 0.015, Math.min(h + 0.3, GATE.top), 'cladding');
}
part('gate'); // as built: brown slatted double gate for cars (shut), a wicket gate for people (open, folded back outside), posts with ball finials
{
  const off = -0.25, run = (a, b, o, h0, h1, t = 0.05) => segWall('brown', frontAt(a, o), frontAt(b, o), t / FT, h0, h1);
  const leaf = (a, b, h0, h1, o, uprightsAtA) => { // frame; upright slats over a quarter of the width at one end, level slats over the rest
    const f = 0.05 / FT, z = (b - a) * 0.25, sw = 0.04 / FT;
    const [va, vb, ha, hb, mid] = uprightsAtA ? [a + f, a + z, a + z + f, b - f, a + z] : [b - z, b - f, a + f, b - z - f, b - z - f];
    run(a, b, o, h0, h0 + 0.05); run(a, b, o, h1 - 0.05, h1); run(a, a + f, o, h0, h1); run(b - f, b, o, h0, h1); run(mid, mid + f, o, h0, h1);
    const nv = Math.max(1, Math.round((vb - va) * FT / 0.07)), p = (vb - va) / nv;
    for (let i = 0; i < nv; i++) { const x = va + p * i + (p - sw) / 2; run(x, x + sw, o, h0 + 0.05, h1 - 0.05, 0.025); }
    const nh = Math.max(1, Math.round((h1 - h0 - 0.1) / 0.1)), q = (h1 - h0 - 0.1) / nh;
    for (let i = 0; i < nh; i++) { const h = h0 + 0.05 + q * i + (q - 0.07) / 2; run(ha, hb, o, h, h + 0.07, 0.025); }
  };
  const [c0, c1] = GATE.car, cm = (c0 + c1) / 2, [w0, w1] = GATE.wicket, pr = GATE.posts[2];
  leaf(c0, cm - 0.02, 0.45, GATE.top, off, true); leaf(cm + 0.02, c1, 0.45, GATE.top, off, false);
  leaf(pr + 0.3, pr + 0.3 + (w1 - w0), 0.5, GATE.top, 0.12, true);  // the wicket leaf, swung right round against the outside of the wall
  for (const x of GATE.posts) {
    const [px, py] = frontAt(x, off);
    boxF('brown', px - 0.25, px + 0.25, py - 0.25, py + 0.25, 0, GATE.top + 0.1); boxF('brown', px - 0.3, px + 0.3, py - 0.3, py + 0.3, GATE.top + 0.1, GATE.top + 0.13);
    sphere('brown', [px * FT, GATE.top + 0.2, py * FT], 0.07);
  }
}

// ---------------------------------------------------------------- write glTF
const MAT = { // [name, sRGB colour, roughness, metalness, alpha, emissive colour]
  concrete: ['Concrete', '#B7B3AA', 0.92, 0], wall: ['Wall', '#EDE9E1', 0.95, 0], trim: ['Trim', '#D6CEC0', 0.9, 0],
  glass: ['Glass', '#9DB4C1', 0.08, 0, 0.4], frame: ['Frame', '#2A2D30', 0.5, 0.4], steel: ['Steel', '#A3A8AD', 0.35, 0.85],
  door: ['Door', '#7A5232', 0.65, 0], earth: ['Earth', '#9A5B3C', 1, 0], ground: ['Ground', '#8C8A80', 1, 0],
  paving: ['Paving', '#BEB7AB', 0.95, 0], road: ['Road', '#3A3C3F', 0.95, 0], marking: ['Marking', '#E6E1D6', 0.9, 0],
  tank: ['Tank', '#1E2124', 0.6, 0], tile: ['Tile', '#DCD3C5', 0.3, 0],
  // the front as built: colours sampled from VLL's photos (2026-12-14), lifted out of the evening shade
  brown: ['Brown', '#7A4636', 0.7, 0], timber: ['Timber', '#9C6433', 0.6, 0], upvc: ['uPVC', '#F2F1EC', 0.4, 0],
  railglass: ['Rail glass', '#76828B', 0.06, 0, 0.45], cladding: ['Cladding', '#DEDAD2', 0.9, 0], groove: ['Groove', '#8E8981', 0.95, 0],
  band: ['Name band', '#DDD0B4', 0.8, 0], gold: ['Gold', '#C39A45', 0.35, 0.8], lobbytile: ['Lobby tile', '#2E2620', 0.25, 0],
  stone1: ['Stone 1', '#5C5143', 0.85, 0], stone2: ['Stone 2', '#76695A', 0.85, 0], stone3: ['Stone 3', '#958775', 0.85, 0], grout: ['Grout', '#3A332A', 0.95, 0],
  lamp: ['Lamp', '#FFF6E0', 0.5, 0, 1, '#FFE7B8'],
};
const lin = h => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const doc = new Document();
doc.getRoot().getAsset().generator = 'VLL lakshmi-enclave tools/build-model.mjs';
const buffer = doc.createBuffer();
const mats = {};
for (const [k, [name, hex, rough, metal, alpha = 1, glow]] of Object.entries(MAT)) {
  const m = doc.createMaterial(name).setBaseColorFactor([...lin(hex), alpha]).setRoughnessFactor(rough).setMetallicFactor(metal);
  if (alpha < 1) m.setAlphaMode('BLEND');
  if (glow) m.setEmissiveFactor(lin(glow));
  mats[k] = m;
}
const levels_m = { road: 0 };
for (let k = 0; k <= FLOORS; k++) levels_m[k === 0 ? 'stilt' : `${ORD[k - 1]}_floor`] = +base(k).toFixed(3);
levels_m.terrace = +ROOF.toFixed(3);
const scene = doc.createScene('Lakshmi Enclave');
const root = doc.createNode('lakshmi-enclave').setExtras({ units: 'metres', axes: 'X right (seen from the road), Y up, Z towards the road', north: [0, 0, 1], origin: 'rear-left plot corner at road level', floors: FLOORS_TEXT, levels_m, source: 'LAKSHMI ENCLAVE FINAL.dwg (revised plans) + structure.json' });
scene.addChild(root);
const made = new Map(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
let tris = 0, verts = 0;
for (const [name, N] of nodes) {
  if (N.parent && !N.prims.size) continue;
  const node = doc.createNode(name).setExtras(N.extras);
  (N.parent ? made.get(N.parent) : root).addChild(node);
  made.set(name, node);
  if (!N.prims.size) continue;
  const mesh = doc.createMesh(name);
  for (const [mk, A] of N.prims) {
    if (!A.i.length) continue;
    const nv = A.p.length / 3;
    for (let i = 0; i < A.p.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], A.p[i + a]); hi[a] = Math.max(hi[a], A.p[i + a]); }
    mesh.addPrimitive(doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(A.p)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(A.n)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(nv > 65535 ? new Uint32Array(A.i) : new Uint16Array(A.i)).setBuffer(buffer))
      .setMaterial(mats[mk]));
    tris += A.i.length / 3; verts += nv;
  }
  node.setMesh(mesh);
}
const files = { plain: 'lakshmi-enclave.glb', meshopt: 'lakshmi-enclave.meshopt.glb', meta: 'lakshmi-enclave.meta.json', preview: 'lakshmi-enclave.glb.js' };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await io.write(here(`../model/${files.plain}`), doc);
await MeshoptEncoder.ready;
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(here(`../model/${files.meshopt}`), doc);

const kept = ([name, N]) => !N.parent || N.prims.size;
const stages = [...nodes].filter(([, N]) => !N.parent).map(([name, N]) => ({ node: name, ...N.extras, parts: [...nodes].filter(e => kept(e) && e[1].parent === name).map(([m, M]) => ({ node: m, ...M.extras })) }));
const rooms = [];
const spotAt = ([x, y], h, yaw) => ({ pos: [+(x * FT).toFixed(3), +h.toFixed(3), +(y * FT).toFixed(3)], yaw: +yaw.toFixed(4) });
const hall = RAW.floors.typical.rooms.find(r => /HALL/.test(r.name)), HALL = hall ? [hall.x, hall.y] : [7, 23.7];
const dm = PLAN.typical.ops.find(o => o.tag === 'DM'), MAIN_DOOR = dm ? [(dm.s + dm.e) / 2, (dm.c0 + dm.c1) / 2] : [4.66, 32.75];
const LOBBY = [15.25, 36.25], LOBBY_YAW = Math.atan2(LOBBY[0] - MAIN_DOOR[0], LOBBY[1] - MAIN_DOOR[1]); // lift lobby, facing the flat's main door
for (let k = 0; k <= FLOORS; k++) for (const r of RAW.floors[k === 0 ? 'stilt' : 'typical'].rooms) rooms.push({ level: k, level_name: LEVEL(k), name: r.name, size: r.size, position: [+(r.x * FT).toFixed(3), +(base(k) + 1.2).toFixed(3), +(r.y * FT).toFixed(3)] });
const meta = {
  model: 'Lakshmi Enclave', files, units: 'metres', axes: 'X right (seen from the road), Y up, Z towards the road', north: [0, 0, 1],
  origin: 'rear-left plot corner at road level', floors: FLOORS_TEXT, floor_to_floor_m: FH, levels_m,
  levels: [...Array(FLOORS + 2)].map((_, k) => ({ level: k, name: LEVEL(k), use: k === 0 ? 'Parking (stilt)' : k > FLOORS ? 'Terrace' : 'Flat', floor_m: +base(k).toFixed(3) })),
  tops_m: { parapet: +(ROOF + 1).toFixed(3), headroom: +(ROOF + HR + SLAB).toFixed(3), lift_room: +(ROOF + HL + SLAB).toFixed(3) },
  bounds_m: { min: lo.map(v => +v.toFixed(3)), max: hi.map(v => +v.toFixed(3)) },
  building_box_m: { min: [+(OUT.x0 * FT).toFixed(3), 0, +(OUT.y0 * FT).toFixed(3)], max: [+(OUT.x1 * FT).toFixed(3), +(ROOF + HL + SLAB).toFixed(3), +(OUT.y1 * FT).toFixed(3)] },
  stages, rooms, materials: Object.values(MAT).map(m => m[0]),
  walk: { // start points for the walk-through: feet position in metres, yaw 0 looks towards the rear (-Z), PI/2 towards -X
    eye_m: 1.6,
    spots: [
      { name: 'Street, at the gate', level: 0, ...spotAt(frontAt((GATE.wicket[0] + GATE.wicket[1]) / 2, 7.5), 0, 0) },
      { name: 'Stilt parking', level: 0, ...spotAt([7.0, 35.5], PLINTH, 0) },
      ...[...Array(FLOORS)].map((_, i) => ({ name: `${LEVEL(i + 1)} lobby`, level: i + 1, ...spotAt(LOBBY, base(i + 1) + 0.012, LOBBY_YAW) })),
      { name: `${LEVEL(1)} living room`, level: 1, ...spotAt(HALL, base(1) + 0.012, 0) },
      { name: 'Terrace', level: FLOORS + 1, ...spotAt([6.0, 20.0], ROOF, Math.PI) },
    ],
  },
  as_built: 'The front follows VLL\'s photos of the finished building (2026-12-14): eyebrows, glass sit-out railings, lobby and staircase windows with brown surrounds and bare steel bars, grooved cladding, timber screens, the stone mosaic in the sit-outs (seen on the ground floor; VLL asked for it on every floor), the name board and the gates. Sizes are measured off the photos.',
  assumed: ['Doors shown open as drawn; the flat safety grill folded, the car gate shut and the wicket gate open', 'Floor tiles', 'Front sizes (measured off photos, not drawn)', '1 ft sunshades over the side and rear windows', 'Floor bands on the sides and rear', 'Headroom 2.75 m and lift room 3.65 m', 'Compound wall 1.5 m at the sides and rear', 'Water tank', 'Road width'],
};
writeFileSync(here(`../model/${files.meta}`), JSON.stringify(meta, null, 1));
const b64 = readFileSync(here(`../model/${files.meshopt}`)).toString('base64');
writeFileSync(here(`../model/${files.preview}`), `// Generated by tools/build-model.mjs: the meshopt GLB as base64, and the meta, so preview.html works from file://.\nwindow.LAKSHMI_META = ${JSON.stringify(meta)};\nwindow.LAKSHMI_GLB_B64 = "${b64}";\n`);
const kb = f => (readFileSync(here(`../model/${f}`)).length / 1024).toFixed(0);
console.log(`${FLOORS_TEXT}: terrace ${ROOF.toFixed(2)} m, top ${(ROOF + HL + SLAB).toFixed(2)} m; ${stages.length} stages, ${[...nodes].filter(kept).length - stages.length} parts; ${tris} triangles, ${verts} vertices`);
console.log(`${files.plain} ${kb(files.plain)} KB, ${files.meshopt} ${kb(files.meshopt)} KB, ${files.preview} ${kb(files.preview)} KB`);
console.log(stages.map(s => `${s.stage}. ${s.label} [${s.parts.map(p => p.node).join(', ')}]`).join('\n'));
