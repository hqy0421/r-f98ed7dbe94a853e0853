import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { renderMap } from '../imaging/raster.mjs';
import { encodePng } from '../imaging/png.mjs';

const scenes = [
  { id: 'estuary', name: '潮汐河口', ratio: [8, 5], accent: '#39776f' },
  { id: 'mesa', name: '沉积台地', ratio: [3, 2], accent: '#ab6c4c' },
  { id: 'glacier', name: '冰川谷地', ratio: [16, 9], accent: '#517a99' }
];

const widths = [192, 384, 640, 960];

export function* generateAssets() {
  for (const scene of scenes) {
    for (const width of widths) {
      const height = Math.round(width * scene.ratio[1] / scene.ratio[0]);
      const pixels = renderMap(scene.id, width, height);
      const bytes = encodePng(width, height, pixels);
      const digest = createHash('sha256').update(bytes).digest('hex');
      const filename = scene.id + '-' + width + '.png';
      yield {
        bytes,
        filename,
        record: {
          scene: scene.id,
          width,
          height,
          bytes: bytes.length,
          digest,
          path: '/plates/' + filename
        }
      };
    }
  }
}

export function makeCatalog(variants) {
  const assets = scenes.map(scene => {
    const candidates = variants.filter(v => v.scene === scene.id);
    return {
      ...scene,
      candidates: candidates.sort((a, b) => a.width - b.width)
    };
  });
  return { format: 1, assets };
}

export async function openCatalog(directory) {
  const catalog = JSON.parse(await readFile(join(directory, 'catalog.json'), 'utf8'));
  if (catalog.format !== 1) throw new Error('Unknown plate catalog format');
  const records = new Map();
  for (const asset of catalog.assets) {
    for (const candidate of asset.candidates) {
      const filename = candidate.path.split('/').pop();
      const bytes = await readFile(join(directory, 'plates', filename));
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (digest !== candidate.digest || bytes.length !== candidate.bytes) {
        throw new Error('Plate build does not match catalog: ' + filename);
      }
      records.set(candidate.path, { candidate, bytes });
    }
  }
  return { catalog, records };
}
