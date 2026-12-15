// Vision BMW Alpina (two-door grand-tourer coupe design study, May 2026), from the client's photo: long, low, wide
// fastback with a forward-leaning shark nose, a huge closed double kidney with lit outlines, a hair-thin light line along
// the nose top, slatted corner outlets, a silver splitter blade lettered ALPINA, turbine aero wheels (22" front, 23" rear).
// The rear is not in the photo: a clean wide tail with one thin red light bar, a small ducktail and a dark diffuser with
// four slim tips. Plates are left blank. Frame F: U forward, V up, W to the car's right, origin on the ground under the
// middle of the car.
import { section, loft, bodyPatch, lathe, ellipseRing } from './car-kit.mjs';

export const SPEC = { name: 'Vision BMW Alpina', length: 5.2, width: 1.98, height: 1.36, wheelbase: 3.05, colour: 'deep metallic grey-green' };

export const MATS = { // [name, sRGB colour, roughness, metalness, alpha, emissive colour]
  bmwPaint: ['BMW Alpina grey-green paint', '#4B5A5B', 0.22, 0.55],
  bmwGlow: ['Kidney and light line glow', '#FFE6C4', 0.3, 0, 1, '#FFD7A0'],
  bmwTail: ['Tail light bar', '#C0121C', 0.2, 0, 1, '#7A0610'],
  bmwBlue: ['Roundel blue', '#1C69D4', 0.3, 0.1],
  bmwWhite: ['Roundel white', '#F2F2F0', 0.3, 0],
  bmwWheel: ['Turbine wheel', '#A9AEB3', 0.3, 0.85],
  bmwDish: ['Turbine wheel dish', '#5C6166', 0.4, 0.7],
};

// ---------------------------------------------------------------- small helpers
const sgnpow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const nrm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
// smooth curve through keys [[u, value], ...] (sorted by u): cubic Hermite with finite-difference tangents
const curve = keys => u => {
  if (u <= keys[0][0]) return keys[0][1];
  if (u >= keys[keys.length - 1][0]) return keys[keys.length - 1][1];
  let i = 0; while (u > keys[i + 1][0]) i++;
  const [u0, a] = keys[i], [u1, b] = keys[i + 1], h = u1 - u0, s = (u - u0) / h;
  const m = j => { const p = keys[Math.max(0, j - 1)], q = keys[Math.min(keys.length - 1, j + 1)]; return (q[1] - p[1]) / (q[0] - p[0]); };
  const m0 = m(i) * h, m1 = m(i + 1) * h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * b + (s3 - s2) * m1;
};
// the angle t on a superellipse section (right side, -pi/2..pi/2) where the section reaches height v
const tAtV = (p, v) => { const n = p.n ?? 4, vc = (p.v0 + p.v1) / 2, hv = (p.v1 - p.v0) / 2; return Math.asin(sgnpow(clamp((v - vc) / hv, -1, 1), n / 2)); };
// half width of a section at height v
const wAtV = (p, v) => { const t = tAtV(p, v), n = p.n ?? 4, k = (v - p.v0) / (p.v1 - p.v0); return (p.wb + ((p.wt ?? p.wb) - p.wb) * k) * sgnpow(Math.cos(t), 2 / n); };
// a frame whose axes are given as directions in F's own (u, v, w) coordinates
const mk = (api, F, o, U, V, W) => {
  const g = a => { const d = nrm(a); return [0, 1, 2].map(i => d[0] * F.U[i] + d[1] * F.V[i] + d[2] * F.W[i]); };
  return { o: api.L(F, ...o), U: g(U), V: g(V), W: g(W) };
};
// a flat bar in a frame's U-V plane from p to q, `wd` wide, standing from w0 to w1
const bar = (api, mat, G, p, q, wd, w0, w1) => {
  const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * wd / 2, ny = dx / l * wd / 2;
  api.prism(mat, G, [[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny]], w0, w1);
};
// a closed outline strip (convex polygon `poly` in a frame's U-V plane, CCW), `th` wide inward, from w0 to w1:
// front face plus outer and inner walls
function outline(api, mat, G, poly, th, w0, w1) {
  const n = poly.length, cu = poly.reduce((s, p) => s + p[0], 0) / n, cv = poly.reduce((s, p) => s + p[1], 0) / n;
  const inner = poly.map(([u, v], k) => { // offset each vertex toward the inside along the averaged edge normals
    const a = poly[(k - 1 + n) % n], b = poly[(k + 1) % n];
    let [tu, tv] = nrm([b[0] - a[0], b[1] - a[1]]), nu = -tv, nv = tu;
    if (nu * (cu - u) + nv * (cv - v) < 0) { nu = -nu; nv = -nv; }
    return [u + nu * th, v + nv * th];
  });
  const verts = [], normals = [], idx = [];
  for (let k = 0; k < n; k++) {
    const [ou, ov] = poly[k], [iu, iv] = inner[k], on = nrm([ou - cu, ov - cv, 0]), inn = on.map(x => -x);
    verts.push([ou, ov, w1], [iu, iv, w1], [ou, ov, w1], [ou, ov, w0], [iu, iv, w1], [iu, iv, w0]);
    normals.push([0, 0, 1], [0, 0, 1], on, on, inn, inn);
  }
  for (let k = 0; k < n; k++) {
    const A = k * 6, B = ((k + 1) % n) * 6;
    idx.push(A, B, B + 1, A, B + 1, A + 1, A + 2, A + 3, B + 3, A + 2, B + 3, B + 2, A + 4, B + 4, B + 5, A + 4, B + 5, A + 5);
  }
  api.mesh(mat, G, verts, normals, idx);
}
// rounded rectangle-ish polygon from corner list [[u, v, radius], ...] (CCW), `seg` points per corner
function rounded(corners, seg = 4) {
  const out = [], n = corners.length;
  for (let k = 0; k < n; k++) {
    const [pu, pv, r] = corners[k], a = corners[(k - 1 + n) % n], b = corners[(k + 1) % n];
    const da = nrm([a[0] - pu, a[1] - pv]), db = nrm([b[0] - pu, b[1] - pv]);
    const p0 = [pu + da[0] * r, pv + da[1] * r], p2 = [pu + db[0] * r, pv + db[1] * r];
    for (let j = 0; j <= seg; j++) { // quadratic Bezier around the corner
      const s = j / seg, w0 = (1 - s) * (1 - s), w1 = 2 * s * (1 - s), w2 = s * s;
      out.push([w0 * p0[0] + w1 * pu + w2 * p2[0], w0 * p0[1] + w1 * pv + w2 * p2[1]]);
    }
  }
  return out;
}
// stroke letters on a 4 x 6 grid (polylines)
const GLYPHS = {
  A: [[[0, 0], [2, 6], [4, 0]], [[0.8, 2.3], [3.2, 2.3]]],
  L: [[[0, 6], [0, 0], [3.4, 0]]],
  P: [[[0, 0], [0, 6], [3.2, 6], [4, 5.2], [4, 3.8], [3.2, 3], [0, 3]]],
  I: [[[2, 0], [2, 6]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
};
function letters(api, mat, G, text, h, pitch, stroke, depth) { // centred on G's origin, reading along +U
  const s = h / 6, x0 = -((text.length - 1) * pitch + 4 * s) / 2;
  [...text].forEach((ch, k) => {
    for (const line of GLYPHS[ch] || []) for (let j = 0; j + 1 < line.length; j++) {
      const p = [x0 + k * pitch + line[j][0] * s, line[j][1] * s - h / 2], q = [x0 + k * pitch + line[j + 1][0] * s, line[j + 1][1] * s - h / 2];
      bar(api, mat, G, p, q, stroke, 0, depth);
    }
  });
}
// BMW roundel in a frame whose U is the viewer's right, V up, W toward the viewer
function roundel(api, G, R) {
  ellipseRing(api, 'chrome', G, R - 0.003, R - 0.003, 0.006, 0, 0.007, 24);
  api.disc('gloss', G, R - 0.005, 0, 0.005, 20);
  const ri = R * 0.58, quarter = (k, mat) => {
    const pts = [[0, 0]]; for (let j = 0; j <= 6; j++) { const a = (k + j / 6) * Math.PI / 2; pts.push([ri * Math.cos(a), ri * Math.sin(a)]); }
    api.prism(mat, G, pts, 0.005, 0.0075);
  };
  quarter(0, 'bmwWhite'); quarter(1, 'bmwBlue'); quarter(2, 'bmwWhite'); quarter(3, 'bmwBlue'); // blue upper-left and lower-right
  ellipseRing(api, 'chrome', G, ri + 0.001, ri + 0.001, 0.0025, 0.005, 0.008, 20);
  // the B M W letters as three tiny bright ticks in the black ring
  for (const a of [2.2, Math.PI / 2, 0.94]) { const c = (R * 0.8), p = [c * Math.cos(a), c * Math.sin(a)]; api.prism('bmwWhite', G, [[p[0] - 0.005, p[1] - 0.004], [p[0] + 0.005, p[1] - 0.004], [p[0] + 0.005, p[1] + 0.004], [p[0] - 0.005, p[1] + 0.004]], 0.005, 0.0065); }
}

// ---------------------------------------------------------------- dimensions
const HL = 2.6;                       // half length
const UF = 1.6, UR = UF - 3.05;       // front and rear axles (wheelbase 3.05)
const RF = 0.355, RRr = 0.38;         // tyre radii: 22" front, 23" rear
const AF = 0.39, AR = 0.415;          // wheel arch radii (about 35 mm clear of the tyres)
const LEAN = 0.3;                    // shark nose: the front face leans forward by this much per metre of height

// lower body: top (bonnet, shoulder, tail deck), bottom (sill with arches), half width
const top = curve([[-2.6, 0.92], [-2.52, 0.955], [-2.38, 0.94], [-2.0, 0.915], [-1.45, 0.9], [-0.6, 0.88], [0.3, 0.868],
  [0.8, 0.86], [1.25, 0.856], [1.6, 0.848], [1.95, 0.825], [2.2, 0.79], [2.42, 0.745], [2.52, 0.715], [2.6, 0.685]]);
const sill = curve([[-2.6, 0.37], [-2.5, 0.27], [-2.2, 0.22], [-1.0, 0.205], [1.0, 0.195], [2.2, 0.175], [2.45, 0.15], [2.56, 0.15], [2.6, 0.165]]);
const half = curve([[-2.6, 0.80], [-2.52, 0.9], [-2.35, 0.955], [-1.9, 0.985], [-1.45, 0.99], [-0.9, 0.975], [0, 0.962], [0.9, 0.968],
  [1.6, 0.978], [2.05, 0.966], [2.35, 0.925], [2.5, 0.855], [2.6, 0.76]]);
const archV = u => {
  let v = 0;
  for (const [c, axle, r] of [[UF, RF, AF], [UR, RRr, AR]]) { const d = u - c; if (Math.abs(d) < r) v = Math.max(v, axle + Math.sqrt(r * r - d * d)); }
  return Math.min(v, top(u) - 0.012);
};
// fullest at the shoulder (about 0.65 m up) and tucked in at the sill, so the fenders cover the tyres at the arch tops
const lowerP = u => ({ v0: sill(u), v1: top(u), wb: half(u) - 0.03, wt: half(u) + 0.015, n: 5.4 });
const duNose = (u, v) => LEAN * smooth((u - 2.15) / 0.45) * (v - 0.69) - 0.05 * smooth((-u - 2.3) / 0.3) * (v - 0.62);

// cabin (glasshouse and fastback): roof line, half width at the base
const CS = 0.12; // the glasshouse sits this far forward of its first layout
const roofK = curve([[-2.62, 0.925], [-2.42, 0.985], [-1.9, 1.1], [-1.3, 1.235], [-0.6, 1.335], [-0.25, 1.352], [0.05, 1.33],
  [0.4, 1.22], [0.7, 1.04], [0.92, 0.83]]);
const roof = u => roofK(u - CS);
const cabWK = curve([[-2.62, 0.68], [-2.37, 0.86], [-1.8, 0.93], [-0.6, 0.94], [0.3, 0.93], [0.92, 0.88]]);
const cabW = u => 0.95 * cabWK(u - CS); // glasshouse set inboard of the shoulders
const cabP = u => ({ v0: 0.70, v1: roof(u), wb: cabW(u), wt: cabW(u) * 0.7, n: 3.8 });

// side window outline: bottom (belt) and top (A-pillar, roof rail, falling rear edge)
const BELT = 0.905;
const aPillar = u => BELT + (0.72 + CS - u) * 0.47;
const winTop = u => Math.min(aPillar(u) - 0.03, roof(u) - 0.075, 0.935 + (u + 1.52 - CS) * 0.5);

function stations(a, b, step) { const n = Math.max(1, Math.round(Math.abs(b - a) / step)); return [...Array(n + 1)].map((_, k) => a + (b - a) * k / n); }
function lowerStations() {
  const s = new Set();
  const add = arr => arr.forEach(u => s.add(+u.toFixed(4)));
  add(stations(-2.6, 2.6, 0.16));
  add(stations(-2.6, -2.3, 0.05)); add(stations(2.3, 2.6, 0.05)); add([-2.585, 2.585, -2.565, 2.57]);
  for (const [c, r] of [[UF, AF], [UR, AR]]) add(stations(c - r - 0.02, c + r + 0.02, 0.066));
  return [...s].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- the car
export function build(api, F) {
  const P = 'bmwPaint';
  // ---- lower body: one loft, nose leaning forward (shark nose), tail top drawn back over the rear face (ducktail)
  const ls = lowerStations();
  loft(api, P, F, ls.map(u => ({ u, pts: section(lowerP(u), 38).map(([v, w]) => { const va = archV(u); if (v < va) v = va; return [v, w, duNose(u, v)]; }) })));

  // ---- bonnet: a long central power dome narrowing toward the roundel
  const domeP = u => { const k = smooth((u - 1.0) / 0.4) * (1 - smooth((u - 2.2) / 0.35));
    return { v0: top(u) - 0.05, v1: top(u) + 0.003 + 0.02 * k, wb: 0.4 - 0.2 * smooth((u - 1.2) / 1.3), wt: 0.3 - 0.16 * smooth((u - 1.2) / 1.3), n: 2.6 }; };
  loft(api, P, F, stations(1.0, 2.5, 0.1).map(u => ({ u, pts: section(domeP(u), 20).map(([v, w]) => [v, w, duNose(u, v)]) })));

  // ---- cabin
  const cs = stations(-2.5, 0.92 + CS, 0.105);
  loft(api, P, F, cs.map(u => ({ u, pts: section(cabP(u), 32) })));
  for (const side of [1, -1]) {
    const R = (a, b) => side > 0 ? [a, b] : [Math.PI - b, Math.PI - a];
    // side glass (frameless), its thin chrome surround, the black A-pillar
    const ws = stations(0.66 + CS, -1.52 + CS, 0.07).reverse();
    const tB = u => tAtV(cabP(u), BELT), tT = u => Math.max(tB(u) + 0.004, tAtV(cabP(u), winTop(u)));
    bodyPatch(api, 'carGlass', F, cabP, ws, u => R(tB(u), tT(u)), { steps: 4, offset: 0.006 });
    bodyPatch(api, 'chrome', F, cabP, ws, u => R(tT(u), tT(u) + 0.022), { steps: 1, offset: 0.005 });
    bodyPatch(api, 'chrome', F, cabP, ws, u => R(tB(u) - 0.02, tB(u)), { steps: 1, offset: 0.005 });
    const as = stations(-0.12 + CS, 0.74 + CS, 0.07);
    bodyPatch(api, 'gloss', F, cabP, as, u => R(tT(u) + 0.022, tAtV(cabP(u), aPillar(u) + 0.012)), { steps: 2, offset: 0.006 });
  }
  // windscreen and rear screen
  const wsS = stations(-0.12 + CS, 0.86 + CS, 0.07);
  bodyPatch(api, 'carGlass', F, cabP, wsS, u => { const t = tAtV(cabP(u), aPillar(u) + 0.012); return [t, Math.PI - t]; }, { steps: 8, offset: 0.012 });
  const rs = stations(-1.9 + CS, -0.8 + CS, 0.08);
  bodyPatch(api, 'carGlass', F, cabP, rs, u => { const t = 0.62 + 0.28 * smooth((CS - u - 1.3) / 0.6); return [t, Math.PI - t]; }, { steps: 6, offset: 0.012 });

  // ---- wheels: turbine aero wheels on low-profile tyres, liners behind
  for (const [u, r, rimR, tw, wc] of [[UF, RF, 0.279, 0.265, 0.812], [UR, RRr, 0.292, 0.305, 0.8]]) for (const side of [1, -1]) {
    let wf = api.frame(F, u, r, side * wc); if (side < 0) wf = api.turn(wf, 'V', Math.PI);
    const ar = (u > 0 ? AF : AR) + 0.01; // wheel-well liner: the upper half of a disc behind the tyre
    api.prism('underbody', wf, [...Array(13)].map((_, k) => [ar * Math.cos(k / 12 * Math.PI), ar * Math.sin(k / 12 * Math.PI)]), -tw / 2 - 0.06, -tw / 2 - 0.05);
    turbineWheel(api, wf, r, rimR, tw);
  }

  // ---- face
  const uFace = v => HL + LEAN * (v - 0.69);                 // the front plane
  const FF = (v, out = 0) => mk(api, F, [uFace(v) + out, v, 0], [0, 0, -1], [LEAN, 1, 0], [1, -LEAN, 0]);
  const G = FF(0.48); // face frame centred 0.48 up: U = viewer's right (car's left), V up the leaning face, W out
  // each kidney: wide flat top, outer edge slanting in toward the bottom, bottom dipping to the centre (as in the photo)
  const kid = rounded([[0.028, -0.245, 0.05], [0.36, -0.155, 0.075], [0.45, 0.186, 0.07], [0.028, 0.176, 0.04]], 4);
  for (const s of [1, -1]) {
    const poly = kid.map(([x, y]) => [s * x, y]); if (s < 0) poly.reverse();
    api.prism('gloss', G, poly, -0.01, 0.006);
    outline(api, 'bmwGlow', G, poly, 0.018, 0.0, 0.022);
  }
  // the light line: from each kidney's top outer corner along the top of the nose to the wing tip and round it
  const vL = 0.66; // low enough to stay on the face round the nose corner (no dip where the nose top is lowest)
  for (const s of [1, -1]) {
    const pts = [];
    const pF = (x) => { const v = vL + 0.012 * (x - 0.4); return [uFace(v) + 0.004, v, x]; };
    for (const x of [0.44, 0.5, 0.56]) pts.push(pF(x));
    for (const u of [2.6, 2.585, 2.565, 2.54, 2.5, 2.45, 2.38, 2.3]) {
      const p = lowerP(u), v = Math.min(vL + 0.003 * (2.6 - u), p.v1 - 0.02), w = wAtV(p, v) + 0.004;
      if (w > pts[pts.length - 1][2] + 0.005 || u < 2.55) pts.push([u + duNose(u, v) + 0.004, v, w]);
    }
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k], b = pts[k + 1];
      api.tube('bmwGlow', api.L(F, a[0], a[1], s * a[2]), api.L(F, b[0], b[1], s * b[2]), 0.0075, 6);
    }
  }
  // slatted outlets at the outer front corners
  for (const s of [1, -1]) {
    const x0 = 0.56, x1 = 0.72, y0 = -0.13, y1 = 0.1;
    api.prism('gloss', G, [[s * x0, y0], [s * x1, y0 + 0.02], [s * x1, y1], [s * x0, y1]], -0.01, 0.004);
    for (let k = 0; k < 5; k++) { const x = s * (x0 + 0.02 + k * 0.036); bar(api, 'rimDark', G, [x, y0 + 0.012], [x, y1 - 0.01], 0.008, 0, 0.012); }
  }
  // BMW roundel on the bonnet tip, facing forward and up
  const rb = mk(api, F, [2.565, 0.698, 0], [0, 0, -1], [-0.8, 0.6, 0], [0.6, 0.8, 0]); // lies on the sloping tip, facing forward and up
  roundel(api, api.frame(rb, 0, 0, 0.004), 0.038);
  // splitter blade and ALPINA on the lower lip
  api.box('chrome', F, uFace(0.14) - 0.06, uFace(0.14) + 0.018, 0.132, 0.14, -0.64, 0.64);
  letters(api, 'chrome', FF(0.2, 0.001), 'ALPINA', 0.028, 0.05, 0.0035, 0.004);

  // ---- sides: door shut lines, flush handle, sill blade, mirrors
  for (const side of [1, -1]) {
    const R = (a, b) => side > 0 ? [a, b] : [Math.PI - b, Math.PI - a];
    for (const u0 of [1.13, -0.52]) bodyPatch(api, 'gloss', F, lowerP, [u0, u0 + 0.008], u => R(tAtV(lowerP(u), 0.25), tAtV(lowerP(u), 0.845)), { steps: 8, offset: 0.002 });
    bodyPatch(api, 'gloss', F, lowerP, [-0.42, -0.24], u => R(tAtV(lowerP(u), 0.762), tAtV(lowerP(u), 0.774)), { steps: 1, offset: 0.002 });
    // bright sill blade rising gently toward the rear wheel, a dark recessed band below it
    const bv = u => 0.255 + 0.05 * smooth((0.9 - u) / 1.8);
    bodyPatch(api, 'chrome', F, lowerP, stations(-0.97, 1.15, 0.12), u => R(tAtV(lowerP(u), bv(u)), tAtV(lowerP(u), bv(u) + 0.016)), { steps: 1, offset: 0.004 });
    bodyPatch(api, 'blackTrim', F, lowerP, stations(-0.97, 1.15, 0.12), u => R(tAtV(lowerP(u), 0.212), tAtV(lowerP(u), bv(u))), { steps: 2, offset: 0.002 });
    mirror(api, F, side, wAtV(cabP(0.5 + CS), 0.95) - 0.012);
  }

  // ---- tail: light bar, plate, roundel, lettering, diffuser and four slim tips
  const uRear = v => -HL - 0.05 * (v - 0.62);
  const RF_ = (v, out = 0) => mk(api, F, [uRear(v) - out, v, 0], [0, 0, 1], [-0.05, 1, 0], [-1, -0.05, 0]); // U = viewer's right (car's right), V up the face, W out
  const pr = lowerP(-2.6), barW = wAtV(pr, 0.87) - 0.01;
  bar(api, 'bmwTail', RF_(0.87, 0.002), [-barW, 0], [barW, 0], 0.016, 0, 0.006);
  for (const side of [1, -1]) {
    const R = (a, b) => side > 0 ? [a, b] : [Math.PI - b, Math.PI - a];
    bodyPatch(api, 'bmwTail', F, u => ({ ...lowerP(u), du: duNose(u, 0.87) }), stations(-2.6, -2.36, 0.04), u => R(tAtV(lowerP(u), 0.862), tAtV(lowerP(u), 0.878)), { steps: 1, offset: 0.003 });
  }
  api.prism('plate', RF_(0.53, 0.004), [[-0.26, -0.06], [0.26, -0.06], [0.26, 0.06], [-0.26, 0.06]], 0, 0.006);
  api.prism('blackTrim', RF_(0.53, 0.0), [[-0.275, -0.072], [0.275, -0.072], [0.275, 0.072], [-0.275, 0.072]], 0, 0.004);
  roundel(api, RF_(0.775, 0.002), 0.034);
  letters(api, 'chrome', RF_(0.69, 0.002), 'ALPINA', 0.026, 0.048, 0.0035, 0.004);
  // diffuser
  api.prism('gloss', F, [[-2.61, 0.37], [-2.61, 0.215], [-2.35, 0.17], [-2.05, 0.18], [-2.05, 0.21]], -0.74, 0.74);
  for (const w of [-0.24, -0.08, 0.08, 0.24]) api.prism('blackTrim', F, [[-2.62, 0.36], [-2.62, 0.205], [-2.3, 0.165], [-2.3, 0.2]], w - 0.006, w + 0.006);
  for (const w of [-0.6, -0.46, 0.46, 0.6]) {
    const ef = mk(api, F, [-2.605, 0.27, w], [0, 0, 1], [0, 1, 0], [-1, 0, 0]);
    ellipseRing(api, 'chrome', ef, 0.05, 0.02, 0.008, -0.01, 0.018, 14);
    api.prism('gloss', ef, [...Array(16)].map((_, k) => [0.046 * Math.cos(k / 16 * Math.PI * 2), 0.016 * Math.sin(k / 16 * Math.PI * 2)]), -0.01, 0.006);
  }
  // underbody floor
  api.box('underbody', F, -2.25, 2.3, 0.16, 0.2, -0.78, 0.78);
}

function mirror(api, F, side, w0) {
  // a slim head on a thin stalk rooted on the door top at w0; frame M: U outward, V up, W forward
  const M = mk(api, F, [0.5 + CS, 0.95, side * w0], [0, 0, side], [0, 1, 0], [1, 0, 0]);
  const R = 0.07; // the stalk's extra reach, so the head clears the shoulder
  const secs = [[0.06, 0.028, 0.05], [0.1, 0.034, 0.07], [0.17, 0.036, 0.075], [0.23, 0.03, 0.065], [0.255, 0.018, 0.04]];
  loft(api, 'bmwPaint', M, secs.map(([u, hv, hw]) => ({ u: u + R, pts: section({ v0: 0.02 - hv, v1: 0.02 + hv, wb: hw, wt: hw * 0.9, n: 3, w0: -0.01 }, 16) })));
  api.box('gloss', M, 0.085 + R, 0.225 + R, -0.003, 0.043, -0.083, -0.07); // the mirror glass, set into the back of the head
  api.box('blackTrim', M, -0.02, 0.07 + R, -0.012, 0.008, -0.03, 0.015); // stalk
}

function turbineWheel(api, wf, r, rimR, tw) {
  // tyre (the kit's profile: rounded shoulders, sidewalls bulging slightly), rim lip, closed dish, turbine fins, hub
  const h = tw / 2, sw = Math.min(0.035, (r - rimR) * 0.35), seg = 32;
  lathe(api, 'tyre', wf, [
    [rimR - 0.006, -h + 0.012], [rimR + 0.012, -h - 0.002], [rimR + (r - rimR) * 0.55, -h - 0.004], [r - sw, -h + 0.006],
    [r - 0.006, -h + sw * 0.55], [r, -h + sw], [r, h - sw], [r - 0.006, h - sw * 0.55], [r - sw, h - 0.006],
    [rimR + (r - rimR) * 0.55, h + 0.004], [rimR + 0.012, h + 0.002], [rimR - 0.006, h - 0.012],
  ], { seg, closed: true });
  const wFace = h - 0.022, N = 26, r0 = rimR * 0.26, r1 = rimR - 0.012;
  lathe(api, 'bmwWheel', wf, [[rimR - 0.004, wFace - 0.004], [rimR + 0.006, wFace + 0.008], [rimR - 0.018, wFace + 0.006]], { seg });
  api.disc('bmwDish', wf, rimR - 0.006, wFace - 0.05, wFace - 0.04, seg);                // the closed dish behind the fins
  for (let k = 0; k < N; k++) {
    const a = k / N * Math.PI * 2;
    // a fin from hub to lip, pitched so its broad side catches the light (turbine look)
    const bf = api.turn(api.turn(api.frame(wf, 0, 0, wFace - 0.022), 'W', a), 'U', 0.85), n = [0, 1, 0.25];
    api.mesh('bmwWheel', bf, [[r0, 0, -0.012], [r1, 0, -0.022], [r1, 0, 0.022], [r0, 0, 0.012]], [n, n, n, n], [0, 1, 2, 0, 2, 3]);
  }
  // polished outer ring over the fin tips (front face and inner wall), as on the photo's wheels
  const ri = rimR - 0.028, ro = rimR + 0.002, wr = wFace + 0.012, V = [], Nn = [], I = [];
  for (let k = 0; k <= seg; k++) {
    const a = k / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    V.push([ro * c, ro * s, wr], [ri * c, ri * s, wr], [ri * c, ri * s, wr], [ri * c, ri * s, wFace - 0.03]);
    Nn.push([0, 0, 1], [0, 0, 1], [-c, -s, 0], [-c, -s, 0]);
    if (k < seg) { const A = k * 4, B = A + 4; I.push(A, B, B + 1, A, B + 1, A + 1, A + 2, B + 2, B + 3, A + 2, B + 3, A + 3); }
  }
  api.mesh('bmwWheel', wf, V, Nn, I);
  api.disc('bmwWheel', wf, r0 + 0.008, wFace - 0.035, wFace + 0.002, 16);
  api.disc('gloss', wf, rimR * 0.13, wFace + 0.002, wFace + 0.008, 16);   // dark centre cap with a blue dot
  api.disc('bmwBlue', wf, rimR * 0.06, wFace + 0.008, wFace + 0.01, 10);
}
