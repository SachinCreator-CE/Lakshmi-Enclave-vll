// Apply data/corrections.json to the walls and openings extracted from the DWG (data/house.raw.json).
// Shared by build-model.mjs (3D), make-plans.mjs (SVG poché) and house-data.mjs (schedules), so all three
// describe the same building. Plan units are feet: origin = rear-left plot corner, x right, y towards the road.

// Correction key: orientation + wall face + start, e.g. "v2.00:7.03".
export const key = (o, c0, s) => `${o}${Number(c0).toFixed(2)}:${Number(s).toFixed(2)}`;

export function planFloor(RAW, COR, name) {
  const F = RAW.floors[name], C = COR[name], SZ = COR.openingSizes_m;
  const walls = F.walls.filter(w => !(key(w.o, w.c0, w.s) in C.dropWalls)).map(w => ({ ...w }));
  const ids = new Set(walls.map(w => w.id));
  const ops = [];
  for (const op of F.openings) {
    const k = key(op.o, op.c0, op.s);
    if (k in C.dropOpenings || !op.hosts.every(h => ids.has(h))) continue; // openings die with their host walls
    if (k in C.fill) { walls.push({ id: `fill-${k}`, o: op.o, c0: op.c0, c1: op.c1, s: op.s, e: op.e, t: +(op.c1 - op.c0).toFixed(3) }); continue; }
    const r = C.retype[k];
    ops.push({ ...op, ...(r ? { kind: r.kind, tag: r.tag ?? undefined } : {}), ...(r?.sill_m != null ? { sill_m: r.sill_m, head_m: r.head_m } : {}) }); // a retype may also set the sill and head (as built)
  }
  for (const a of C.addOpenings) ops.push({ ...a, via: 'add', hosts: [] });
  for (const op of ops) {
    const d = op.sill_m != null ? { sill: op.sill_m, head: op.head_m } : op.tag === 'V' ? SZ.V : op.tag === 'FG' ? SZ.FG : SZ[op.kind] ?? SZ.window;
    op.sill = d.sill; op.head = d.head;
  }
  return { walls, ops, partial: C.partial };
}

// True when the opening is cut out of a wall band; false when it sits in a gap between walls (needs lintel infill).
export const inBand = (plan, op) => plan.walls.some(w => w.o === op.o && Math.abs(w.c0 - op.c0) < 0.04 && Math.min(op.e, w.e) - Math.max(op.s, w.s) > 0.05);

// Openings hosted by wall w (same band faces, overlapping its run), as intervals along the wall.
export const cutsIn = (plan, w) => plan.ops
  .filter(op => op.o === w.o && Math.abs(op.c0 - w.c0) < 0.04 && Math.abs(op.c1 - w.c1) < 0.04)
  .map(op => ({ op, a: Math.max(op.s, w.s), b: Math.min(op.e, w.e) }))
  .filter(c => c.b - c.a > 0.05);

// Corner and T-junction cells that no wall band covers (the DWG draws each wall between junctions, so the
// square where two walls meet often belongs to neither). Feet rects; both the poché and the 3D walls fill them.
export function junctions(plan, tol = 0.6) {
  const H = plan.walls.filter(w => w.o === 'h'), V = plan.walls.filter(w => w.o === 'v');
  const cells = [];
  for (const h of H) for (const v of V) {
    const reachH = h.s - tol <= v.c1 && h.e + tol >= v.c0;   // the horizontal wall's run reaches the vertical band
    const reachV = v.s - tol <= h.c1 && v.e + tol >= h.c0;   // and the vertical wall's run reaches the horizontal band
    if (!reachH || !reachV) continue;
    const through = (h.s <= v.c0 + 0.02 && h.e >= v.c1 - 0.02) || (v.s <= h.c0 + 0.02 && v.e >= h.c1 - 0.02);
    if (!through) cells.push({ x0: v.c0, x1: v.c1, y0: h.c0, y1: h.c1 });
  }
  return cells;
}

// Plan-cut solids of every wall (feet rects) with openings and low parapets removed: the poché of the plan.
// assumed: false keeps the drawing as drawn (no added windows, no parapet reading), for the SVG plans.
export function wallSolids(plan, { assumed = true } = {}) {
  const out = [...junctions(plan)];
  for (const w of plan.walls) {
    const cuts = cutsIn(plan, w).filter(c => assumed || c.op.via !== 'add').map(c => [c.a, c.b]);
    if (assumed) for (const p of plan.partial) if (p.wall === key(w.o, w.c0, w.s)) cuts.push([p.s, p.e]);
    cuts.sort((a, b) => a[0] - b[0]);
    const push = (a, b) => { if (b - a > 0.01) out.push(w.o === 'h' ? { x0: a, x1: b, y0: w.c0, y1: w.c1 } : { x0: w.c0, x1: w.c1, y0: a, y1: b }); };
    let cur = w.s;
    for (const [a, b] of cuts) { if (a > cur) push(cur, a); cur = Math.max(cur, b); }
    push(cur, w.e);
  }
  return out;
}
