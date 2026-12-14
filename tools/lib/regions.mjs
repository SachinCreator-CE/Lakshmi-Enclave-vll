// Where the two revised plans sit in the DWG (WCS inches) and where each plan's plot origin is.
// Plot feet from DWG inches: x = (X - origin[0]) / 12 to the right, y = (origin[1] - Y) / 12 towards the road.
import { fileURLToPath } from 'node:url';
// The drawing stays out of git: keep a copy in source/ (ignored), or point LAKSHMI_DWG at it.
export const DWG_FILE = process.env.LAKSHMI_DWG || fileURLToPath(new URL('../../source/LAKSHMI ENCLAVE FINAL.dwg', import.meta.url));
export const REG = {
  typical: { title: 'Typical floor plan (ground, 1st, 2nd and 3rd floors)', box: [-13800, -30890, -13270, -30200], origin: [-13721.8, -30292.8] },
  stilt: { title: 'Stilt floor plan (parking)', box: [-14420, -30890, -13880, -30200], origin: [-14328.7, -30292.8] },
};
