function physicalCrop(receipt) {
  return {
    left: receipt.crop.x / receipt.naturalWidth,
    top: receipt.crop.y / receipt.naturalHeight,
    width: receipt.crop.w / receipt.naturalWidth,
    height: receipt.crop.h / receipt.naturalHeight
  };
}

function intersect(a, b) {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null;
}

function readOverlap(plane, crop, region, raster) {
  const source = plane.canvas;
  const startX = (region.left - crop.left) / crop.width * source.width;
  const startY = (region.top - crop.top) / crop.height * source.height;
  const sourceWidth = region.width / crop.width * source.width;
  const sourceHeight = region.height / crop.height * source.height;
  const context = raster.getContext('2d', { willReadFrequently: true });
  context.clearRect(0, 0, raster.width, raster.height);
  context.drawImage(source, startX, startY, sourceWidth, sourceHeight, 0, 0, raster.width, raster.height);
  return context.getImageData(0, 0, raster.width, raster.height).data;
}

function difference(left, right) {
  let sum = 0;
  let peak = 0;
  let sampled = 0;
  for (let i = 0; i < left.length; i += 4) {
    if (!left[i + 3] || !right[i + 3]) continue;
    const diff = (Math.abs(left[i] - right[i])
      + Math.abs(left[i + 1] - right[i + 1])
      + Math.abs(left[i + 2] - right[i + 2])) / 3;
    sum += diff;
    peak = Math.max(peak, diff);
    sampled += 1;
  }
  return { mean: sampled ? sum / sampled : null, peak: sampled ? peak : null, sampled };
}

export function comparePlanes(left, right) {
  const a = left.receipt;
  const b = right.receipt;
  if (!a || !b || a.run !== b.run || a.scene !== b.scene || a.key === b.key) return null;
  const aCrop = physicalCrop(a);
  const bCrop = physicalCrop(b);
  const region = intersect(aCrop, bCrop);
  if (!region) return null;
  const raster = document.createElement('canvas');
  raster.width = 40;
  raster.height = 40;
  const leftData = readOverlap(left, aCrop, region, raster);
  const rightData = readOverlap(right, bCrop, region, raster);
  return { ...difference(leftData, rightData), coverage: region.width * region.height };
}

export function candidatePairs(run) {
  if (!run?.report || run.report.edition.stopped) return [];
  const entries = run.report.edition.slots.filter(slot => slot.selected);
  const pairs = [];
  for (const [index, first] of entries.entries()) {
    for (const second of entries.slice(index + 1)) {
      if (first.scene === second.scene) pairs.push([first.key, second.key]);
    }
  }
  return pairs;
}
