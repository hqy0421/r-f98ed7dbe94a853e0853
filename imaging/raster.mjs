import { heightField } from './terrain.mjs';
import { sceneRamp, shadePixel } from './color.mjs';

function contourWeight(level, dx, dy) {
  const count = 23;
  const distance = Math.abs(level * count - Math.round(level * count));
  const footprint = Math.min(0.27, Math.max(0.028, (Math.abs(dx) + Math.abs(dy)) * count * 0.6));
  return Math.max(0, 1 - distance / footprint);
}

function mapRelief(dx, dy, width, height) {
  const nx = dx * width * 0.065;
  const ny = dy * height * 0.065;
  const norm = Math.sqrt(1 + nx * nx + ny * ny);
  const diffuse = (0.56 + nx * 0.48 + ny * 0.67) / norm;
  return 0.87 + diffuse * 0.24;
}

function surveyGrid(x, y, width, height) {
  const u = ((x + 0.5) / width) * 8;
  const v = ((y + 0.5) / height) * 5;
  const dx = Math.abs(u - Math.round(u)) * width / 8;
  const dy = Math.abs(v - Math.round(v)) * height / 5;
  if (dx < 0.8 && dy < 4) return 0.76;
  if (dy < 0.8 && dx < 4) return 0.76;
  return 1;
}

export function renderMap(scene, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new TypeError('Map dimensions must be integers');
  }
  if (width < 1 || height < 1 || width * height > 4_000_000) {
    throw new RangeError('Map dimensions exceed the sample envelope');
  }
  const ramp = sceneRamp(scene);
  const { field, stride } = heightField(scene, width, height);
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y + 1) * stride + x + 1;
      const level = field[i];
      const dx = (field[i + 1] - field[i - 1]) / 2;
      const dy = (field[i + stride] - field[i - stride]) / 2;
      const relief = mapRelief(dx, dy, width, height);
      const contour = 1 - 0.24 * contourWeight(level, dx, dy);
      const grid = surveyGrid(x, y, width, height);
      const light = relief * contour * grid;
      shadePixel(pixels, (y * width + x) * 3, ramp, level, light);
    }
  }
  return pixels;
}
