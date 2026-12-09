import { cp, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { generateAssets, makeCatalog } from '../origin/catalog.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, '.build');
const temp = join(root, '.build-' + process.pid);
try {
  await mkdir(join(temp, 'plates'), { recursive: true });
  const records = [];
  for (const { bytes, filename, record } of generateAssets()) {
    await writeFile(join(temp, 'plates', filename), bytes);
    records.push(record);
  }
  await writeFile(join(temp, 'catalog.json'), JSON.stringify(makeCatalog(records)));
  const web = join(temp, 'web');
  await mkdir(web);
  for (const file of ['index.html','desk','decode','stage','plan','measure']) {
    await cp(join(root, file), join(web, file), { recursive: true });
  }
  await rm(output, { force: true, recursive: true });
  await rename(temp, output);
  console.log('Built', records.length, 'original PNG plates,', records.reduce((n, r) => n + r.bytes, 0), 'bytes');
} finally {
  await rm(temp, { force: true, recursive: true });
}
