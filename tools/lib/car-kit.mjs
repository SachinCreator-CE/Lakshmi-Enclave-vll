// Shared parts for the parked cars (lib/car-*.mjs): smooth lofted body shells, surface patches for glass and trim,
// lathed shapes and complete wheels. Everything draws through api.mesh / api.box / api.prism / api.disc in a frame
// F = { o, U, V, W } (metres): for a car, U points forward, V up and W to the car's right; the frame origin is on the
// ground under the middle of the car.
//
// Body sections use a "superellipse" ring: at angle t, v = vc + hv * sgn(sin t) * |sin t|^(2/n),
// w = hw(v) * sgn(cos t) * |cos t|^(2/n). t = 0 is the right side at mid height, t = pi/2 the top centre,
// t = pi the left side, t = 3pi/2 the bottom. n = 2 is an ellipse, larger n squarer (4 to 6 suits car bodies).
// hw runs from wb at the bottom (v0) to wt at the top (v1), which gives the tumblehome of a cabin.

export const MATS = { // [name, sRGB colour, roughness, metalness, alpha, emissive colour]
  tyre: ['Tyre', '#1B1B1C', 0.88, 0],
  tread: ['Tyre tread', '#141415', 0.95, 0],
  rim: ['Alloy wheel', '#C4C7CB', 0.28, 0.9],
  rimDark: ['Dark alloy wheel', '#3A3D42', 0.35, 0.8],
  brakeDisc: ['Brake disc', '#7D7F82', 0.45, 0.85],
  carGlass: ['Car glass', '#202A31', 0.04, 0, 0.82],
  chrome: ['Car chrome', '#E3E5E8', 0.12, 1],
  blackTrim: ['Black trim', '#141516', 0.55, 0],
  gloss: ['Gloss black', '#0B0C0D', 0.12, 0.2],
  headlamp: ['Headlamp', '#E9EEF2', 0.06, 0.3],
  drl: ['Running light', '#F4F8FF', 0.2, 0, 1, '#6C7480'],
  taillamp: ['Tail lamp', '#8E0F14', 0.15, 0, 1, '#2A0204'],
  amber: ['Indicator', '#D9831E', 0.2, 0],
  plate: ['Number plate', '#F3F3EF', 0.5, 0],
  underbody: ['Underbody', '#1E1F21', 0.9, 0],
  interior: ['Car interior', '#2A2826', 0.8, 0],
};

const sgnpow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0]; };

// One point of a superellipse section (see the top of the file). p = { v0, v1, wb, wt = wb, n = 4, w0 = 0 }.
export function sectionPoint(p, t) {
  const n = p.n ?? 4, e = 2 / n, vc = (p.v0 + p.v1) / 2, hv = (p.v1 - p.v0) / 2;
  const v = vc + hv * sgnpow(Math.sin(t), e);
  const k = hv > 0 ? (v - p.v0) / (p.v1 - p.v0) : 0.5, hw = p.wb + ((p.wt ?? p.wb) - p.wb) * k;
  return [v, (p.w0 ?? 0) + hw * sgnpow(Math.cos(t), e)];
}
// A closed ring of `count` points, starting at t = 0 and going over the top.
export function section(p, count = 32) {
  return [...Array(count)].map((_, k) => sectionPoint(p, k / count * Math.PI * 2));
}

// Smooth normals of a grid of points P[s][k] (rows s, columns k). Each normal is turned to point away from `inside(s, k)`.
function gridNormals(P, closedK, inside) {
  const S = P.length, K = P[0].length;
  return P.map((row, s) => row.map((p, k) => {
    const kp = closedK ? (k + 1) % K : Math.min(K - 1, k + 1), km = closedK ? (k - 1 + K) % K : Math.max(0, k - 1);
    const sp = Math.min(S - 1, s + 1), sm = Math.max(0, s - 1);
    let n = unit(cross(sub(P[sp][k], P[sm][k]), sub(row[kp], row[km])));
    const away = sub(p, inside(s, k));
    if (n[0] === 0 && n[1] === 0 && n[2] === 0) n = unit(away);
    if (dot(n, away) < 0) n = n.map(x => -x);
    return n;
  }));
}
function gridMesh(api, mat, F, P, N, closedK) {
  const S = P.length, K = P[0].length, verts = P.flat(), normals = N.flat(), idx = [];
  for (let s = 0; s < S - 1; s++) for (let k = 0; k < (closedK ? K : K - 1); k++) {
    const a = s * K + k, b = s * K + (k + 1) % K, c = (s + 1) * K + (k + 1) % K, d = (s + 1) * K + k;
    idx.push(a, b, c, a, c, d);
  }
  api.mesh(mat, F, verts, normals, idx);
}

// Loft: closed rings along U. sections = [{ u, pts: [[v, w] or [v, w, du], ...] }], the same number of points in each,
// in the same order (section() gives that). du shifts one point along U (for raked noses and tails).
// Normals are smooth and point away from each ring's centre. Ends are capped flat unless capStart / capEnd is false.
export function loft(api, mat, F, sections, { capStart = true, capEnd = true } = {}) {
  const P = sections.map(s => s.pts.map(([v, w, du = 0]) => [s.u + du, v, w]));
  const C = P.map(row => row.reduce((c, p) => [c[0] + p[0] / row.length, c[1] + p[1] / row.length, c[2] + p[2] / row.length], [0, 0, 0]));
  gridMesh(api, mat, F, P, gridNormals(P, true, s => C[s]), true);
  const dir = Math.sign(sections[sections.length - 1].u - sections[0].u) || 1;
  const cap = (row, c, sign) => {
    const n = [sign, 0, 0], verts = [c, ...row], idx = [];
    for (let k = 0; k < row.length; k++) idx.push(0, 1 + k, 1 + (k + 1) % row.length);
    api.mesh(mat, F, verts, verts.map(() => n), idx);
  };
  if (capStart) cap(P[0], C[0], -dir);
  if (capEnd) cap(P[P.length - 1], C[C.length - 1], dir);
}

// A body shell from a function of u: params(u) gives the section { v0, v1, wb, wt, n, w0 } at that station,
// optionally with nose(u) / tail rake through params(u).du (a single U shift for the whole ring).
export function bodyLoft(api, mat, F, params, stations, count = 32, caps) {
  loft(api, mat, F, stations.map(u => { const p = params(u); return { u: u + (p.du || 0), pts: section(p, count) }; }), caps);
}

// A patch lying on (or just off) a body made with bodyLoft: for each station u, the strip between angles
// range(u) = [t0, t1] (t0 < t1), pushed `offset` metres outward. Use it for windows, light lenses, door seams,
// grilles and stripes. Returns nothing; draws mat.
export function bodyPatch(api, mat, F, params, stations, range, { steps = 6, offset = 0.004 } = {}) {
  const P = stations.map(u => {
    const p = params(u), [t0, t1] = range(u), vc = (p.v0 + p.v1) / 2, cw = p.w0 ?? 0;
    return [...Array(steps + 1)].map((_, j) => {
      const t = t0 + (t1 - t0) * j / steps, [v, w] = sectionPoint(p, t);
      const [v2, w2] = sectionPoint(p, t + 1e-3), tv = v2 - v, tw = w2 - w, l = Math.hypot(tv, tw) || 1;
      let nv = tw / l, nw = -tv / l; if (nv * (v - vc) + nw * (w - cw) < 0) { nv = -nv; nw = -nw; }
      return [u + (p.du || 0), v + nv * offset, w + nw * offset];
    });
  });
  const ctr = stations.map(u => { const p = params(u); return [u + (p.du || 0), (p.v0 + p.v1) / 2, p.w0 ?? 0]; });
  gridMesh(api, mat, F, P, gridNormals(P, false, s => ctr[s]), false);
}

// A free surface from rows of points [[u, v, w], ...] (all rows the same length), normals turned away from `inside`
// ([u, v, w], a point behind the surface).
export function surface(api, mat, F, rows, inside) {
  gridMesh(api, mat, F, rows, gridNormals(rows, false, () => inside), false);
}

// Surface of revolution about the frame's W axis: profile [[r, w], ...]. closed: the profile is a loop (a tyre's
// cross-section); otherwise normals point away from the axis, or towards it with inward: true.
export function lathe(api, mat, F, profile, { seg = 32, closed = false, inward = false } = {}) {
  const ring = a => profile.map(([r, w]) => [r * Math.cos(a), r * Math.sin(a), w]);
  const rows = [...Array(seg + 1)].map((_, j) => ring(j / seg * Math.PI * 2));
  const m = profile.length, cr = profile.reduce((s, p) => s + p[0] / m, 0), cw = profile.reduce((s, p) => s + p[1] / m, 0);
  const N = rows.map((row, j) => {
    const a = j / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    return profile.map(([r, w], k) => {
      const kp = closed ? (k + 1) % m : Math.min(m - 1, k + 1), km = closed ? (k - 1 + m) % m : Math.max(0, k - 1);
      const dr = profile[kp][0] - profile[km][0], dw = profile[kp][1] - profile[km][1];
      let nr = dw, nw = -dr;
      const want = closed ? [r - cr, w - cw] : [inward ? -1 : 1, 0];
      if (nr * want[0] + nw * want[1] < 0) { nr = -nr; nw = -nw; }
      const l = Math.hypot(nr, nw) || 1; nr /= l; nw /= l;
      return [nr * ca, nr * sa, nw];
    });
  });
  const verts = [], normals = [], idx = [], K = m;
  rows.forEach((row, j) => row.forEach((p, k) => { verts.push(p); normals.push(N[j][k]); }));
  for (let j = 0; j < seg; j++) for (let k = 0; k < (closed ? K : K - 1); k++) {
    const a = j * K + k, b = j * K + (k + 1) % K, c = (j + 1) * K + (k + 1) % K, d = (j + 1) * K + k;
    idx.push(a, b, c, a, c, d);
  }
  api.mesh(mat, F, verts, normals, idx);
}

// A flat ring (outline of an ellipse) in the frame's U-V plane, from w0 to w1: badges such as the Toyota ovals.
export function ellipseRing(api, mat, F, a, b, thick, w0, w1, seg = 40) {
  const pts = (k, s) => { const t = k / seg * Math.PI * 2; return [(a + s) * Math.cos(t), (b + s) * Math.sin(t)]; };
  const verts = [], normals = [], idx = [];
  for (let k = 0; k <= seg; k++) {
    const [ou, ov] = pts(k, thick / 2), [iu, iv] = pts(k, -thick / 2), t = k / seg * Math.PI * 2, rn = unit([Math.cos(t) / a, Math.sin(t) / b, 0]);
    verts.push([ou, ov, w1], [iu, iv, w1], [ou, ov, w0], [iu, iv, w0], [ou, ov, w1], [ou, ov, w0], [iu, iv, w1], [iu, iv, w0]);
    normals.push([0, 0, 1], [0, 0, 1], [0, 0, -1], [0, 0, -1], rn, rn, rn.map(x => -x), rn.map(x => -x));
  }
  for (let k = 0; k < seg; k++) {
    const A = k * 8, B = (k + 1) * 8;
    idx.push(A, A + 1, B + 1, A, B + 1, B);             // front
    idx.push(A + 2, B + 3, A + 3, A + 2, B + 2, B + 3); // back
    idx.push(A + 4, A + 5, B + 5, A + 4, B + 5, B + 4); // outer edge
    idx.push(A + 6, B + 7, A + 7, A + 6, B + 6, B + 7); // inner edge
  }
  api.mesh(mat, F, verts, normals, idx);
}

// A whole wheel. F: origin at the wheel centre, U forward, V up, W along the axle pointing OUT of the car
// (for wheels on the car's left, turn the car frame so W points left: api.turn(F, 'V', Math.PI)).
// o = { r: tyre radius, width, rimR (rim lip radius), spokes = 5, style: 'single' | 'twin' | 'split' | 'mesh',
//       rim: 'rim', tyre: 'tyre', caliper: null or a material, seg = 36 }
// Returns the frame of the centre cap's face, for a badge.
export function wheel(api, F, o) {
  const { r, width: tw, rimR, spokes = 5, style = 'twin', seg = 36 } = o, rim = o.rim || 'rim', tyre = o.tyre || 'tyre';
  const h = tw / 2, sw = Math.min(0.035, (r - rimR) * 0.35);
  // tyre: rounded shoulders, sidewalls bulging slightly
  lathe(api, tyre, F, [
    [rimR - 0.006, -h + 0.012], [rimR + 0.012, -h - 0.002], [rimR + (r - rimR) * 0.55, -h - 0.004], [r - sw, -h + 0.006],
    [r - 0.006, -h + sw * 0.55], [r, -h + sw], [r, h - sw], [r - 0.006, h - sw * 0.55], [r - sw, h - 0.006],
    [rimR + (r - rimR) * 0.55, h + 0.004], [rimR + 0.012, h + 0.002], [rimR - 0.006, h - 0.012],
  ], { seg, closed: true });
  // rim lip and barrel, the face set back from the tyre's outer wall
  const wf = h - 0.022;
  lathe(api, rim, F, [[rimR - 0.004, wf - 0.004], [rimR + 0.006, wf + 0.008], [rimR - 0.018, wf + 0.006]], { seg });
  lathe(api, 'rimDark', F, [[rimR - 0.02, wf - 0.012], [rimR - 0.02, -h + 0.03]], { seg, inward: true });
  api.disc('rimDark', F, rimR - 0.02, -h + 0.03, -h + 0.04, seg);           // the barrel's back, seen between the spokes
  // brake disc and caliper behind the spokes
  const wd = wf - 0.07;
  api.disc('brakeDisc', F, rimR * 0.78, wd - 0.012, wd, 28);
  api.disc('rimDark', F, rimR * 0.3, wd, wd + 0.004, 16);
  if (o.caliper) {
    const ca = Math.PI * 0.18, cf = api.turn(F, 'W', ca);
    api.box(o.caliper, cf, rimR * 0.52, rimR * 0.86, -0.06, 0.06, wd - 0.02, wd + 0.018);
  }
  // hub and spokes
  const hubR = rimR * 0.22, wHub = wf + 0.004;
  api.disc(rim, F, hubR, wf - 0.03, wHub, 20);
  const spoke = (a, w, depth = 0.014) => {
    const sf = api.turn(F, 'W', a);
    api.prism(rim, sf, [[hubR * 0.8, -w * 0.62], [rimR - 0.012, -w * 0.42], [rimR - 0.012, w * 0.42], [hubR * 0.8, w * 0.62]], wf - depth - 0.03, wf - 0.002);
  };
  for (let k = 0; k < spokes; k++) {
    const a = Math.PI / 2 + k / spokes * Math.PI * 2;
    if (style === 'single') spoke(a, 0.05);
    else if (style === 'twin') { spoke(a - 0.13, 0.028); spoke(a + 0.13, 0.028); }
    else if (style === 'split') { spoke(a, 0.042); spoke(a + Math.PI / spokes, 0.022); }
    else { spoke(a, 0.03); spoke(a + Math.PI / spokes, 0.03); spoke(a + 0.5 * Math.PI / spokes, 0.014, 0.01); spoke(a + 1.5 * Math.PI / spokes, 0.014, 0.01); }
  }
  // centre cap
  api.disc(rim, F, hubR * 0.62, wHub, wHub + 0.006, 20);
  return api.frame(F, 0, 0, wHub + 0.006);
}

// Bottom of the body at station u, lifted into a round wheel arch over each wheel:
// arches = [{ u, r }] (arch centre along U at axle height `axleV`), sill = body bottom elsewhere.
export function archBottom(u, arches, sill, axleV) {
  let v = sill;
  for (const a of arches) { const d = u - a.u; if (Math.abs(d) < a.r) v = Math.max(v, axleV + Math.sqrt(a.r * a.r - d * d)); }
  return v;
}
