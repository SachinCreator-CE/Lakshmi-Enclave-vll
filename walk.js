/* Walk mode for preview.html: walk through the model at eye height.
   A classic script, not a module, so preview.html still opens straight from disk.
   preview.html passes in three.js, its scene and a few hooks (see createLakshmiWalk's ctx). */
(function () {
  'use strict';

  window.createLakshmiWalk = function createLakshmiWalk(ctx) {
    const { THREE, scene, camera, canvas, stages, meshes, roomTags, META, plans, hemi, hooks } = ctx;
    const $ = id => document.getElementById(id);
    const FT = 0.3048, LEVELS = META.levels, TOP = LEVELS.length - 1;
    const FLOOR0 = LEVELS[0].floor_m, FH = META.floor_to_floor_m;
    const SPOTS = (META.walk && META.walk.spots) || [], EYE = (META.walk && META.walk.eye_m) || 1.5;
    const RADIUS = 0.25, SIDE = 0.17, STEP_UP = 0.4, STEP_DOWN = 0.5; // body radius, jamb feelers, steps you can climb or drop
    const BODY = [0.45, 1.0, 1.75];                                    // heights of the forward feelers above the feet
    const WALK = 1.4, RUN = 3.0, GLIDE = 1.8, TURN = 1.7;              // m/s, rad/s
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const BOX = META.building_box_m;

    // ------------------------------------------------------------ what you can bump into
    // Every model mesh gets an invisible double-sided twin that shares its geometry and world matrix,
    // so rays hit walls from either side and the model's own materials stay untouched.
    const stageSet = new Set(stages);
    const partOf = o => { while (o.parent && !stageSet.has(o.parent)) o = o.parent; return o; };
    const solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const colliders = [];
    for (const m of meshes) {
      const part = partOf(m);
      m.userData.part = part.name;
      if (/^(footings|pedestals|plinth-beams)$/.test(part.name) || m.userData.built.name === 'Foliage') continue; // buried, or leaves
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const c = new THREE.Mesh(m.geometry, solid);
      c.matrixAutoUpdate = false; c.matrixWorld = m.matrixWorld;
      c.userData.level = part.userData.level;
      colliders.push(c);
    }
    let near = colliders; // the colliders of the current level and the ones next to it

    const rc = new THREE.Raycaster(), hits = [];
    const O = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
    function castAll(list, o, d, far) { rc.set(o, d); rc.near = 0; rc.far = far; hits.length = 0; rc.intersectObjects(list, false, hits); return hits; }
    const blocked = (o, d, far) => castAll(near, o, d, far).length > 0;
    const facesUp = h => h.face && N.copy(h.face.normal).transformDirection(h.object.matrixWorld).y > 0.5;
    function groundAt(x, feet, z, above = STEP_UP, below = STEP_DOWN, list = near) {
      O.set(x, feet + above, z);
      for (const h of castAll(list, O, DOWN, above + below)) if (facesUp(h)) return h.point.y;
      return null;
    }
    const levelAt = y => Math.max(0, Math.min(TOP, Math.floor((y - FLOOR0 + 0.6) / FH)));

    // ------------------------------------------------------------ state
    const pos = new THREE.Vector3();         // feet
    let active = false, level = -1, yaw = 0, pitch = 0, vx = 0, vz = 0, eyeY = 0, bob = 0, labelsDue = 0, glide = null;
    const keys = Object.create(null), joy = { id: null, f: 0, t: 0 };

    // ------------------------------------------------------------ the hero (hero.js)
    // In hero view you see him walk, from behind and over his right shoulder; the camera pulls in when a wall or a
    // ceiling is in the way, and he fades out when it gets too close. Eye view is the plain walk camera at eye height.
    const HERO = window.createLakshmiHero ? window.createLakshmiHero(THREE) : null;
    const CAM_BACK = 2.3, CAM_UP = 0.05, CAM_SIDE = 0.28, HEAD = 1.55;
    const T = new THREE.Vector3(), R = new THREE.Vector3(), VIEW_PITCH = -0.16;
    let third = !!HERO, heroYaw = 0, feetY = 0, camDist = CAM_BACK, lift = 0;
    const LIFTS = [0, 0.25, 0.5, 0.75, 1.0];                            // how far the camera may climb (radians) to keep him in view in small rooms
    const PP_MIN = -1.4;                                                // never tip the camera past this (straight down is -1.57)
    const camDir = (el, out, from = pitch) => {                         // from his head back to the camera, at pitch `from` less el
      const pp = Math.max(PP_MIN, from - el), cp = Math.cos(pp), side = CAM_SIDE * (1 - el);
      return out.set(Math.sin(yaw) * cp * CAM_BACK + Math.cos(yaw) * side, -Math.sin(pp) * CAM_BACK + CAM_UP, Math.cos(yaw) * cp * CAM_BACK - Math.sin(yaw) * side);
    };
    const clearance = dir => { const want = dir.length(); dir.divideScalar(want); const h = castAll(near, T, dir, want + 0.3)[0]; return h ? Math.max(0.2, h.distance - 0.3) : want; };
    if (HERO) { HERO.root.visible = false; scene.add(HERO.root); }
    const heroBtn = $('heroBtn');
    function setThird(on) {
      third = !!HERO && on;
      heroYaw = yaw; feetY = pos.y; camDist = CAM_BACK; lift = 0;
      if (HERO) { HERO.setOpacity(1); HERO.root.visible = active && third; }
      if (heroBtn) heroBtn.setAttribute('aria-pressed', String(third));
      if (active) say(coarse ? (third ? 'Hero view' : 'Eye view') : third ? 'Hero view · V for eye view' : 'Eye view · V for hero view', 1800);
    }
    if (heroBtn) { if (HERO) heroBtn.addEventListener('click', () => setThird(!third)); else heroBtn.hidden = true; }

    // One axis at a time, so you slide along walls. Feelers at three heights stop you at walls, rails and low beams;
    // two more at the sides catch door jambs. Returns 1 (moved), 0 (blocked), or, when only one side feeler is blocked,
    // the sideways step {nx, nz} that would take you into the opening.
    function tryMove(ax, az, dist) {
      D.set(ax, 0, az);
      const reach = RADIUS + dist;
      for (const h of BODY) { O.set(pos.x, pos.y + h, pos.z); if (blocked(O, D, reach)) return 0; }
      O.set(pos.x + az * SIDE, pos.y + 1.0, pos.z + ax * SIDE); const sa = blocked(O, D, reach);
      O.set(pos.x - az * SIDE, pos.y + 1.0, pos.z - ax * SIDE); const sb = blocked(O, D, reach);
      if (sa && sb) return 0;
      if (sa || sb) { const k = sa ? -1 : 1; return { nx: az * k, nz: ax * k }; }
      const nx = pos.x + ax * dist, nz = pos.z + az * dist, g = groundAt(nx, pos.y, nz);
      if (g === null) return 0; // a drop, or the edge of the site: stay put rather than fall
      pos.set(nx, g, nz);
      return 1;
    }
    function move(mx, mz) {
      const rx = Math.abs(mx) > 1e-5 ? tryMove(Math.sign(mx), 0, Math.abs(mx)) : 1;
      const rz = Math.abs(mz) > 1e-5 ? tryMove(0, Math.sign(mz), Math.abs(mz)) : 1;
      // A jamb on one side: step sideways into the doorway, unless that would undo the other axis's move (sliding in past a jamb).
      if (rx.nz && !(rz === 1 && Math.sign(mz) === -rx.nz)) tryMove(0, rx.nz, Math.min(Math.abs(mx), 0.03));
      if (rz.nx && !(rx === 1 && Math.sign(mx) === -rz.nx)) tryMove(rz.nx, 0, Math.min(Math.abs(mz), 0.03));
      return [rx === 1, rz === 1];
    }

    // A spot to stand on near (x, z): on a floor, not inside a wall, clear of walls by the body radius.
    const AROUND = [[0, 0]];
    for (const r of [0.35, 0.7]) for (let i = 0; i < 8; i++) AROUND.push([r * Math.cos(i * Math.PI / 4), r * Math.sin(i * Math.PI / 4)]);
    const AXES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    function standAt(x, z, floorY, above, below) {
      const save = near; near = colliders;
      try {
        for (const [ox, oz] of AROUND) {
          const p = new THREE.Vector3(x + ox, 0, z + oz);
          let g = groundAt(p.x, floorY, p.z, above, below); if (g === null) continue;
          p.y = g;
          for (let pass = 0; pass < 3; pass++) {   // push away from anything closer than the body radius
            let pushed = false;
            for (const [ax, az] of AXES) {
              D.set(ax, 0, az); O.set(p.x, p.y + 1.0, p.z);
              const h = castAll(colliders, O, D, RADIUS + 0.03)[0];
              if (h) { const k = RADIUS + 0.03 - h.distance; p.x -= ax * k; p.z -= az * k; pushed = true; }
            }
            if (!pushed) break;
          }
          let clear = true;
          for (const [ax, az] of AXES) { D.set(ax, 0, az); O.set(p.x, p.y + 1.0, p.z); if (castAll(colliders, O, D, RADIUS - 0.04).length) { clear = false; break; } }
          if (!clear) continue;
          g = groundAt(p.x, p.y, p.z, 0.3, 0.6); if (g === null) continue;
          p.y = g;
          return p;
        }
        return null;
      } finally { near = save; }
    }

    // ------------------------------------------------------------ levels, labels, map
    // A room's reach: half its longer side from the label (sizes read like 12'9" x 15'0"), so the status names
    // the room you are in, not the nearest label you can see through a doorway.
    const reachOf = size => {
      const d = String(size || '').match(/\d+'\s*\d*/g) || [];
      const ft = d.map(s => { const [f, i] = s.split("'"); return +f + (+i || 0) / 12; });
      return ft.length ? Math.max(...ft) / 2 * FT + 0.3 : 1.2;
    };
    const tags = roomTags.map((t, i) => {
      const r = META.rooms[i];
      return { t, y0: t.position.y, level: r.level, name: r.name.replace(/\s*\d+'.*$/, '').trim(), reach: reachOf(r.size) };
    });
    function setLevel(k) {
      level = k;
      near = colliders.filter(c => c.userData.level === undefined || Math.abs(c.userData.level - k) <= 1);
      for (const r of tags) { r.t.visible = false; r.t.position.y = (LEVELS[r.level] ? LEVELS[r.level].floor_m : r.y0) + 1.95; }
      setMap();
      labelsDue = 0;
    }
    const inside = () => pos.x > BOX.min[0] && pos.x < BOX.max[0] && pos.z > BOX.min[2] && pos.z < BOX.max[2];
    function updateLabels() {
      let best = null, bd = Infinity;
      for (const r of tags) {
        let vis = false;
        if (r.level === level) {
          const d = r.t.position.distanceTo(camera.position);
          if (d < 12) { D.subVectors(r.t.position, camera.position).normalize(); vis = castAll(near, camera.position, D, d - 0.15).length === 0; }
          const score = Math.hypot(r.t.position.x - pos.x, r.t.position.z - pos.z) / r.reach; // under 1: inside that room's reach
          if (vis && score < 1 && score < bd) { bd = score; best = r; }
        }
        r.t.visible = vis;
      }
      const lv = LEVELS[level].name;
      where.textContent = level === 0 && !inside() ? 'Outside' : best && level < TOP ? `${lv} · ${best.name}` : lv;
    }

    const mini = $('mini'), miniPlan = $('miniPlan'), miniCap = $('miniCap'), where = $('walkWhere');
    let mapKey = null, mapSvg = null, me = null;
    function setMap() {
      const key = level === 0 ? 'stilt' : 'typical';
      if (key !== mapKey) {
        mapKey = key; miniPlan.innerHTML = (plans && plans[key]) || '';
        mapSvg = miniPlan.querySelector('svg'); me = null;
        if (mapSvg) {
          mapSvg.removeAttribute('aria-labelledby'); mapSvg.setAttribute('aria-hidden', 'true');
          mapSvg.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
          me = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          me.setAttribute('class', 'me');
          me.innerHTML = '<path d="M0 0 L62 -34 A71 71 0 0 1 62 34 Z" style="fill:#b5542c;fill-opacity:.28;stroke:none"/>'
            + '<circle r="10" style="fill:#b5542c;stroke:#fff;stroke-width:4"/>';
          mapSvg.appendChild(me);
        }
      }
      mini.classList.toggle('above', level === TOP);
      miniCap.textContent = level === TOP ? 'Terrace · plan of the floor below' : LEVELS[level].name;
    }
    function updateMap() {
      if (!me) return;
      const a = Math.atan2(-Math.cos(yaw), -Math.sin(yaw)) * 180 / Math.PI; // facing direction in plan coordinates
      me.setAttribute('transform', `translate(${(pos.x / FT * 12).toFixed(1)} ${(pos.z / FT * 12).toFixed(1)}) rotate(${a.toFixed(1)})`);
    }
    mini.addEventListener('click', e => {
      if (!active || !mapSvg) return;
      const m = mapSvg.getScreenCTM(); if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      const lf = LEVELS[level].floor_m, spot = standAt(p.x / 12 * FT, p.y / 12 * FT, lf, 1.5, 1.2);
      if (spot) jump(() => { place(spot); });
      else say('No floor to stand on there');
    });
    $('mapBtn').addEventListener('click', () => {
      const on = mini.classList.toggle('off');
      $('mapBtn').setAttribute('aria-pressed', String(!on));
    });

    // ------------------------------------------------------------ marker for click-to-walk
    const marker = new THREE.Group();
    marker.add(new THREE.Mesh(new THREE.CircleGeometry(0.2, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false })));
    marker.add(new THREE.Mesh(new THREE.RingGeometry(0.15, 0.2, 40), new THREE.MeshBasicMaterial({ color: '#b5542c', transparent: true, opacity: 0.95, depthWrite: false })));
    marker.children.forEach(m => { m.rotation.x = -Math.PI / 2; m.renderOrder = 3; m.material.depthTest = false; }); // over the hero too
    marker.visible = false; scene.add(marker);
    const showMarker = p => { if (p) marker.position.set(p.x, p.y + 0.015, p.z); marker.visible = !!p; };

    const ndc = new THREE.Vector2();
    function pick(cx, cy) {
      const r = canvas.getBoundingClientRect();
      ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, camera); rc.near = 0; rc.far = 40; hits.length = 0;
      rc.intersectObjects(colliders, false, hits);
      return hits[0] || null;
    }
    // Where a click would take you: a floor on this level, or the spot just in front of a wall.
    function targetAt(cx, cy) {
      const h = pick(cx, cy); if (!h) return null;
      if (facesUp(h) && rc.ray.direction.y < 0) return Math.abs(h.point.y - pos.y) < 1.7 ? h.point.clone() : null;
      const d = new THREE.Vector3(rc.ray.direction.x, 0, rc.ray.direction.z);
      if (d.lengthSq() < 1e-6) return null;
      d.normalize();
      const p = h.point.clone().addScaledVector(d, -0.45);
      if (Math.abs(p.y - (pos.y + EYE)) > 2.2) return null;
      p.y = pos.y;
      return p;
    }
    function walkTo(p) { glide = { x: p.x, z: p.z, t: 0, lx: pos.x, lz: pos.z }; showMarker(p); hideHintSoon(); }

    // ------------------------------------------------------------ look, click, keys, pad
    let drag = null, hoverQueued = false, hx = 0, hy = 0;
    const lookRate = () => (camera.fov * Math.PI / 180) / Math.max(1, canvas.clientHeight) * 1.15; // the view follows the finger
    canvas.addEventListener('pointerdown', e => {
      if (!active || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false };
      canvas.classList.add('grabbing');
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    });
    canvas.addEventListener('pointermove', e => {
      if (!active) return;
      if (drag && e.pointerId === drag.id) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.x = e.clientX; drag.y = e.clientY;
        if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) { drag.moved = true; showMarker(null); hideHintSoon(); }
        if (drag.moved) { const k = lookRate(); yaw += dx * k; pitch = Math.max(-1.25, Math.min(1.25, pitch + dy * k)); }
      } else if (!drag && e.pointerType === 'mouse') {
        hx = e.clientX; hy = e.clientY;
        if (!hoverQueued) { hoverQueued = true; requestAnimationFrame(() => { hoverQueued = false; if (active && !drag && !glide) showMarker(targetAt(hx, hy)); }); }
      }
    });
    const endDrag = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const click = !drag.moved && performance.now() - drag.t < 450 && e.type === 'pointerup';
      drag = null; canvas.classList.remove('grabbing');
      if (click) { const p = targetAt(e.clientX, e.clientY); if (p) walkTo(p); }
    };
    canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', () => { if (active && !glide) showMarker(null); });

    const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
    addEventListener('keydown', e => {
      if (!active) return;
      if (e.code === 'Escape') { e.preventDefault(); exit(); return; }
      if (e.code === 'KeyV' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !(e.target && e.target.closest && e.target.closest('select, input, textarea'))) { e.preventDefault(); setThird(!third); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || !MOVE.has(e.code)) return;
      if (e.target && e.target.closest && e.target.closest('select, input, textarea')) return;
      keys[e.code] = true; e.preventDefault();
      if (!e.code.startsWith('Shift')) { glide = null; showMarker(null); hideHintSoon(); }
    });
    addEventListener('keyup', e => { keys[e.code] = false; });
    addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

    // Touch pad: up and down walk, left and right turn.
    const pad = $('joy'), knob = $('joyKnob');
    function padAt(e) {
      const r = pad.getBoundingClientRect(), R = r.width / 2 - 20;
      let x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2);
      const L = Math.hypot(x, y); if (L > R) { x *= R / L; y *= R / L; }
      knob.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const dz = v => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
      joy.f = -dz(y / R); joy.t = -dz(x / R);
    }
    const padEnd = e => { if (e.pointerId !== joy.id) return; joy.id = null; joy.f = joy.t = 0; knob.style.transform = ''; };
    const capture = (el, id) => { try { el.setPointerCapture(id); } catch (err) { /* pointer already gone: nothing to capture */ } };
    pad.addEventListener('pointerdown', e => { if (!active) return; e.preventDefault(); joy.id = e.pointerId; glide = null; showMarker(null); hideHintSoon(); padAt(e); capture(pad, e.pointerId); });
    pad.addEventListener('pointermove', e => { if (e.pointerId === joy.id) padAt(e); });
    pad.addEventListener('pointerup', padEnd); pad.addEventListener('pointercancel', padEnd);

    // ------------------------------------------------------------ places to go
    const goSel = $('walkGo');
    goSel.append(new Option('Go to…', ''));
    SPOTS.forEach((s, i) => goSel.append(new Option(s.name, String(i))));
    goSel.addEventListener('change', () => { const i = goSel.value; goSel.value = ''; if (i !== '') toSpot(+i); goSel.blur(); });
    $('walkExit').addEventListener('click', () => exit());

    const fade = $('fade');
    function jump(fn) {
      if (reduce) { fn(); return; }
      fade.classList.add('on');
      setTimeout(() => { fn(); requestAnimationFrame(() => fade.classList.remove('on')); }, 190);
    }
    function place(p, faceYaw) {
      pos.copy(p); vx = vz = 0; glide = null; showMarker(null);
      if (faceYaw !== undefined) { yaw = faceYaw; pitch = third ? VIEW_PITCH : -0.04; }
      eyeY = pos.y + EYE; heroYaw = yaw; feetY = pos.y; camDist = CAM_BACK; lift = 0;
      const k = levelAt(pos.y); if (k !== level) setLevel(k); else labelsDue = 0;
    }
    function toSpot(i) {
      const s = SPOTS[i]; if (!s) return;
      const p = standAt(s.pos[0], s.pos[2], s.pos[1], 0.3, 0.6) || new THREE.Vector3(...s.pos);
      jump(() => place(p, s.yaw));
    }

    // ------------------------------------------------------------ hints
    const hint = $('walkHint');
    let hintTimer = 0;
    function say(text, ms = 2600) { hint.textContent = text; hint.classList.add('on'); clearTimeout(hintTimer); hintTimer = setTimeout(() => hint.classList.remove('on'), ms); }
    function hideHintSoon() { if (hint.classList.contains('on')) { clearTimeout(hintTimer); hintTimer = setTimeout(() => hint.classList.remove('on'), 1200); } }

    // ------------------------------------------------------------ finishes while walking
    // Raw concrete reads as unfinished indoors: soffits and beams become white plaster, stair concrete becomes granite.
    const plaster = new THREE.MeshStandardMaterial({ name: 'Plaster', color: '#F1EEE8', roughness: 0.95, emissive: '#F1EEE8', emissiveIntensity: 0.16 }); // a touch of glow stands in for bounced light
    const granite = new THREE.MeshStandardMaterial({ name: 'Granite', color: '#6F6A66', roughness: 0.45 });
    const swapped = [], saved = {};
    function dressUp(on) {
      if (!on) { for (const m of swapped) m.material = m.userData.built; swapped.length = 0; return; }
      for (const m of meshes) {
        if (m.userData.built.name !== 'Concrete') continue;
        const mat = /^(frame-L|headroom)/.test(m.userData.part) ? plaster : /^stairs-L/.test(m.userData.part) ? granite : null;
        if (mat) { m.material = mat; swapped.push(m); }
      }
    }

    // ------------------------------------------------------------ enter, exit, step
    // Field of view by screen shape: 70 degrees tall on a phone held upright; on a wide screen about 79 degrees across,
    // which looks like the walk-through video instead of a fish-eye.
    const walkFov = () => { const a = innerWidth / Math.max(1, innerHeight); return a <= 1 ? 70 : Math.min(70, Math.max(50, 2 * Math.atan(Math.tan(37 * Math.PI / 180) / a) * 180 / Math.PI)); };
    addEventListener('resize', () => { if (active) { camera.fov = walkFov(); camera.updateProjectionMatrix(); } });
    function enter(i = Math.max(0, SPOTS.findIndex(s => /lobby/i.test(s.name)))) {
      if (active || !SPOTS.length) return;
      hooks.beforeEnter();
      scene.updateMatrixWorld(true);
      Object.assign(saved, { fov: camera.fov, near: camera.near, hemi: hemi.intensity, ground: hemi.groundColor.clone(), env: scene.environmentIntensity });
      camera.fov = walkFov(); camera.near = 0.05; camera.updateProjectionMatrix();
      hemi.intensity = 1.45; hemi.groundColor.set('#e8e1d6'); scene.environmentIntensity = 0.8; // light bounced off floors lifts the ceilings
      dressUp(true);
      active = true; document.body.classList.add('walking');
      level = -1;
      const s = SPOTS[i] || SPOTS[0];
      place(standAt(s.pos[0], s.pos[2], s.pos[1], 0.3, 0.6) || new THREE.Vector3(...s.pos), s.yaw);
      update(0);
      if (HERO) { HERO.setOpacity(1); HERO.root.visible = third; }
      say(coarse ? 'Drag to look around · use the pad to walk · tap the floor to walk there' + (HERO ? ' · Hero view switches to eye view' : '')
        : 'Drag to look around · W A S D or the arrow keys to walk · Shift to run · click the floor to walk there · V switches hero and eye view · Esc to leave', 9000);
    }
    function exit() {
      if (!active) return;
      active = false; document.body.classList.remove('walking');
      for (const k in keys) keys[k] = false;
      glide = null; drag = null; joy.id = null; joy.f = joy.t = 0; knob.style.transform = '';
      showMarker(null); hint.classList.remove('on'); canvas.classList.remove('grabbing');
      dressUp(false);
      if (HERO) HERO.root.visible = false;
      camera.fov = saved.fov; camera.near = saved.near; camera.updateProjectionMatrix();
      hemi.intensity = saved.hemi; hemi.groundColor.copy(saved.ground); scene.environmentIntensity = saved.env;
      for (const r of tags) { r.t.position.y = r.y0; r.t.visible = false; }
      level = -1;
      hooks.afterExit();
    }

    function update(dt) {
      if (!active) return;
      dt = Math.min(dt, 0.05);
      let f = 0, s = 0, t = 0;
      if (keys.KeyW || keys.ArrowUp) f += 1;
      if (keys.KeyS || keys.ArrowDown) f -= 1;
      if (keys.KeyD) s += 1;
      if (keys.KeyA) s -= 1;
      if (keys.ArrowLeft || keys.KeyQ) t += 1;
      if (keys.ArrowRight || keys.KeyE) t -= 1;
      f += joy.f; t += joy.t;
      yaw += Math.max(-1, Math.min(1, t)) * TURN * dt;

      let wx = 0, wz = 0;
      if (glide) {
        const dx = glide.x - pos.x, dz = glide.z - pos.z, d = Math.hypot(dx, dz);
        if (d < 0.08) { glide = null; showMarker(null); }
        else {
          const sp = Math.min(GLIDE, d * 2.2 + 0.25);
          wx = dx / d * sp; wz = dz / d * sp;
          glide.t += dt;
          if (glide.t > 0.5) { // stuck against something: give up
            if (Math.hypot(pos.x - glide.lx, pos.z - glide.lz) < 0.05) { glide = null; showMarker(null); wx = wz = 0; }
            else Object.assign(glide, { t: 0, lx: pos.x, lz: pos.z });
          }
        }
      } else {
        const len = Math.hypot(f, s); if (len > 1) { f /= len; s /= len; }
        const sp = keys.ShiftLeft || keys.ShiftRight ? RUN : WALK, sn = Math.sin(yaw), cs = Math.cos(yaw);
        wx = (-sn * f + cs * s) * sp; wz = (-cs * f - sn * s) * sp;
      }
      const a = 1 - Math.exp(-dt * 10);
      vx += (wx - vx) * a; vz += (wz - vz) * a;
      const px = pos.x, pz = pos.z;
      const [okx, okz] = move(vx * dt, vz * dt);
      const moved = dt > 0 ? Math.hypot(pos.x - px, pos.z - pz) / dt : 0;
      if (!okx) vx *= 0.5;
      if (!okz) vz *= 0.5;

      const k = levelAt(pos.y); if (k !== level) setLevel(k);
      eyeY += (pos.y + EYE - eyeY) * (1 - Math.exp(-dt * 12));
      const sp = Math.hypot(vx, vz);
      if (third) {
        feetY += (pos.y - feetY) * (1 - Math.exp(-dt * 14));       // steps up and down are smoothed, as for the eye
        if (moved > 0.1) { let d = Math.atan2(-vx, -vz) - heroYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); heroYaw += d * (1 - Math.exp(-dt * 9)); }
        HERO.root.position.set(pos.x, feetY, pos.z); HERO.root.rotation.y = heroYaw;
        HERO.update(dt, moved, !!(keys.ShiftLeft || keys.ShiftRight));
        // Behind him along the view, over his right shoulder. In a small room the camera climbs (looking down on him)
        // until it has about 1.4 m of clear space, then is pulled in to just short of anything still in the way.
        T.set(pos.x, feetY + HEAD, pos.z);
        // The climb is judged from the default view pitch, not the one you dragged to, so looking up and down
        // always tilts the view the way you drag; with reduced motion the camera goes straight to its place.
        let goal = LIFTS[LIFTS.length - 1], best = -1;
        for (const el of LIFTS) { const c = clearance(camDir(el, D, VIEW_PITCH)); if (c >= 1.4) { goal = el; break; } if (c > best + 0.05) { best = c; goal = el; } }
        lift = reduce ? goal : lift + (goal - lift) * (1 - Math.exp(-dt * (goal > lift ? 6 : 2)));
        const room = clearance(camDir(lift, D));                         // D is now the unit direction
        camDist = reduce || room < camDist ? room : camDist + (room - camDist) * (1 - Math.exp(-dt * 3));
        camera.position.copy(T).addScaledVector(D, camDist);
        // keep the lens clear of a wall alongside (the ray above runs nearly parallel to it)
        R.set(Math.cos(yaw), 0, -Math.sin(yaw));
        for (const k of [1, -1]) { R.multiplyScalar(k); const h = castAll(near, camera.position, R, 0.18)[0]; if (h) camera.position.addScaledVector(R, h.distance - 0.18); R.multiplyScalar(k); }
        HERO.setOpacity((camDist - 0.7) / 0.25);
      } else {
        if (!reduce && sp > 0.15) bob += dt * sp * 9.6;
        camera.position.set(pos.x, eyeY + (reduce ? 0 : Math.sin(bob) * 0.014 * Math.min(1, sp / WALK)), pos.z);
      }
      camera.rotation.set(third ? Math.max(PP_MIN, pitch - lift * 0.85) : pitch, yaw, 0, 'YXZ');

      labelsDue -= dt;
      if (labelsDue <= 0) { labelsDue = 0.25; updateLabels(); }
      updateMap();
    }

    return {
      enter, exit, update, toSpot,
      glideTo(x, z) { if (active) walkTo(new THREE.Vector3(x, pos.y, z)); },       // metres, for scripted tours and tests
      view(y, p = pitch) { yaw = y; pitch = Math.max(-1.25, Math.min(1.25, p)); },
      get active() { return active; },
      get third() { return third; },
      setThird,
      get state() { return { pos: pos.toArray(), yaw, pitch, level, gliding: !!glide, third, heroYaw, camDist, lift }; },
    };
  };
})();
