// Flatten DWG entities (incl. blocks, dimensions) into simple primitives in WCS inches.
export function flatten(db, filterBox) {
  const blocks = new Map((db.tables.BLOCK_RECORD.entries || []).map(b => [b.name, b]));
  const out = []; // {kind:'poly', pts:[[x,y]], closed, layer, src} | {kind:'fill', pts, layer} | {kind:'text', x,y,h,rot,s,layer}
  const I = { m: [1, 0, 0, 1, 0, 0] }; // affine [a b c d e f]: x' = a x + c y + e ; y' = b x + d y + f
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const mul = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
  const ocs = e => (e.extrusionDirection && e.extrusionDirection.z < 0) ? [-1, 0, 0, 1, 0, 0] : [1, 0, 0, 1, 0, 0];
  const arcPts = (cx, cy, r, a0, a1, ccw = true) => { let s = a0, t = a1; if (ccw) { while (t <= s) t += 2 * Math.PI; } const n = Math.max(6, Math.ceil(Math.abs(t - s) / (Math.PI / 24))); const P = []; for (let i = 0; i <= n; i++) { const a = s + (t - s) * i / n; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return P; };
  const bulgeSeg = (p, q, b) => { if (!b) return [q]; const th = 4 * Math.atan(b); const dx = q[0] - p[0], dy = q[1] - p[1]; const c = Math.hypot(dx, dy); const r = c / (2 * Math.sin(th / 2)); const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; const h = r * Math.cos(th / 2); const nx = -dy / c, ny = dx / c; const cx = mx + nx * h, cy = my + ny * h; const a0 = Math.atan2(p[1] - cy, p[0] - cx); const n = Math.max(4, Math.ceil(Math.abs(th) / (Math.PI / 24))); const P = []; for (let i = 1; i <= n; i++) { const a = a0 + th * i / n; P.push([cx + Math.abs(r) * Math.cos(a) * Math.sign(r), cy + Math.abs(r) * Math.sin(a) * Math.sign(r)]); } P[P.length - 1] = q; return P; };
  function emitPoly(P, m, layer, src, closed = false) { out.push({ kind: 'poly', pts: P.map(([x, y]) => ap(m, x, y)), closed, layer, src }); }
  function walk(e, m, layerOverride, depth) {
    const layer = (e.layer === '0' && layerOverride) ? layerOverride : e.layer;
    if (e.isVisible === false) return;
    switch (e.type) {
      case 'LINE': emitPoly([[e.startPoint.x, e.startPoint.y], [e.endPoint.x, e.endPoint.y]], m, layer, 'LINE'); break;
      case 'LWPOLYLINE': { const mm = mul(m, ocs(e)); const V = e.vertices || []; if (V.length < 2) break; const P = [[V[0].x, V[0].y]]; const closed = !!(e.flag & 1); const n = closed ? V.length : V.length - 1; for (let i = 0; i < n; i++) { const p = [V[i].x, V[i].y], q = [V[(i + 1) % V.length].x, V[(i + 1) % V.length].y]; P.push(...bulgeSeg(p, q, V[i].bulge || 0)); } emitPoly(P, mm, layer, 'LWPOLYLINE', closed); break; }
      case 'ARC': { const mm = mul(m, ocs(e)); emitPoly(arcPts(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle), mm, layer, 'ARC'); break; }
      case 'CIRCLE': { const mm = mul(m, ocs(e)); emitPoly(arcPts(e.center.x, e.center.y, e.radius, 0, 2 * Math.PI - 1e-9), mm, layer, 'CIRCLE', true); break; }
      case 'ELLIPSE': { const C = e.center, M = e.majorAxisEndPoint, k = e.axisRatio; const nz = (e.extrusionDirection && e.extrusionDirection.z < 0) ? -1 : 1; const mn = [-M.y * k * nz, M.x * k * nz]; let s = e.startAngle ?? 0, t = e.endAngle ?? 2 * Math.PI; while (t <= s) t += 2 * Math.PI; const n = Math.max(8, Math.ceil((t - s) / (Math.PI / 24))); const P = []; for (let i = 0; i <= n; i++) { const a = s + (t - s) * i / n; P.push([C.x + M.x * Math.cos(a) + mn[0] * Math.sin(a), C.y + M.y * Math.cos(a) + mn[1] * Math.sin(a)]); } emitPoly(P, m, layer, 'ELLIPSE'); break; }
      case 'SOLID': { const c = [e.corner1, e.corner2, e.corner4 || e.corner3, e.corner3].filter(Boolean).map(p => ap(m, p.x, p.y)); out.push({ kind: 'fill', pts: c, layer, src: 'SOLID' }); break; }
      case 'HATCH': { for (const bp of e.boundaryPaths || []) { let P = []; if (bp.vertices && bp.vertices.length) { const V = bp.vertices; P = [[V[0].x, V[0].y]]; for (let i = 0; i < V.length; i++) { const p = [V[i].x, V[i].y], q = [V[(i + 1) % V.length].x, V[(i + 1) % V.length].y]; P.push(...bulgeSeg(p, q, V[i].bulge || 0)); } } else if (bp.edges) { for (const ed of bp.edges) { if (ed.start && ed.end) { P.push([ed.start.x, ed.start.y], [ed.end.x, ed.end.y]); } else if (ed.center && ed.radius) { P.push(...arcPts(ed.center.x, ed.center.y, ed.radius, ed.startAngle, ed.endAngle, ed.isCCW !== false)); } } } if (P.length > 2) out.push({ kind: e.solidFill ? 'fill' : 'hatch', pts: P.map(([x, y]) => ap(m, x, y)), layer, src: 'HATCH', pattern: e.patternName }); } break; }
      case 'TEXT': case 'MTEXT': { const p = e.insertionPoint || e.startPoint; const [x, y] = ap(m, p.x, p.y); const sx = Math.hypot(m[0], m[1]); const rot = (e.rotation || 0) + Math.atan2(m[1], m[0]); out.push({ kind: 'text', x, y, h: (e.textHeight || 4) * sx, rot, s: String(e.text || ''), layer, src: e.type, attach: e.attachmentPoint || 1, halign: e.halign, valign: e.valign, align: e.endPoint && (e.halign || e.valign) ? ap(m, e.endPoint.x, e.endPoint.y) : null }); break; }
      case 'INSERT': case 'DIMENSION': { if (depth > 6) break; const b = blocks.get(e.name); if (!b) break; let mm = m; if (e.type === 'INSERT') { const r = e.rotation || 0, sx = e.xScale ?? 1, sy = e.yScale ?? 1; const bp = b.basePoint || { x: 0, y: 0 }; const T = [Math.cos(r) * sx, Math.sin(r) * sx, -Math.sin(r) * sy, Math.cos(r) * sy, e.insertionPoint.x, e.insertionPoint.y]; mm = mul(mul(m, T), [1, 0, 0, 1, -bp.x, -bp.y]); } const n0 = out.length; for (const c of b.entities || []) walk(c, mm, layer, depth + 1); for (let i = n0; i < out.length; i++) { if (e.type === 'DIMENSION') out[i].dim = true; else out[i].blk = e.name; } break; }
      default: break;
    }
  }
  for (const e of db.entities) {
    if (filterBox) { const P = []; const p = e.startPoint || e.insertionPoint || e.center || e.definitionPoint || (e.vertices && e.vertices[0]) || e.corner1 || (e.boundaryPaths && e.boundaryPaths[0] && e.boundaryPaths[0].vertices && e.boundaryPaths[0].vertices[0]); if (!p) continue; const [x0, y0, x1, y1] = filterBox; if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue; }
    walk(e, I.m, null, 0);
  }
  return out;
}
export const cleanText = s => String(s || '').replace(/\\P/gi, '\n').replace(/\\[LlOoKk]/g, '').replace(/\{\\[^;{}]*;/g, '').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '').replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').trim();
