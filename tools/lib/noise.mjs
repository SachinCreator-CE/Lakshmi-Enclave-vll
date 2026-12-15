// Deterministic, tileable noise for the procedural textures (no Math.random: the same build gives the same model).
// All noise here wraps: a texture made from it repeats without seams when the period matches the image.

export function rng(seed = 1) { // Park-Miller: returns () => [0, 1)
  let s = (Math.floor(seed) % 2147483647 + 2147483647) % 2147483647 || 1;
  return () => (s = s * 16807 % 2147483647) / 2147483647;
}

const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;

// Periodic value noise: makeNoise(seed)(x, y, px, py) in [0, 1], period px by py lattice cells (whole numbers).
export function makeNoise(seed = 1) {
  const r = rng(seed), N = 512, perm = new Uint16Array(N), val = new Float32Array(N);
  for (let i = 0; i < N; i++) { perm[i] = i; val[i] = r(); }
  for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const h = (i, j) => val[perm[(perm[((i % N) + N) % N] + (((j % N) + N) % N)) % N]];
  return (x, y, px = 256, py = 256) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = fade(x - xi), fy = fade(y - yi);
    const w = i => ((i % px) + px) % px, z = j => ((j % py) + py) % py;
    const a = h(w(xi), z(yi)), b = h(w(xi + 1), z(yi)), c = h(w(xi), z(yi + 1)), d = h(w(xi + 1), z(yi + 1));
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  };
}

// Fractal sum of periodic noise: fbm(noise, u, v, cells, octaves) for u, v in [0, 1) image space; tiles at u, v = 1.
export function fbm(noise, u, v, cells = 4, octaves = 5, gain = 0.5) {
  let sum = 0, amp = 1, norm = 0, c = cells;
  for (let o = 0; o < octaves; o++) { sum += amp * noise(u * c, v * c, c, c); norm += amp; amp *= gain; c *= 2; }
  return sum / norm;
}

export const clamp01 = x => Math.max(0, Math.min(1, x));
export const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
export const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
