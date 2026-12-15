// Procedural tile and stone textures for the flat interiors, matched to VLL's walk-through video of a finished flat.
// Each entry follows the texture module contract used by build-model.mjs:
//   { w, h, map, repeat, tint, roughness, draw(img) }  draw fills img.data (RGB, row 0 = top, UP at the top).
// Everything is deterministic (seeded noise from noise.mjs) and every 'world' image tiles without seams.

import { rng, makeNoise, fbm, clamp01, hex } from './noise.mjs';

// ---------- small helpers ----------
const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const C = h => hex(h);
function mixTo(o, a, b, t) { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; }
function blend(o, b, t) { if (t <= 0) return o; if (t > 1) t = 1; o[0] += (b[0] - o[0]) * t; o[1] += (b[1] - o[1]) * t; o[2] += (b[2] - o[2]) * t; return o; }
function scale(o, k) { o[0] *= k; o[1] *= k; o[2] *= k; return o; }
const wrap = (v, n) => ((v % n) + n) % n;

// Run fn(x, y, out) for every pixel and store the clamped result.
function fill(img, w, h, fn) {
  const d = img.data, o = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    o[0] = o[1] = o[2] = 0; fn(x, y, o);
    const i = (y * w + x) * 3;
    d[i] = Math.max(0, Math.min(255, Math.round(o[0])));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(o[1])));
    d[i + 2] = Math.max(0, Math.min(255, Math.round(o[2])));
  }
}

// Speckle layer: one candidate dot per cell of a jittered grid (wraps, so it tiles). kinds: [{p, col, r0, r1}].
function makeSpeckles(seed, w, h, cell, kinds) {
  const r = rng(seed), nx = Math.max(1, Math.round(w / cell)), ny = Math.max(1, Math.round(h / cell)), n = nx * ny;
  const cw = w / nx, ch = h / ny; // exact divisors of the image so the dots wrap cleanly
  const ox = new Float32Array(n), oy = new Float32Array(n), rad = new Float32Array(n), kind = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    ox[i] = r() * cw; oy[i] = r() * ch; let q = r(), k = -1;
    for (let j = 0; j < kinds.length; j++) { if (q < kinds[j].p) { k = j; break; } q -= kinds[j].p; }
    kind[i] = k; rad[i] = k >= 0 ? lerp(kinds[k].r0, kinds[k].r1, r()) : 0;
  }
  // apply(x, y, out): blends the dot covering this pixel (if any) over out.
  return (x, y, o) => {
    const cx = Math.floor(x / cw), cy = Math.floor(y / ch);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const gx = cx + di, gy = cy + dj, i = wrap(gy, ny) * nx + wrap(gx, nx);
      if (kind[i] < 0) continue;
      const dx = x + 0.5 - (gx * cw + ox[i]), dy = y + 0.5 - (gy * ch + oy[i]);
      const a = rad[i] + 0.5 - Math.sqrt(dx * dx + dy * dy);
      if (a > 0) blend(o, kinds[kind[i]].col, Math.min(1, a) * (kinds[kind[i]].a ?? 1));
    }
    return o;
  };
}

// Periodic fbm in pixel space: tiles with period (w, h) when cx, cy are whole numbers of cells across the image.
function pfbm(noise, x, y, w, h, cells, oct = 5, gain = 0.5) {
  // fbm() assumes square cells over [0,1); for non-square images use separate cell counts.
  if (w === h) return fbm(noise, x / w, y / h, cells, oct, gain);
  const cx = cells, cy = Math.max(1, Math.round(cells * h / w));
  let s = 0, a = 1, nrm = 0, kx = cx, ky = cy;
  for (let o = 0; o < oct; o++) { s += a * noise(x / w * kx, y / h * ky, kx, ky); nrm += a; a *= gain; kx *= 2; ky *= 2; }
  return s / nrm;
}

// Non-periodic fbm (used inside a single tile, where seams fall on grout lines anyway).
function lfbm(noise, x, y, oct = 5, gain = 0.5) {
  let s = 0, a = 1, nrm = 0, f = 1;
  for (let o = 0; o < oct; o++) { s += a * noise(x * f, y * f, 4096, 4096); nrm += a; a *= gain; f *= 2.03; }
  return s / nrm;
}

// Stretch value-noise fbm (which clusters round 0.5) to use the full 0..1 range.
const spread = (v, k = 2.6) => clamp01(0.5 + (v - 0.5) * k);

// Grout weight for a pixel near the edges of tw x th tiles (2 px line across each joint, soft third pixel).
function grout(x, y, tw, th) {
  const gx = x % tw, gy = y % th;
  const dx = Math.min(gx, tw - 1 - gx), dy = Math.min(gy, th - 1 - gy), d = Math.min(dx, dy);
  return d === 0 ? 1 : d === 1 ? 0.25 : 0;
}

function tileSeed(seed, ix, iy) { const r = rng(seed * 7919 + ix * 104729 + iy * 1299709 + 17); r(); return [r() * 300, r() * 300, r()]; }

// ---------- materials ----------

// Hall/bedroom floor: glossy beige marble-look vitrified tile (crema-nova style), soft flowing darker veins.
function drawBeigeFloor(img) {
  const w = 512, h = 512, T = 256, n1 = makeNoise(11), n2 = makeNoise(12), n3 = makeNoise(13);
  const base = C('#D6C3A6'), light = C('#E4D5BC'), warm = C('#C9AE8A'), vein = C('#9C7A58'), groutC = C('#E6DCCB');
  fill(img, w, h, (x, y, o) => {
    const ix = Math.floor(x / T), iy = Math.floor(y / T), [sx, sy, rr] = tileSeed(1, ix, iy);
    const lx = (x % T) / T, ly = (y % T) / T;
    // flow direction differs a little per tile, as real tiles are laid in random orientation
    const ang = 0.55 + (rr - 0.5) * 0.9, ca = Math.cos(ang), sa = Math.sin(ang);
    const u = lx * ca - ly * sa, v = lx * sa + ly * ca;
    const cloud = spread(lfbm(n1, lx * 2.2 + sx, ly * 2.2 + sy, 5), 2.2);
    mixTo(o, light, base, ss(0.15, 0.85, cloud));
    blend(o, warm, 0.35 * ss(0.55, 0.95, spread(lfbm(n3, lx * 1.4 + sy, ly * 1.4 + sx, 4))));
    // layered streaks: phase along the flow, warped; vein at each layer edge with a soft shaded side
    const warp = lfbm(n2, u * 3 + sx, v * 1.2 + sy, 5) - 0.5;
    const ph = (u * 7 + warp * 9 + lfbm(n1, u * 5 + sy, v * 2.5 + sx, 4) * 2.2);
    const f = ph - Math.floor(ph);
    const strength = 0.25 + 0.75 * ss(0.3, 0.7, spread(lfbm(n3, u * 2.5 + sx * 0.3, v * 4 + 9 + sy, 3)));
    const seg = ss(0.4, 0.62, spread(lfbm(n2, u * 3 + 50 + sy, v * 14 + sx, 3)));   // breaks the veins into streaks
    const edge = (1 - ss(0.0, 0.07, f)) * strength * seg;       // dark streak, about 2 px
    const shade = (1 - ss(0, 0.4, f)) * 0.2 * strength;           // soft darker band after it
    blend(o, warm, shade * 1.6);
    blend(o, vein, edge * 0.6);
    blend(o, light, (ss(0.7, 0.98, f)) * 0.12 * strength);
    const g = grout(x, y, T, T); if (g) blend(o, groutC, g * 0.8);
  });
}

// Kitchen/utility/balcony floor: dark brown 'emperador' marble, cream/gold fractured veins and cloudy patches.
function drawDarkFloor(img) {
  const w = 512, h = 512, T = 256, n1 = makeNoise(21), n2 = makeNoise(22), n3 = makeNoise(23), n4 = makeNoise(24);
  const dark = C('#45352D'), base = C('#594740'), mid = C('#6E5848'), tan = C('#8C6E52'), cream = C('#C8B59A'), white = C('#DCD2C2');
  const groutC = C('#7A6A5C');
  fill(img, w, h, (x, y, o) => {
    const ix = Math.floor(x / T), iy = Math.floor(y / T), [sx, sy] = tileSeed(2, ix, iy);
    const lx = (x % T) / T * 3, ly = (y % T) / T * 3;
    const c1 = spread(lfbm(n1, lx + sx, ly + sy, 5), 2.4);
    mixTo(o, dark, base, ss(0.1, 0.6, c1));
    blend(o, mid, ss(0.55, 0.9, c1) * 0.8);
    blend(o, tan, ss(0.6, 0.95, spread(lfbm(n2, lx * 0.8 + sy, ly * 0.8 + sx, 4))) * 0.55);
    // fractured network veins: two ridged layers, with a patch mask so they cluster as in emperador
    const wx = lfbm(n3, lx * 1.5 + 40 + sx, ly * 1.5 + sy, 3) - 0.5, wy = lfbm(n3, lx * 1.5 + sy, ly * 1.5 + 70 + sx, 3) - 0.5;
    const r1 = Math.abs(lfbm(n4, lx * 2.2 + wx * 1.5 + sx, ly * 2.2 + wy * 1.5 + sy, 5) - 0.5);
    const r2 = Math.abs(lfbm(n2, lx * 4.5 + wy * 2 + 11 + sy, ly * 4.5 + wx * 2 + sx, 4) - 0.5);
    const mask = ss(0.35, 0.75, spread(lfbm(n1, lx * 1.1 + 31 + sy, ly * 1.1 + 5 + sx, 3)));
    const v1 = 1 - ss(0.004, 0.022, r1), v2 = 1 - ss(0.004, 0.016, r2);
    blend(o, cream, v1 * (0.35 + 0.55 * mask));
    blend(o, white, v2 * mask * 0.7);
    // fine bright flecks inside the veined patches
    const fl = lfbm(n4, lx * 14 + sy, ly * 14 + sx, 2);
    blend(o, cream, ss(0.7, 0.8, fl) * mask * 0.6);
    const g = grout(x, y, T, T); if (g) blend(o, groutC, g * 0.7);
  });
}

// Black granite (lobby floor, lift wall, kitchen counter, thresholds).
function drawGranite(img) {
  const w = 256, h = 256, n1 = makeNoise(31);
  const sp = makeSpeckles(32, w, h, 4, [
    { p: 0.42, col: C('#56575A'), r0: 0.8, r1: 1.7 },
    { p: 0.16, col: C('#8C8D90'), r0: 0.7, r1: 1.4 },
    { p: 0.06, col: C('#C9C9C6'), r0: 0.6, r1: 1.2 },
    { p: 0.03, col: C('#9A7B45'), r0: 0.7, r1: 1.3 },
  ]);
  const sp2 = makeSpeckles(33, w, h, 8, [{ p: 0.25, col: C('#0C0C0D'), r0: 1.2, r1: 2.6 }]);
  const base = C('#1C1C1F'), base2 = C('#26272A');
  fill(img, w, h, (x, y, o) => {
    mixTo(o, base, base2, spread(pfbm(n1, x, y, w, h, 8, 4)));
    sp(x, y, o); sp2(x, y, o);
  });
}

// Teal-green marble field (shared by the floor tile and the cells of the band).
// periodic = true: x, y are in [0, 1) and the result repeats at 1 (k whole number of cells).
function tealMarble(n1, n2, n3, x, y, k, o, periodic = false) {
  const F = periodic ? (n, a, b, oct, f = 1) => fbm(n, a, b, Math.round(k * f), oct) : (n, a, b, oct, f = 1) => lfbm(n, a * k * f, b * k * f, oct);
  // greyer than a pure teal: the video's tiles read blue-green grey (R/G about 0.85, B/G about 1.03)
  const dark = C('#344A4C'), mid = C('#53706F'), light = C('#91A8A9'), pale = C('#C0CDCD'), vein = C('#DCE4E3'), edge = C('#1E3234');
  const brown = C('#3E3F3A');
  const c = spread(F(n1, x, y, 5), 2.4);
  mixTo(o, dark, mid, ss(0.15, 0.6, c));
  blend(o, light, ss(0.62, 0.9, c) * 0.75);
  blend(o, pale, ss(0.88, 1, c) * 0.5);
  blend(o, brown, ss(0.62, 0.85, F(n2, x + 0.37, y + 0.71, 3, 1.4)) * 0.5 * (1 - ss(0.5, 0.8, c))); // dusky brown-grey patches
  const wx = F(n2, x, y, 3) - 0.5;
  const r = Math.abs(F(n3, x + wx * 1.6 / k, y - wx * 1.2 / k, 5, 1.3) - 0.5);
  blend(o, edge, (1 - ss(0.012, 0.03, r)) * 0.45);  // dark rim along the white veins, as in the video
  blend(o, vein, 1 - ss(0.003, 0.014, r));
  return o;
}

// Bathroom 1 floor and lower walls: 600 mm teal marble tiles.
function drawTeal(img) {
  const w = 512, h = 512, n1 = makeNoise(41), n2 = makeNoise(42), n3 = makeNoise(43), groutC = C('#A9B8B4');
  fill(img, w, h, (x, y, o) => {
    // smaller, diagonally drawn-out pale flames than a plain isotropic field (as on the floor at 158.5-162.5 s)
    const u = x / w, v = y / h, du = u * 0.87 + v * 0.5, dv = (v * 0.87 - u * 0.5) * 1.8;
    tealMarble(n1, n2, n3, du + 3.1, dv + 1.7, 4.2, o);
    const g = grout(x, y, w, h); if (g) blend(o, groutC, g * 0.7);
  });
}

// Bathroom 1 highlight band: white rounded lattice (ogee) over teal marble cells, 2 x 2 cells per 0.3 m.
function drawTealBand(img) {
  const w = 256, h = 256, P = 128, n1 = makeNoise(44), n2 = makeNoise(45), n3 = makeNoise(46), n4 = makeNoise(47);
  const white = C('#E6E9E7'), grey = C('#A9B1B0'), shadow = C('#3E5656'), cellLight = C('#8FB5B0');
  const pw = 1.25, A = 0.372 * P; // superellipse exponent and cell half-diagonal
  let cellId = 0; // which sub-lattice the last cellD() call found: 0 teal cells, 1 pale grey-white cells
  const cellD = (x, y) => { // normalized distance to the nearest lattice cell centre (both sub-lattices)
    let best = 9;
    for (let s = 0; s < 2; s++) {
      const cx0 = s * P / 2, cy0 = s * P / 2;
      const dx = wrap(x - cx0 + P / 2, P) - P / 2, dy = wrap(y - cy0 + P / 2, P) - P / 2;
      const d = Math.pow(Math.pow(Math.abs(dx) / A, pw) + Math.pow(Math.abs(dy) / (A * 1.06), pw), 1 / pw);
      if (d < best) { best = d; cellId = s; }
    }
    return best;
  };
  const paleA = C('#C3CCCC'), paleB = C('#E2E6E5'), paleV = C('#9AA6A6');
  fill(img, w, h, (x, y, o) => {
    const d = cellD(x + 0.5, y + 0.5);
    if (cellId === 0) {
      tealMarble(n1, n2, n3, x / w, y / h, 3, o, true);
      blend(o, cellLight, 0.28); // the band's teal cells read lighter and greener than the floor in the video
    } else { // alternate rows of cells are a pale grey-white marble (158.5-162.5 s)
      mixTo(o, paleA, paleB, ss(0.2, 0.85, spread(pfbm(n4, x + 60, y + 20, w, h, 6, 4))));
      const r = Math.abs(pfbm(n3, x, y, w, h, 5, 4) - 0.5);
      blend(o, paleV, (1 - ss(0.004, 0.02, r)) * 0.5);
    }
    // relief: cells read as recessed, so the lattice casts a shadow onto the upper-left inner edge
    const ds = cellD(x + 0.5 - 4, y + 0.5 - 4);
    if (d < 1) blend(o, shadow, ss(0.98, 1.12, ds) * 0.55 * ss(0.6, 0.95, d));
    const lat = ss(0.985, 1.02, d);
    if (lat > 0) {
      const wo = [0, 0, 0]; mixTo(wo, white, grey, 0.12 * spread(pfbm(n4, x, y, w, h, 8, 3)));
      blend(wo, grey, (1 - ss(1.0, 1.08, cellD(x + 0.5 + 3, y + 0.5 + 3))) * 0.35); // grey lower-right lip
      blend(o, wo, lat);
    }
  });
}

// Bathroom 2 floor and lower walls: blue-grey stone-look 600 mm tile.
function drawBlue(img) {
  const w = 256, h = 256, n1 = makeNoise(51), n2 = makeNoise(52), n3 = makeNoise(53);
  const base = C('#7E8794'), dark = C('#6B7380'), light = C('#98A0AC'), streak = C('#A6ACB6'), groutC = C('#A8ADB5'); // blue-grey, not lavender (204.5-208.5 s)
  fill(img, w, h, (x, y, o) => {
    const lx = x / w * 3 + 2.3, ly = y / h * 3 + 4.1;
    const c = spread(lfbm(n1, lx, ly, 5), 2.2);
    mixTo(o, dark, base, ss(0.1, 0.55, c));
    blend(o, light, ss(0.5, 0.95, c) * 0.8);
    const wx = lfbm(n2, lx * 0.7, ly * 0.7 + 9, 3) - 0.5;
    const r = Math.abs(lfbm(n3, lx * 0.9 + wx * 2.5, ly * 1.6 + wx, 4) - 0.5);
    blend(o, streak, (1 - ss(0.01, 0.06, r)) * 0.18);
    const g = grout(x, y, w, h); if (g) blend(o, groutC, g * 0.7);
  });
}

// Bathroom 2 highlight band: rows of nested chevrons (blue marble, lilac grey, speckled stone, white)
// with vertically hatched triangles under each peak; alternate rows shifted half a chevron.
function drawBlueBand(img) {
  const w = 256, h = 256, P = 128, n1 = makeNoise(54), n2 = makeNoise(55), n3 = makeNoise(56);
  const white = C('#E4E6E8'), blue = C('#5E8E9C'), blueL = C('#8FB2BC'), grey = C('#A3A3B2'), greyL = C('#C3C3CE');
  const stone = C('#BDB3A0'), stoneD = C('#7A6E60'), hatchBg = C('#C4C6CB'), hatch = C('#5F646C');
  const sp = makeSpeckles(57, w, h, 3, [{ p: 0.55, col: stoneD, r0: 0.7, r1: 1.4 }, { p: 0.2, col: C('#E8E2D4'), r0: 0.6, r1: 1.2 }]);
  const blueM = (x, y, o) => { const c = spread(pfbm(n1, x, y, w, h, 6, 4), 2.4); mixTo(o, blue, blueL, ss(0.25, 0.85, c)); return o; };
  const greyM = (x, y, o) => { const c = spread(pfbm(n2, x, y, w, h, 6, 4), 2.2); mixTo(o, grey, greyL, ss(0.2, 0.9, c)); return o; };
  const stoneM = (x, y, o) => { const c = spread(pfbm(n3, x, y, w, h, 8, 3)); mixTo(o, stone, C('#D2C9B6'), c * 0.6); sp(x, y, o); return o; };
  const whiteM = (x, y, o) => { o[0] = white[0]; o[1] = white[1]; o[2] = white[2]; return blend(o, greyL, 0.25 * spread(pfbm(n2, x + 40, y, w, h, 4, 3))); };
  fill(img, w, h, (x, y, o) => {
    const row = Math.floor(y / P), ly = y % P + 0.5;
    const lx = wrap(x + 0.5 + (row % 2) * P / 2, P) - P / 2; // -64..64, peak of the chevron at 0
    const left = lx < 0;
    const c = ly - 2 * Math.abs(lx);                          // constant on nested chevrons, -128..128
    // stripe sequence from the outside (top corners) inwards to the hatched triangle
    if (c >= 76) { // hatched triangle under the peak
      o[0] = hatchBg[0]; o[1] = hatchBg[1]; o[2] = hatchBg[2];
      const hx = wrap(x + (row % 2) * P / 2, 7);
      blend(o, hatch, hx < 3 ? 0.9 : 0);
      blend(o, white, 1 - ss(76, 81, c)); // thin white edge to the triangle
      return;
    }
    if (c >= 58) return whiteM(x, y, o);
    if (c >= 30) return left ? greyM(x, y, o) : blueM(x, y, o);
    if (c >= 20) return whiteM(x, y, o);
    if (c >= -12) return left ? blueM(x, y, o) : stoneM(x, y, o);
    if (c >= -22) return whiteM(x, y, o);
    if (c >= -54) return left ? stoneM(x, y, o) : greyM(x, y, o);
    if (c >= -64) return whiteM(x, y, o);
    if (c >= -96) return left ? greyM(x, y, o) : blueM(x, y, o);
    if (c >= -106) return whiteM(x, y, o);
    return stoneM(x, y, o);
  });
  // faint tile joints at the row seams
  const d = img.data;
  for (let x = 0; x < w; x++) for (const y of [0, P - 1, P, h - 1]) { const i = (y * w + x) * 3; d[i] *= 0.88; d[i + 1] *= 0.88; d[i + 2] *= 0.88; }
}

// Glossy white wall tiles (600 wide x 300 high), faint grey veins.
function drawWhiteTile(img) {
  const w = 256, h = 256, n1 = makeNoise(61), n2 = makeNoise(62), n3 = makeNoise(63);
  const base = C('#EEEFED'), cloud = C('#E2E4E3'), vein = C('#C4C7C9'), groutC = C('#CFD1D0');
  fill(img, w, h, (x, y, o) => {
    const ty = Math.floor(y / 128), lx = x / w * 2.5, ly = (y % 128) / 128 * 1.25 + ty * 7.3;
    mixTo(o, base, cloud, ss(0.45, 0.9, spread(lfbm(n1, lx, ly, 4))));
    const wx = lfbm(n2, lx * 0.8, ly * 0.8 + 5, 3) - 0.5;
    const r = Math.abs(lfbm(n3, lx * 1.2 + wx * 2, ly * 1.2 + wx * 1.4, 5) - 0.5);
    blend(o, vein, (1 - ss(0.003, 0.012, r)) * 0.35);
    const g = grout(x, y, w, 128); if (g) blend(o, groutC, g);
  });
}

// Grooved glossy wall tiles: horizontal V-grooves every 75 mm (4 per 300 mm; 14-17 lines over the 1.2 m kitchen dado at 86.5-90.5 s), soft marbling.
function grooved(img, seed, base, cloud, grooveC, hiC, bands) {
  const w = 256, h = 256, n1 = makeNoise(seed), n2 = makeNoise(seed + 1), pitch = h / 4;
  fill(img, w, h, (x, y, o) => {
    mixTo(o, base, cloud, ss(0.35, 0.9, spread(pfbm(n1, x, y, w, h, 4, 4))));
    if (bands) { // horizontal tone bands (wood-like streaks) seen on the utility tiles
      const b = spread(pfbm(n2, x * 0.25, y * 3, w, h, 2, 4), 2.8);
      blend(o, bands, ss(0.5, 1, b) * 0.45);
    }
    const p = wrap(y + 0.5, pitch);
    const dd = Math.min(p, pitch - p);
    blend(o, grooveC, 1 - ss(0.4, 1.6, dd));                     // dark groove line
    blend(o, hiC, (p > 1.2 && p < 3.5) ? 0.5 : 0);                // highlight on the lower lip
    if (x === 0 || x === w - 1) blend(o, grooveC, 0.35);          // faint vertical joint
  });
}
const drawCreamTile = img => grooved(img, 71, C('#EAE0CD'), C('#DCCFB8'), C('#A8977E'), C('#F6F0E4'), null);
const drawBeigeTile = img => grooved(img, 81, C('#D8C2A0'), C('#CAB290'), C('#8C765C'), C('#EADCC4'), C('#BEA47E')); // less yellow: tile vs wall paint at 102.5 s and 220.5 s

// Pooja walls: white Statuario-like marble with thin dark grey squiggly veins.
function drawMarble(img) {
  const w = 512, h = 512, n1 = makeNoise(91), n2 = makeNoise(92), n3 = makeNoise(93), n4 = makeNoise(94);
  const base = C('#F0F0EE'), cloud = C('#E0E2E2'), soft = C('#C9CCCE'), vein = C('#6F7276');
  fill(img, w, h, (x, y, o) => {
    mixTo(o, base, cloud, ss(0.4, 0.95, spread(pfbm(n1, x, y, w, h, 3, 5))));
    const wx = pfbm(n2, x, y, w, h, 3, 3) - 0.5, wy = pfbm(n2, x + 97, y + 31, w, h, 3, 3) - 0.5;
    const xx = wrap(x + wx * 90, w), yy = wrap(y + wy * 90, h);
    const r = Math.abs(pfbm(n3, xx, yy, w, h, 4, 5) - 0.5);
    const mask = ss(0.2, 0.55, spread(pfbm(n4, x, y, w, h, 3, 3)));
    blend(o, soft, (1 - ss(0.006, 0.03, r)) * 0.35 * (0.4 + mask));
    blend(o, vein, (1 - ss(0.002, 0.009, r)) * 0.85 * mask);
    const r2 = Math.abs(pfbm(n1, wrap(x - wy * 60, w), wrap(y + wx * 60, h), w, h, 6, 4) - 0.5);
    blend(o, vein, (1 - ss(0.002, 0.007, r2)) * 0.6 * (1 - mask * 0.5));
  });
}

// Pooja platform: pink-grey speckled granite.
function drawPlatform(img) {
  const w = 256, h = 256, n1 = makeNoise(101);
  const sp = makeSpeckles(102, w, h, 3, [
    { p: 0.3, col: C('#3A3637'), r0: 0.8, r1: 1.6 },
    { p: 0.28, col: C('#C9A79C'), r0: 0.8, r1: 1.7 },
    { p: 0.16, col: C('#E2DCD6'), r0: 0.7, r1: 1.4 },
    { p: 0.12, col: C('#7C7372'), r0: 0.8, r1: 1.5 },
  ]);
  const base = C('#958B88'), base2 = C('#A89A94');
  fill(img, w, h, (x, y, o) => { mixTo(o, base, base2, spread(pfbm(n1, x, y, w, h, 8, 4))); sp(x, y, o); });
}

// Sit-out floor: speckled off-white terrazzo with four-petal flowers (wood-grain brown petals outlined in white),
// small flowers on the diagonals and dark grey slate diamonds tucked between the big flower's petals.
function drawTerrazzo(img) {
  const w = 512, h = 512, S = 512, n1 = makeNoise(111), n2 = makeNoise(112), n3 = makeNoise(113), n4 = makeNoise(114);
  const field = C('#D3D1D0'), field2 = C('#C3C2C4');
  const sp = makeSpeckles(115, w, h, 4, [
    { p: 0.30, col: C('#8E8C8E'), r0: 0.8, r1: 1.6 },
    { p: 0.16, col: C('#5E5C60'), r0: 0.8, r1: 1.7 },
    { p: 0.10, col: C('#F1EFEC'), r0: 0.8, r1: 1.6 },
    { p: 0.05, col: C('#A08672'), r0: 0.8, r1: 1.4 },
  ]);
  const white = C('#EEEBE6'), woodD = C('#6E4426'), wood = C('#8F5E37'), woodL = C('#AE7A4C');
  const slate = C('#4E5157'), slateL = C('#6C7078');
  const Lb = 206, Wb = 0.3, Ls = 124, Ws = 0.3, t0 = 7, ol = 11; // petal lengths, half-width ratios, start, outline
  // petal test for a flower centred at the origin: returns {inside 0..1, outline 0..1, t, s, L}
  const petal = (dx, dy, L, W) => {
    const a = (dx + dy) * Math.SQRT1_2, b = (dx - dy) * Math.SQRT1_2;   // diagonal axes
    let t, s, id;
    if (Math.abs(a) > Math.abs(b)) { t = Math.abs(a); s = b; id = a > 0 ? 0 : 1; } else { t = Math.abs(b); s = a; id = b > 0 ? 2 : 3; }
    const hw = (tt, LL, WW, st) => { const u = (tt - st) / LL; return u <= 0 || u >= 1 ? -1 : WW * LL * Math.pow(Math.sin(Math.PI * u), 0.72); };
    const w1 = hw(t, L, W, t0), w2 = hw(t, L + 2 * ol * 1.15, W * L / (L + 2 * ol * 1.15) + ol / (L + 2 * ol * 1.15), t0 - ol * 1.15);
    const inP = w1 > 0 ? clamp01(w1 - Math.abs(s) + 0.5) : 0;
    const inO = w2 > 0 ? clamp01(w2 - Math.abs(s) + 0.5) : 0;
    return [inP, inO, t, s, id];
  };
  fill(img, w, h, (x, y, o) => {
    const px = x + 0.5, py = y + 0.5;
    // terrazzo field
    mixTo(o, field, field2, ss(0.3, 0.8, spread(pfbm(n1, x, y, w, h, 6, 4))));
    sp(x, y, o);
    // slate diamonds at the four axis points round the big flower (centre S/2, S/2)
    const bx = px - S / 2, by = py - S / 2, dq = 0.665 * Lb, rq = 0.205 * Lb;
    for (const [qx, qy] of [[dq, 0], [-dq, 0], [0, dq], [0, -dq]]) {
      const m = rq + 0.5 - (Math.abs(bx - qx) + Math.abs(by - qy)) * Math.SQRT1_2 * Math.SQRT2;
      if (m > 0) {
        const so = [0, 0, 0]; mixTo(so, slate, slateL, ss(0.4, 0.9, spread(pfbm(n4, x, y, w, h, 16, 3))) * 0.7);
        blend(o, so, Math.min(1, m));
      }
    }
    // big flower at the centre, small flower at the (wrapped) corners
    const sx = wrap(px + S / 2, S) - S / 2, sy = wrap(py + S / 2, S) - S / 2;
    for (const [dx, dy, L, W, seed] of [[bx, by, Lb, Wb, 0], [sx, sy, Ls, Ws, 7]]) {
      const [inP, inO, t, s, id] = petal(dx, dy, L, W);
      if (inO > 0) blend(o, white, inO);
      if (inP > 0) {
        // wood grain running along the petal, a little curved, with a lighter sheen down one side
        const g = s / (W * L);
        const warp = lfbm(n2, t * 0.02 + id * 3.3 + seed, g * 1.5 + id, 3) - 0.5;
        const grain = Math.sin((g * 7.5 + warp * 3 + (t / L) * 0.6 * g) * Math.PI);
        const fib = lfbm(n3, t * 0.06 + id * 5 + seed, g * 9, 2);
        const wo = [0, 0, 0]; mixTo(wo, wood, woodD, ss(0.2, 1, grain) * 0.55);
        blend(wo, woodL, ss(0.1, 0.9, -g) * 0.45 * (1 - Math.abs(t / L - 0.5)));
        blend(wo, woodD, ss(0.62, 0.8, fib) * 0.35);
        blend(o, wo, inP);
      }
    }
  });
}

// Shared split-stone face (tinted three ways by the model): light grey, rough, mottled, faint strata.
function drawStone(img) {
  const w = 128, h = 128, n1 = makeNoise(121), n2 = makeNoise(122), n3 = makeNoise(123);
  const sp = makeSpeckles(124, w, h, 4, [{ p: 0.25, col: C('#B4B4B4'), r0: 0.7, r1: 1.4 }, { p: 0.15, col: C('#E2E2E2'), r0: 0.7, r1: 1.3 }]);
  fill(img, w, h, (x, y, o) => {
    const m = spread(pfbm(n1, x, y, w, h, 4, 5), 2.2);                 // mottling
    const strata = spread(pfbm(n2, x * 0.3, y * 2, w, h, 2, 4), 2.5);  // horizontal layering of split stone
    const rough = pfbm(n3, x, y, w, h, 16, 3);
    const l = 0.75 + 0.1 * (0.5 * m + 0.3 * strata + 0.2 * rough);
    const v = l * 255; o[0] = v; o[1] = v; o[2] = v * 0.99;
    // occasional darker pits and chips
    blend(o, [168, 168, 167], ss(0.68, 0.78, rough) * 0.6);
    sp(x, y, o);
  });
}

// ---------- exports ----------
const T = (w, h, repeat, draw, extra = {}) => ({ w, h, map: 'world', repeat, tint: '#FFFFFF', ...extra, draw });

export const TEXTURES = {
  tile:      T(512, 512, [1.2, 1.2], drawBeigeFloor, { roughness: 0.18 }),
  darkfloor: T(512, 512, [1.2, 1.2], drawDarkFloor, { roughness: 0.2 }),
  lobbytile: T(256, 256, [0.6, 0.6], drawGranite, { roughness: 0.15 }),
  teal:      T(512, 512, [0.6, 0.6], drawTeal, { roughness: 0.2 }),
  tealband:  T(256, 256, [0.33, 0.22], drawTealBand, { roughness: 0.2 }),
  blue:      T(256, 256, [0.6, 0.6], drawBlue, { roughness: 0.3 }),
  blueband:  T(256, 256, [0.4, 0.4], drawBlueBand, { roughness: 0.25 }),
  whitetile: T(256, 256, [0.6, 0.6], drawWhiteTile, { roughness: 0.15 }),
  creamtile: T(256, 256, [0.6, 0.3], drawCreamTile, { roughness: 0.18 }),
  beigetile: T(256, 256, [0.6, 0.3], drawBeigeTile, { roughness: 0.25 }),
  marble:    T(512, 512, [0.6, 0.6], drawMarble, { roughness: 0.15 }),
  platform:  T(256, 256, [0.4, 0.4], drawPlatform, { roughness: 0.35 }),
  terrazzo:  T(512, 512, [0.6, 0.6], drawTerrazzo, { roughness: 0.4 }),
  stone:     T(128, 128, [0.3, 0.15], drawStone, { roughness: 0.85 }),
};
