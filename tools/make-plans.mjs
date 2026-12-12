// Write clean, web-ready SVG floor plans from the DWG.
//  - Coordinates: inches from the rear-left plot corner, x right, y towards the road (the road is at the bottom).
//  - Groups with classes (poche, walls, doors, fixtures, furniture, site, dims, labels) styled by CSS variables,
//    so the website can restyle them; pathLength="1" on every stroke for a draw-on animation (add class "draw").
//  - Solid (poché) walls come from the corrected plan data, the same data the 3D model uses. No title block.
// Also writes plans/plans.js (both SVGs as strings) for preview.html, which must work from file://.
// Usage: node make-plans.mjs [path/to/file.dwg] [--report]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadDwg } from './lib/load.mjs';
import { flatten, cleanText } from './lib/geom.mjs';
import { DWG_FILE, REG } from './lib/regions.mjs';
import { planFloor, wallSolids } from './lib/plan.mjs';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const FILE = process.argv.slice(2).find(a => !a.startsWith('--')) || DWG_FILE;
const REPORT = process.argv.includes('--report');
const RAW = JSON.parse(readFileSync(here('../data/house.raw.json'), 'utf8'));
const COR = JSON.parse(readFileSync(here('../data/corrections.json'), 'utf8'));
const db = await loadDwg(FILE);

const BLDG = { x0: 1.5, x1: 28.3333, y0: 1.5, y1: 39.5 };   // outer wall faces, feet
const WIN = { x0: -4, x1: 35, y0: -4, y1: 46 };              // keep only this part of the sheet (feet)
const FURN = /furn|fur|interiors/i, FIXT = /fixt/i, BEAM = /beam/i;
const TAG = /^(W\d?|V|FG|D\d?|DM|DP|DF|DL|C|RF|WM|OVEN|STEP|UP|DN)$/;
const ROOMWORD = /CAR PARK|BALCONY|STAIRCASE|LIFT|TOILET|ROOM|KITCHEN|HALL|POOJA|UTILITY|FOYER|SIT-OUT|DRESS|STORE/;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n1 = v => String(Math.round(v * 10) / 10);

const STYLE = `
.lk-plan{--plan-ink:#1f2124;--plan-poche:#1f2124;--plan-soft:#8c9097;--plan-accent:#b5542c;--plan-paper:#fff;--plan-font:"Anek Latin","Inter","Helvetica Neue",Arial,sans-serif}
.lk-plan path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.lk-plan .poche path{fill:var(--plan-poche);stroke:none}
.lk-plan .walls path{stroke:var(--plan-ink);stroke-width:1.1}
.lk-plan .doors path{stroke:var(--plan-ink);stroke-width:.6}
.lk-plan .fixtures path,.lk-plan .furniture path{stroke:var(--plan-soft);stroke-width:.55}
.lk-plan .site path{stroke:var(--plan-soft);stroke-width:.8}
.lk-plan .dims path{stroke:var(--plan-soft);stroke-width:.45}
.lk-plan path.fill{fill:var(--plan-soft);stroke:none}
.lk-plan .walls path.fill{fill:var(--plan-ink)}
.lk-plan .hatch path{fill:var(--plan-soft);fill-opacity:.12;stroke:none}
.lk-plan .beams{display:none}
.lk-plan text{font-family:var(--plan-font);fill:var(--plan-ink);letter-spacing:.02em;paint-order:stroke;stroke:var(--plan-paper);stroke-width:1.4;stroke-linejoin:round}
.lk-plan .room{font-weight:600}.lk-plan .room tspan+tspan{font-weight:400}
.lk-plan .tag{fill:var(--plan-accent)}
.lk-plan .dim,.lk-plan .note{fill:var(--plan-soft)}
.lk-plan.draw [pathLength]{stroke-dasharray:1;stroke-dashoffset:1;animation:lk-draw 2.2s cubic-bezier(.65,0,.35,1) forwards}
.lk-plan.draw .doors [pathLength]{animation-delay:.5s}
.lk-plan.draw .fixtures [pathLength],.lk-plan.draw .furniture [pathLength]{animation-delay:.9s}
.lk-plan.draw .site [pathLength],.lk-plan.draw .dims [pathLength]{animation-delay:1.1s}
.lk-plan.draw .poche,.lk-plan.draw text,.lk-plan.draw path.fill{opacity:0;animation:lk-fade .8s 1.4s forwards}
@keyframes lk-draw{to{stroke-dashoffset:0}}
@keyframes lk-fade{to{opacity:1}}
@media (prefers-reduced-motion:reduce){.lk-plan.draw [pathLength]{animation:none;stroke-dashoffset:0}.lk-plan.draw .poche,.lk-plan.draw text,.lk-plan.draw path.fill{animation:none;opacity:1}}`;

const out = {};
for (const [name, R] of Object.entries(REG)) {
  const T = ([x, y]) => [x - R.origin[0], R.origin[1] - y];               // DWG inches -> plan inches, y down
  const inWin = ([x, y]) => x >= WIN.x0 * 12 && x <= WIN.x1 * 12 && y >= WIN.y0 * 12 && y <= WIN.y1 * 12;
  const inBldg = P => P.every(([x, y]) => x >= (BLDG.x0 - 0.2) * 12 && x <= (BLDG.x1 + 0.2) * 12 && y >= (BLDG.y0 - 0.2) * 12 && y <= (BLDG.y1 + 0.2) * 12);
  const G = { hatch: [], poche: [], site: [], walls: [], doors: [], fixtures: [], furniture: [], beams: [], dims: [], labels: [] };
  const report = {};
  let bb = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x, y) => { bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)]; };

  for (const p of flatten(db, R.box)) {
    if (/title/i.test(p.layer)) continue;
    if (p.kind === 'text') {
      const s = cleanText(p.s).replace(/SAFTY/g, 'SAFETY');
      const lines = s.split('\n').map(l => l.trim()).filter(Boolean);
      if (!lines.length || /^PROPOSED\b/.test(lines[0])) continue; // sheet titles: the website sets its own captions
      const [ax, ay] = T(p.align || [p.x, p.y]);
      if (!inWin([ax, ay])) continue;
      const h = p.h, fs = h * 1.2, lh = h * 1.6667, n = lines.length, H = h + (n - 1) * lh;
      let anchor = 'start', y0;
      if (p.src === 'MTEXT') {
        const att = p.attach || 1, v = Math.floor((att - 1) / 3);
        anchor = ['start', 'middle', 'end'][(att - 1) % 3];
        y0 = v === 0 ? ay + h : v === 1 ? ay - H / 2 + h : ay - (n - 1) * lh;
      } else {
        const ha = p.halign || 0, va = p.valign || 0;
        anchor = ha === 1 || ha === 4 ? 'middle' : ha === 2 ? 'end' : 'start';
        y0 = va === 3 ? ay + h : (va === 2 || ha === 4) ? ay + h / 2 : ay;
      }
      const joined = lines.join(' ');
      const cls = p.dim ? 'dim' : h < 3 ? 'note' : TAG.test(joined) ? 'tag' : (ROOMWORD.test(joined) || /\d+'/.test(joined)) ? 'room' : 'note';
      const deg = -(p.rot || 0) * 180 / Math.PI;
      const rot = Math.abs(deg) > 0.05 ? ` transform="rotate(${n1(deg)} ${n1(ax)} ${n1(ay)})"` : '';
      const spans = lines.map((l, i) => `<tspan x="${n1(ax)}"${i ? ` dy="${n1(lh)}"` : ''}>${esc(l)}</tspan>`).join('');
      (p.dim ? G.dims : G.labels).push(`<text class="${cls}" x="${n1(ax)}" y="${n1(y0)}" font-size="${n1(fs)}" text-anchor="${anchor}"${rot}>${spans}</text>`);
      grow(ax, ay);
      report[`text:${cls}`] = (report[`text:${cls}`] || 0) + 1;
      continue;
    }
    const P = p.pts.map(T);
    if (P.length < 2 || !P.every(inWin)) continue;
    let g;
    if (p.dim) g = 'dims';
    else if (BEAM.test(p.layer)) g = 'beams';
    else if (FIXT.test(p.layer)) g = 'fixtures';
    else if (FURN.test(p.layer)) g = 'furniture';
    else if (p.kind === 'hatch') g = 'hatch';
    else if (p.blk) g = p.src === 'ARC' ? 'doors' : 'furniture';
    else if (p.src === 'ARC') g = 'doors';
    else g = inBldg(P) ? 'walls' : 'site';
    report[`${g}${p.blk ? ` [block ${p.blk}]` : ''} ${p.layer}`] = (report[`${g}${p.blk ? ` [block ${p.blk}]` : ''} ${p.layer}`] || 0) + 1;
    P.forEach(([x, y]) => grow(x, y));
    const d = 'M' + P.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L') + (p.closed || p.kind !== 'poly' ? 'Z' : '');
    if (p.kind === 'fill') G[g].push(`<path class="fill" d="${d}"/>`);
    else if (p.kind === 'hatch') G[g].push(`<path d="${d}"/>`);
    else G[g].push(`<path d="${d}" pathLength="1"/>`);
  }

  // Poché: solid wall cuts from the corrected plan data (feet -> inches), one path.
  const solids = wallSolids(planFloor(RAW, COR, name), { assumed: false });
  G.poche.push(`<path d="${solids.map(r => `M${n1(r.x0 * 12)} ${n1(r.y0 * 12)}H${n1(r.x1 * 12)}V${n1(r.y1 * 12)}H${n1(r.x0 * 12)}Z`).join('')}"/>`);

  const pad = 18, vx = bb[0] - pad, vy = bb[1] - pad, vw = bb[2] - bb[0] + 2 * pad, vh = bb[3] - bb[1] + 2 * pad;
  const title = `Lakshmi Enclave, ${R.title.charAt(0).toLowerCase()}${R.title.slice(1)}`;
  const order = ['hatch', 'poche', 'site', 'walls', 'doors', 'fixtures', 'furniture', 'beams', 'dims', 'labels'];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="lk-plan lk-plan--${name}" viewBox="${n1(vx)} ${n1(vy)} ${n1(vw)} ${n1(vh)}" width="${Math.round(vw * 2)}" height="${Math.round(vh * 2)}" role="img" aria-labelledby="lk-${name}-title">`
    + `<title id="lk-${name}-title">${title}</title><style>${STYLE}</style>`
    + order.map(g => `<g class="${g}">${G[g].join('')}</g>`).join('') + '</svg>';
  const file = here(`../plans/${name}-floor.svg`);
  writeFileSync(file, svg);
  out[name] = svg;
  console.log(`${name}: ${Object.entries(G).map(([g, a]) => `${g} ${a.length}`).join(', ')}; ${(svg.length / 1024).toFixed(0)} KB; viewBox ${vw.toFixed(0)} x ${vh.toFixed(0)} in`);
  if (REPORT) for (const [k, v] of Object.entries(report).sort()) console.log('   ', v, k);
}
writeFileSync(here('../plans/plans.js'), `// Generated by tools/make-plans.mjs for preview.html (inline SVG works from file://).\nwindow.LAKSHMI_PLANS = ${JSON.stringify(out)};\n`);
