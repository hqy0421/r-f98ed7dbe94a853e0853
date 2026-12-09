import { reconcile } from './resources.mjs';
import { unionDuration } from './cost.mjs';

function trafficClass(pair, chosen) {
  const { resource, receipt } = pair;
  if (resource && chosen.has(resource.name)) return 'printed';
  const status = resource?.status || receipt?.status || null;
  if (status !== null && status >= 400) return 'failed';
  if (receipt?.outcome === 'closed') return 'interrupted';
  if (status === 200) return 'unused';
  return 'unknown';
}

function group(kind) {
  return {
    kind,
    deliveries: 0,
    receiptBytes: 0,
    browserBytes: 0,
    encodedBytes: 0,
    browserKnown: 0,
    receiptKnown: 0,
    firstByteSum: 0,
    firstByteCount: 0,
    bodyIntervals: []
  };
}

function settleGroup(row) {
  const { bodyIntervals, firstByteSum, firstByteCount, ...counts } = row;
  return {
    ...counts,
    meanFirstByte: firstByteCount ? firstByteSum / firstByteCount : null,
    bodyBusy: bodyIntervals.length ? unionDuration(bodyIntervals) : null
  };
}

function addDelivery(bucket, pair) {
  const { resource, receipt } = pair;
  bucket.deliveries += 1;
  if (receipt) {
    bucket.receiptKnown += 1;
    bucket.receiptBytes += receipt.written;
  }
  if (!resource) return;
  bucket.browserKnown += 1;
  bucket.browserBytes += resource.transfer;
  bucket.encodedBytes += resource.encoded;
  if (resource.firstByte > 0) {
    bucket.firstByteSum += Math.max(0, resource.firstByte - resource.start);
    bucket.firstByteCount += 1;
    bucket.bodyIntervals.push([resource.firstByte, resource.end]);
  }
}

function byScene(pairs) {
  const scenes = new Map();
  for (const pair of pairs) {
    const route = pair.receipt?.path ?? pair.resource.path;
    const scene = route.split('/').at(-1).split('-')[0];
    const bySlot = scenes.get(scene) ?? new Map();
    const key = pair.resource?.slot ?? pair.receipt.slot;
    if (!bySlot.has(key)) bySlot.set(key, group(key));
    addDelivery(bySlot.get(key), pair);
    scenes.set(scene, bySlot);
  }
  return Array.from(scenes, ([scene, buckets]) => ({
    scene,
    slots: Array.from(buckets.values(), settleGroup)
  }));
}

export function transferBreakdown(report) {
  const sources = report.edition.slots
    .map(slot => slot.selected?.currentSrc)
    .filter(Boolean);
  const chosen = new Set(sources);
  const pairs = reconcile(report.resources, report.receipts);
  const groups = new Map();
  for (const pair of pairs) {
    const kind = trafficClass(pair, chosen);
    if (!groups.has(kind)) groups.set(kind, group(kind));
    addDelivery(groups.get(kind), pair);
  }
  const matched = pairs.filter(pair => pair.resource && pair.receipt).length;
  const fromOriginOnly = pairs.filter(pair => !pair.resource).length;
  return {
    classes: Array.from(groups.values(), settleGroup),
    scenes: byScene(pairs),
    matched,
    fromOriginOnly,
    fromBrowserOnly: pairs.length - matched - fromOriginOnly
  };
}

function overlapTime(interval, window) {
  return Math.max(0, Math.min(interval[1], window[1]) - Math.max(interval[0], window[0]));
}

export function channelActivity(resources, timeOrigin, end, bins = 16) {
  const duration = Math.max(1, end - timeOrigin);
  const width = duration / bins;
  const result = [];
  for (let index = 0; index < bins; index += 1) {
    const start = timeOrigin + index * width;
    const stop = start + width;
    const window = [start, stop];
    const occupied = [];
    let simultaneous = 0;
    let arrivals = 0;
    for (const row of resources) {
      if (row.firstByte <= 0) continue;
      const interval = [row.firstByte, row.end];
      if (overlapTime(interval, window) > 0) {
        simultaneous += 1;
        occupied.push([Math.max(start, row.firstByte), Math.min(stop, row.end)]);
      }
      if (row.end >= start && (row.end < stop || index === bins - 1 && row.end === stop)) {
        arrivals += row.encoded;
      }
    }
    result.push({
      start: start - timeOrigin,
      end: stop - timeOrigin,
      occupied: unionDuration(occupied) / width,
      touching: simultaneous,
      arrivals
    });
  }
  return result;
}
