const seeds = {
  estuary: 107,
  mesa: 253,
  glacier: 809
};

function hash(x, y, seed) {
  let v = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed;
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(seed) {
  const side = 128;
  const mask = side - 1;
  const tile = new Float32Array(side * side);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      tile[y * side + x] = hash(x, y, seed);
    }
  }
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const dx = x - i;
    const dy = y - j;
    const u = dx * dx * (3 - 2 * dx);
    const v = dy * dy * (3 - 2 * dy);
    const a = tile[(j & mask) * side + (i & mask)];
    const b = tile[(j & mask) * side + ((i + 1) & mask)];
    const c = tile[((j + 1) & mask) * side + (i & mask)];
    const d = tile[((j + 1) & mask) * side + ((i + 1) & mask)];
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}

function estuary(u, v, rough, swell) {
  const channel = 0.56 + 0.12 * Math.sin(u * 8 + swell * 2);
  const bank = Math.min(1, Math.abs(v - channel) * 3);
  const mudflat = bank * (0.47 + rough * 0.21);
  const creeks = Math.cos(21 * u - 11 * v + 5 * swell);
  return 0.12 + mudflat + 0.09 * creeks + 0.07 * rough;
}

function mesa(u, v, rough, swell) {
  const spine = u * 0.85 - v * 0.31;
  const ridges = Math.sin(spine * 13 + 4 * swell);
  const elevation = 0.46 + 0.25 * ridges + 0.22 * (rough - 0.5);
  const bench = Math.floor(elevation * 9) / 9;
  return elevation * 0.65 + bench * 0.35 + 0.08 * (1 - v);
}

function glacier(u, v, rough, swell) {
  const valley = Math.abs(v - 0.53 + 0.22 * Math.cos(u * 5 + swell));
  const ice = Math.max(0, 1 - valley * 3);
  const fracture = Math.abs(Math.sin(24 * u + 7 * v + 6 * swell));
  return 0.17 + ice * 0.50 + rough * 0.22 + fracture * 0.1;
}

const profiles = { estuary, mesa, glacier };

export function sampler(scene) {
  const profile = profiles[scene];
  if (typeof profile !== 'function') throw new RangeError('Unknown terrain');
  const noise = tileNoise(seeds[scene]);
  return (u, v) => {
    const swell = noise(u * 3.8 + 11, v * 3.8 + 7);
    const rough = 0.58 * noise(u * 12 + swell, v * 12)
      + 0.29 * noise(u * 27, v * 27 + swell)
      + 0.13 * noise(u * 74, v * 74);
    return Math.max(0, Math.min(1, profile(u, v, rough, swell)));
  };
}

export function heightField(scene, width, height) {
  const stride = width + 2;
  const field = new Float32Array(stride * (height + 2));
  const sample = sampler(scene);
  for (let y = -1; y <= height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = -1; x <= width; x += 1) {
      field[(y + 1) * stride + x + 1] = sample((x + 0.5) / width, v);
    }
  }
  return { stride, field };
}
