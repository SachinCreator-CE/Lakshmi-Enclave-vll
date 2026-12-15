/* The hero for walk mode: a man of about 1.74 m in a half-sleeve shirt, trousers and sneakers, built from simple
   three.js shapes (no download) and animated by code: a walk cycle driven by how far he has walked, leaning into a run,
   breathing when he stands. A generic figure, not modelled on anyone.
   A classic script like walk.js: walk.js calls window.createLakshmiHero(THREE) and gets
   { root, update(dt, speed, run), setOpacity(o) }. root's origin is at his feet; he faces -Z, like the camera. */
(function () {
  'use strict';

  window.createLakshmiHero = function createLakshmiHero(THREE) {
    const M = (color, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, alphaHash: true, ...extra }); // alphaHash: a dithered fade
    const mats = {
      skin: M('#8A5A3C', 0.6), hair: M('#17130F', 0.85), eye: M('#16110E', 0.3), white: M('#EDE8E0', 0.35),
      shirt: M('#9DB9D8', 0.85), cuff: M('#88A6C8', 0.85), button: M('#F1EFEA', 0.4),
      trousers: M('#2C323E', 0.8), belt: M('#1E1A17', 0.5), buckle: M('#B9B3A6', 0.3, { metalness: 0.8 }),
      shoe: M('#3A2A1F', 0.45), sole: M('#DCD6CA', 0.8), watch: M('#2B2B2D', 0.3, { metalness: 0.6 }),
    };
    const ALL = Object.values(mats);

    const SHADOWED = [];
    const add = (parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.scale.set(sx, sy, sz);
      const big = geo.boundingSphere || (geo.computeBoundingSphere(), geo.boundingSphere);
      if (big.radius * Math.max(sx, sy, sz) > 0.04) { m.castShadow = true; m.receiveShadow = true; SHADOWED.push(m); } // small details skip the shadow pass
      parent.add(m); return m;
    };
    const joint = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
    const cap = (r, len, seg = 14) => new THREE.CapsuleGeometry(r, len, 6, seg);
    const cyl = (rt, rb, h, seg = 18) => new THREE.CylinderGeometry(rt, rb, h, seg);
    const ball = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);

    // ---------------------------------------------------------------- body (metres; feet at y = 0, facing -Z)
    const HIP_Y = 0.96;
    const root = new THREE.Group(); root.name = 'Hero';
    const hips = joint(root, 0, HIP_Y, 0);
    const pelvis = add(hips, cap(0.115, 0.11), mats.trousers, 0, 0, 0, 1, 1, 0.78); pelvis.rotation.z = Math.PI / 2;
    add(hips, cyl(0.158, 0.158, 0.045, 24), mats.belt, 0, 0.085, 0, 1, 1, 0.74);
    add(hips, new THREE.BoxGeometry(0.045, 0.034, 0.012), mats.buckle, 0, 0.085, -0.118);

    const spine = joint(hips, 0, 0.08, 0);
    add(spine, cyl(0.195, 0.158, 0.44, 24), mats.shirt, 0, 0.22, 0, 1, 1, 0.62);            // shirt over the chest, tapering to the waist
    const shoulders = add(spine, cap(0.078, 0.25), mats.shirt, 0, 0.41, 0, 1, 1, 0.82); shoulders.rotation.z = Math.PI / 2;
    for (let k = 0; k < 4; k++) add(spine, ball(0.007, 8, 6), mats.button, 0, 0.36 - k * 0.09, -0.123 + k * 0.004);
    add(spine, cyl(0.064, 0.072, 0.04), mats.shirt, 0, 0.47, 0);                            // collar
    add(spine, cyl(0.05, 0.054, 0.1, 14), mats.skin, 0, 0.5, 0);                             // neck

    const head = joint(spine, 0, 0.52, 0);
    add(head, ball(0.1, 22, 16), mats.skin, 0, 0.075, -0.005, 0.86, 1.1, 0.98);
    const hair = add(head, new THREE.SphereGeometry(0.106, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.hair, 0, 0.083, 0.006, 0.88, 1.08, 1.0);
    hair.rotation.x = 0.55;                                                                  // tipped back: the hairline above the forehead, down to the nape behind
    add(head, cap(0.022, 0.01, 8), mats.skin, 0, 0.06, -0.097, 0.7, 1, 0.9).rotation.x = Math.PI / 2; // nose
    for (const s of [-1, 1]) {
      add(head, ball(0.022, 10, 8), mats.skin, s * 0.088, 0.07, 0.004, 0.45, 1, 0.8);        // ears
      add(head, ball(0.014, 12, 8), mats.white, s * 0.033, 0.088, -0.079, 1.1, 0.75, 0.6);   // eyes: whites and dark irises
      add(head, ball(0.0075, 10, 8), mats.eye, s * 0.033, 0.088, -0.0875);
      add(head, new THREE.BoxGeometry(0.03, 0.006, 0.01), mats.hair, s * 0.034, 0.108, -0.084); // brows
    }
    add(head, new THREE.BoxGeometry(0.046, 0.009, 0.012), mats.hair, 0, 0.037, -0.093);      // moustache

    // arms: half sleeves to the elbow, a watch on the left wrist
    const arms = [-1, 1].map(s => {
      const sh = joint(spine, s * 0.205, 0.405, 0);
      add(sh, cap(0.05, 0.17), mats.shirt, 0, -0.13, 0);
      add(sh, cyl(0.056, 0.058, 0.035), mats.cuff, 0, -0.255, 0);
      add(sh, cap(0.04, 0.1), mats.skin, 0, -0.22, 0);                                        // upper arm below the sleeve
      const el = joint(sh, 0, -0.3, 0);
      add(el, cap(0.037, 0.19), mats.skin, 0, -0.13, 0);
      if (s < 0) add(el, cyl(0.041, 0.041, 0.022), mats.watch, 0, -0.225, 0);
      const hand = joint(el, 0, -0.26, 0);
      add(hand, cap(0.033, 0.08), mats.skin, 0, -0.07, 0, 0.65, 1, 1.1);
      add(hand, cap(0.012, 0.03, 8), mats.skin, s * -0.02, -0.04, -0.022).rotation.z = s * 0.4; // thumb
      return { sh, el, s };
    });

    // legs
    const legs = [-1, 1].map(s => {
      const hip = joint(hips, s * 0.092, -0.03, 0);
      add(hip, cap(0.074, 0.3), mats.trousers, 0, -0.215, 0);
      const knee = joint(hip, 0, -0.43, 0);
      add(knee, cap(0.057, 0.32), mats.trousers, 0, -0.205, 0);
      add(knee, cyl(0.062, 0.066, 0.05), mats.trousers, 0, -0.39, 0);                        // hem
      const ankle = joint(knee, 0, -0.425, 0);
      add(ankle, cap(0.046, 0.17), mats.shoe, 0, -0.03, -0.045, 0.98, 0.85, 1).rotation.x = Math.PI / 2;
      add(ankle, new THREE.BoxGeometry(0.096, 0.022, 0.27), mats.sole, 0, -0.064, -0.047);
      return { hip, knee, ankle, s };
    });

    // ---------------------------------------------------------------- motion
    let phase = 0, t = 0, amp = 0, runAmt = 0;
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    function update(dt, speed, run) {
      t += dt;
      const wantAmp = clamp(speed / 1.1, 0, 1), wantRun = run ? clamp((speed - 1.6) / 1.2, 0, 1) : 0;
      amp += (wantAmp - amp) * (1 - Math.exp(-dt * 8));
      runAmt += (wantRun - runAmt) * (1 - Math.exp(-dt * 5));
      const r = runAmt, a = amp, stride = 1.35 + 0.95 * r;                                    // metres per full cycle (two steps)
      phase = (phase + speed * dt / stride * Math.PI * 2) % (Math.PI * 2);

      for (const L of legs) {
        const p = phase + (L.s < 0 ? 0 : Math.PI), swing = Math.max(0, Math.cos(p));
        const thigh = a * (0.42 + 0.16 * r) * Math.sin(p) + r * 0.16;                   // a run reaches forward more than back
        const knee = -(a * (0.1 + 0.12 * r + (0.72 + 0.95 * r) * Math.pow(swing, 1.3)) + 0.03);
        L.hip.rotation.set(thigh, 0, 0);
        L.knee.rotation.set(knee, 0, 0);
        L.ankle.rotation.set(-(thigh + knee) * 0.85 + a * 0.22 * Math.max(0, -Math.sin(p)) * (1 - swing), 0, 0);
      }
      for (const A of arms) {
        const p = phase + (A.s < 0 ? Math.PI : 0);                                           // each arm swings with the opposite leg
        const idle = (1 - a) * 0.03 * Math.sin(t * 1.1 + A.s);
        A.sh.rotation.set(a * (0.3 + 0.38 * r) * Math.sin(p) + idle - r * 0.1, 0, A.s * (0.075 + 0.05 * r));
        A.el.rotation.set(0.16 + 1.05 * r + a * 0.22 * Math.max(0, Math.sin(p)), 0, 0);
      }
      // the hips sit where the lower foot touches the floor (legs: hip 0.03 below the pelvis, thigh 0.43, shin 0.425;
      // sole 0.075 below the ankle, from 0.182 in front of it to 0.088 behind)
      let low = Infinity;
      for (const L of legs) {
        const th = L.hip.rotation.x, kn = th + L.knee.rotation.x, ft = kn + L.ankle.rotation.x;
        const sole = Math.min(-0.075 * Math.cos(ft) + 0.182 * Math.sin(ft), -0.075 * Math.cos(ft) - 0.088 * Math.sin(ft));
        low = Math.min(low, -0.03 - 0.43 * Math.cos(th) - 0.425 * Math.cos(kn) + sole);
      }
      hips.position.y = -low - r * 0.02;
      hips.rotation.set(0, -0.07 * a * Math.sin(phase), 0.025 * a * Math.sin(phase));
      const breathe = (1 - a) * Math.sin(t * 1.7);
      spine.rotation.set(-(0.035 * a + 0.2 * r) + breathe * 0.006, 0.1 * a * Math.sin(phase), 0);
      spine.scale.set(1 + breathe * 0.006, 1, 1 + breathe * 0.01);
      head.rotation.set(-spine.rotation.x * 0.7, -spine.rotation.y * 0.8, 0);
    }

    let opacity = 1;
    function setOpacity(o) {
      o = clamp(o, 0, 1);
      if (o === opacity) return;
      const was = opacity < 0.6; opacity = o;
      for (const m of ALL) m.opacity = o;
      if (was !== (o < 0.6)) for (const m of SHADOWED) m.castShadow = o >= 0.6;   // no solid shadow from a faded figure
      root.visible = o > 0.02;
    }

    update(0, 0, false);
    return { root, update, setOpacity };
  };
})();
