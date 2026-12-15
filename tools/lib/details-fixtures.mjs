// details-fixtures.mjs - sanitary fittings, kitchen counter/sink, lights and
// switch plates for the flat interiors, modelled on VLL's walk-through video
// (teal and blue bathrooms 156-212 s, kitchen 68-92 s, utility 102-106 s,
// tube lights 44-52 s, switch plates 56-68 s).
//
// Every builder takes (api, F, ...) where F = { o, U, V, W } is an orthonormal
// frame. Wall items: origin on the wall surface at floor level under the item's
// centre line, U along the wall, V up, W out of the wall. Floor items: origin
// on the floor, V up. All geometry goes through the api (see build-model.mjs).
// Deterministic: no randomness, no clock.

export const MATS = {
  chrome: ['Chrome', '#d9dee3', 0.22, 0.85],
  blacksink: ['Black quartz sink', '#1d1d20', 0.45, 0.0],
  yellowhandle: ['Yellow tap handle', '#f0b20a', 0.5, 0.0],
  ledwhite: ['LED white', '#ffffff', 0.4, 0.0, 1, '#fff8ec'],
  pvc: ['PVC pipe', '#f3f3f0', 0.5, 0.0],
};

// Wall tiles stand this far proud of the wall face that F sits on (the model's
// 8 mm tile bands in the toilets, kitchen and utility), so wall plates and
// flanges reach from the wall face through the tile and stand out of it, and
// fittings mounted on them start at the tile face. On a plain painted wall the
// plates are just a little thicker.
const TILE = 0.008;

// ---------------------------------------------------------------- helpers
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const neg = (a) => [-a[0], -a[1], -a[2]];

// Frame moved by (du, dv, dw) in its own axes (built here so frames are plain
// data and never depend on api sign conventions).
function at(F, du, dv, dw) {
  return { o: add(F.o, add(mul(F.U, du), add(mul(F.V, dv), mul(F.W, dw)))), U: F.U, V: F.V, W: F.W };
}
// Right-handed frame whose W is F.V (for plan shapes extruded upwards):
// local (a, b, c) = a*U - b*W + c*V, so a plan point (u, w) is (u, -w).
const upFrame = (F) => ({ o: F.o, U: F.U, V: neg(F.W), W: F.V });
// Right-handed frame whose W is F.U (for side profiles extruded along U):
// local (a, b, c) = -a*W + b*V + c*U, so a profile point (w, v) is (-w, v).
const sideFrame = (F) => ({ o: F.o, U: neg(F.W), V: F.V, W: F.U });
// Frame tilted about its U axis by angle t (V rotates towards W).
function tilt(F, t) {
  const c = Math.cos(t), s = Math.sin(t);
  return { o: F.o, U: F.U, V: add(mul(F.V, c), mul(F.W, s)), W: add(mul(F.V, -s), mul(F.W, c)) };
}

function ccw(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a < 0 ? poly.slice().reverse() : poly;
}
// Convex plan polygon [[u, w], ...] extruded from height v0 to v1.
function planPrism(api, mat, F, poly, v0, v1) {
  api.prism(mat, upFrame(F), ccw(poly.map(([u, w]) => [u, -w])), v0, v1);
}
// Convex side profile [[w, v], ...] extruded along U from u0 to u1.
function sidePrism(api, mat, F, poly, u0, u1) {
  api.prism(mat, sideFrame(F), ccw(poly.map(([w, v]) => [-w, v])), u0, u1);
}
// Disc whose axis is F.V (horizontal disc) centred at (u, w), from v0 to v1.
function hdisc(api, mat, F, u, w, r, v0, v1, seg) {
  api.disc(mat, upFrame(at(F, u, 0, w)), r, v0, v1, seg);
}
// Disc on the wall (axis F.W) centred at (u, v), from w0 to w1.
function wdisc(api, mat, F, u, v, r, w0, w1, seg) {
  api.disc(mat, at(F, u, v, 0), r, w0, w1, seg);
}
// Round bar between two local points.
function bar(api, mat, F, a, b, r, seg) {
  api.tube(mat, api.L(F, a[0], a[1], a[2]), api.L(F, b[0], b[1], b[2]), r, seg);
}
function pipe(api, mat, F, pts, r, seg) {
  for (let i = 0; i + 1 < pts.length; i++) bar(api, mat, F, pts[i], pts[i + 1], r, seg);
}
// Plan rectangle with chamfered corners (octagon), centred on u = 0.
function chamferRect(u0, u1, w0, w1, c) {
  return [[u0 + c, w0], [u1 - c, w0], [u1, w0 + c], [u1, w1 - c], [u1 - c, w1], [u0 + c, w1], [u0, w1 - c], [u0, w0 + c]];
}

// ---------------------------------------------------------------- bathroom
// Wall-hung white wash basin, rim at 0.84 m, 0.50 x 0.38, pillar tap on the
// back deck, white bottle trap into the wall and a chrome angle valve.
export function basin(api, F) {
  const P = 'porcelain', top = 0.84;
  // back deck carrying the tap, filled down to the bowl bottom
  api.box(P, F, -0.25, 0.25, top - 0.05, top, 0, 0.11);
  api.box(P, F, -0.2, 0.2, 0.7, top - 0.05, 0, 0.11);
  // side and front walls of the bowl, chamfered front corners
  api.box(P, F, -0.25, -0.225, 0.7, top, 0.11, 0.33);
  api.box(P, F, 0.225, 0.25, 0.7, top, 0.11, 0.33);
  api.box(P, F, -0.2, 0.2, 0.7, top, 0.355, 0.38);
  planPrism(api, P, F, [[-0.25, 0.33], [-0.225, 0.33], [-0.2, 0.355], [-0.2, 0.38], [-0.215, 0.38], [-0.25, 0.345]], 0.7, top);
  planPrism(api, P, F, [[0.25, 0.33], [0.225, 0.33], [0.2, 0.355], [0.2, 0.38], [0.215, 0.38], [0.25, 0.345]], 0.7, top);
  // bowl floor and the tapered underbody
  planPrism(api, P, F, chamferRect(-0.226, 0.226, 0.1, 0.356, 0.03), 0.7, 0.725);
  planPrism(api, P, F, chamferRect(-0.19, 0.19, 0.03, 0.33, 0.04), 0.655, 0.7);
  // waste grate
  hdisc(api, 'chrome', F, 0, 0.24, 0.022, 0.725, 0.73, 8);
  // pillar tap
  hdisc(api, 'chrome', F, 0, 0.055, 0.022, top, top + 0.01, 10);
  bar(api, 'chrome', F, [0, top, 0.055], [0, top + 0.09, 0.055], 0.013, 8);
  bar(api, 'chrome', F, [0, top + 0.075, 0.055], [0, top + 0.065, 0.14], 0.008, 6);
  bar(api, 'chrome', F, [0, top + 0.068, 0.138], [0, top + 0.05, 0.143], 0.008, 6);
  api.box('chrome', F, -0.006, 0.006, top + 0.088, top + 0.1, 0.015, 0.075);
  // bottle trap and waste back into the wall
  bar(api, 'pvc', F, [0, 0.66, 0.24], [0, 0.5, 0.24], 0.016, 8);
  bar(api, 'pvc', F, [0, 0.52, 0.24], [0, 0.37, 0.24], 0.03, 10);
  bar(api, 'pvc', F, [0, 0.48, 0.24], [0, 0.48, 0.01], 0.016, 8);
  wdisc(api, 'pvc', F, 0, 0.48, 0.03, 0, TILE + 0.008, 10);
  // angle valve and supply connector up to the tap
  wdisc(api, 'chrome', F, 0.13, 0.6, 0.022, 0, TILE + 0.008, 8);
  bar(api, 'chrome', F, [0.13, 0.6, 0], [0.13, 0.6, 0.05], 0.011, 6);
  bar(api, 'chrome', F, [0.13, 0.6, 0.05], [0.03, 0.71, 0.06], 0.005, 5);
}

// Wall-hung square WC with seat and lid, square chrome flush plate with a
// round push button above it on the wall.
export function wc(api, F) {
  const P = 'porcelain';
  api.box(P, F, -0.18, 0.18, 0.27, 0.4, 0, 0.53);
  sidePrism(api, P, F, [[0, 0.16], [0.3, 0.2], [0.46, 0.27], [0, 0.27]], -0.165, 0.165);
  // seat ring and lid in white plastic, hinge block at the back
  api.box('upvc', F, -0.178, 0.178, 0.4, 0.42, 0.07, 0.535);
  api.box('upvc', F, -0.176, 0.176, 0.42, 0.44, 0.075, 0.53);
  api.box(P, F, -0.16, 0.16, 0.4, 0.445, 0, 0.07);
  api.box('chrome', F, -0.12, -0.09, 0.425, 0.45, 0.055, 0.09);
  api.box('chrome', F, 0.09, 0.12, 0.425, 0.45, 0.055, 0.09);
  // concealed-cistern flush plate
  api.box('chrome', F, -0.05, 0.05, 0.95, 1.05, 0, TILE + 0.01);
  wdisc(api, 'chrome', F, 0, 1.0, 0.03, TILE + 0.01, TILE + 0.018, 12);
  wdisc(api, 'steel', F, 0, 1.0, 0.018, TILE + 0.018, TILE + 0.022, 10);
}

// Concealed wall mixer (tall chrome plate with a round body and lever) at
// 1.0 m, round diverter plate 0.25 m to the side, and a curved shower arm
// from 2.05 m with a tilted 0.2 m square head (dark nozzle face).
export function showerSet(api, F0) {
  const C = 'chrome', F = at(F0, 0, 0, TILE);
  // mixer
  api.box(C, F, -0.045, 0.045, 0.93, 1.07, -TILE, 0.008);
  wdisc(api, C, F, 0, 0.985, 0.026, 0.008, 0.05, 10);
  api.box(C, F, -0.007, 0.007, 0.975, 1.07, 0.04, 0.055);
  wdisc(api, C, F, 0, 1.035, 0.012, 0.008, 0.02, 8);
  // diverter
  wdisc(api, C, F, 0.25, 1.0, 0.035, -TILE, 0.008, 12);
  wdisc(api, C, F, 0.25, 1.0, 0.012, 0.008, 0.04, 8);
  api.box(C, F, 0.243, 0.257, 0.985, 1.015, 0.035, 0.045);
  // arm
  wdisc(api, C, F, 0, 2.05, 0.028, -TILE, 0.012, 10);
  pipe(api, C, F, [[0, 2.05, 0], [0, 2.06, 0.1], [0, 2.13, 0.22], [0, 2.14, 0.3]], 0.01, 8);
  // square head, tilted so the face looks down and slightly into the room
  const H = tilt(at(F, 0, 2.12, 0.35), -0.35);
  api.box(C, H, -0.1, 0.1, 0.0, 0.016, -0.1, 0.1);
  api.box('frame', H, -0.088, 0.088, -0.003, 0.0, -0.088, 0.088);
  api.box(C, H, -0.015, 0.015, 0.016, 0.03, -0.065, -0.035);
}

// Health faucet: angle valve on the wall, hose looping down, hand spray in a
// wall holder at about 0.78 m (video).
export function healthFaucet(api, F0) {
  const C = 'chrome', F = at(F0, 0, 0, TILE);
  wdisc(api, C, F, -0.06, 0.62, 0.024, -TILE, 0.008, 10);
  bar(api, C, F, [-0.06, 0.62, 0], [-0.06, 0.62, 0.05], 0.011, 6);
  api.box(C, F, -0.066, -0.054, 0.632, 0.67, 0.035, 0.048);
  pipe(api, C, F, [[-0.06, 0.61, 0.05], [-0.075, 0.42, 0.06], [-0.04, 0.3, 0.065], [0.02, 0.3, 0.065], [0.055, 0.5, 0.055], [0.06, 0.73, 0.045]], 0.006, 5);
  // holder and hand spray
  api.box(C, F, 0.04, 0.08, 0.78, 0.82, -TILE, 0.03);
  bar(api, C, F, [0.06, 0.73, 0.045], [0.06, 0.92, 0.048], 0.014, 8);
  api.box(C, F, 0.045, 0.075, 0.9, 0.955, 0.03, 0.07);
}

// Wall bib-cock: round wall flange, short body, spout turning down, cross
// head or yellow butterfly handle on top.
export function bibTap(api, F0, height, handle = 'chrome') {
  const h = height, C = 'chrome', F = at(F0, 0, 0, TILE);
  const hm = handle === 'yellow' || handle === 'yellowhandle' ? 'yellowhandle' : 'chrome';
  wdisc(api, C, F, 0, h, 0.028, -TILE, 0.008, 10);
  bar(api, C, F, [0, h, 0.005], [0, h, 0.09], 0.012, 8);
  bar(api, C, F, [0, h - 0.002, 0.085], [0, h - 0.05, 0.095], 0.008, 6);
  api.box(C, F, -0.005, 0.005, h + 0.008, h + 0.025, 0.035, 0.045);
  if (hm === 'yellowhandle') api.box(hm, F, -0.03, 0.03, h + 0.022, h + 0.034, 0.03, 0.05);
  else api.box(hm, F, -0.02, 0.02, h + 0.022, h + 0.03, 0.032, 0.048);
}

// Two chrome swan-neck wall taps over a kitchen sink, 0.25 m apart.
// The video's taps stay below the window sill (the model's kitchen window
// over the sink has its sill at 1.15 m), so the neck tops out at 1.13 m.
export function sinkTaps(api, F0) {
  const C = 'chrome', F = at(F0, 0, 0, TILE);
  for (const u of [-0.125, 0.125]) {
    wdisc(api, C, F, u, 1.022, 0.026, -TILE, 0.008, 8); // round wall flange, as in the video
    bar(api, C, F, [u, 1.022, 0], [u, 1.022, 0.06], 0.011, 6);
    api.box(C, F, u - 0.02, u + 0.02, 1.032, 1.042, 0.04, 0.05);
    pipe(api, C, F, [[u, 1.022, 0.06], [u, 1.11, 0.068], [u, 1.13, 0.125], [u, 1.09, 0.19]], 0.008, 6);
  }
}

// ---------------------------------------------------------------- kitchen
// Black quartz single-bowl sink, 0.75 x 0.45, rim on the counter top at
// `top`, bowl 0.2 deep hanging below, black corrugated waste hose. F origin
// at floor level on the wall under the sink centre. If the counter top was
// drawn without a cut-out (default), a black inset is drawn on the top so the
// bowl still reads from above; pass { cutout: true } when the top has a hole.
export function kitchenSink(api, F, opts = {}) {
  const S = 'blacksink', top = opts.top ?? 0.85, cut = !!opts.cutout;
  const u0 = -0.375, u1 = 0.375, w0 = 0.07, w1 = 0.52, rim = 0.035, d = 0.2;
  api.box(S, F, u0, u1, top, top + 0.01, w0, w0 + rim);
  api.box(S, F, u0, u1, top, top + 0.01, w1 - rim, w1);
  api.box(S, F, u0, u0 + rim, top, top + 0.01, w0 + rim, w1 - rim);
  api.box(S, F, u1 - rim, u1, top, top + 0.01, w0 + rim, w1 - rim);
  const b0 = u0 + rim - 0.012, b1 = u1 - rim + 0.012, c0 = w0 + rim - 0.012, c1 = w1 - rim + 0.012;
  api.box(S, F, b0, b1, top - d, top, c0, c0 + 0.012);
  api.box(S, F, b0, b1, top - d, top, c1 - 0.012, c1);
  api.box(S, F, b0, b0 + 0.012, top - d, top, c0, c1);
  api.box(S, F, b1 - 0.012, b1, top - d, top, c0, c1);
  api.box(S, F, b0, b1, top - d - 0.012, top - d, c0, c1);
  const fl = cut ? top - d : top + 0.004;
  if (!cut) api.box(S, F, u0 + rim, u1 - rim, top, fl, w0 + rim, w1 - rim);
  hdisc(api, 'steel', F, 0.18, (w0 + w1) / 2, 0.04, fl, fl + 0.003, 6);
  pipe(api, S, F, [[0.18, top - d - 0.01, 0.3], [0.2, top - 0.42, 0.33], [0.06, top - 0.55, 0.2], [0.12, 0.025, 0.08]], 0.02, 5);
}

// Kitchen counter run: black granite top 0.02 thick with a front lip, black
// granite back-splash strip, dark granite plinth, light grey board bottom
// shelf at 0.1 m and partitions about every 0.6 m and at both ends, open
// front with wood edge banding (as at 86.5 s: no mid shelf in the video;
// pass { midShelf: true } to add one). Optional opts.gaps = [{u0,u1,w0,w1}]
// leaves holes in the top (e.g. for a sink drawn with { cutout: true }).
export function counterRun(api, F, len, depth = 0.6, height = 0.85, opts = {}) {
  const G = 'lobbytile', B = 'shelf', h = height, t = 0.02;
  const gaps = (opts.gaps || []).slice().sort((a, b) => a.u0 - b.u0);
  // top, in pieces around any gaps
  let u = 0;
  for (const g of gaps) {
    if (g.u0 > u) api.box(G, F, u, g.u0, h - t, h, 0, depth);
    api.box(G, F, g.u0, g.u1, h - t, h, 0, g.w0);
    api.box(G, F, g.u0, g.u1, h - t, h, g.w1, depth);
    u = g.u1;
  }
  if (u < len) api.box(G, F, u, len, h - t, h, 0, depth);
  api.box(G, F, 0, len, h - 0.05, h - t, depth - 0.025, depth); // front lip
  api.box(G, F, 0, len, h, h + 0.05, 0, TILE + 0.012); // back-splash strip, standing out of the wall tiles
  api.box(G, F, 0, len, 0, 0.1, depth - 0.06, depth - 0.045); // plinth
  api.box(B, F, 0, len, 0.1, 0.12, 0, depth - 0.03); // bottom shelf
  const bays = Math.max(1, Math.round(len / 0.6));
  for (let i = 0; i <= bays; i++) {
    const c = Math.min(Math.max(i * len / bays, 0.009), len - 0.009);
    api.box(B, F, c - 0.009, c + 0.009, 0.12, h - 0.05, 0, depth - 0.03);
    api.box('teak', F, c - 0.009, c + 0.009, 0.1, h - 0.05, depth - 0.03, depth - 0.026);
  }
  if (opts.midShelf) api.box(B, F, 0, len, 0.44, 0.46, 0, depth - 0.03);
}

// ---------------------------------------------------------------- floor
// Round stainless floor-trap grating, 0.11 m, 2 mm proud of the floor.
export function floorDrain(api, F) {
  hdisc(api, 'steel', F, 0, 0, 0.055, 0, 0.002, 10);
  api.box('frame', F, -0.04, 0.04, 0.002, 0.0025, -0.003, 0.003);
  api.box('frame', F, -0.003, 0.003, 0.002, 0.0025, -0.04, 0.04);
}

// ---------------------------------------------------------------- lights
// Wall-mounted LED batten centred at 2.40 m (about a third of the way from the door head to the ceiling, video).
export function tubeLight(api, F, len = 1.2) {
  const v = 2.40, a = len / 2;
  api.box('upvc', F, -a, a, v - 0.018, v + 0.018, 0, 0.028);
  api.box('ledwhite', F, -a + 0.025, a - 0.025, v - 0.012, v + 0.012, 0.028, 0.036);
  api.box('upvc', F, -a - 0.012, -a, v - 0.02, v + 0.02, 0, 0.034);
  api.box('upvc', F, a, a + 0.012, v - 0.02, v + 0.02, 0, 0.034);
}

// Flat round LED panel on a surface (F origin on the surface, W outwards).
export function roundLight(api, F, r = 0.09) {
  api.disc('upvc', F, r, 0, 0.014, 10);
  api.disc('ledwhite', F, r - 0.014, 0.014, 0.017, 10);
}

// White modular switch plate centred at height v; rockers, plus a socket
// on the right when there are 3 or more modules.
export function switchPlate(api, F0, modules = 4, v = 1.2) {
  const F = at(F0, 0, 0, TILE), m = Math.max(1, Math.round(modules)), wm = 0.03;
  const half = (m * wm + 0.03) / 2;
  api.box('upvc', F, -half, half, v - 0.0425, v + 0.0425, -TILE, 0.008);
  const sock = m >= 3 ? 2 : 0;
  const x0 = -m * wm / 2;
  for (let i = 0; i < m - sock; i++) {
    const c = x0 + (i + 0.5) * wm;
    api.box('porcelain', F, c - 0.009, c + 0.009, v - 0.018, v + 0.018, 0.008, 0.013);
  }
  if (sock) {
    const c = x0 + (m - 1) * wm;
    api.box('frame', F, c - 0.011, c - 0.006, v + 0.004, v + 0.012, 0.008, 0.0085);
    api.box('frame', F, c + 0.006, c + 0.011, v + 0.004, v + 0.012, 0.008, 0.0085);
    api.box('frame', F, c - 0.003, c + 0.003, v - 0.016, v - 0.006, 0.008, 0.0085);
  }
}

// Round white exhaust-fan cover high on a kitchen or toilet wall.
export function exhaustCover(api, F, v = 2.3, r = 0.15) {
  wdisc(api, 'upvc', F, 0, v, r, 0, 0.02, 10);
  wdisc(api, 'shelf', F, 0, v, r * 0.62, 0.02, 0.03, 10);
}
