import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const T = fileURLToPath(new URL('../node_modules/@mlightcad/libredwg-web/', import.meta.url));
export async function loadDwg(path) {
  const { Dwg_File_Type, LibreDwg } = await import(T + 'dist/libredwg-web.js');
  const lib = await LibreDwg.create(T + 'wasm/');
  const buf = readFileSync(path);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const origLog = console.log; console.log = () => {};
  const db = lib.convert(lib.dwg_read_data(ab, Dwg_File_Type.DWG));
  console.log = origLog;
  return db;
}
// rough points for bbox
export function pts(e) {
  const P = [];
  const add = p => p && Number.isFinite(p.x) && P.push([p.x, p.y]);
  switch (e.type) {
    case 'LINE': add(e.startPoint); add(e.endPoint); break;
    case 'LWPOLYLINE': (e.vertices || []).forEach(add); break;
    case 'CIRCLE': case 'ARC': if (e.center) { add({x:e.center.x-e.radius,y:e.center.y-e.radius}); add({x:e.center.x+e.radius,y:e.center.y+e.radius}); } break;
    case 'ELLIPSE': add(e.center); break;
    case 'TEXT': case 'MTEXT': add(e.insertionPoint || e.startPoint); break;
    case 'INSERT': add(e.insertionPoint); break;
    case 'SOLID': ['corner1','corner2','corner3','corner4'].forEach(k => add(e[k])); break;
    case 'HATCH': (e.boundaryPaths || []).forEach(bp => (bp.vertices || []).forEach(add)); break;
    default: break;
  }
  return P;
}
export const clean = s => String(s || '').replace(/\\P/g, ' / ').replace(/\{\\[^;]*;/g, '').replace(/[{}]/g, '').replace(/\\[A-Za-z][^;]*;/g, '').replace(/\s+/g, ' ').trim();
