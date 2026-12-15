// Wood textures for the flat interiors, matched to VLL's walk-through video of a finished flat:
//   laminate  - bedroom / utility / balcony door leaves: golden laminate blocks, dark grooves, white and grey square inlays
//   streak    - bathroom door leaves: flush sapele-look laminate with horizontal streaks and a vertical-grain latch stile
//   teak      - carved main door and pooja door: glossy teak, vertical grain (world)
//   carving   - raised carved bands of the main door: baked-relief floral scroll in teak (world)
//   doorframe - dark brown door frames, vertical grain (world)
// Imported by tools/build-model.mjs. Deterministic: all randomness comes from the seeded noise in noise.mjs.
import { makeNoise, clamp01, mix } from './noise.mjs';

const TAU = Math.PI * 2;

// Periodic noise sampled on tile fractions u, v in [0, 1): cu x cv lattice cells per tile (whole numbers), so it tiles.
const pn = (n, u, v, cu, cv) => n(u * cu, v * cv, cu, cv);
function fbm2(n, u, v, cu, cv, oct = 3, gain = 0.5) {
  let s = 0, a = 1, t = 0;
  for (let o = 0; o < oct; o++) { s += a * pn(n, u, v, cu, cv); t += a; a *= gain; cu *= 2; cv *= 2; }
  return s / t;
}
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ramp = (stops, t) => { // stops: [dark, mid, light] RGB, t in [0, 1]
  t = clamp01(t);
  return t < 0.5 ? mix(stops[0], stops[1], t * 2) : mix(stops[1], stops[2], t * 2 - 1);
};
function put(data, i, c) {
  data[i] = Math.max(0, Math.min(255, Math.round(c[0])));
  data[i + 1] = Math.max(0, Math.min(255, Math.round(c[1])));
  data[i + 2] = Math.max(0, Math.min(255, Math.round(c[2])));
}
const hash = k => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// Wood grain value in [0, 1] (0 = dark grain line, 1 = light). a runs across the grain, b along it (tile fractions).
// Periodic in a and b when o.lines and every cell count are whole numbers.
function makeGrain(seed) {
  const nw = makeNoise(seed), nb = makeNoise(seed + 7), nf = makeNoise(seed + 13);
  return (a, b, o) => {
    const w = fbm2(nw, a, b, o.wa, o.wb, 3) - 0.5;              // slow wander of the grain lines
    const s = a * o.lines + w * o.warp;
    const line = Math.pow(0.5 + 0.5 * Math.cos(TAU * s), o.sharp); // 1 on a dark late-wood line
    const broad = fbm2(nb, a, b, o.ba, o.bb, 3);                  // broad figure: lighter and darker flitches
    const fib = pn(nf, a, b, o.fa, o.fb);                         // fine fibres along the grain
    return clamp01(0.55 + (broad - 0.5) * o.kb - line * o.kl + (fib - 0.5) * o.kf);
  };
}

// ---------- laminate: bedroom, utility and balcony door leaves (local, hinge at u = 0) ----------
function drawLaminate(img) {
  const W = 256, H = 512, d = img.data, g = makeGrain(4101);
  const pal = [[148, 96, 46], [184, 128, 64], [212, 162, 98]];     // golden-brown laminate (video 92.5 s, 94.5 s)
  // inlays: the grey reads as a mid grey at about 0.6-0.7 of the white in the video (92.5 s, 180.5 s), not a dark slate
  const WHITE = [236, 236, 232], GREY = [140, 136, 134], GROOVE = [40, 26, 16];
  const cA = 0.64, cB = 0.80;                                      // wide panel 64 % | square strip 16 % | latch column 20 % (92.5 s, 180.5 s)
  const bandC = [0.105, 0.32, 0.52, 0.70, 0.88], bandH = 0.03;     // square bands, centre and half height (of leaf)
  const edgesV = [];
  for (const c of bandC) edgesV.push(c - bandH, c + bandH);
  const nq = makeNoise(4111);
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    let row = 0;
    while (row < edgesV.length && v > edgesV[row]) row++;
    const inBand = row % 2 === 1, band = (row - 1) >> 1;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, col = u < cA ? 0 : u < cB ? 1 : 2, i = (y * W + x) * 3;
      let c;
      if (inBand && col === 1) {                                   // square inlay, white and grey alternating
        const base = band % 2 === 0 ? WHITE : GREY;
        const k = 1 + (pn(nq, u, v, 32, 64) - 0.5) * 0.04;
        c = base.map(q => q * k);
      } else {
        const blk = row * 3 + col, ou = hash(blk) * 0.37, ov = hash(blk + 50) * 0.53;
        const t = inBand
          ? g(v + ov, u + ou, { lines: 52, warp: 1.0, wa: 8, wb: 2, sharp: 4, ba: 12, bb: 1, kb: 1.0, kl: 0.3, fa: 128, fb: 6, kf: 0.2 })
          : g(u + ou, v + ov, { lines: 26, warp: 1.0, wa: 4, wb: 2, sharp: 4, ba: 6, bb: 1, kb: 1.0, kl: 0.3, fa: 128, fb: 8, kf: 0.2 });
        c = ramp(pal, t * 0.9 + 0.05 + (hash(blk + 99) - 0.5) * 0.12);
      }
      // dark V-grooves between blocks, 2 px, with a faint shadow either side
      let dg = Math.min(Math.abs(x + 0.5 - cA * W), Math.abs(x + 0.5 - cB * W));
      for (const e of edgesV) dg = Math.min(dg, Math.abs(y + 0.5 - e * H));
      if (dg < 1.05) c = GROOVE;
      else if (dg < 2.2) c = c.map(q => q * 0.82);
      // leaf edge: slightly darker 1 px rim so the leaf reads against the frame
      if (x === 0 || x === W - 1 || y === 0 || y === H - 1) c = c.map(q => q * 0.8);
      put(d, i, c);
    }
  }
}

// ---------- streak: bathroom door leaves (local, hinge at u = 0, latch stile near u = 1) ----------
function drawStreak(img) {
  const W = 256, H = 512, d = img.data, g = makeGrain(5201);
  const nW = makeNoise(5211), nM = makeNoise(5221), nF = makeNoise(5231);
  const pal = [[92, 36, 16], [148, 72, 34], [196, 116, 58]];        // sapele: dark red-brown to orange (148.5-154.5 s, 196.5 s)
  const stilePal = [[118, 52, 22], [164, 86, 40], [200, 122, 62]];
  const SEAM = [50, 22, 10], s0 = 0.82;                             // stile = latch-side 18 % (video ~ 0.18-0.2)
  const N = 92;                                                     // streak bands up the leaf
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, i = (y * W + x) * 3;
      let c;
      if (u >= s0) {                                                // stile: vertical grain
        const t = g(u, v, { lines: 40, warp: 1.6, wa: 6, wb: 2, sharp: 2, ba: 8, bb: 3, kb: 1.0, kl: 0.45, fa: 128, fb: 16, kf: 0.25 });
        c = ramp(stilePal, t);
      } else {                                                      // panel: horizontal ribbon streaks
        const s = v * N + (fbm2(nW, u, v, 3, 6, 3) - 0.5) * 3.0;
        const k = Math.floor(s), f = s - k;
        const r0 = hash(k), r1 = hash(k + 1);
        let t = Math.pow(r0 + (r1 - r0) * smooth(0.65, 1.0, f), 0.75);              // soft edge into the next streak
        const m = fbm2(nM, u, v, 3, 48, 3);                          // streaks fade in and out along their length
        t = 0.5 + (t - 0.5) * (0.55 + 0.9 * m) + (m - 0.5) * 0.35;
        t += (pn(nF, u, v, 24, 256) - 0.5) * 0.12;                  // fibre
        c = ramp(pal, t);
      }
      const ds = Math.abs(x + 0.5 - s0 * W);
      if (ds < 1.05) c = SEAM; else if (ds < 2.2) c = c.map(q => q * 0.85);
      if (x === 0 || x === W - 1 || y === 0 || y === H - 1) c = c.map(q => q * 0.8);
      put(d, i, c);
    }
  }
}

// ---------- teak: main door and pooja door (world 0.3 x 0.6 m, vertical grain) ----------
function drawTeak(img) {
  const W = 256, H = 256, d = img.data, g = makeGrain(6301);
  const pal = [[110, 56, 28], [158, 92, 52], [192, 124, 72]];       // glossy teak (38.5-42.5 s, 230.5 s)
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const t = g(u, v, { lines: 30, warp: 0.9, wa: 4, wb: 2, sharp: 4, ba: 6, bb: 1, kb: 1.1, kl: 0.26, fa: 128, fb: 8, kf: 0.14 });
      put(d, (y * W + x) * 3, ramp(pal, t));
    }
  }
}

// ---------- doorframe: dark brown frames (world 0.2 x 1.0 m, vertical grain) ----------
function drawDoorframe(img) {
  const W = 128, H = 256, d = img.data, g = makeGrain(7401);
  const pal = [[50, 31, 26], [78, 50, 42], [106, 72, 61]];          // frames in 60.5 s, 92.5 s, 180.5 s: dark, fairly neutral brown
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const t = g(u, v, { lines: 18, warp: 0.8, wa: 4, wb: 2, sharp: 4, ba: 4, bb: 1, kb: 1.0, kl: 0.3, fa: 64, fb: 8, kf: 0.18 });
      put(d, (y * W + x) * 3, ramp(pal, t));
    }
  }
}

// ---------- carving: raised floral scroll band of the main door (world 0.3 x 0.1 m) ----------
// A height field (mm) of a wave stem, two curling spirals and acanthus leaves, point-symmetric so one tile holds two
// scrolls; it wraps in both directions. Shaded with a light from the upper left plus gloss, cast shadow and occlusion.
function drawCarving(img) {
  const W = 256, H = 128, d = img.data, TW = 300, TH = 100;        // tile in mm
  const sx = TW / W, sy = TH / H;                                  // mm per pixel
  const hgt = new Float32Array(W * H);
  const wrapX = x => ((x % W) + W) % W, wrapY = y => ((y % H) + H) % H;

  // No fillet or border in the texture: the band is world-mapped with a 0.1 m period from world y = 0, so its wrap line
  // falls at an arbitrary height within each 0.11 m band (and at a different one on each band of the door). The band's
  // edges come from the raised band box itself; the foliage runs across the wrap line so no flat strip shows there.

  // tube (stem / spiral): max of spheres along densely sampled points
  const sphere = (X, Y, r, k = 1) => {
    const x0 = Math.floor((X - r) / sx), x1 = Math.ceil((X + r) / sx), y0 = Math.floor((Y - r) / sy), y1 = Math.ceil((Y + r) / sy);
    for (let py = y0; py <= y1; py++) {
      const dy = (py + 0.5) * sy - Y;
      for (let px = x0; px <= x1; px++) {
        const dx = (px + 0.5) * sx - X, q = r * r - dx * dx - dy * dy;
        if (q <= 0) continue;
        const j = wrapY(py) * W + wrapX(px), h = k * Math.sqrt(q);
        if (h > hgt[j]) hgt[j] = h;
      }
    }
  };
  const tube = (pt, rad, n) => { for (let s = 0; s <= n; s++) { const t = s / n, p = pt(t); sphere(p[0], p[1], rad(t)); } };

  // leaf: per-pixel nearest normalised distance to its tapered spine, then a lens-shaped dome with a centre vein
  const leaf = (P0, P1, P2, wmax, lobes) => {
    const q = new Float32Array(W * H).fill(9), wq = new Float32Array(W * H);
    const n = 160;
    for (let s = 0; s <= n; s++) {
      const t = s / n, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      const X = a * P0[0] + b * P1[0] + c * P2[0], Y = a * P0[1] + b * P1[1] + c * P2[1];
      const w = wmax * Math.pow(Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.9)), 0.6) * (0.74 + 0.26 * Math.abs(Math.cos(t * lobes * Math.PI))) + 0.4;
      const x0 = Math.floor((X - w) / sx), x1 = Math.ceil((X + w) / sx), y0 = Math.floor((Y - w) / sy), y1 = Math.ceil((Y + w) / sy);
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const dx = (px + 0.5) * sx - X, dy = (py + 0.5) * sy - Y, dd = Math.sqrt(dx * dx + dy * dy) / w;
        const j = wrapY(py) * W + wrapX(px);
        if (dd < q[j]) { q[j] = dd; wq[j] = w; }
      }
    }
    for (let j = 0; j < W * H; j++) {
      if (q[j] >= 1) continue;
      const h = 0.75 * wq[j] * Math.sqrt(1 - q[j] * q[j]) - Math.min(1.2, wq[j] * 0.2) * Math.exp(-Math.pow(q[j] * wq[j] / 1.3, 2));
      if (h > hgt[j]) hgt[j] = h;
    }
  };

  const stemY = X => 50 + 14 * Math.sin(TAU * X / TW);
  tube(t => [t * TW, stemY(t * TW)], () => 3.8, 900);
  for (const flip of [0, 1]) {                                      // second scroll: point symmetric about (150, 50)
    const T = p => flip ? [p[0] + TW / 2, TH - p[1]] : p;
    // spiral rising from the stem and curling in to a round bud
    const C = [115, 42], R0 = 26, th0 = Math.atan2(57 - C[1], 96 - C[0]);
    tube(t => T([C[0] + R0 * (1 - 0.8 * t) * Math.cos(th0 + t * 1.35 * TAU), C[1] + R0 * (1 - 0.8 * t) * Math.sin(th0 + t * 1.35 * TAU)]),
      t => 4.6 - 2.0 * t, 800);
    const e = T([C[0] + R0 * 0.2 * Math.cos(th0 + 1.35 * TAU), C[1] + R0 * 0.2 * Math.sin(th0 + 1.35 * TAU)]);
    sphere(e[0], e[1], 5.6);
    // acanthus leaves off the stem, filling the field like the carved bands in the video (40.5-42.5 s)
    const L = (a, b, c, w, l) => leaf(T(a), T(b), T(c), w, l);
    L([40, 57], [34, 16], [76, 20], 9.5, 3);                         // big leaf curling over toward the spiral
    L([60, 65], [48, 92], [26, 82], 8.5, 3);
    L([86, 64], [100, 92], [132, 80], 8.5, 3);
    L([138, 30], [148, 15], [160, 15], 4.5, 1.5);                   // small leaf off the spiral's outer curl
    L([14, 55], [6, 40], [-4, 34], 4.5, 1.5);                       // short leaf back from the stem
    sphere(...T([150, 76]), 3.2); sphere(...T([60, 46]), 2.8);       // berries
    L([-10, 8], [2, -6], [20, -5], 4.2, 1.5);                       // small leaf across the wrap line (tile top / bottom)
    sphere(...T([72, 98]), 2.6); sphere(...T([26, 2]), 2.4);          // berries on the wrap line
  }

  // shading
  const blur = new Float32Array(W * H), tmp = new Float32Array(W * H), R = 4;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0; for (let k = -R; k <= R; k++) s += hgt[y * W + wrapX(x + k)]; tmp[y * W + x] = s / (2 * R + 1);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0; for (let k = -R; k <= R; k++) s += tmp[wrapY(y + k) * W + x]; blur[y * W + x] = s / (2 * R + 1);
  }
  const g = makeGrain(8501);
  const pal = [[104, 52, 26], [156, 90, 50], [190, 122, 70]];
  const L = (() => { const l = [-0.45, -0.6, 0.66], m = Math.hypot(...l); return l.map(q => q / m); })();
  const Hv = (() => { const h = [L[0], L[1], L[2] + 1], m = Math.hypot(...h); return h.map(q => q / m); })();
  const at = (x, y) => hgt[wrapY(y) * W + wrapX(x)];
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W, j = y * W + x, h = hgt[j];
      const gx = (at(x + 1, y) - at(x - 1, y)) / (2 * sx), gy = (at(x, y + 1) - at(x, y - 1)) / (2 * sy);
      const nm = Math.hypot(gx, gy, 1), N = [-gx / nm, -gy / nm, 1 / nm];
      const ndl = Math.max(0, N[0] * L[0] + N[1] * L[1] + N[2] * L[2]);
      let shade = 0.2 + 0.8 * ndl / L[2];
      // cast shadow: something higher toward the light within a few mm
      let sh = 0;
      for (let k = 1; k <= 7; k++) {
        const ox = Math.round(-k * 0.9 / sx * 1.0), oy = Math.round(-k * 1.2 / sy * 1.0);
        const rise = at(x + ox, y + oy) - h - k * 1.1;
        if (rise > sh) sh = rise;
      }
      shade *= 1 - 0.55 * clamp01(sh / 2.5);
      shade *= 1 - 0.5 * clamp01((blur[j] - h) / 3.5);              // occlusion in the recesses
      const recess = h < 0.3 ? 1 : 0;
      const t = g(v, u, { lines: 14, warp: 0.8, wa: 2, wb: 4, sharp: 4, ba: 2, bb: 4, kb: 0.6, kl: 0.18, fa: 32, fb: 64, kf: 0.1 });
      let c = ramp(pal, t * 0.8 + 0.1 - recess * 0.12);
      // the cut-back ground of the carving is darker than the relief (the bands read darker than the panels, 40.5 s)
      const ground = 1 - 0.16 * (1 - smooth(0, 1.5, h));
      c = c.map(q => q * shade * ground);
      const spec = Math.pow(Math.max(0, N[0] * Hv[0] + N[1] * Hv[1] + N[2] * Hv[2]), 40) * (1 - recess) * 0.55 * (1 - clamp01(sh / 2.5));
      c = mix(c, [236, 186, 128], clamp01(spec));
      put(d, j * 3, c);
    }
  }
}

export const TEXTURES = {
  laminate:  { w: 256, h: 512, map: 'local', roughness: 0.45, draw: drawLaminate },
  streak:    { w: 256, h: 512, map: 'local', roughness: 0.4, draw: drawStreak },
  teak:      { w: 256, h: 256, map: 'world', repeat: [0.3, 0.6], roughness: 0.3, draw: drawTeak },
  carving:   { w: 256, h: 128, map: 'world', repeat: [0.3, 0.1], roughness: 0.4, draw: drawCarving },
  doorframe: { w: 128, h: 256, map: 'world', repeat: [0.2, 1.0], roughness: 0.5, draw: drawDoorframe },
};
