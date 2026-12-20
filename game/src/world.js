// world.js — the Arctic fjord: seeded layout, terrain height field, rescue route.
// One job: describe where everything is. Rendering lives in render3d.js.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// Smooth value noise on a coarse lattice, deterministic for a given seed.
function makeNoise(seed) {
  const rand = makeRng(seed * 7919 + 13);
  const grid = new Float32Array(256 * 256);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (ix, iz) => grid[((iz & 255) << 8) | (ix & 255)];
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = at(ix, iz), b = at(ix + 1, iz), c = at(ix, iz + 1), d = at(ix + 1, iz + 1);
    return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
  };
}

// The snow runway beside the village: a flat strip running north (-z).
export const RUNWAY = { x: -150, zNear: 470, zFar: 130, width: 34, y: 6 };
export const VILLAGE = { x: -40, z: 430 };
export const LIGHTHOUSE = { x: 150, z: 300 };

// Eight rescue rings arcing from the airstrip, out over the frozen fjord, and back.
export const RINGS = [
  { x: -150, y: 90,  z: -60,   camp: 'Camp Aila' },
  { x: -40,  y: 130, z: -420,  camp: 'Camp Bero' },
  { x: 190,  y: 165, z: -760,  camp: 'Camp Cira' },
  { x: 420,  y: 150, z: -1080, camp: 'Camp Duna' },
  { x: 520,  y: 185, z: -1420, camp: 'Camp Esko' },
  { x: 330,  y: 160, z: -1720, camp: 'Camp Fjell' },
  { x: 40,   y: 135, z: -1560, camp: 'Camp Gerd' },
  { x: -160, y: 105, z: -980,  camp: 'Camp Halla' },
];
export const RING_RADIUS = 17;

// Centreline of the fjord channel as it bends through the mountains.
export function fjordCenterX(z) {
  return 260 * Math.sin(z / 1050) + 90 * Math.sin(z / 430 + 1.7);
}

export function buildWorld(seed) {
  const noise = makeNoise(seed);
  const noise2 = makeNoise(seed + 101);

  // Terrain height: flat cracked ice in the channel, snow slopes, rocky ridges.
  function terrainHeight(x, z) {
    const dChannel = Math.abs(x - fjordCenterX(z));
    const rise = Math.max(0, dChannel - 300);
    let h = Math.pow(rise / 620, 1.65) * 340;
    h += noise(x / 420, z / 420) * 90 * Math.min(1, rise / 500);
    h += noise2(x / 130, z / 130) * 22 * Math.min(1, rise / 260);
    // Southern shore shelf where the village and runway sit.
    const shore = smoothstep(560, 240, z) * smoothstep(700, 260, Math.abs(x + 60));
    h = h * (1 - shore * 0.92) + shore * 5;
    // Flatten the runway strip and its apron.
    const rd = Math.max(Math.abs(x - RUNWAY.x) - RUNWAY.width, 0);
    const rz = z < RUNWAY.zFar - 60 ? RUNWAY.zFar - 60 - z : z > RUNWAY.zNear + 40 ? z - RUNWAY.zNear - 40 : 0;
    const flat = smoothstep(90, 0, Math.hypot(rd, rz));
    h = h * (1 - flat) + RUNWAY.y * flat;
    if (dChannel < 300 && z < 240) h = Math.min(h, 0); // frozen fjord surface
    return h;
  }

  // Village houses with warm windows, scattered deterministically.
  const rand = makeRng(seed * 31 + 7);
  const houses = [];
  for (let i = 0; i < 30; i++) {
    const hx = VILLAGE.x + (rand() - 0.5) * 260;
    const hz = VILLAGE.z + (rand() - 0.5) * 190;
    if (Math.abs(hx - RUNWAY.x) < 46) continue;
    houses.push({
      x: hx, z: hz, w: 14 + rand() * 12, d: 12 + rand() * 10,
      h: 8 + rand() * 7, rot: rand() * Math.PI,
      tint: 0.75 + rand() * 0.45, windows: 2 + Math.floor(rand() * 4),
    });
  }

  // Pine forest: positions on the lower snow slopes only.
  const trees = [];
  for (let i = 0; i < 2600 && trees.length < 850; i++) {
    const tx = (rand() - 0.5) * 3400, tz = 620 - rand() * 2900;
    const th = terrainHeight(tx, tz);
    if (th < 9 || th > 150) continue;
    if (Math.abs(tx - RUNWAY.x) < 60 && tz > 40 && tz < 560) continue;
    trees.push({ x: tx, y: th, z: tz, s: 0.8 + rand() * 1.5, lean: (rand() - 0.5) * 0.08 });
  }

  // Stranded camps on the ice below each ring: tent, sled, flare spot.
  const camps = RINGS.map((r, i) => ({
    x: r.x + (rand() - 0.5) * 60, z: r.z + 40 + rand() * 50,
    name: r.camp, hue: i % 2,
  }));

  return { seed, terrainHeight, houses, trees, camps, noise };
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
