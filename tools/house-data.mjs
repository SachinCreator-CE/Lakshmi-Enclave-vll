// Write data/house.json: the facts a web page needs about Lakshmi Enclave (plot, setbacks, footprint, levels,
// rooms and sizes, window and door schedule), from the DWG extraction (house.raw.json + corrections.json)
// and the structural design (structure.json). Usage: node house-data.mjs [--floors=4]   (floors of flats above the stilt)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { planFloor } from './lib/plan.mjs';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const arg = n => (process.argv.find(a => a.startsWith(`--${n}=`)) || '').split('=')[1];
const FLOORS = Number(arg('floors') ?? 4);
const RAW = JSON.parse(readFileSync(here('../data/house.raw.json'), 'utf8'));
const COR = JSON.parse(readFileSync(here('../data/corrections.json'), 'utf8'));
const STR = JSON.parse(readFileSync(here('../data/structure.json'), 'utf8'));

const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const SQM = 0.09290304;
const toFt = s => { const m = String(s).trim().match(/^(\d+)'\s*(?:(\d+(?:\.\d+)?)")?$/); return m ? +m[1] + (m[2] ? +m[2] / 12 : 0) : null; };
const ftIn = v => { let f = Math.floor(v + 1e-6), i = Math.round((v - f) * 12); if (i === 12) { f++; i = 0; } return `${f}'${i}"`; };
const polyArea = P => Math.abs(P.reduce((s, [x, y], i) => { const [u, v] = P[(i + 1) % P.length]; return s + x * v - u * y; }, 0)) / 2;

const NAMES = { 'HALL / LIVING': 'Hall / living', 'BED-ROOM-1': 'Bedroom 1', 'BED-ROOM-2': 'Bedroom 2', 'STORE/WM ROOM': 'Store / washing machine', 'SIT-OUT': 'Sit-out' };
const nice = s => NAMES[s] ?? s.toLowerCase().replace(/\s*-\s*(\d)/, ' $1').replace(/^\w/, c => c.toUpperCase());
function room(r) {
  let name = r.name, width = null;
  const wm = name.match(/^(.*?)\s*(\d+'\s*\d*"?)\s*WIDE$/i);
  if (wm) { name = wm[1].trim(); width = wm[2].replace(/\s/g, ''); }
  let w = null, d = null;
  if (r.size) { const [a, b] = r.size.split(/\s*x\s*/i); w = toFt(a); d = toFt(b); }
  return { name: nice(name), drawing_label: r.name, size: r.size ?? (width ? `${width} wide` : null), w_ft: w && r2(w), d_ft: d && r2(d), area_sqft: w && d ? r1(w * d) : null, label_at_ft: [r.x, r.y] };
}
function schedule(plan) {
  const S = {};
  for (const op of plan.ops) {
    if (op.kind === 'opening') continue;
    const tag = op.tag || (op.kind === 'window' ? 'W (untagged)' : op.kind === 'door' ? 'D (untagged)' : op.kind);
    const width = ftIn(op.e - op.s), k = `${tag}|${width}`;
    S[k] ??= { tag, kind: op.kind, width, sill_m: op.sill, head_m: op.head, count: 0, not_in_drawing: op.via === 'add' ? op.source ?? 'assumed' : undefined };
    S[k].count++;
  }
  return Object.values(S).sort((a, b) => a.tag.localeCompare(b.tag) || a.width.localeCompare(b.width));
}

// Plot and building outline (feet). Plot polygon: rear-left, rear-right, front-right, front-left.
const PLOT = STR.plot.polygon, [P0, , P2, P3] = PLOT;
const OUT = { x0: 1.5, x1: 28.3333, y0: 1.5, y1: 39.5 };
const leftX = y => P0[0] + (y - P0[1]) * (P3[0] - P0[0]) / (P3[1] - P0[1]);
const frontY = x => P3[1] + (x - P3[0]) * (P2[1] - P3[1]) / (P2[0] - P3[0]);
const plotArea = polyArea(PLOT), fpW = OUT.x1 - OUT.x0, fpD = OUT.y1 - OUT.y0, fpA = fpW * fpD;

const PLINTH = STR.levels.plinth, FH = STR.levels.floor_heights[0];
const base = k => r3(PLINTH + k * FH);
// Stilt parking at the bottom, then one flat on each of the ground, first, second and third floors (VLL, 2026-12-14).
const ORD = ['ground', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
const flatFloors = ORD.slice(0, FLOORS), listJoin = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
const levels = { road: 0, stilt: base(0) };
for (let k = 1; k <= FLOORS; k++) levels[`${ORD[k - 1]}_floor`] = base(k);
levels.terrace = base(FLOORS + 1);
levels.headroom_top_assumed = r3(base(FLOORS + 1) + 2.75 + 0.152);

const typical = planFloor(RAW, COR, 'typical'), stilt = planFloor(RAW, COR, 'stilt');
const tRooms = RAW.floors.typical.rooms.map(room), sRooms = RAW.floors.stilt.rooms.map(room);
const unitRooms = tRooms.filter(r => r.area_sqft && !/^(Lift|Staircase)$/.test(r.name));
const headroomSqft = (28.3333 - 11.75) * (39.5 - 32.5) + (17.75 - 11.75) * (32.5 - 28.0);

const house = {
  _note: 'Computed from the drawing for the website. Check every figure with VLL before it is published.',
  name: 'Lakshmi Enclave',
  source: {
    drawing: 'LAKSHMI ENCLAVE FINAL.dwg',
    sheets: ['PROPOSED STILT FLOOR PLAN', 'PROPOSED GF+3FLOORS(TYPICAL)'],
    revision: "Revised pair (plot 30'4\" wide). The 2022 title-block sheets in the same file show an older layout with a 30'0\" plot.",
    structure: `structure.json: ${STR.title_block.project}, ${STR.title_block.purpose}, ${STR.title_block.revision}`,
  },
  plot: {
    width: ftIn(P2[0] - P0[0]), depth_right: ftIn(P2[1]), depth_left: ftIn(P3[1]),
    area_sqft: r1(plotArea), area_m2: r1(plotArea * SQM), polygon_ft: PLOT,
    road: 'Along the front edge (the y = 41 ft side).',
    facing: 'North',
    facing_basis: 'The compass on the stilt plan is drawn rotated 180 degrees: N points to the road (bottom of the sheet), E to the left. So the road is on the north side, the kitchen sits in the south-east corner and the large bedroom in the south-west. structure.json says "up": "N", which does not match the drawing.',
  },
  setbacks: {
    rear: ftIn(OUT.y0 - P0[1]),
    left: `${ftIn(OUT.x0 - leftX(OUT.y0))} at the rear to ${ftIn(OUT.x0 - leftX(OUT.y1))} at the front`,
    right: ftIn(P2[0] - OUT.x1),
    front: `${ftIn(frontY(OUT.x0) - OUT.y1)} at the left corner to ${ftIn(frontY(OUT.x1) - OUT.y1)} at the right corner`,
  },
  footprint: { width: ftIn(fpW), depth: ftIn(fpD), area_sqft: r1(fpA), area_m2: r1(fpA * SQM), ground_coverage_pct: r1(100 * fpA / plotArea) },
  floors: {
    description: `Stilt floor: parking. ${listJoin(flatFloors).replace(/^./, c => c.toUpperCase())} floors: one flat each. Terrace on top.`,
    stilt: 'Parking',
    flat_floors: flatFloors.map(f => `${f[0].toUpperCase()}${f.slice(1)} floor`),
    confirmed: 'VLL, 2026-12-14: stilt parking, then flats on the ground, first, second and third floors (G+3, 4 flats), terrace on top. This corrects the 2026-12-12 note (parking on the ground floor, flats on the 1st to 3rd floors only).',
    drawing_titles: ['PROPOSED STILT FLOOR PLAN', 'PROPOSED GF+3FLOORS(TYPICAL)'],
    drawing_note: 'The drawing titles agree: the stilt sheet is the parking floor, and the typical sheet (GF+3 FLOORS) is used on the ground, first, second and third floors.',
    structure_title: STR.title_block.project,
  },
  levels_m: levels,
  floor_to_floor_m: FH,
  gross_area_sqft: { per_floor: r1(fpA), stilt_parking: r1(fpA), flat_floors: r1(fpA * FLOORS), headroom: r1(headroomSqft), total: r1(fpA * (FLOORS + 1) + headroomSqft), basis: 'Outer wall faces. Not a RERA carpet area.' },
  typical_floor: {
    unit: `${tRooms.filter(r => /^Bedroom/.test(r.name)).length} BHK, one flat on each of the ${listJoin(flatFloors)} floors (${FLOORS} flats)`,
    used_on: flatFloors.map(f => `${f[0].toUpperCase()}${f.slice(1)} floor`),
    rooms: tRooms,
    labelled_room_area_sqft: r1(unitRooms.reduce((s, r) => s + r.area_sqft, 0)),
    labelled_room_area_basis: 'Sum of the room sizes written on the drawing (excludes lift, staircase and the balcony, which has no length on the drawing). Not a RERA carpet area.',
    openings: schedule(typical),
  },
  stilt_floor: {
    use: 'Parking',
    car_parks: sRooms.filter(r => /^Car park/.test(r.name)).length,
    rooms: sRooms,
    openings: schedule(stilt),
  },
  structure: {
    columns: STR.columns.length, concrete: STR.materials.concrete, steel: STR.materials.steel,
    footings: 'Isolated footings F1-F3, combined footings CF1 (lift pit) and CF2 x2',
    slab_mm: 152, beams: 'Mostly 8" x 18" and 6" x 18"',
  },
  as_built: [
    'The front is not on the drawing (it shows the front wall plain). It follows VLL\'s photos of the finished building (2026-12-14), with sizes measured off the photos:',
    'Sit-out fronts: 0.3 m upstand with a glass railing (steel posts and handrail), a brown eyebrow above, a false ceiling with three downlights, a grey louvred steel panel at the front of the side opening (as in the video). Stone mosaic on the back wall of every sit-out (seen on the ground floor; VLL asked for it on all floors, 2026-12-14).',
    'Lift lobby: a window with six bare steel bars on every flat floor and on the headroom (WL). Staircase: white uPVC windows in brown box surrounds (WS).',
    'Grooved cladding up the right of the front, from the ground to the headroom top. No floor bands or sunshades on the front. Brown copings on the parapet and the headroom.',
    'Roof: only the headroom over the stair and lift. No lift room above it and no water tank on show (VLL, 2026-12-14).',
    'Inside the flats (VLL\'s walk-through video, 2026-12-14): glossy beige marble-look floor tiles in the living room, bedrooms, foyer and pooja; dark brown tiles in the kitchen, utility and balcony; black granite in the lift lobby and on the lift wall; white tiles with brown leaf flowers and grey diamonds in the sit-out.',
    'Kitchen: an L-shaped black granite counter over open shelves, with the sink under the window, and cream tiles above it. Utility and balcony: beige tiles. Bathrooms: the teal one off bedroom 1 and the blue one off bedroom 2 (checked against the plan: the walk goes from the pooja into bedroom 1, and from bedroom 2 onto its balcony; floor and lower walls, a patterned band, white above), each with a wall-hung WC and a basin. Pooja: white marble-look tiles with thin gold strips and a granite platform.',
    'Doors: carved teak main and pooja doors (the pooja door has glass panes with bells); wood-grain laminate with small white and grey squares on the bedroom, utility and balcony doors; horizontally streaked laminate on the two bathroom doors; teak frames on the main and pooja doors, dark brown on the others. Windows: white uPVC with white grills of horizontal bars. The lobby to sit-out opening has a grey louvred steel safety door.',
    'Stilt floor: the parking entrance and the lift lobby both open to the front under a beige band with the name in gold letters. Brown slatted car gate, and a wicket gate with two steps up from the footpath into the lobby.',
  ],
  assumptions: [
    'Stilt floor: the lift lobby is also open to the parking on its left (as drawn).',
    'FG is read as a fabricated (MS) grill over a 3\'0" sill.',
    'Sill and lintel heights follow common practice: window sill 3\'0", ventilator sill 5\'0", lintel 7\'0".',
    'The headroom height (2.75 m) is assumed.',
  ],
};
const OUTFILE = here('../data/house.json');
writeFileSync(OUTFILE, JSON.stringify(house, null, 1));
console.log(`plot ${house.plot.width} x ${house.plot.depth_right}/${house.plot.depth_left} = ${house.plot.area_sqft} sq ft; footprint ${house.footprint.width} x ${house.footprint.depth} = ${house.footprint.area_sqft} sq ft (${house.footprint.ground_coverage_pct}%)`);
console.log(`setbacks: rear ${house.setbacks.rear}, left ${house.setbacks.left}, right ${house.setbacks.right}, front ${house.setbacks.front}`);
console.log(`typical: ${house.typical_floor.unit}, ${tRooms.length} labels, labelled rooms ${house.typical_floor.labelled_room_area_sqft} sq ft; openings ${house.typical_floor.openings.map(o => `${o.tag} ${o.width} x${o.count}`).join(', ')}`);
console.log(`stilt floor: ${house.stilt_floor.car_parks} car parks; openings ${house.stilt_floor.openings.map(o => `${o.tag} ${o.width} x${o.count}`).join(', ')}`);
console.log(`levels: ${JSON.stringify(levels)}`);
