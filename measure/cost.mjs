import { reconcile } from './resources.mjs';

function total(rows, selector) {
  return rows.reduce((sum, row) => sum + (selector(row) ?? 0), 0);
}

export function unionDuration(intervals) {
  const sorted = intervals
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && a <= b)
    .sort((left, right) => left[0] - right[0]);
  let sum = 0;
  let start = null;
  let end = null;
  for (const [a, b] of sorted) {
    if (end !== null && a > end) {
      sum += end - start;
      start = null;
    }
    if (start === null) {
      start = a;
      end = b;
    } else {
      end = Math.max(end, b);
    }
  }
  return start === null ? 0 : sum + end - start;
}

function imageCost(selected) {
  if (!selected) return null;
  const sourcePixels = selected.width * selected.height;
  const rasterPixels = selected.rasterWidth * selected.rasterHeight;
  const naturalScale = selected.width / selected.naturalWidth;
  const usedWidth = selected.crop.w * naturalScale;
  const usedHeight = selected.crop.h * selected.height / selected.naturalHeight;
  const cropPixels = Math.min(sourcePixels, Math.round(usedWidth * usedHeight));
  return {
    sourcePixels,
    rasterPixels,
    cropPixels,
    clippedPixels: sourcePixels - cropPixels,
    resolutionRatio: usedWidth / selected.rasterWidth,
    rgbaEstimate: sourcePixels * 4,
    backingEstimate: rasterPixels * 4
  };
}

function slotCost(slot, ledger, pairs) {
  const attempts = ledger.attempts.filter(sample => sample.slot === slot.key);
  const deliveries = pairs.filter(pair => (pair.resource ?? pair.receipt).slot === slot.key);
  const chosen = slot.selected?.currentSrc;
  const queue = ledger.queues.find(item => item.key === slot.key);
  const success = attempts.find(sample => sample.currentSrc === chosen && sample.outcome === 'decoded');
  const selectedResource = deliveries.find(pair => pair.resource?.name === chosen)?.resource;
  const afterResponse = success && selectedResource
    ? Math.max(0, success.ended - selectedResource.end)
    : null;
  return {
    key: slot.key,
    scene: slot.scene,
    required: slot.required,
    phase: slot.phase,
    chosenWidth: slot.selected?.width ?? null,
    calls: attempts.length,
    wait: queue?.wait ?? null,
    decodeWait: success ? success.ended - success.called : null,
    afterResponse,
    commitDelay: success && slot.committedAt !== null ? slot.committedAt - success.ended : null,
    wireBytes: total(deliveries, pair => pair.resource?.transfer),
    servedBytes: total(deliveries, pair => pair.receipt?.written),
    unsuccessfulBytes: total(deliveries, pair => {
      return pair.resource?.name === chosen && chosen ? 0 : pair.receipt?.written;
    }),
    pixels: imageCost(slot.selected)
  };
}

export function summarizeRun(edition, ledger, resources, receipts, frameAt, capacity = null) {
  const pairs = reconcile(resources, receipts);
  const slots = edition.slots.map(slot => slotCost(slot, ledger, pairs));
  const intervals = resources.map(row => [row.start, row.end]);
  const decodeIntervals = ledger.attempts.map(row => [row.called, row.ended]);
  const ready = edition.firstReady;
  return {
    run: edition.run,
    slots,
    printed: slots.filter(slot => slot.phase === 'printed').length,
    required: slots.filter(slot => slot.required).length,
    canProof: edition.canProof,
    firstCommit: ready === null ? null : ready - ledger.start,
    firstFrame: frameAt === null ? null : frameAt - ledger.start,
    elapsed: ledger.end === null ? null : ledger.end - ledger.start,
    networkBusy: unionDuration(intervals),
    decodeWindow: unionDuration(decodeIntervals),
    capacityPeak: capacity?.peak ?? null,
    capacityBlocked: capacity
      ? unionDuration(capacity.blocked.map(hold => [hold.queued, hold.admitted]))
      : null,
    resources: resources.length,
    transfers: total(resources, row => row.transfer),
    bodyBytes: total(receipts, row => row.written),
    attempts: ledger.attempts.length,
    misses: ledger.attempts.filter(row => row.outcome === 'unavailable').length,
    sourcePixels: total(slots, slot => slot.pixels?.sourcePixels),
    backingPixels: total(slots, slot => slot.pixels?.rasterPixels),
    unmatched: pairs.filter(pair => !pair.resource || !pair.receipt).length
  };
}
