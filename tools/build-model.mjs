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
// The interior details as built (VLL's walk-through video, 2026-12-14): textures and detail geometry live in lib/.
const optional = async p => { try { return await import(p); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND' && String(e.message).includes(p.slice(2))) return {}; throw e; } };
const TEX_TILES = await optional('./lib/tex-tiles.mjs'), TEX_WOOD = await optional('./lib/tex-wood.mjs');
const DOORS = await optional('./lib/details-doors.mjs'), FIX = await optional('./lib/details-fixtures.mjs'), JPEG = await optional('./lib/jpeg.mjs');
const CAR_KIT = await optional('./lib/car-kit.mjs'), CARS = process.env.LK_CAR_SHEET ? { fortuner: {}, ferrari: {}, bmw: {} } // car-sheet mode draws one car alone, so a half-written other car cannot break it
  : { fortuner: await optional('./lib/car-fortuner.mjs'), ferrari: await optional('./lib/car-ferrari.mjs'), bmw: await optional('./lib/car-bmw.mjs') };
const TEXTURES = { ...(TEX_TILES.TEXTURES || {}), ...(TEX_WOOD.TEXTURES || {}) };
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
const HR = 2.75;                                            // headroom wall height (assumed); the lift stops under the headroom roof, no lift room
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
const SCREEN = 2.5;                                         // fixed louvred steel panel across the front of the sit-out's side opening (feet)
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
let UVF = null; // set by api.uvLocal: faces of UVF.mat facing along UVF.F.W get texture coordinates over that frame
function face(mat, V, nrm) { // convex polygon, one flat normal; triangle winding follows the normal
  const A = acc(mat), b0 = A.p.length / 3;
  for (const v of V) { A.p.push(v[0], v[1], v[2]); A.n.push(nrm[0], nrm[1], nrm[2]); }
  if (UVF && UVF.mat === mat && Math.abs(dot(nrm, UVF.F.W)) > 0.99) {
    if (!A.uv) A.uv = new Map();
    V.forEach((v, k) => { const d = sub(v, UVF.F.o); A.uv.set(b0 + k, [dot(d, UVF.F.U) / UVF.uLen, 1 - dot(d, UVF.F.V) / UVF.vLen]); });
  }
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
// ---------------------------------------------------------------- detail api (lib/details-*.mjs draw through this, in local frames)
// A frame F = { o, U, V, W }: origin and three orthonormal axes, metres. See lib/details-doors.mjs for the conventions.
const api = (() => {
  const L = (F, u, v, w) => [0, 1, 2].map(i => F.o[i] + u * F.U[i] + v * F.V[i] + w * F.W[i]);
  const frame = (F, du = 0, dv = 0, dw = 0) => ({ ...F, o: L(F, du, dv, dw) });
  const rot = (a, k, t) => { const c = Math.cos(t), s = Math.sin(t), kx = cross(k, a), kd = dot(k, a); return [0, 1, 2].map(i => a[i] * c + kx[i] * s + k[i] * kd * (1 - c)); };
  const turn = (F, axis, t) => { const k = F[axis]; return { o: F.o, U: rot(F.U, k, t), V: rot(F.V, k, t), W: rot(F.W, k, t) }; };
  const box = (mat, F, u0, u1, v0, v1, w0, w1) => {
    if (Math.abs(u1 - u0) < 1e-5 || Math.abs(v1 - v0) < 1e-5 || Math.abs(w1 - w0) < 1e-5) return;
    hexa(mat, [L(F, u0, v0, w0), L(F, u1, v0, w0), L(F, u1, v0, w1), L(F, u0, v0, w1), L(F, u0, v1, w0), L(F, u1, v1, w0), L(F, u1, v1, w1), L(F, u0, v1, w1)]);
  };
  const prismL = (mat, F, poly, w0, w1) => { // convex [[u, v]] extruded along W
    if (poly.length < 3 || Math.abs(w1 - w0) < 1e-5) return;
    const [a, b] = w0 < w1 ? [w0, w1] : [w1, w0], cu = poly.reduce((s, p) => s + p[0], 0) / poly.length, cv = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    face(mat, poly.map(([u, v]) => L(F, u, v, b)), F.W); face(mat, poly.map(([u, v]) => L(F, u, v, a)), F.W.map(x => -x));
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length]; if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-7) continue;
      let nu = q[1] - p[1], nv = -(q[0] - p[0]); if (nu * ((p[0] + q[0]) / 2 - cu) + nv * ((p[1] + q[1]) / 2 - cv) < 0) { nu = -nu; nv = -nv; }
      face(mat, [L(F, p[0], p[1], a), L(F, q[0], q[1], a), L(F, q[0], q[1], b), L(F, p[0], p[1], b)], norm([0, 1, 2].map(i => nu * F.U[i] + nv * F.V[i])));
    }
  };
  const cone = (mat, base, apex, r, seg = 12) => {
    const d = norm(sub(apex, base)); let s = cross(d, [0, 1, 0]); if (len(s) < 1e-6) s = cross(d, [1, 0, 0]); s = norm(s); const u = norm(cross(d, s));
    const ring = [...Array(seg)].map((_, k) => { const t = (k + (seg === 4 ? 0.5 : 0)) / seg * Math.PI * 2; return [0, 1, 2].map(i => base[i] + r * (s[i] * Math.cos(t) + u[i] * Math.sin(t))); }); // seg 4: a square pyramid, sides level
    face(mat, ring, d.map(x => -x));
    for (let k = 0; k < seg; k++) { const a = ring[k], b = ring[(k + 1) % seg]; let n = norm(cross(sub(b, a), sub(apex, a))); const m = [0, 1, 2].map(i => (a[i] + b[i]) / 2 - base[i]); if (dot(n, m) < 0) n = n.map(x => -x); face(mat, [a, b, apex], n); }
  };
  const disc = (mat, F, r, w0, w1, seg = 24) => prismL(mat, F, [...Array(seg)].map((_, k) => [r * Math.cos(k / seg * Math.PI * 2), r * Math.sin(k / seg * Math.PI * 2)]), w0, w1);
  const uvLocal = (mat, F, uLen, vLen, fn) => { const prev = UVF; UVF = { mat, F, uLen, vLen }; try { fn(); } finally { UVF = prev; } };
  // Free triangles in a frame: verts [[u, v, w]], normals [[nu, nv, nw]] per vertex (smooth shading), idx [a, b, c, ...].
  // Each triangle is wound to face the way its vertex normals point, so mirrored or hand-built meshes come out right.
  const mesh = (mat, F, verts, normals, idx) => {
    if (verts.length !== normals.length) throw new Error('mesh: one normal per vertex');
    const A = acc(mat), b0 = A.p.length / 3, P = verts.map(([u, v, w]) => L(F, u, v, w));
    const N = normals.map(([a, b, c]) => norm([0, 1, 2].map(i => a * F.U[i] + b * F.V[i] + c * F.W[i])));
    for (let k = 0; k < P.length; k++) { A.p.push(...P[k]); A.n.push(...N[k]); }
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]], g = cross(sub(P[b], P[a]), sub(P[c], P[a]));
      if (len(g) < 1e-14) continue;
      const m = [0, 1, 2].map(i => N[a][i] + N[b][i] + N[c][i]);
      if (dot(g, m) >= 0) A.i.push(b0 + a, b0 + b, b0 + c); else A.i.push(b0 + a, b0 + c, b0 + b);
    }
  };
  return { L, frame, turn, box, prism: prismL, tube: (mat, p, q, r, seg = 12) => tube(mat, p, q, r, seg), sphere: (mat, c, r, seg = 12) => sphere(mat, c, r, seg), cone, disc, uvLocal, mesh };
})();
// Car sheet mode (tools/dev/car-sheet.mjs): build one car module alone in a frame at the origin
// (U forward, V up, W to the car's right), write its triangles to a JSON file and stop.
if (process.env.LK_CAR_SHEET) {
  const mod = await import(new URL(process.env.LK_CAR_SHEET, `file://${process.cwd()}/`).href);
  stage('sheet', 'Car sheet'); part('car');
  mod.build(api, { o: [0, 0, 0], U: [1, 0, 0], V: [0, 1, 0], W: [0, 0, 1] });
  const prims = Object.fromEntries([...nodes.get('car').prims].map(([m, g]) => [m, { p: g.p, n: g.n, i: g.i }]));
  writeFileSync(process.env.LK_CAR_SHEET_OUT, JSON.stringify({ prims, mats: mod.MATS || {} }));
  process.exit(0);
}
// A frame on a plan wall face (feet): origin on the face at floor level, U along the wall, V up, W out of the wall into the room.
const wallFrame = (x, y, out, h0) => { const W = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] }[out]; return { o: [x * FT, h0, y * FT], U: norm(cross([0, 1, 0], W)), V: [0, 1, 0], W }; };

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
const intoToilet = op => ['toilet1', 'toilet2'].some(n => { const R = ROOM[n], near = (a, c) => Math.abs(a - c) < 0.6; // a door in one of the bathroom walls
  return op.o === 'v' ? (near(op.c1, R.x0) || near(op.c0, R.x1)) && op.s >= R.y0 - 0.1 && op.e <= R.y1 + 0.1 : (near(op.c1, R.y0) || near(op.c0, R.y1)) && op.s >= R.x0 - 0.1 && op.e <= R.x1 + 0.1; });
function louvres(a, b, top, draw) { // a louvred steel leaf or panel from a to b (feet), floor to top (metres): draw(a, b, h0, h1, thickness)
  const s = 0.04 / FT;
  draw(a, a + s, 0.02, top, 0.04); draw(b - s, b, 0.02, top, 0.04); draw(a, b, 0.02, 0.06, 0.04); draw(a, b, top - 0.04, top, 0.04);
  draw(a + s, b - s, 1.0, 1.25, 0.02);
  for (let h = 0.1; h < top - 0.08; h += 0.1) if (h + 0.05 < 1.0 || h > 1.25) draw(a + s, b - s, h, h + 0.05, 0.03);
}
function fittings(plan, y0, arcs = []) {
  for (const op of plan.ops) {
    const cm = (op.c0 + op.c1) / 2, w = op.e - op.s, fr = 0.05 / FT;
    const along = (a, b, h0, h1, mat, t, off = 0) => { const tt = t / FT / 2, c = cm + off; if (op.o === 'h') boxF(mat, a, b, c - tt, c + tt, y0 + h0, y0 + h1); else boxF(mat, c - tt, c + tt, a, b, y0 + h0, y0 + h1); };
    const grid = (h0, h1, off) => { // white grill as built (video): horizontal bars about 11.5 cm apart, two uprights at the thirds
      const b = 0.012 / FT, nx = 3, nh = Math.max(2, Math.round((h1 - h0) / 0.115));
      for (let k = 1; k < nx; k++) { const x = op.s + w * k / nx; along(x - b / 2, x + b / 2, h0, h1, 'upvc', 0.012, off); }
      for (let j = 1; j < nh; j++) { const h = h0 + (h1 - h0) * j / nh; along(op.s, op.e, h - 0.006, h + 0.006, 'upvc', 0.012, off); }
    };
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
    } else if (op.kind === 'window' && op.tag !== 'FG') { // as built (video): white uPVC sliding windows with a white grill of horizontal bars on the inside
      along(op.s, op.e, op.sill + 0.03, op.head - 0.03, 'glass', 0.012);
      along(op.s, op.s + fr, op.sill, op.head, 'upvc', 0.07); along(op.e - fr, op.e, op.sill, op.head, 'upvc', 0.07);
      along(op.s, op.e, op.sill, op.sill + 0.05, 'upvc', 0.07); along(op.s, op.e, op.head - 0.05, op.head, 'upvc', 0.07);
      const n = Math.max(1, Math.ceil(w * FT / 0.95));
      for (let k = 1; k < n; k++) { const x = op.s + w * k / n; along(x - fr / 2, x + fr / 2, op.sill, op.head, 'upvc', 0.07); }
      grid(op.sill, op.head, isExterior(op) ? -outward(op).dir * 0.06 / FT : 0.06 / FT);
    } else if (op.kind === 'grill' && op.tag === 'SS') { // safety door between the lift lobby and the sit-out (as built): grey louvred steel
      // Two louvred leaves, open flat (one against the sit-out's back wall, one against the fixed panel), and a fixed louvred panel in front.
      const end = op.e - SCREEN, off = -(op.c1 - op.c0) / 2 - 0.0425 / FT, lh = op.head - 0.04, lw = (end - op.s) / 2;
      along(op.s, end, op.head - 0.05, op.head, 'louvre', 0.05);
      louvres(end, op.e, SITOUT.ceiling - 0.01, (a, b2, h0, h1, t) => along(a, b2, h0, h1, 'louvre', t, off));
      const xs = op.c0 - 0.03 / FT; // leaf A: hinged at the back-wall jamb, swung through 90 degrees to lie along the back wall
      louvres(xs - lw, xs, lh, (a, b2, h0, h1, t) => boxF('louvre', a, b2, SITOUT.y0 + 0.02 / FT, SITOUT.y0 + (0.02 + t) / FT, y0 + h0, y0 + h1));
      // leaf B: hinged at the fixed panel, folded back flat in front of it
      louvres(end, end + lw, lh, (a, b2, h0, h1, t) => along(a, b2, h0, h1, 'louvre', t, off - 0.1 / FT));
    } else if (op.kind === 'window' || op.kind === 'grill') { // FG fabricated grill: a white square grid (as built, video)
      const mat = op.kind === 'grill' ? 'steel' : 'upvc';
      if (op.kind === 'grill') {
        const b = 0.018 / FT, n = Math.max(2, Math.round(w * FT / 0.1));
        for (let k = 0; k <= n; k++) { const x = op.s + (w - b) * k / n; along(x, x + b, op.sill, op.head, mat, 0.018); }
      } else grid(op.sill, op.head, 0);
      along(op.s, op.e, op.sill, op.sill + 0.04, mat, 0.04); along(op.s, op.e, op.head - 0.04, op.head, mat, 0.04);
      if (op.kind === 'grill') along(op.s, op.e, 1.0, 1.04, mat, 0.04);
    } else if (op.kind === 'door') {
      // A door with a swing arc on the drawing stands open the way the plan draws it (leaf at 90 degrees at the hinge).
      // Doors without one (the sliding lift door) stay shut.
      const swings = arcs.filter(a => { const al = op.o === 'h' ? a.c[0] : a.c[1], pp = op.o === 'h' ? a.c[1] : a.c[0]; return al > op.s - 0.6 && al < op.e + 0.6 && pp > op.c0 - 0.6 && pp < op.c1 + 0.6 && a.r < w + 0.6; });
      const lt = 0.04 / FT, mid = (op.s + op.e) / 2;
      // as built (video): carved teak main and pooja doors; laminate with small white and grey squares on the bedroom, utility and balcony doors;
      // horizontally streaked laminate on the two bathroom doors only (D1 on the drawing covers both kinds)
      const leaf = op.tag === 'DM' || op.tag === 'DP' ? 'teak' : intoToilet(op) ? 'streak' : op.tag === 'D' || op.tag === 'D1' ? 'laminate' : 'door';
      const drawLeaf = (am, face, side, wFt, kind) => { // leaf open at 90 degrees: hinge edge on the wall face at plan position am, reaching wFt into the room
        const U = op.o === 'h' ? [0, 0, side] : [side, 0, 0], V = [0, 1, 0], F = { o: op.o === 'h' ? [am * FT, y0, face * FT] : [face * FT, y0, am * FT], U, V, W: cross(U, V) };
        const wm = wFt * FT, h = op.head - 0.05, t = 0.04;
        if (kind === 'DM' && DOORS.mainDoorLeaf) DOORS.mainDoorLeaf(api, F, wm, h, t);
        else if (kind === 'DP' && DOORS.poojaLeaf) DOORS.poojaLeaf(api, F, wm, h, t);
        else if (leaf !== 'teak' && DOORS.flushLeaf) DOORS.flushLeaf(api, F, wm, h, t, leaf);
        else api.box(leaf, F, 0, wm, 0, h, -t / 2, t / 2);
      };
      for (const a of swings) {
        const perp = p => (op.o === 'h' ? p[1] : p[0]) - cm, tip = Math.abs(perp(a.ends[0])) > Math.abs(perp(a.ends[1])) ? a.ends[0] : a.ends[1];
        const side = Math.sign(perp(tip)) || 1, al = op.o === 'h' ? a.c[0] : a.c[1], hinge = Math.min(op.e - fr, Math.max(op.s + fr, al));
        const face = side > 0 ? op.c1 : op.c0;
        if (op.tag === 'DP') { // the pooja door is a pair of leaves (video), both standing open on the side the plan swings it
          const half = (w - 2 * fr) / 2;
          drawLeaf(op.s + fr + lt / 2, face, side, half, 'DP'); drawLeaf(op.e - fr - lt / 2, face, side, half, 'DP');
          break;
        }
        drawLeaf(al < mid ? hinge + lt / 2 : hinge - lt / 2, face, side, Math.min(a.r, w - 2 * fr), op.tag);
      }
      if (!swings.length) along(op.s + fr, op.e - fr, 0, op.head - 0.05, op.tag === 'DL' ? 'steel' : leaf, 0.04);
      const fm = op.tag === 'DM' || op.tag === 'DP' ? 'teak' : 'doorframe'; // the main and pooja frames are teak like their leaves (video)
      along(op.s, op.s + fr, 0, op.head, fm, 0.1); along(op.e - fr, op.e, 0, op.head, fm, 0.1); along(op.s, op.e, op.head - 0.05, op.head, fm, 0.1);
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
  interior(k);
}

// ---------------------------------------------------------------- the flats inside, as built (VLL's walk-through video, 2026-12-14)
// Room faces on the typical floor (feet), read off the plan's walls and openings.
const ROOM = {
  utility: { x0: 1.997, x1: 10.247, y0: 1.833, y1: 4.833 }, kitchen: { x0: 1.997, x1: 10.247, y0: 5.166, y1: 12.499 },
  toilet1: { x0: 10.747, x1: 14.747, y0: 1.999, y1: 8.833 }, pooja: { x0: 10.747, x1: 14.747, y0: 9.499, y1: 12.499 },
  toilet2: { x0: 21.08, x1: 27.83, y0: 28.499, y1: 32.499 }, balcony: { x0: 25.58, x1: 27.997, y0: 16.999, y1: 27.999 },
  lobby: { x0: 12.247, x1: 17.747, y0: 32.999, y1: 38.999 }, sitout: { x0: SITOUT.x0, x1: SITOUT.x1, y0: SITOUT.y0, y1: SITOUT.y1 },
  hall: { x0: 1.997, x1: 14.747, y0: 12.999, y1: 27.999 }, foyer: { x0: 1.997, x1: 11.747, y0: 27.999, y1: 32.499 },
  bed1: { x0: 15.247, x1: 27.83, y0: 1.999, y1: 16.499 }, bed2: { x0: 15.247, x1: 25.247, y0: 16.999, y1: 27.999 },
};
// Floors that differ from the beige marble-look tiles of the living room and bedrooms.
const FLOOR_MAT = [['utility', 'darkfloor'], ['kitchen', 'darkfloor'], ['balcony', 'darkfloor'], ['toilet1', 'teal'], ['toilet2', 'blue'], ['lobby', 'lobbytile'], ['sitout', 'terrazzo']];
// Wall tiles: bands [from, to, material] (metres above the floor) on the room's four faces, cut round the doors and windows.
// heights measured in the video (2026-12-15): two 0.3 m base courses, one white course, the pattern band up to the ventilator sill
const TOILET = (base, band) => [[0, 0.6, base], [0.6, 0.9, 'whitetile'], [0.9, 1.524, band], [1.524, 2.4, 'whitetile']];
const GOLD_LINES = [[0, 0.597, 'marble'], [0.597, 0.603, 'gold'], [0.603, 1.197, 'marble'], [1.197, 1.203, 'gold'], [1.203, 1.797, 'marble'], [1.797, 1.803, 'gold'], [1.803, WALL_H, 'marble']]; // white marble-look tiles with thin gold strips
const WALL_TILES = {
  kitchen: { x0: [[0.85, 2.1, 'creamtile']], y0: [[0.85, 2.1, 'creamtile']], x1: [[0, 0.1, 'darkfloor'], [0.1, 2.1, 'creamtile']], y1: [[0, 0.1, 'darkfloor'], [0.1, 2.1, 'creamtile']] },
  // 10 cm skirting in the floor tile round the living room, foyer and bedrooms (video); the hall and foyer are open to each other at y = 28
  bed1: [[0, 0.1, 'tile']], bed2: [[0, 0.1, 'tile']], hall: { x0: [[0, 0.1, 'tile']], y0: [[0, 0.1, 'tile']], x1: [[0, 0.1, 'tile']] }, foyer: { x0: [[0, 0.1, 'tile']], x1: [[0, 0.1, 'tile']], y1: [[0, 0.1, 'tile']] },
  utility: [[0, 2.1, 'beigetile']], balcony: [[0, 1.0, 'beigetile']],
  toilet1: TOILET('teal', 'tealband'), toilet2: TOILET('blue', 'blueband'), pooja: GOLD_LINES,
};
function tileFaces(R, b, spec) {
  const T = 0.008 / FT, ops = PLAN.typical.ops, near = (a, c) => Math.abs(a - c) < 0.12;
  const faces = {
    x0: { o: 'v', at: R.x0, s: R.y0, e: R.y1, d: 1, hit: op => op.o === 'v' && near(op.c1, R.x0) },
    x1: { o: 'v', at: R.x1, s: R.y0, e: R.y1, d: -1, hit: op => op.o === 'v' && near(op.c0, R.x1) },
    y0: { o: 'h', at: R.y0, s: R.x0, e: R.x1, d: 1, hit: op => op.o === 'h' && near(op.c1, R.y0) },
    y1: { o: 'h', at: R.y1, s: R.x0, e: R.x1, d: -1, hit: op => op.o === 'h' && near(op.c0, R.y1) },
  };
  for (const [name, F] of Object.entries(faces)) {
    const bands = Array.isArray(spec) ? spec : spec[name]; if (!bands) continue;
    const holes = ops.filter(op => F.hit(op) && op.s < F.e && op.e > F.s).map(op => ({ x0: op.s, x1: op.e, y0: op.sill, y1: op.head }));
    for (const [h0, h1, mat] of bands) for (const r of rectMinus({ x0: F.s, x1: F.e, y0: h0, y1: Math.min(h1, WALL_H - 0.005) }, holes)) {
      if (F.o === 'v') boxF(mat, F.at, F.at + F.d * T, r.x0, r.x1, b + r.y0, b + r.y1); else boxF(mat, r.x0, r.x1, F.at, F.at + F.d * T, b + r.y0, b + r.y1);
    }
  }
}
function interior(k) {
  const b = base(k), fb = b + 0.012, m = 1 / FT; // fb: top of the floor tiles
  for (const [room, spec] of Object.entries(WALL_TILES)) tileFaces(ROOM[room], b, spec);
  { // black granite on the lift wall of the lobby, round the lift door
    const dl = PLAN.typical.ops.find(o => o.tag === 'DL');
    for (const r of rectMinus({ x0: 12.254, x1: 17.254, y0: 0, y1: WALL_H }, dl ? [{ x0: dl.s, x1: dl.e, y0: 0, y1: dl.head }] : [])) boxF('lobbytile', r.x0, r.x1, 32.999, 32.999 + 0.01 / FT, b + r.y0, b + r.y1);
  }
  { // kitchen: an L of open shelves under a black granite top along the window wall and the rear wall, a black sink and two taps under the window
    const K = ROOM.kitchen, d = 0.6 * m, top = 0.85;
    if (FIX.counterRun) {
      const sinkU = 0.838, sinkY = K.y1 - sinkU / FT; // centre of the second bay of the window-wall run, under the window (y 9 to 12)
      FIX.counterRun(api, wallFrame(K.x0, K.y1, '+x', fb), (K.y1 - K.y0) * FT, 0.6, top, { gaps: [{ u0: sinkU - 0.35, u1: sinkU + 0.35, w0: 0.105, w1: 0.485 }] });
      FIX.counterRun(api, wallFrame(K.x0 + d, K.y0, '+z', fb), (7.45 - K.x0 - d) * FT, 0.6, top);
      FIX.kitchenSink?.(api, wallFrame(K.x0, sinkY, '+x', fb), { cutout: true }); FIX.sinkTaps?.(api, wallFrame(K.x0, sinkY, '+x', fb));
      FIX.exhaustCover?.(api, wallFrame(K.x0, 6.6, '+x', fb), 2.3, 0.15);
    } else {
      boxF('shelf', K.x0, K.x0 + d, K.y0, K.y1, b + 0.012, b + top - 0.02); boxF('shelf', K.x0 + d, 7.45, K.y0, K.y0 + d, b + 0.012, b + top - 0.02);
      boxF('lobbytile', K.x0, K.x0 + d + 0.02 * m, K.y0, K.y1, b + top - 0.02, b + top); boxF('lobbytile', K.x0 + d + 0.02 * m, 7.45, K.y0, K.y0 + d + 0.02 * m, b + top - 0.02, b + top);
    }
  }
  // pooja: a granite platform along the back wall
  boxF('platform', ROOM.pooja.x0, ROOM.pooja.x1, ROOM.pooja.y0, ROOM.pooja.y0 + 1.0, b + 0.012, b + 0.28);
  const T1 = ROOM.toilet1, T2 = ROOM.toilet2, floorAt = (x, y) => ({ o: [x * FT, b + 0.012, y * FT], U: [1, 0, 0], V: [0, 1, 0], W: [0, 0, 1] });
  const ceilingAt = (x, y) => ({ o: [x * FT, b + WALL_H, y * FT], U: [1, 0, 0], V: [0, 0, 1], W: [0, -1, 0] });
  const mid = R => [(R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2];
  if (FIX.wc) { // bathrooms as in the video: WC under the window, basin, shower, health faucet, floor drain, a light
    FIX.wc(api, wallFrame(11.75, T1.y0, '+z', fb)); FIX.healthFaucet?.(api, wallFrame(T1.x0, 3.2, '+x', fb));
    FIX.basin?.(api, wallFrame(T1.x0, 7.2, '+x', fb)); FIX.showerSet?.(api, wallFrame(T1.x1, 3.6, '-x', fb));
    FIX.bibTap?.(api, wallFrame(T1.x1, 4.6, '-x', fb), 0.6); FIX.floorDrain?.(api, floorAt(12.9, 4.2));
    FIX.wc(api, wallFrame(T2.x1, 29.6, '-x', fb)); FIX.healthFaucet?.(api, wallFrame(T2.x1, 31.0, '-x', fb));
    FIX.basin?.(api, wallFrame(22.6, T2.y1, '-z', fb)); FIX.showerSet?.(api, wallFrame(25.2, T2.y0, '+z', fb));
    FIX.bibTap?.(api, wallFrame(26.2, T2.y0, '+z', fb), 0.6); FIX.floorDrain?.(api, floorAt(25.0, 30.6));
  } else {
    const wc = (x0, x1, y0, y1) => boxF('porcelain', x0, x1, y0, y1, b + 0.3, b + 0.68), basin = (x0, x1, y0, y1) => boxF('porcelain', x0, x1, y0, y1, b + 0.68, b + 0.84);
    wc(T1.x0, T1.x0 + 0.55 * m, 3.2, 4.4); basin(T1.x0, T1.x0 + 0.38 * m, 6.4, 7.9);
    wc(26.0, 27.2, T2.y1 - 0.55 * m, T2.y1); basin(22.4, 23.9, T2.y1 - 0.38 * m, T2.y1);
  }
  if (FIX.bibTap) { // utility (washing machine) and balcony taps; the utility ones have yellow handles
    const yellow = Object.keys(FIX.MATS || {}).find(k => /yellow/i.test(k)) || 'chrome';
    FIX.bibTap(api, wallFrame(ROOM.utility.x1, 3.0, '-x', fb), 0.9, yellow); FIX.bibTap(api, wallFrame(ROOM.utility.x1, 4.1, '-x', fb), 0.6, yellow);
    FIX.bibTap(api, wallFrame(ROOM.balcony.x0, 19.0, '+x', fb), 0.6);
  }
  if (FIX.tubeLight) { // LED battens on the walls (video), round lights in the small rooms
    for (const [x, y, out] of [[ROOM.hall.x0, 22.75, '+x'], [8.7, ROOM.hall.y0, '+z'], [ROOM.bed1.x1, 14.2, '-x'], [ROOM.bed2.x1, 20.8, '-x'], [5.0, ROOM.kitchen.y1, '-z']]) FIX.tubeLight(api, wallFrame(x, y, out, fb), 1.2);
    for (const R of [T1, T2, ROOM.utility, ROOM.balcony, ROOM.lobby, ROOM.pooja]) FIX.roundLight?.(api, ceilingAt(...mid(R)), 0.09);
  }
  if (FIX.switchPlate) for (const [x, y, out, n] of [[ROOM.hall.x1, 18.0, '-x', 6], [ROOM.bed1.x0, 11.6, '+x', 4], [ROOM.bed2.x0, 23.6, '+x', 4], [ROOM.kitchen.x1, 8.0, '-x', 4], [ROOM.foyer.x0, 30.6, '+x', 3]]) FIX.switchPlate(api, wallFrame(x, y, out, fb), n, 1.37);
  if (!TEXTURES.terrazzo) { // sit-out floor without its texture: speckled white tiles with brown leaf flowers and grey diamonds as geometry
    const S = ROOM.sitout, G = 0.4, h0 = b + 0.012, h1 = b + 0.0135;
    const [X0, X1, Z0, Z1] = [S.x0 * FT, S.x1 * FT, S.y0 * FT, S.y1 * FT];
    const lens = (cx, cz, a, L, W, mat) => { const c = Math.cos(a), s = Math.sin(a), w = W / 2;
      prism(mat, [[L / 2, 0], [L / 4, w * 0.87], [-L / 4, w * 0.87], [-L / 2, 0], [-L / 4, -w * 0.87], [L / 4, -w * 0.87]].map(([u, v]) => [cx + u * c - v * s, cz + u * s + v * c]), h0, h1); };
    const nx = Math.floor((X1 - X0) / G), nz = Math.floor((Z1 - Z0) / G), ox = X0 + (X1 - X0 - nx * G) / 2, oz = Z0 + (Z1 - Z0 - nz * G) / 2;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const cx = ox + (i + 0.5) * G, cz = oz + (j + 0.5) * G;
      for (let q = 0; q < 4; q++) { const a = q * Math.PI / 2; lens(cx + Math.cos(a) * 0.095, cz + Math.sin(a) * 0.095, a, 0.17, 0.085, 'petal'); }
      if (i && j) prism('diamond', [[0.05, 0], [0, 0.05], [-0.05, 0], [0, -0.05]].map(([u, v]) => [ox + i * G + u, oz + j * G + v]), h0, h1);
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

stage('headroom', 'Headroom over the stair and lift', { level: FLOORS + 1 });
part('headroom', { level: FLOORS + 1 });
{
  const hw = (x0, x1, y0, y1, h) => boxF('wall', x0, x1, y0, y1, ROOF, ROOF + h), door = [34.5, 37.5];
  hw(11.75, 12.25, 32.5, door[0], HR); hw(11.75, 12.25, door[1], OUT.y1, HR); boxF('wall', 11.75, 12.25, door[0], door[1], ROOF + 2.134, ROOF + HR);
  hw(27.8333, OUT.x1, 32.5, OUT.y1, HR); hw(17.75, 27.8333, 32.5, 33.0, HR);
  hw(12.25, W1.s, 39.0, OUT.y1, HR); hw(W1.e, 27.8333, 39.0, OUT.y1, HR); // front wall, with the lobby window W1 (as built)
  boxF('wall', W1.s, W1.e, 39.0, OUT.y1, ROOF, ROOF + W1.sill); boxF('wall', W1.s, W1.e, 39.0, OUT.y1, ROOF + W1.head, ROOF + HR);
  // lift shaft walls stop at the headroom roof: no lift room above it (as built, VLL 2026-12-14)
  hw(11.75, 17.75, 28.0, 28.5, HR); hw(11.75, 12.25, 28.5, 32.5, HR); hw(17.25, 17.75, 28.5, 33.0, HR); hw(12.25, 17.25, 32.5, 33.0, HR);
  boxF('concrete', 11.5, OUT.x1, 32.5, OUT.y1, ROOF + HR, ROOF + HR + SLAB);
  boxF('concrete', 11.5, 18.0, 27.75, 32.5, ROOF + HR, ROOF + HR + SLAB);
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
part('copings'); // brown copings on the parapet, and the headroom (as built)
{
  const e = 0.03 / FT, t = ROOF + 1.0, c = (x0, x1, y0, y1) => boxF('brown', x0, x1, y0, y1, t, t + 0.06);
  c(OUT.x0 - e, OUT.x1 + e, OUT.y0 - e, OUT.y0 + 0.5 + e);          // rear
  c(OUT.x0 - e, OUT.x0 + 0.5 + e, OUT.y0 + 0.5 + e, OUT.y1 + e);    // left
  c(OUT.x1 - 0.5 - e, OUT.x1 + e, OUT.y0 + 0.5 + e, 32.5);          // right, up to the headroom
  c(OUT.x0 + 0.5 + e, 11.75, OUT.y1 - 0.5 - e, OUT.y1 + e);         // front, up to the headroom
  const d = 0.05 / FT, band = (x0, x1, y0, y1, h) => boxF('brown', x0, x1, y0, y1, h - 0.05, h + SLAB + 0.05);
  const hr = ROOF + HR;                                               // one L-shaped roof slab: 11.5..x1 x 32.5..y1, plus the lift shaft 11.5..18 x 27.75..32.5
  band(11.5 - d, OUT.x1 + d, OUT.y1, OUT.y1 + d, hr); band(18.0, OUT.x1 + d, 32.5 - d, 32.5, hr); band(11.5 - d, 11.5, 27.75, OUT.y1, hr); band(OUT.x1, OUT.x1 + d, 32.5, OUT.y1, hr);
  band(11.5 - d, 18.0 + d, 27.75 - d, 27.75, hr); band(18.0, 18.0 + d, 27.75, 32.5 - d, hr);
}
part('sunshades');
for (let k = 0; k <= FLOORS; k++) sunshades(planAt(k), base(k));
part('railings');
for (let k = 0; k <= FLOORS; k++) railings(planAt(k), base(k));

stage('glazing', 'Floors, ceilings, windows, doors and grills');
for (let k = 0; k <= FLOORS; k++) {
  part(`floor-L${k}`, { level: k }); // tiles in the flats; on the stilt floor a parking finish that covers the plinth-beam grid
  const special = k === 0 ? [] : FLOOR_MAT.map(([room, mat]) => ({ ...ROOM[room], mat }));
  for (const r of rectMinus(OUT, [LIFT, STAIR, ...special])) rectF(k === 0 ? 'paving' : 'tile', shrink(r), k === 0 ? PLINTH - 0.03 : base(k), k === 0 ? PLINTH : base(k) + 0.012);
  for (const r of special) rectF(r.mat, r, base(k), base(k) + 0.012); // kitchen, utility, balcony, toilets, lobby and sit-out floors (as built)
  part(`finish-L${k}`, { level: k }); finishes(k);
  part(`glazing-L${k}`, { level: k }); fittings(planAt(k), base(k), RAW.floors[k === 0 ? 'stilt' : 'typical'].arcs || []);
}
part('glazing-headroom', { level: FLOORS + 1 });
boxF('door', 11.75 - 2.75, 11.75, 34.6, 34.6 + 0.04 / FT, ROOF, ROOF + 2.08); // terrace door, open onto the terrace
for (let k = 1; k <= 6; k++) cylinder('steel', (W1.s + (W1.e - W1.s) * k / 7) * FT, 39.25 * FT, 0.016, ROOF + W1.sill, ROOF + W1.head, 10); // W1 bars, bare steel

stage('landscape', 'Paving, compound wall, gates and parked cars');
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
// The client's cars (VLL, 2026-12-15) in the drawing's car parks 1-3 (x 14.26-27.84 ft, y 2.0-10.75 / 10.75-19.25 /
// 19.25-28.0), reversed in with the nose to the aisle and the tail 0.35 m off the right-hand wall. Each car sits between the
// columns: B4 (x 14.75-16.75, y 18.59-19.25) splits bays 2 and 3; the Fortuner's mirror clears B4 by about 4 cm, and the LaFerrari (the narrowest mirrors) leaves about 0.58 m to walk past to the
// door into the store room.
const PARKED = [['bmw', 6.375], ['fortuner', 14.9], ['ferrari', 22.75]].filter(([k]) => CARS[k].build);
if (PARKED.length) {
  part('cars', { level: 0 });
  for (const [k, yc] of PARKED) {
    const xr = 27.837 - 0.35 / FT, xc = xr - CARS[k].SPEC.length / 2 / FT;
    CARS[k].build(api, { o: [xc * FT, PLINTH, yc * FT], U: [-1, 0, 0], V: [0, 1, 0], W: [0, 0, -1] });
  }
}

// ---------------------------------------------------------------- write glTF
const MAT = { // [name, sRGB colour, roughness, metalness, alpha, emissive colour]
  concrete: ['Concrete', '#B7B3AA', 0.92, 0], wall: ['Wall', '#EDE9E1', 0.95, 0], trim: ['Trim', '#D6CEC0', 0.9, 0],
  glass: ['Glass', '#9DB4C1', 0.08, 0, 0.4], frame: ['Frame', '#2A2D30', 0.5, 0.4], steel: ['Steel', '#A3A8AD', 0.35, 0.85],
  door: ['Door', '#7A5232', 0.65, 0], earth: ['Earth', '#9A5B3C', 1, 0], ground: ['Ground', '#8C8A80', 1, 0],
  paving: ['Paving', '#BEB7AB', 0.95, 0], road: ['Road', '#3A3C3F', 0.95, 0], marking: ['Marking', '#E6E1D6', 0.9, 0],
  tile: ['Tile', '#D9CAAE', 0.18, 0], // glossy beige marble-look tiles in the living room and bedrooms (video)
  // the front as built: colours sampled from VLL's photos (2026-12-14), lifted out of the evening shade
  brown: ['Brown', '#7A4636', 0.7, 0], upvc: ['uPVC', '#F2F1EC', 0.4, 0],
  railglass: ['Rail glass', '#76828B', 0.06, 0, 0.45], cladding: ['Cladding', '#DEDAD2', 0.9, 0], groove: ['Groove', '#8E8981', 0.95, 0],
  band: ['Name band', '#DDD0B4', 0.8, 0], gold: ['Gold', '#C39A45', 0.35, 0.8], lobbytile: ['Black granite', '#1F1E21', 0.15, 0],
  stone1: ['Stone 1', '#5C5143', 0.85, 0], stone2: ['Stone 2', '#76695A', 0.85, 0], stone3: ['Stone 3', '#958775', 0.85, 0], grout: ['Grout', '#3A332A', 0.95, 0],
  lamp: ['Lamp', '#FFF6E0', 0.5, 0, 1, '#FFE7B8'],
  // inside the flats as built: colours sampled from VLL's walk-through video (2026-12-14)
  darkfloor: ['Dark floor tile', '#4A3427', 0.2, 0], teal: ['Teal tile', '#3F6D6E', 0.2, 0], tealband: ['Teal pattern tile', '#A2C1BD', 0.25, 0],
  blue: ['Blue tile', '#7B8C9C', 0.25, 0], blueband: ['Blue pattern tile', '#B9C6D2', 0.25, 0], whitetile: ['White tile', '#F1F0EC', 0.15, 0],
  creamtile: ['Cream tile', '#E8DDC8', 0.15, 0], beigetile: ['Beige tile', '#D3BD98', 0.3, 0], marble: ['Pooja marble', '#F3F2EF', 0.1, 0],
  platform: ['Platform granite', '#8F817B', 0.3, 0], porcelain: ['Porcelain', '#F7F7F4', 0.2, 0], shelf: ['Kitchen shelf', '#D8D5CE', 0.6, 0],
  terrazzo: ['Sit-out tile', '#DAD6CE', 0.35, 0], petal: ['Tile leaf', '#8B5A36', 0.35, 0], diamond: ['Tile diamond', '#55575A', 0.35, 0],
  teak: ['Teak', '#8E4F25', 0.35, 0], laminate: ['Door laminate', '#A0703C', 0.45, 0], streak: ['Toilet door', '#A85C2A', 0.4, 0],
  doorframe: ['Door frame', '#4B2C1F', 0.5, 0], carving: ['Carving', '#8A4C24', 0.4, 0], louvre: ['Louvred steel', '#6C6F72', 0.45, 0.5],
};
const lin = h => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const doc = new Document();
doc.getRoot().getAsset().generator = 'VLL lakshmi-enclave tools/build-model.mjs';
const buffer = doc.createBuffer();
const mats = {}, texOf = k => TEXTURES[k] || (/^stone[123]$/.test(k) ? TEXTURES.stone : null), images = new Map();
Object.assign(MAT, DOORS.MATS || {}, FIX.MATS || {}, CAR_KIT.MATS || {}, ...Object.values(CARS).map(c => c.MATS || {}));
for (const [k, [name, hex, rough, metal, alpha = 1, glow]] of Object.entries(MAT)) {
  const T = JPEG.encodeJPEG && texOf(k);
  const tint = T ? (/^stone[123]$/.test(k) ? hex : T.tint || '#FFFFFF') : hex;
  const m = doc.createMaterial(name).setBaseColorFactor([...lin(tint), alpha]).setRoughnessFactor(T?.roughness ?? rough).setMetallicFactor(metal);
  if (T) { // a procedural texture made from the video's colours, JPEG in the GLB, shared by materials that use the same one
    const tk = TEXTURES[k] ? k : 'stone';
    if (!images.has(tk)) {
      const img = { w: T.w, h: T.h, data: new Uint8Array(T.w * T.h * 3) }; T.draw(img);
      images.set(tk, doc.createTexture(tk).setImage(new Uint8Array(JPEG.encodeJPEG(img.data, T.w, T.h, 82))).setMimeType('image/jpeg').setURI(`${tk}.jpg`));
    }
    m.setBaseColorTexture(images.get(tk));
  }
  if (alpha < 1) m.setAlphaMode('BLEND');
  if (glow) m.setEmissiveFactor(lin(glow));
  mats[k] = m;
}
const uvMap = (k, A) => { // texture coordinates: the explicit ones from api.uvLocal, else box-mapped in world metres
  const T = texOf(k), [ru, rv] = T.map === 'world' ? T.repeat : [1, 1], nv = A.p.length / 3, uv = new Float32Array(nv * 2);
  for (let i = 0; i < nv; i++) {
    const e = A.uv?.get(i); if (e) { uv[2 * i] = e[0]; uv[2 * i + 1] = e[1]; continue; }
    const [x, y, z] = [A.p[3 * i], A.p[3 * i + 1], A.p[3 * i + 2]], [nx, ny, nz] = [A.n[3 * i], A.n[3 * i + 1], A.n[3 * i + 2]].map(Math.abs);
    const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, -y] : [x, -y];
    uv[2 * i] = u / ru; uv[2 * i + 1] = v / rv;
  }
  return uv;
};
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
    if (!mats[mk]) throw new Error(`no material "${mk}" (used in ${name})`);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(A.p)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(A.n)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(nv > 65535 ? new Uint32Array(A.i) : new Uint16Array(A.i)).setBuffer(buffer))
      .setMaterial(mats[mk]);
    if (mats[mk].getBaseColorTexture()) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uvMap(mk, A)).setBuffer(buffer));
    mesh.addPrimitive(prim);
    tris += A.i.length / 3; verts += nv;
  }
  node.setMesh(mesh);
}
const files = { plain: 'lakshmi-enclave.glb', meshopt: 'lakshmi-enclave.meshopt.glb', meta: 'lakshmi-enclave.meta.json', preview: 'lakshmi-enclave.glb.js' };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await io.write(here(`../model/${files.plain}`), doc);
await MeshoptEncoder.ready;
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizeTexcoord: 14 }));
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
  tops_m: { parapet: +(ROOF + 1).toFixed(3), headroom: +(ROOF + HR + SLAB).toFixed(3) },
  bounds_m: { min: lo.map(v => +v.toFixed(3)), max: hi.map(v => +v.toFixed(3)) },
  building_box_m: { min: [+(OUT.x0 * FT).toFixed(3), 0, +(OUT.y0 * FT).toFixed(3)], max: [+(OUT.x1 * FT).toFixed(3), +(ROOF + HR + SLAB).toFixed(3), +(OUT.y1 * FT).toFixed(3)] },
  stages, rooms, materials: Object.values(MAT).map(m => m[0]),
  walk: { // start points for the walk-through: feet position in metres, yaw 0 looks towards the rear (-Z), PI/2 towards -X
    eye_m: 1.5,
    spots: [
      { name: 'Street, at the gate', level: 0, ...spotAt(frontAt((GATE.wicket[0] + GATE.wicket[1]) / 2, 7.5), 0, 0) },
      { name: 'Stilt parking', level: 0, ...spotAt([7.0, 35.5], PLINTH, 0) },
      ...[...Array(FLOORS)].map((_, i) => ({ name: `${LEVEL(i + 1)} lobby`, level: i + 1, ...spotAt(LOBBY, base(i + 1) + 0.012, LOBBY_YAW) })),
      { name: `${LEVEL(1)} living room`, level: 1, ...spotAt(HALL, base(1) + 0.012, 0) },
      { name: 'Terrace', level: FLOORS + 1, ...spotAt([6.0, 20.0], ROOF, Math.PI) },
    ],
  },
  as_built: 'The front follows VLL\'s photos of the finished building (2026-12-14): eyebrows, glass sit-out railings, lobby and staircase windows with brown surrounds and bare steel bars, grooved cladding, louvred steel screens, the stone mosaic in the sit-outs (seen on the ground floor; VLL asked for it on every floor), the name board and the gates. No lift room or water tank on the roof (VLL asked to remove them). Sizes are measured off the photos. Inside, the finishes follow VLL\'s walk-through video (2026-12-14): beige marble-look floor tiles, dark tiles in the kitchen, utility and balcony, a teal and a blue bathroom, a white marble pooja with gold strips, black granite in the lift lobby, flower-pattern sit-out tiles, a grey louvred steel safety door, carved teak main and pooja doors, laminate room doors, white uPVC windows with white grills, a black granite kitchen counter, WCs and basins.',
  cars: 'The client\'s cars (photos, 2026-12-15) in car parks 1-3, reversed in: car park 1 a Vision BMW Alpina (width, height and wheelbase estimated), car park 2 a Toyota Fortuner Legender, car park 3 a yellow Ferrari LaFerrari. Plates blank.',
  assumed: ['Vision BMW Alpina width 1.98 m, height 1.36 m and wheelbase 3.05 m (not published)', 'Doors shown open as drawn; the flat safety grill folded, the car gate shut and the wicket gate open', 'Front sizes (measured off photos, not drawn)', '1 ft sunshades over the side and rear windows', 'Floor bands on the sides and rear', 'Headroom 2.75 m', 'Compound wall 1.5 m at the sides and rear', 'Road width', 'The bathroom by bedroom 2 is built as drawn, with the dress between (the video suggests the dress may be part of the bathroom)'],
};
writeFileSync(here(`../model/${files.meta}`), JSON.stringify(meta, null, 1));
const b64 = readFileSync(here(`../model/${files.meshopt}`)).toString('base64');
writeFileSync(here(`../model/${files.preview}`), `// Generated by tools/build-model.mjs: the meshopt GLB as base64, and the meta, so preview.html works from file://.\nwindow.LAKSHMI_META = ${JSON.stringify(meta)};\nwindow.LAKSHMI_GLB_B64 = "${b64}";\n`);
const kb = f => (readFileSync(here(`../model/${f}`)).length / 1024).toFixed(0);
console.log(`${FLOORS_TEXT}: terrace ${ROOF.toFixed(2)} m, top ${(ROOF + HR + SLAB).toFixed(2)} m; ${stages.length} stages, ${[...nodes].filter(kept).length - stages.length} parts; ${tris} triangles, ${verts} vertices`);
console.log(`${files.plain} ${kb(files.plain)} KB, ${files.meshopt} ${kb(files.meshopt)} KB, ${files.preview} ${kb(files.preview)} KB`);
console.log(stages.map(s => `${s.stage}. ${s.label} [${s.parts.map(p => p.node).join(', ')}]`).join('\n'));
