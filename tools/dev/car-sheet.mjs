// Draw one car module (lib/car-*.mjs) from six sides into a JPEG contact sheet, to check its shape without a browser.
//   node dev/car-sheet.mjs lib/car-fortuner.mjs /path/out.jpg [--target=4.795,1.855,1.835] [--wheelbase=2.745]
// Runs build-model.mjs in its car-sheet mode (the car alone, frame at the origin: U = +x forward, V = +y up,
// W = +z the car's right), then rasterises the triangles with back faces culled, as the website shows them.
// Sheet (3 x 2 tiles, 640 x 400 each, all four flat views at the same scale, 110 px per metre, ground at the
// bottom grid line, grid every 0.5 m):
//   top row:    right side (front to the right) | front | top (front to the right, the car's left side up)
//   bottom row: rear | three-quarter front-right (perspective) | three-quarter rear-left (perspective)
// --target draws the real car's length x width x height as a red box centred on the origin; --wheelbase draws
// two red ticks at +-wheelbase/2 on the side view's ground line. Unknown materials draw magenta.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeJPEG } from '../lib/jpeg.mjs';
import { MATS as KIT } from '../lib/car-kit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const [modArg, outArg] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!modArg || !outArg) { console.error('usage: node dev/car-sheet.mjs lib/car-x.mjs out.jpg [--target=L,W,H] [--wheelbase=m]'); process.exit(2); }
const opt = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const target = opt.target ? opt.target.split(',').map(Number) : null, wb = opt.wheelbase ? +opt.wheelbase : null;

const tmp = join(mkdtempSync(join(tmpdir(), 'carsheet-')), 'car.json');
const run = spawnSync(process.execPath, [join(here, '../build-model.mjs')], {
  cwd: join(here, '..'), env: { ...process.env, LK_CAR_SHEET: resolve(modArg), LK_CAR_SHEET_OUT: tmp }, encoding: 'utf8',
});
if (run.status !== 0) { console.error(run.stdout, run.stderr); process.exit(1); }
const { prims, mats } = JSON.parse(readFileSync(tmp, 'utf8'));
const MAT = { ...KIT, ...mats };

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = c => c.map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
const srgb = x => Math.round(255 * Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// stats
let tris = 0; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const perMat = {};
for (const [m, g] of Object.entries(prims)) {
  perMat[m] = g.i.length / 3; tris += g.i.length / 3;
  for (let k = 0; k < g.p.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], g.p[k + a]); hi[a] = Math.max(hi[a], g.p[k + a]); }
}
const missing = Object.keys(prims).filter(m => !MAT[m]);
console.log(`triangles ${tris}`);
console.log(`size: length ${(hi[0] - lo[0]).toFixed(3)} (x ${lo[0].toFixed(3)} to ${hi[0].toFixed(3)}), height ${(hi[1] - lo[1]).toFixed(3)} (y ${lo[1].toFixed(3)} to ${hi[1].toFixed(3)}), width ${(hi[2] - lo[2]).toFixed(3)} (z ${lo[2].toFixed(3)} to ${hi[2].toFixed(3)})`);
console.log('per material:', Object.entries(perMat).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(', '));
if (missing.length) console.log('MISSING MATERIALS (drawn magenta):', missing.join(', '));

// render
const SS = 2, TW = 640, TH = 400, PX = 110; // supersampling, tile size, flat-view scale
const LIGHT = norm([0.45, 0.8, 0.35]), FILL = norm([-0.5, 0.3, -0.6]);
const BG = lin([0.93, 0.93, 0.91]);
function renderTile(view) {
  const W = TW * SS, H = TH * SS, col = new Float32Array(W * H * 3), zb = new Float32Array(W * H).fill(Infinity);
  for (let k = 0; k < W * H; k++) col.set(BG, k * 3);
  const { eye, right, up, fwd, persp } = view, f = persp ? (H / 2) / Math.tan(persp / 2) : PX * SS;
  const ox = W / 2, oy = view.oy != null ? view.oy * SS : H / 2;
  const project = p => {
    const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], z = dot(d, fwd);
    if (persp) return [ox + f * dot(d, right) / z, oy - f * dot(d, up) / z, z];
    return [ox + f * dot(d, right), oy - f * dot(d, up), z];
  };
  // grid (flat views): lines every 0.5 m, ground stronger
  if (!persp) {
    for (let k = -12; k <= 12; k++) {
      const gx = Math.round(ox + k * 0.5 * f), gy = Math.round(oy - k * 0.5 * f);
      const shade = (k === 0 ? 0.55 : 0.84) ** 2.2;
      if (gx >= 0 && gx < W) for (let y = 0; y < H; y++) col.set([shade, shade, shade], (y * W + gx) * 3);
      if (gy >= 0 && gy < H) for (let x = 0; x < W; x++) col.set([shade, shade, shade], (gy * W + x) * 3);
    }
  }
  for (const [m, g] of Object.entries(prims)) {
    const spec = MAT[m] || ['?', '#FF00FF', 0.5, 0], base = lin(rgb(spec[1])), rough = spec[2] ?? 0.5, metal = spec[3] ?? 0;
    const alpha = spec[4] ?? 1, emis = spec[5] ? lin(rgb(spec[5])) : [0, 0, 0];
    const P = [], N = [];
    for (let k = 0; k < g.p.length; k += 3) { P.push(project([g.p[k], g.p[k + 1], g.p[k + 2]])); N.push([g.n[k], g.n[k + 1], g.n[k + 2]]); }
    for (let t = 0; t < g.i.length; t += 3) {
      const ia = g.i[t], ib = g.i[t + 1], ic = g.i[t + 2], a = P[ia], b = P[ib], c = P[ic];
      if (a[2] <= 0.01 || b[2] <= 0.01 || c[2] <= 0.01) continue;
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (area >= 0) continue; // back face (screen y points down, so front faces have negative area)
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2] + w1 * b[2] + w2 * c[2], at = y * W + x;
        if (z >= zb[at]) continue;
        zb[at] = z;
        const n = norm([0, 1, 2].map(i => w0 * N[ia][i] + w1 * N[ib][i] + w2 * N[ic][i]));
        const v = persp ? norm([0, 1, 2].map(i => -(fwd[i] + right[i] * ((px - ox) / f) - up[i] * ((py - oy) / f)))) : fwd.map(x => -x);
        const hl = norm([0, 1, 2].map(i => LIGHT[i] + v[i])), sp = Math.pow(Math.max(0, dot(n, hl)), 2 + 120 * (1 - rough) ** 2) * (1 - rough) * (0.25 + 0.75 * metal);
        const sky = 0.5 + 0.5 * n[1], dif = Math.max(0, dot(n, LIGHT)) * 0.75 + Math.max(0, dot(n, FILL)) * 0.18 + 0.22 * sky;
        const rim = (1 - Math.abs(dot(n, v))) ** 3 * 0.12;
        const kd = 1 - 0.7 * metal, ks = metal ? base.map(x => x * 0.8 + 0.2) : [1, 1, 1];
        let out = base.map((x, i) => x * dif * kd + ks[i] * sp * 1.4 + rim + emis[i] * 0.8 + (metal ? x * 0.25 * sky : 0));
        if (alpha < 1) out = out.map((x, i) => x * alpha + BG[i] * 0.15 * (1 - alpha));
        col.set(out, at * 3);
      }
    }
  }
  // target box and wheelbase ticks (flat views)
  const red = lin([0.85, 0.1, 0.1]);
  const line = (p, q) => { const A = project(p), B = project(q), n = Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1])) + 1; for (let s = 0; s <= n; s++) { const x = Math.round(A[0] + (B[0] - A[0]) * s / n), y = Math.round(A[1] + (B[1] - A[1]) * s / n); for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) col.set(red, ((y + dy) * W + x + dx) * 3); } };
  if (!persp && target) {
    const [L, Wd, Hh] = target, c = [[-L / 2, 0, -Wd / 2], [L / 2, 0, -Wd / 2], [L / 2, 0, Wd / 2], [-L / 2, 0, Wd / 2]];
    for (let k = 0; k < 4; k++) { const p = c[k], q = c[(k + 1) % 4]; line(p, q); line([p[0], Hh, p[2]], [q[0], Hh, q[2]]); line(p, [p[0], Hh, p[2]]); }
  }
  if (!persp && wb && view.side) for (const s of [-1, 1]) line([s * wb / 2, -0.15, 0], [s * wb / 2, 0.15, 0]);
  // downsample
  const outT = new Uint8Array(TW * TH * 3);
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) for (let i = 0; i < 3; i++) {
    let s = 0; for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) s += col[((y * SS + dy) * W + x * SS + dx) * 3 + i];
    outT[(y * TW + x) * 3 + i] = srgb(s / (SS * SS));
  }
  return outT;
}
const D = 30, GROUND = 330; // flat views put the ground 330 px down the tile
const VIEWS = [
  { eye: [0, 0, D], right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], oy: GROUND, side: true },   // right side
  { eye: [D, 0, 0], right: [0, 0, -1], up: [0, 1, 0], fwd: [-1, 0, 0], oy: GROUND },              // front
  { eye: [0, D, 0], right: [1, 0, 0], up: [0, 0, -1], fwd: [0, -1, 0] },                          // top
  { eye: [-D, 0, 0], right: [0, 0, 1], up: [0, 1, 0], fwd: [1, 0, 0], oy: GROUND },               // rear
];
const persp = (eye, tgt) => { const fwd = norm(tgt.map((x, i) => x - eye[i])), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd); return { eye, right, up, fwd, persp: 32 * Math.PI / 180 }; };
VIEWS.push(persp([5.2, 2.3, 4.6], [0, 0.6, 0]), persp([-5.4, 2.0, -4.4], [0, 0.6, 0]));
const tiles = VIEWS.map(renderTile);
const SW = TW * 3, SH = TH * 2, sheet = new Uint8Array(SW * SH * 3).fill(255);
tiles.forEach((t, k) => {
  const cx = (k % 3) * TW, cy = Math.floor(k / 3) * TH;
  for (let y = 0; y < TH; y++) sheet.set(t.subarray(y * TW * 3, (y + 1) * TW * 3), ((cy + y) * SW + cx) * 3);
  for (let y = 0; y < TH; y++) sheet.set([150, 150, 150], ((cy + y) * SW + cx) * 3);   // tile borders
  for (let x = 0; x < TW; x++) sheet.set([150, 150, 150], (cy * SW + cx + x) * 3);
});
writeFileSync(outArg, encodeJPEG(sheet, SW, SH, 88));
console.log(`sheet: ${outArg}`);
