const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function rgb(hex) {
  const packed = Number.parseInt(hex, 16);
  return [
    packed >>> 16,
    (packed >>> 8) & 255,
    packed & 255
  ];
}

export function blend(left, right, fraction) {
  const t = clamp(fraction, 0, 1);
  return left.map((channel, i) => Math.round(channel + (right[i] - channel) * t));
}

function buildRamp(stops) {
  const table = new Uint8Array(256 * 3);
  let interval = 0;
  for (let n = 0; n < 256; n += 1) {
    const position = n / 255;
    while (interval < stops.length - 2 && position > stops[interval + 1][0]) {
      interval += 1;
    }
    const [start, a] = stops[interval];
    const [end, b] = stops[interval + 1];
    const fraction = (position - start) / (end - start);
    table.set(blend(rgb(a), rgb(b), fraction), n * 3);
  }
  return table;
}

const paletteStops = {
  estuary: [
    [0, '123c49'],
    [0.27, '29696d'],
    [0.40, '74a699'],
    [0.44, 'd8cc95'],
    [0.57, '9aa477'],
    [0.78, '597956'],
    [1, 'dde4bb']
  ],
  mesa: [
    [0, '443247'],
    [0.20, '775469'],
    [0.36, 'a0665c'],
    [0.51, 'ca8861'],
    [0.72, 'e5af79'],
    [0.88, 'f0d6a5'],
    [1, 'f8eed4']
  ],
  glacier: [
    [0, '162e4f'],
    [0.19, '274e6e'],
    [0.39, '47809a'],
    [0.55, '79b4ba'],
    [0.76, 'bbd4d0'],
    [0.9, 'e1e1d2'],
    [1, 'faf1df']
  ]
};

const ramps = new Map(
  Object.entries(paletteStops).map(([name, stops]) => [name, buildRamp(stops)])
);

export function sceneRamp(scene) {
  const ramp = ramps.get(scene);
  if (!ramp) throw new RangeError('Unknown map palette: ' + scene);
  return ramp;
}

export function shadePixel(buffer, offset, ramp, level, light) {
  const index = clamp(Math.round(level * 255), 0, 255) * 3;
  buffer[offset] = clamp(Math.round(ramp[index] * light), 0, 255);
  buffer[offset + 1] = clamp(Math.round(ramp[index + 1] * light), 0, 255);
  buffer[offset + 2] = clamp(Math.round(ramp[index + 2] * light), 0, 255);
}
