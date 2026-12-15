// Door leaves as built, after VLL's walk-through video of a finished flat (2026-12-14).
// Imported by tools/build-model.mjs, which passes its detail api (see the contract there) and a leaf frame F:
// origin at the bottom of the leaf at its hinge edge on the leaf's mid-plane, U from the hinge edge to the latch
// (or meeting) edge, V up, W the leaf normal. Every leaf is drawn on both faces (W = +t/2 and W = -t/2).
// Units metres. Deterministic: no randomness, no clock.

export const MATS = {
  brass: ['Brass', '#C59A48', 0.3, 1.0],                // pyramid studs, pooja door pulls, bells, tower bolt
  chrome: ['Chrome', '#C9CDD1', 0.18, 1.0],             // satin steel: main door pull and lock, lever handles on the laminate doors
  frosted: ['Frosted glass', '#D5DEE0', 0.35, 0, 0.6],  // the arched pane of the pooja door
  teakgroove: ['Teak groove', '#4E2813', 0.7, 0],        // the cut grooves in the main door panels
  teakshade: ['Teak moulding', '#6A361A', 0.4, 0],       // the bevelled moulding round each raised panel (reads as its shadow line)
};

const SIDES = [1, -1]; // +W face, then -W face

// ---------------------------------------------------------------- main door (video 28.5 s, 36.5-42.5 s, 228.5-232.5 s)
// Teak, three rows of two raised panels with three vertical grooves each, carved bands at the top, between the rows
// and at the bottom, a brass pyramid stud on each band end and in each band's middle, a satin-steel pull handle above
// a round lock on the latch stile. The same on both faces (the inside face at 230.5 s has the bands and studs too).
export function mainDoorLeaf(api, F, w, h, t) {
  const m = h / 2.08, T = t / 2;
  api.box('teak', F, 0, w, 0, h, -T, T);
  // bands (v0, v1) and panel rows between them, measured off the video and scaled to the leaf height
  const bands = [[0.04, 0.15], [0.64, 0.75], [1.29, 1.40], [1.94, 2.04]].map(([a, b]) => [a * m, b * m]);
  const rows = [[0.19, 0.60], [0.79, 1.25], [1.44, 1.90]].map(([a, b]) => [a * m, b * m]);
  const L0 = 0.085, R0 = 0.115, G = 0.035;                 // hinge stile, latch stile (wider: handle), half the middle stile
  const cols = [[L0, w / 2 - G], [w / 2 + G, w - R0]];
  for (const s of SIDES) {
    const f = d => s * (T + d);                              // a height above this face
    for (const [u0, u1] of cols) for (const [v0, v1] of rows) {
      api.box('teakshade', F, u0, u1, v0, v1, f(0), f(0.006));              // panel moulding
      const e = 0.018, fu0 = u0 + e, fu1 = u1 - e, fv0 = v0 + e, fv1 = v1 - e;
      api.box('teak', F, fu0, fu1, fv0, fv1, f(0.006), f(0.012));           // raised field
      for (let k = 1; k <= 3; k++) {                                        // three vertical grooves
        const gu = fu0 + (fu1 - fu0) * k / 4;
        api.box('teakgroove', F, gu - 0.003, gu + 0.003, fv0 + 0.03, fv1 - 0.03, f(0.012), f(0.013));
      }
    }
    for (const [v0, v1] of bands) {
      // carved floral band: the scroll texture is fitted to the band (its raised fillets on the band's top and bottom
      // edges, whole scroll repeats along it) instead of the world mapping, which would cut the scroll at any height
      const bl = w - 0.04, n = Math.max(1, Math.round(bl / (3 * (v1 - v0))));
      api.uvLocal('carving', api.frame(F, 0.02, v0, 0), bl / n, v1 - v0, () => api.box('carving', F, 0.02, w - 0.02, v0, v1, f(0), f(0.008)));
      const vc = (v0 + v1) / 2;
      for (const uc of [0.065, w / 2, w - 0.065]) {                         // brass pyramid studs, 8 cm square (video)
        const q = 0.04;
        api.box('brass', F, uc - q, uc + q, vc - q, vc + q, f(0.008), f(0.012));
        api.cone('brass', api.L(F, uc, vc, f(0.012)), api.L(F, uc, vc, f(0.038)), q, 4);
      }
    }
    // pull handle on the latch stile, satin steel as in the video (42.5 s): a bar on two standoffs, each on its own
    // round rose, and a round lock cylinder below
    const hu = w - 0.058, hv0 = 1.02 * m, hv1 = 1.24 * m;
    for (const v of [hv0, hv1]) {
      api.disc('chrome', api.frame(F, hu, v, 0), 0.018, f(0), f(0.004), 8);
      api.tube('chrome', api.L(F, hu, v, f(0.004)), api.L(F, hu, v, f(0.022)), 0.007, 6);
    }
    api.tube('chrome', api.L(F, hu, hv0 - 0.012, f(0.022)), api.L(F, hu, hv1 + 0.012, f(0.022)), 0.008, 8);
    const lv = 0.94 * m;
    api.disc('chrome', api.frame(F, hu, lv, 0), 0.02, f(0), f(0.007), 12);
    api.box('teakgroove', F, hu - 0.002, hu + 0.002, lv - 0.012, lv + 0.004, f(0.007), f(0.008)); // key slot
  }
}

// ---------------------------------------------------------------- pooja door, one leaf of the pair (video 118.5-134.5 s)
// Teak with raised panels at the top and bottom, a tall arched frosted pane towards the meeting stile in a raised
// arched moulding, four small glazed niches beside it with a brass bell hanging in each, a brass pull near the
// meeting stile and a brass tower bolt (aldrop) below the pane. Both faces are the same (the inside at 130.5 s).
export function poojaLeaf(api, F, w, h, t) {
  const k = w / 0.7, m = h / 2.08, T = t / 2;
  const U = u => u * k, V = v => v * m;                       // the layout is measured on a 0.70 x 2.08 leaf
  const gu0 = U(0.40), gu1 = U(0.575), gv0 = V(0.70), cu = (gu0 + gu1) / 2, ra = (gu1 - gu0) / 2, cv = V(1.40);
  const rv = ra * m / k;                                      // arch rise (a half-ellipse if the leaf is not 0.7 x 2.08)
  const top = cv + rv;
  const nu0 = U(0.125), nu1 = U(0.32), niches = [0, 1, 2, 3].map(i => [V(0.70 + 0.16 * i), V(0.82 + 0.16 * i)]);
  const N = 8, arc = [...Array(N + 1)].map((_, i) => { const a = Math.PI * (1 - i / N); return [cu + ra * Math.cos(a), cv + rv * Math.sin(a)]; });
  // core, built around the pane and the niche openings
  api.box('teak', F, 0, w, 0, gv0, -T, T);
  api.box('teak', F, 0, w, top, h, -T, T);
  api.box('teak', F, 0, nu0, gv0, top, -T, T);
  api.box('teak', F, nu1, gu0, gv0, top, -T, T);
  api.box('teak', F, gu1, w, gv0, top, -T, T);
  for (let i = 0; i < 4; i++) api.box('teak', F, nu0, nu1, niches[i][1], i < 3 ? niches[i + 1][0] : top, -T, T);
  for (let i = 0; i < N; i++) {                               // spandrels over the arch: triangles fanned from the top corners
    const c = i < N / 2 ? [gu0, top] : [gu1, top];
    api.prism('teak', F, [c, arc[i], arc[i + 1]], -T, T);
  }
  // arched frosted pane in the middle of the leaf
  api.box('frosted', F, gu0, gu1, gv0, cv, -0.003, 0.003);
  api.prism('frosted', F, arc, -0.003, 0.003);
  // niches: clear glass at both faces, a brass bell hanging inside each
  for (const [v0, v1] of niches) {
    for (const s of SIDES) api.box('glass', F, nu0, nu1, v0, v1, s * (T - 0.004), s * (T - 0.002));
    const bu = (nu0 + nu1) / 2, bt = v1 - 0.012, bb = v1 - 0.062;
    api.tube('brass', api.L(F, bu, v1, 0), api.L(F, bu, bt, 0), 0.0025, 4);         // hanger
    api.cone('brass', api.L(F, bu, bb, 0), api.L(F, bu, bt, 0), 0.016, 8);         // bell
    api.sphere('brass', api.L(F, bu, bb - 0.005, 0), 0.0055, 4);                    // clapper
  }
  for (const s of SIDES) {
    const f = d => s * (T + d);
    // top panel: above the arch, and down the hinge side over the niches; field raised on a moulding
    // (its lower edge sweeps round the arch, concentric with it, as in the video)
    const ru = U(0.20), rvp = V(0.17);
    outsideArch(api, 'teakshade', F, [U(0.10), U(0.60), V(1.35), V(1.90)], cu, cv, ru, rvp, f(0), f(0.006));
    outsideArch(api, 'teak', F, [U(0.13), U(0.57), V(1.38), V(1.87)], cu, cv, ru + U(0.03), rvp + V(0.03), f(0.006), f(0.012));
    // bottom panel
    api.box('teakshade', F, U(0.10), U(0.60), V(0.13), V(0.60), f(0), f(0.006));
    api.box('teak', F, U(0.13), U(0.57), V(0.16), V(0.57), f(0.006), f(0.012));
    // raised arched moulding round the pane: ring segments, the two sides and a sill
    const b = U(0.035), ro = ra + b, rvo = rv + b * m / k;
    for (let i = 0; i < N; i++) {
      const a0 = Math.PI * (1 - i / N), a1 = Math.PI * (1 - (i + 1) / N);
      api.prism('teak', F, [[cu + ra * Math.cos(a0), cv + rv * Math.sin(a0)], [cu + ro * Math.cos(a0), cv + rvo * Math.sin(a0)],
        [cu + ro * Math.cos(a1), cv + rvo * Math.sin(a1)], [cu + ra * Math.cos(a1), cv + rv * Math.sin(a1)]], f(0), f(0.010));
    }
    api.box('teak', F, gu0 - b, gu0, gv0, cv, f(0), f(0.010));
    api.box('teak', F, gu1, gu1 + b, gv0, cv, f(0), f(0.010));
    api.box('teak', F, gu0 - b, gu1 + b, gv0 - b, gv0, f(0), f(0.010));
    // frames round the niche column: two stiles and five rails
    const fb = U(0.03);
    api.box('teak', F, nu0 - fb, nu0, niches[0][0] - fb, niches[3][1] + fb, f(0), f(0.008));
    api.box('teak', F, nu1, nu1 + fb, niches[0][0] - fb, niches[3][1] + fb, f(0), f(0.008));
    api.box('teak', F, nu0, nu1, niches[0][0] - fb, niches[0][0], f(0), f(0.008));
    for (let i = 0; i < 4; i++) api.box('teak', F, nu0, nu1, niches[i][1], i < 3 ? niches[i + 1][0] : niches[3][1] + fb, f(0), f(0.008));
    // brass pull near the meeting stile: a bar on two end plates
    const hu = w - U(0.055), hv0 = V(0.97), hv1 = V(1.15);
    for (const v of [hv0, hv1]) api.box('brass', F, hu - 0.011, hu + 0.011, v - 0.02, v + 0.02, f(0), f(0.016));
    api.tube('brass', api.L(F, hu, hv0, f(0.018)), api.L(F, hu, hv1, f(0.018)), 0.0075, 6);
    // tower bolt (aldrop) below the pane, sliding towards the meeting stile
    towerBolt(api, { ...api.frame(F, w - U(0.11), V(0.63), f(0)), W: F.W.map(x => x * s), U: F.U, V: F.V }, U(0.105));
  }
}

// The part of rect [u0, u1, v0, v1] outside an arch: a half-ellipse (radii ru, rv) on centre (cu, cv) over the
// strip |u - cu| < ru below it. Drawn as convex prisms (strips, and triangles fanned from the arch's top corners
// along the curve), each clipped to the rect.
function outsideArch(api, mat, F, [u0, u1, v0, v1], cu, cv, ru, rv, w0, w1, n = 3) {
  const clip = P => { // Sutherland-Hodgman against the rect
    for (const [ax, lim, keepBelow] of [[0, u0, false], [0, u1, true], [1, v0, false], [1, v1, true]]) {
      const inside = p => (keepBelow ? p[ax] <= lim + 1e-9 : p[ax] >= lim - 1e-9), out = [];
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        if (inside(a)) out.push(a);
        if (inside(a) !== inside(b)) { const t = (lim - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      P = out; if (P.length < 3) return null;
    }
    let A = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(A) > 1e-6 ? P : null;
  };
  const pieces = [
    [[u0, cv + rv], [u1, cv + rv], [u1, v1], [u0, v1]],              // above the arch
    [[u0, v0], [cu - ru, v0], [cu - ru, cv + rv], [u0, cv + rv]],    // hinge side of it
    [[cu + ru, v0], [u1, v0], [u1, cv + rv], [cu + ru, cv + rv]],    // the other side
  ];
  const pt = a => [cu + ru * Math.cos(a), cv + rv * Math.sin(a)];
  for (let i = 0; i < n; i++) {
    const a = Math.PI / 2 * (1 + i / n), b = Math.PI / 2 * (1 + (i + 1) / n);
    pieces.push([[cu - ru, cv + rv], pt(b), pt(a)]);
    pieces.push([[cu + ru, cv + rv], pt(Math.PI - a), pt(Math.PI - b)]);
  }
  for (const P of pieces) { const C = clip(P); if (C) api.prism(mat, F, C, w0, w1); }
}

// A brass tower bolt on a face. F: origin at the plate's hinge-side end on the face, U towards the meeting stile,
// V up, W out of the face (the frame may be left-handed: only box and tube are used). len: plate length along U.
export function towerBolt(api, F, len = 0.1) {
  api.box('brass', F, 0, len, -0.016, 0.016, 0, 0.003);                                   // back plate
  for (const u of [0.012, len - 0.012]) api.box('brass', F, u - 0.008, u + 0.008, -0.011, 0.011, 0.003, 0.017); // guides
  api.tube('brass', api.L(F, -0.01, 0, 0.011), api.L(F, len, 0, 0.011), 0.006, 6);         // bolt
  api.box('brass', F, len * 0.45 - 0.005, len * 0.45 + 0.005, -0.035, 0, 0.006, 0.016);           // knob
}

// ---------------------------------------------------------------- flush laminate leaves (video 60.5 s, 90.5-94.5 s, 148.5-154.5 s)
// The leaf in mat ('laminate': the white and grey square inlays are in its texture; 'streak': the streaked toilet
// door), the local texture stretched once over each face, and a satin-steel lever on a tall rectangular back plate on
// both faces near the latch edge (video 92.5 s, 196.5 s: plate about 45 x 180 mm, the lever at its upper third).
export function flushLeaf(api, F, w, h, t, mat = 'laminate') {
  const T = t / 2;
  api.uvLocal(mat, F, w, h, () => api.box(mat, F, 0, w, 0, h, -T, T));
  const hu = w - 0.06, hv = 1.0;
  for (const s of SIDES) {
    const f = d => s * (T + d);
    api.box('chrome', F, hu - 0.0225, hu + 0.0225, hv - 0.125, hv + 0.055, f(0), f(0.007));  // back plate
    api.tube('chrome', api.L(F, hu, hv, f(0.007)), api.L(F, hu, hv, f(0.026)), 0.007, 6);    // neck
    api.box('chrome', F, hu - 0.115, hu + 0.008, hv - 0.009, hv + 0.009, f(0.019), f(0.027)); // flat lever, pointing to the hinge side
  }
}
