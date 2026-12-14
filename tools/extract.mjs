import { fileURLToPath } from 'node:url';
// Extract walls, openings and labels from the Lakshmi Enclave plans into plot feet (origin = rear-left plot corner, x right, y toward road).
import { writeFileSync } from 'node:fs';
import { loadDwg } from './lib/load.mjs';
import { flatten, cleanText } from './lib/geom.mjs';
import { DWG_FILE, REG } from './lib/regions.mjs';
const FILE = process.argv[2] || DWG_FILE, OUT = process.argv[3] || fileURLToPath(new URL('../data/house.raw.json', import.meta.url));
const db = await loadDwg(FILE);
const TH = [0.5, 1 / 3]; // 6" and 4" walls, in feet
const tol = 0.035;
const r3 = v => Math.round(v * 1000) / 1000;
// A door swing arc as the circle through its first, middle and last points: centre = hinge, radius = leaf, plus both ends.
const arcOf = P => { const a = P[0], b = P[P.length >> 1], c = P[P.length - 1], q = p => p[0] ** 2 + p[1] ** 2; const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-9) return null; const x = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, y = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d; return { c: [r3(x), r3(y)], r: r3(Math.hypot(a[0] - x, a[1] - y)), ends: [a.map(r3), c.map(r3)] }; };
const result = { units: 'ft', axes: 'x right, y from rear plot edge toward road', source: FILE.split('/').pop(), plot: { polygon: [[0, 0], [30.3333, 0], [30.3333, 41], [-0.3333, 40.0]] }, floors: {} };
for (const [name, R] of Object.entries(REG)) {
  const T = ([x, y]) => [(x - R.origin[0]) / 12, (R.origin[1] - y) / 12];
  const prims = flatten(db, R.box);
  const inPlot = ([x, y]) => x > -0.6 && x < 30.95 && y > -0.6 && y < 41.3;
  // ---- axis-aligned segments on layer 0
  const segs = [];
  const arcs = [];
  for (const p of prims) {
    if (p.kind !== 'poly' || p.layer !== '0') continue;
    const P = p.pts.map(T);
    if (p.src === 'ARC') { arcs.push(P); continue; }
    if (p.src === 'CIRCLE' || p.src === 'ELLIPSE') continue;
    const n = P.length - 1 + (p.closed ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      if (!inPlot(a) || !inPlot(b)) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (Math.hypot(dx, dy) < 0.12) continue;
      if (Math.abs(dy) < 0.03) segs.push({ o: 'h', c: (a[1] + b[1]) / 2, s: Math.min(a[0], b[0]), e: Math.max(a[0], b[0]) });
      else if (Math.abs(dx) < 0.03) segs.push({ o: 'v', c: (a[0] + b[0]) / 2, s: Math.min(a[1], b[1]), e: Math.max(a[1], b[1]) });
    }
  }
  // drop the plot boundary itself (top edge y=0, right edge x=30.333, slanted ones already non-axis)
  const segs2 = segs.filter(s => !(s.o === 'h' && Math.abs(s.c) < 0.05) && !(s.o === 'v' && Math.abs(s.c - 30.3333) < 0.05));
  // ---- merge collinear
  const lines = [];
  for (const o of ['h', 'v']) {
    const S = segs2.filter(s => s.o === o).sort((a, b) => a.c - b.c || a.s - b.s);
    const groups = [];
    for (const s of S) { const g = groups.find(g => Math.abs(g.c - s.c) < 0.012); if (g) g.items.push(s); else groups.push({ c: s.c, items: [s] }); }
    for (const g of groups) { const it = g.items.sort((a, b) => a.s - b.s); let cur = { ...it[0] }; for (const s of it.slice(1)) { if (s.s <= cur.e + 0.02) cur.e = Math.max(cur.e, s.e); else { lines.push({ o, c: g.c, s: cur.s, e: cur.e }); cur = { ...s }; } } lines.push({ o, c: g.c, s: cur.s, e: cur.e }); }
  }
  // ---- pair faces into wall bands (thick first)
  let bands = [];
  for (const t of TH) {
    for (const o of ['h', 'v']) {
      const L = lines.filter(l => l.o === o);
      for (const a of L) for (const b of L) {
        const d = b.c - a.c; if (Math.abs(d - t) > tol) continue;
        const s = Math.max(a.s, b.s), e = Math.min(a.e, b.e); if (e - s < 0.15) continue;
        // skip if inside an existing thicker band
        const inside = bands.some(B => B.o === o && B.t > t + 0.01 && a.c >= B.c0 - tol && b.c <= B.c1 + tol && Math.min(e, B.e) - Math.max(s, B.s) > 0.05);
        if (inside) continue;
        bands.push({ o, c0: a.c, c1: b.c, s, e, t });
      }
    }
  }

  // merge collinear bands with the same faces, bridging small junction gaps (< 0.8 ft)
  const merged = [];
  for (const b of bands.sort((p, q) => p.o.localeCompare(q.o) || p.c0 - q.c0 || p.s - q.s)) {
    const m = merged.find(m => m.o === b.o && Math.abs(m.c0 - b.c0) < 0.02 && Math.abs(m.c1 - b.c1) < 0.02 && b.s <= m.e + 0.8);
    if (m) m.e = Math.max(m.e, b.e); else merged.push({ ...b });
  }
  bands = merged.map((b, i) => ({ ...b, id: i }));
  const mid = b => (b.c0 + b.c1) / 2;
  // perpendicular band q "closes" the line of band b at coordinate along b's axis
  const crosses = (q, b) => q.o !== b.o && q.s <= mid(b) + 0.12 && q.e >= mid(b) - 0.12;
  // ---- openings
  const openings = [];
  const innerLines = (o, c0, c1, s, e) => lines.filter(l => l.o === o && l.c > c0 + 0.04 && l.c < c1 - 0.04 && Math.min(l.e, e) - Math.max(l.s, s) > 0.3).map(l => [Math.max(l.s, s), Math.min(l.e, e)]);
  const unionIv = IL => { if (!IL.length) return []; IL.sort((p, q) => p[0] - q[0]); let cur = [...IL[0]]; const U = []; for (const iv of IL.slice(1)) { if (iv[0] <= cur[1] + 0.05) cur[1] = Math.max(cur[1], iv[1]); else { U.push(cur); cur = [...iv]; } } U.push(cur); return U; };
  for (const b of bands) for (const [s, e] of unionIv(innerLines(b.o, b.c0, b.c1, b.s, b.e))) if (e - s > 0.6) openings.push({ kind: 'window', o: b.o, c0: b.c0, c1: b.c1, s, e, hosts: [b.id], via: 'frame-in-band' });
  const arcCover = (o, c, g0, g1) => { const iv = []; for (const P of arcs) { const xs = P.map(p => o === 'h' ? p[0] : p[1]), ys = P.map(p => o === 'h' ? p[1] : p[0]); if (Math.min(...ys.map(y => Math.abs(y - c))) > 0.6) continue; const lo = Math.max(Math.min(...xs), g0), hi = Math.min(Math.max(...xs), g1); if (hi > lo) iv.push([lo, hi]); } return unionIv(iv).reduce((m, [a, b]) => m + b - a, 0); };
  const classify = (o, c0, c1, g0, g1) => { const w = g1 - g0; const ac = arcCover(o, (c0 + c1) / 2, g0, g1); const fc = unionIv(innerLines(o, c0, c1, g0, g1)).reduce((m, [a, b]) => m + b - a, 0); return ac > w * 0.55 ? 'door' : fc > w * 0.6 ? 'window' : 'opening'; };
  // gaps after each band end: up to the next collinear band or a perpendicular band that closes the line
  for (const b of bands) {
    let best = null;
    for (const q of bands) {
      if (q === b) continue;
      if (q.o === b.o && Math.abs(q.c0 - b.c0) < 0.02 && Math.abs(q.c1 - b.c1) < 0.02 && q.s > b.e + 0.05) { const g = q.s - b.e; if (!best || g < best.g) best = { g, to: q.s, q }; }
      else if (crosses(q, b) && q.c0 > b.e + 0.05) { const g = q.c0 - b.e; if (!best || g < best.g) best = { g, to: q.c0, q }; }
    }
    if (best && best.g >= 0.9 && best.g <= 6.5) openings.push({ kind: classify(b.o, b.c0, b.c1, b.e, best.to), o: b.o, c0: b.c0, c1: b.c1, s: b.e, e: best.to, hosts: [b.id, best.q.id], via: 'gap' });
  }
  // gaps before a band start that are closed by a perpendicular band (the forward pass covers collinear pairs)
  for (const b of bands) {
    let best = null;
    for (const q of bands) { if (crosses(q, b) && q.c1 < b.s - 0.05) { const g = b.s - q.c1; if (!best || g < best.g) best = { g, to: q.c1, q }; } }
    for (const q of bands) { if (q !== b && q.o === b.o && Math.abs(q.c0 - b.c0) < 0.02 && Math.abs(q.c1 - b.c1) < 0.02 && q.e < b.s - 0.05 && (!best || b.s - q.e < best.g)) best = null; }
    if (best && best.g >= 0.9 && best.g <= 6.5 && !openings.some(op => op.o === b.o && Math.abs(op.c0 - b.c0) < 0.02 && Math.abs(op.e - b.s) < 0.05)) openings.push({ kind: classify(b.o, b.c0, b.c1, best.to, b.s), o: b.o, c0: b.c0, c1: b.c1, s: best.to, e: b.s, hosts: [b.id, best.q.id], via: 'gap-start' });
  }
  // ---- extend band ends into the perpendicular bands they meet (fills corners and T-junctions)
  for (const b of bands) {
    for (const q of bands) {
      if (!crosses(q, b)) continue;
      if (q.c0 >= b.e - 0.05 && q.c0 - b.e < 0.75) b.e = Math.max(b.e, q.c1);
      if (q.c1 <= b.s + 0.05 && b.s - q.c1 < 0.75) b.s = Math.min(b.s, q.c0);
    }
  }
  // ---- keep only the connected wall network (drops hob, TV unit and other furniture drawn on layer 0)
  const par = bands.map((_, i) => i); const f = i => par[i] === i ? i : (par[i] = f(par[i])); const join = (a, b) => { par[f(a)] = f(b); };
  const touch = (a, b) => { const ax = a.o === 'h' ? [a.s, a.e, a.c0, a.c1] : [a.c0, a.c1, a.s, a.e], bx = b.o === 'h' ? [b.s, b.e, b.c0, b.c1] : [b.c0, b.c1, b.s, b.e]; return ax[0] <= bx[1] + 0.12 && bx[0] <= ax[1] + 0.12 && ax[2] <= bx[3] + 0.12 && bx[2] <= ax[3] + 0.12; };
  for (let i = 0; i < bands.length; i++) for (let j = i + 1; j < bands.length; j++) if (touch(bands[i], bands[j])) join(i, j);
  for (const op of openings) if (op.hosts.length > 1) join(op.hosts[0], op.hosts[1]);
  const compLen = {}; bands.forEach((b, i) => { compLen[f(i)] = (compLen[f(i)] || 0) + (b.e - b.s); });
  const keep = new Set(bands.filter((b, i) => compLen[f(i)] >= 12).map(b => b.id));
  const dropped = bands.filter(b => !keep.has(b.id)).length;
  bands = bands.filter(b => keep.has(b.id));
  const openings2 = openings.filter(op => op.hosts.every(h => keep.has(h)));
  openings.length = 0; openings.push(...openings2);
  console.log(name, 'dropped isolated bands:', dropped);
  // ---- labels and opening tags
  const labels = prims.filter(p => p.kind === 'text').map(p => { const [x, y] = T([p.x, p.y]); return { text: cleanText(p.s).replace(/\n/g, ' '), x: r3(x), y: r3(y), h: r3(p.h / 12) }; }).filter(l => l.x > -0.5 && l.x < 31 && l.y > -0.5 && l.y < 41.5);
  const tags = labels.filter(l => /^(W\d?|V|FG|D\d?|DM|DP|DF|DL)$/.test(l.text));
  for (const op of openings) {
    const cx = op.o === 'h' ? (op.s + op.e) / 2 : (op.c0 + op.c1) / 2, cy = op.o === 'h' ? (op.c0 + op.c1) / 2 : (op.s + op.e) / 2;
    let best = null, bd = 1e9; for (const t of tags) { const isDoor = /^D/.test(t.text); if (op.kind === 'door' ? !isDoor : op.kind === 'window' ? isDoor : false) continue; const d = Math.hypot(t.x - cx, t.y - cy); if (d < bd) { bd = d; best = t; } }
    if (best && bd < 3.2) { op.tag = best.text; op.tagDist = r3(bd); }
  }
  const rooms = labels.filter(l => /\d+'\d*"? ?[xX] ?\d+'/.test(l.text) || /(CAR PARK|BALCONY|STAIRCASE)/.test(l.text)).map(l => { const m = l.text.match(/^(.*?)\s*(\d+'\s*\d*"?)\s*[xX]\s*(\d+'\s*\d*"?)/); return { name: (m ? m[1] : l.text).trim(), size: m ? `${m[2].replace(/\s/g, '')} x ${m[3].replace(/\s/g, '')}` : null, x: l.x, y: l.y }; });
  const R2 = o => ({ ...o, c0: r3(o.c0), c1: r3(o.c1), s: r3(o.s), e: r3(o.e) });
  result.floors[name] = { walls: bands.map(b => ({ id: b.id, o: b.o, c0: r3(b.c0), c1: r3(b.c1), s: r3(b.s), e: r3(b.e), t: r3(b.t) })), openings: openings.map(R2), rooms, tags, arcs: arcs.map(arcOf).filter(Boolean) };
  console.log(name, 'lines', lines.length, 'walls', bands.length, 'openings', openings.length, JSON.stringify(openings.reduce((m, o) => (m[o.kind] = (m[o.kind] || 0) + 1, m), {})), 'rooms', rooms.length, 'tags', tags.length);
}
writeFileSync(OUT, JSON.stringify(result, null, 1));
