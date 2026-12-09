import { backingSize, fitCrop } from '../plan/layout.mjs';

function makeCanvas(slot, density) {
  const canvas = document.createElement('canvas');
  const size = backingSize(slot, density);
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.style.width = slot.w + 'px';
  canvas.style.height = slot.h + 'px';
  canvas.setAttribute('aria-label', slot.label + ' · ' + slot.asset.name);
  return canvas;
}

function placeholder(canvas, missing) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = missing ? '#e9ddd2' : '#dfe4d9';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = missing ? '#b8a99c' : '#c4cabe';
  const step = Math.max(16, Math.round(w / 30));
  ctx.beginPath();
  for (let x = -h; x < w; x += step) {
    ctx.moveTo(x, h);
    ctx.lineTo(x + h, 0);
  }
  ctx.stroke();
}

export class PressBoard {
  #planes = new Map();

  constructor(host, plan) {
    this.plan = plan;
    this.root = document.createElement('div');
    this.root.className = 'spread';
    this.root.style.width = plan.width + 'px';
    this.root.style.height = plan.height + 'px';
    for (const slot of plan.slots) this.#mount(slot);
    host.replaceChildren(this.root);
  }

  #mount(slot) {
    const wrapper = document.createElement('figure');
    wrapper.style.left = slot.x + 'px';
    wrapper.style.top = slot.y + 'px';
    const canvas = makeCanvas(slot, this.plan.density);
    placeholder(canvas, false);
    const caption = document.createElement('figcaption');
    caption.textContent = slot.label + ' · 等候';
    wrapper.append(canvas, caption);
    this.root.append(wrapper);
    this.#planes.set(slot.key, { canvas, caption, slot, receipt: null });
  }

  print(slot, result) {
    const plane = this.#planes.get(slot.key);
    if (!plane || !this.root.isConnected || !result.image) return null;
    const image = result.image;
    const { canvas, caption } = plane;
    const ctx = canvas.getContext('2d');
    const crop = fitCrop(image.naturalWidth, image.naturalHeight, canvas.width, canvas.height);
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
    const receipt = {
      run: this.plan.run,
      key: slot.key,
      scene: slot.scene,
      path: result.variant.path,
      digest: result.variant.digest,
      currentSrc: result.sample.currentSrc,
      width: result.variant.width,
      height: result.variant.height,
      rasterWidth: canvas.width,
      rasterHeight: canvas.height,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      crop,
      at: performance.now()
    };
    plane.receipt = receipt;
    caption.textContent = slot.label + ' · ' + slot.asset.name + ' / ' + receipt.width + 'w';
    return receipt;
  }

  markMissing(key) {
    const plane = this.#planes.get(key);
    placeholder(plane.canvas, true);
    plane.caption.textContent = plane.slot.label + ' · 缺片';
    plane.receipt = null;
  }

  plane(key) {
    return this.#planes.get(key);
  }
}
