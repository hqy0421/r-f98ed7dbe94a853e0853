const buckets = 16;

function luminance(r, g, b) {
  return (r * 54 + g * 183 + b * 19) / 256;
}

function percentile(histogram, fraction, count) {
  const target = Math.max(1, Math.ceil(count * fraction));
  let seen = 0;
  for (let bin = 0; bin < histogram.length; bin += 1) {
    seen += histogram[bin];
    if (seen >= target) return bin;
  }
  return null;
}

export function samplePlane(context, width, height, budget = 16384) {
  const step = Math.max(1, Math.ceil(Math.sqrt(width * height / budget)));
  const image = context.getImageData(0, 0, width, height);
  const bins = new Uint32Array(buckets);
  let red = 0;
  let green = 0;
  let blue = 0;
  let opaque = 0;
  let translucent = 0;
  let count = 0;
  let neighbors = 0;
  let edgeMean = 0;
  for (let y = Math.floor(step / 2); y < height; y += step) {
    let last = null;
    for (let x = Math.floor(step / 2); x < width; x += step) {
      const i = (y * width + x) * 4;
      const a = image.data[i + 3];
      count += 1;
      if (a === 0) {
        last = null;
        continue;
      }
      if (a === 255) opaque += 1;
      else translucent += 1;
      const r = image.data[i];
      const g = image.data[i + 1];
      const b = image.data[i + 2];
      const luma = luminance(r, g, b);
      bins[Math.min(buckets - 1, Math.floor(luma / buckets))] += 1;
      red += r;
      green += g;
      blue += b;
      if (last !== null) {
        neighbors += 1;
        edgeMean += Math.abs(luma - last);
      }
      last = luma;
    }
  }
  const colorCount = opaque + translucent;
  return {
    step,
    count,
    opaque,
    translucent,
    empty: count - colorCount,
    bins: Array.from(bins),
    medianBin: percentile(bins, 0.5, colorCount),
    lowBin: percentile(bins, 0.1, colorCount),
    highBin: percentile(bins, 0.9, colorCount),
    mean: colorCount
      ? [red, green, blue].map(total => Math.round(total / colorCount))
      : null,
    edgeMean: neighbors ? edgeMean / neighbors : null
  };
}

export function coordinateFor(client, bounds, pixels) {
  if (!bounds.width || !bounds.height) return null;
  const x = (client.x - bounds.left) / bounds.width;
  const y = (client.y - bounds.top) / bounds.height;
  if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
  return { x: Math.floor(pixels.width * x), y: Math.floor(pixels.height * y) };
}

export function sourceCoordinate(receipt, point) {
  if (!receipt) return null;
  if (point.x < 0 || point.y < 0 || point.x >= receipt.rasterWidth || point.y >= receipt.rasterHeight) {
    return null;
  }
  const scaleX = receipt.width / receipt.naturalWidth;
  const scaleY = receipt.height / receipt.naturalHeight;
  const crop = receipt.crop;
  const x = Math.floor((crop.x + (point.x + 0.5) / receipt.rasterWidth * crop.w) * scaleX);
  const y = Math.floor((crop.y + (point.y + 0.5) / receipt.rasterHeight * crop.h) * scaleY);
  return {
    x: Math.min(receipt.width - 1, x),
    y: Math.min(receipt.height - 1, y)
  };
}

export function inspectPixel(plane, point) {
  const source = sourceCoordinate(plane.receipt, point);
  if (!source) return null;
  const context = plane.canvas.getContext('2d');
  const data = Array.from(context.getImageData(point.x, point.y, 1, 1).data);
  return { canvas: point, source, data };
}

export function pixelDistribution(stats) {
  const coverage = stats.count === 0 ? null : (stats.opaque + stats.translucent) / stats.count;
  let dark = 0;
  let mid = 0;
  let bright = 0;
  for (const [index, count] of stats.bins.entries()) {
    if (index < 4) dark += count;
    else if (index < 12) mid += count;
    else bright += count;
  }
  const mean = stats.mean
    ? '#' + stats.mean.map(value => value.toString(16).padStart(2, '0')).join('')
    : null;
  function range(bin) {
    return bin === null ? null : [bin * 16, bin * 16 + 15];
  }
  return {
    coverage,
    mean,
    median: range(stats.medianBin),
    contrast: stats.edgeMean,
    groups: { dark, mid, bright }
  };
}
