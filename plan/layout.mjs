const columns = {
  feature: [
    { key: 'lead', scene: 0, part: 1, ratio: 2.35, required: true, label: '主图' },
    { key: 'inset', scene: 1, part: 0.5, ratio: 1.85, required: true, label: '副图' },
    { key: 'note', scene: 2, part: 0.5, ratio: 1.85, required: false, label: '附图' }
  ],
  strip: [
    { key: 'west', scene: 0, part: 0.5, ratio: 1.55, required: true, label: '西幅' },
    { key: 'east', scene: 1, part: 0.5, ratio: 1.55, required: true, label: '东幅' },
    { key: 'foot', scene: 2, part: 1, ratio: 3.1, required: false, label: '横带' }
  ],
  proof: [
    { key: 'full', scene: 0, part: 1, ratio: 1.85, required: true, label: '整幅' },
    { key: 'detail', scene: 0, part: 0.5, ratio: 1.2, required: false, label: '同景小样' },
    { key: 'key', scene: 1, part: 0.5, ratio: 1.2, required: false, label: '参照图' }
  ]
};

export function layoutSlots(name, sheetWidth, scenes) {
  if (!Object.hasOwn(columns, name)) throw new RangeError('Unknown spread');
  const gap = 8;
  const width = Math.max(2, Math.floor(sheetWidth));
  const half = Math.floor((width - gap) / 2);
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  const slots = [];
  for (const spec of columns[name]) {
    const w = spec.part === 1 ? width : half;
    if (x && x + w > width) {
      x = 0;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    const h = Math.max(1, Math.round(w / spec.ratio));
    slots.push({
      key: spec.key,
      scene: scenes[spec.scene],
      required: spec.required,
      label: spec.label,
      x, y, w, h
    });
    rowHeight = Math.max(rowHeight, h);
    x += w + gap;
  }
  return { width, height: y + rowHeight, slots, gap };
}

export function fitCrop(sourceWidth, sourceHeight, frameWidth, frameHeight) {
  const frameAspect = frameWidth / frameHeight;
  const sourceAspect = sourceWidth / sourceHeight;
  const w = sourceAspect > frameAspect ? sourceHeight * frameAspect : sourceWidth;
  const h = sourceAspect < frameAspect ? sourceWidth / frameAspect : sourceHeight;
  return {
    x: (sourceWidth - w) / 2,
    y: (sourceHeight - h) / 2,
    w,
    h
  };
}

export function backingSize(slot, density) {
  return {
    width: Math.max(1, Math.round(slot.w * density)),
    height: Math.max(1, Math.round(slot.h * density))
  };
}
