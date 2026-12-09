const version = 1;
const storeKey = 'image-desk-runs-v1';
const limit = 12;

function isFiniteOrNull(value) {
  return value === null || (Number.isFinite(value) && value >= 0);
}

function valid(row) {
  return row && row.version === version
    && typeof row.id === 'string' && typeof row.saved === 'string'
    && typeof row.settings?.spread === 'string'
    && typeof row.settings?.lead === 'string'
    && typeof row.settings?.line === 'string'
    && Number.isInteger(row.settings.parallel)
    && Number.isFinite(row.width) && Number.isFinite(row.density)
    && ['frame', 'ready', 'wire', 'busy', 'pixels', 'misses'].every(key => isFiniteOrNull(row[key]));
}

export function restoreHistory(storage) {
  try {
    const raw = JSON.parse(storage.getItem(storeKey) || '[]');
    return Array.isArray(raw) ? raw.filter(valid).slice(0, limit) : [];
  } catch {
    return [];
  }
}

export function historyRecord(plan, summary) {
  return {
    version,
    id: plan.run,
    saved: new Date().toISOString(),
    settings: { ...plan.settings },
    width: plan.width,
    density: plan.density,
    ready: summary.firstCommit,
    frame: summary.firstFrame,
    wire: summary.transfers,
    busy: summary.networkBusy,
    pixels: summary.sourcePixels,
    misses: summary.misses
  };
}

export function appendHistory(rows, item, storage) {
  const updated = [item, ...rows.filter(row => row.id !== item.id)].slice(0, limit);
  let persisted = true;
  try {
    storage.setItem(storeKey, JSON.stringify(updated));
  } catch {
    persisted = false;
  }
  return { updated, persisted };
}

const dimensions = [
  ['spread', '版式'],
  ['lead', '主图'],
  ['line', '线路'],
  ['parallel', '并行位'],
  ['capacity', '解码容量']
];

export function compareRuns(before, after) {
  if (!before || !after) return null;
  const changes = [];
  for (const [field, label] of dimensions) {
    if (before.settings[field] !== after.settings[field]) changes.push(label);
  }
  if (before.width !== after.width) changes.push('版宽');
  if (before.density !== after.density) changes.push('像素密度');
  const deltas = {};
  for (const field of ['ready', 'frame', 'wire', 'busy', 'pixels', 'misses']) {
    const a = before[field];
    const b = after[field];
    deltas[field] = a === null || b === null ? null : b - a;
  }
  return {
    before: before.id,
    after: after.id,
    changes,
    deltas
  };
}
