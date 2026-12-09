import { layoutSlots } from './layout.mjs';

export const spreads = {
  feature: '封面与副图',
  strip: '双幅横带',
  proof: '同景校样'
};

export const routes = {
  clear: '本地直送',
  radio: '分段慢线',
  shelf: '河口仅余小片',
  closed: '整架缺片'
};

export const rotations = {
  estuary: ['estuary', 'mesa', 'glacier'],
  mesa: ['mesa', 'glacier', 'estuary'],
  glacier: ['glacier', 'estuary', 'mesa']
};

export const defaults = Object.freeze({
  spread: 'feature',
  lead: 'estuary',
  line: 'clear',
  parallel: 2,
  width: 640,
  capacity: 4
});

function option(value, options, fallback) {
  return Object.hasOwn(options, value) ? value : fallback;
}

function integer(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || value === null || value === '') return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeSettings(raw) {
  return {
    spread: option(raw.spread, spreads, defaults.spread),
    lead: option(raw.lead, rotations, defaults.lead),
    line: option(raw.line, routes, defaults.line),
    parallel: integer(raw.parallel, 1, 3, defaults.parallel),
    width: integer(raw.width, 256, 880, defaults.width),
    capacity: integer(raw.capacity, 1, 8, defaults.capacity)
  };
}

export function capacityBytes(settings) {
  return normalizeSettings(settings).capacity * 1024 * 1024;
}

export function readQuery(search) {
  const params = new URLSearchParams(search);
  return normalizeSettings(Object.fromEntries(params));
}

export function settingsQuery(settings) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(normalizeSettings(settings))) {
    params.set(key, String(value));
  }
  return params.toString();
}

export function createPlan(raw, catalog, viewport, density, run) {
  const settings = normalizeSettings(raw);
  const available = Math.max(160, Math.floor(viewport));
  const width = Math.min(settings.width, available);
  const scale = Math.min(3, Math.max(1, density || 1));
  const scenes = rotations[settings.lead];
  const layout = layoutSlots(settings.spread, width, scenes);
  const slots = layout.slots.map(slot => {
    const asset = catalog.get(slot.scene);
    if (!asset) throw new Error('Plate family missing: ' + slot.scene);
    return {
      ...slot,
      asset,
      target: Math.ceil(slot.w * scale),
      ticket: { run, slot: slot.key, line: settings.line }
    };
  });
  return {
    run,
    settings,
    density: scale,
    viewport: available,
    width,
    height: layout.height,
    slots
  };
}
