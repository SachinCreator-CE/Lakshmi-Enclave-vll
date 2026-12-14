# Lakshmi Enclave: from the DWG to website assets

This folder turns VLL's drawing `LAKSHMI ENCLAVE FINAL.dwg` into files the website can use: house facts, clean plan drawings and a 3D model that builds itself in construction stages.

Open `preview.html` to check everything (see "Preview" below).

## What is here

| File | What it is |
| --- | --- |
| `data/house.raw.json` | Walls, openings, door swings, room labels and tags read from the two plans in the DWG (feet). |
| `data/corrections.json` | Hand fixes on top of the raw read: things the reader got wrong, and the few things the drawing does not show (marked as assumed). |
| `data/structure.json` | Structural layout: grid, columns, footings, beams, slab, levels. |
| `data/house.json` | House facts for the site: plot, setbacks, footprint, areas, rooms, door and window schedule, levels, facing. |
| `plans/typical-floor.svg`, `plans/stilt-floor.svg` | Clean web plans of the 1st to 3rd floors and the ground floor (parking), with a draw-on animation (`class="draw"`). Road at the bottom. |
| `plans/plans.js` | The same SVGs as `window.LAKSHMI_PLANS`, for the preview. |
| `model/lakshmi-enclave.meshopt.glb` | The 3D model for the website (145 KB, meshopt-compressed). |
| `model/lakshmi-enclave.glb` | The same model uncompressed (905 KB), for Blender or other tools. |
| `model/lakshmi-enclave.meta.json` | Stages, levels, room label positions, start points for walking inside, and the list of assumed parts. |
| `model/lakshmi-enclave.glb.js` | Model and meta as scripts, for the preview. |
| `preview.html` | A page to check the model and plans, and to walk through the building. |
| `walk.js` | Walking inside, for `preview.html`. |
| `tools/` | The scripts that make all of the above. |

## The house, as drawn

- Plot 30'4" wide, 41'0" deep on the right and 40'0" on the left: 1,235.5 sq ft.
- Building footprint 26'10" × 38'0": 1,019.7 sq ft, 82.5% of the plot.
- Ground floor: stilt parking for 4 cars, with the lift, the 6'0" stair, a store and a toilet.
- 1st, 2nd and 3rd floors: one 2 BHK flat each (hall, kitchen, utility, pooja, 2 bedrooms, dress, 2 toilets, sit-out, balcony).
- Terrace on top, with the stair headroom and the lift room.
- VLL confirmed this floor use on 2026-12-12. The typical sheet is titled "GF+3 FLOORS (TYPICAL)", but the ground floor is the parking. In file and data names, "stilt" means this ground floor.
- Gross built-up area about 4,222 sq ft, measured to the outer wall faces (ground floor + 3 floors + headroom). This is not a RERA carpet area.
- Floor to floor 3.05 m, plinth 0.45 m, terrace at 12.65 m.
- **North-facing.** The compass on the ground floor plan is drawn upside down: N points to the road. So the road is on the north, the kitchen is in the south-east corner and the big bedroom in the south-west. `structure.json` says `"up": "N"`, which does not match the drawing.

## The model

Units are metres. X runs along the plot width (east to west, left to right seen from the road), Y is up, Z runs from the rear to the road (+Z is north). The origin is the rear-left plot corner at road level.

The model is built in 12 stages, each a group node with `extras.stage` and `extras.label`:

1. The plot
2. Excavation, footings and pedestals
3. Plinth beams and parking floor
4. Ground floor columns, first floor slab
5. First floor columns, second floor slab
6. Second floor columns, third floor slab
7. Third floor columns, terrace slab
8. Headroom and lift room
9. Block walls
10. Floor bands, sunshades, railings and water tank
11. Floors, windows, doors and grills
12. Paving, compound wall, gate and trees

Each stage holds parts (`frame-L1`, `masonry-L2`, `glazing-L3` and so on; `extras.level` is 0 for the ground floor, 1 to 3 for the flats). Footings, columns and beams come from `structure.json`. Walls, doors and windows come from the drawing.

For the website: load the meshopt GLB with three.js `GLTFLoader` and `MeshoptDecoder`, and show stages by toggling or animating the stage groups. The part nodes carry the compression offsets in their position and scale, so animate by adding to their position, never by setting it.

## Assumed, not in the drawing

These are in the model only; the SVG plans show the drawing as drawn.

- A 3'0" window (WL) on the front wall of the lift lobby, and a 7'0" stair window (WS) on every floor.
- The sit-out front wall is a 0.9 m parapet with a steel rail.
- 1 ft sunshades over the outside windows, and floor bands on the outside walls.
- Headroom 2.75 m and lift room 3.65 m high, terrace door, water tank.
- Compound wall 1.5 m (1.2 m at the front), one car gate at the front left, footpath, road and trees.
- FG on the drawing is read as a fabricated grill.
- Door heads at 7'0", window sills at 3'0", ventilator sills at 5'0".
- Doors stand open the way the plan draws their swing, so you can walk through. The lift door has no swing and stays shut. The flat's safety grill is folded open, the gate is slid open and the terrace door is open.
- Tiled floors in the flats; the parking floor is paved over the plinth beams.
- No furniture: the drawing's furniture is loose lines, not blocks, so the rooms are shown empty.

## Still to check with VLL

- Which DWG revision is final. This uses the revised plans (30'4" plot), which match `structure.json`, not the 2022 sheet in the AutoCAD screenshot.
- The north-facing reading above.
- Every figure in `data/house.json`. Areas here are gross; a RERA carpet area needs VLL's own numbers.
- The drawing says "SAFTY S.S GATE"; the web plan says "SAFETY".

## Rebuild

```bash
cd tools && npm install --ignore-scripts && npm run all
```

`npm run all` runs, in order: `extract` (DWG to `house.raw.json`), `data` (`house.json`), `model` (GLB files) and `plans` (SVGs). Run them one at a time with `npm run <name>`.

The drawing is not in git. Keep a copy at `source/LAKSHMI ENCLAVE FINAL.dwg` (the `source/` folder is ignored), or set `LAKSHMI_DWG` to its path.

To change what the reader got wrong, edit `data/corrections.json` and run `npm run all` again. Never hand-edit the generated files.

## Preview

The preview loads its files as scripts, so serve the folder:

```bash
python3 -m http.server 8765
```

Run that from this folder, then open <http://localhost:8765/preview.html>. It needs the internet for three.js and the font.

- The slider and Play step through the stages.
- Blueprint switches to a line drawing.
- Cut at shows one floor from above with the room names.
- Plans opens the SVGs.
- Walk inside puts you at eye height (1.6 m) in the first floor lift lobby, facing the flat's main door. Open `preview.html#walk` to start there directly.

### Walking inside

| To | On a computer | On a phone |
| --- | --- | --- |
| Look around | Drag | Drag |
| Walk | W A S D or the arrow keys (Shift to run) | The round pad: up and down walk, left and right turn |
| Turn | Left and right arrows, or Q and E | The pad |
| Walk to a spot | Click the floor (a ring shows where) | Tap the floor |
| Jump somewhere | Click the map, or pick a place in Go to | The same |
| Leave | Esc or Exit walk | Exit walk |

- You can walk from the street through the gate, up the ramp into the parking, up the stairs to every floor and out onto the terrace.
- Walls, railings, parapets, door leaves and glass stop you. You step up stairs and kerbs, but you can't step off a drop more than half a metre.
- Room names show when you can see them. The line under the title names the floor and the room you are in.
- While walking, the soffits and beams show as white plaster and the stairs as granite. Leaving puts the model back as it was.
- Go to has the street, the parking, the lobby of each flat floor, the first floor living room and the terrace. They come from `walk.spots` in the meta.

## Licence note

The DWG reader `@mlightcad/libredwg-web` is GPL-3.0. It is used here only as an offline tool and is never shipped with the website. The website uses only the outputs: JSON, SVG and GLB made from VLL's own drawing.
