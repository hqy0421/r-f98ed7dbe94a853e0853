import { coordinateFor, inspectPixel, pixelDistribution, samplePlane } from '../measure/pixels.mjs';
import { element, integer } from './dom.mjs';

function announceSample(output, result) {
  if (!result) {
    output.textContent = '当前像素不可读。';
    return;
  }
  const { canvas, source, data } = result;
  output.textContent = '画布 (' + canvas.x + ', ' + canvas.y + ') · 源约 ('
    + source.x + ', ' + source.y + ') · RGBA ' + data.join(', ');
}

function colorHistogram(stats) {
  const plot = element('div', 'histogram');
  plot.setAttribute('role', 'img');
  plot.setAttribute('aria-label', '亮度分布，16 个区间');
  const peak = Math.max(1, ...stats.bins);
  stats.bins.forEach((value, index) => {
    const bin = element('span', 'histogram-bin');
    bin.style.height = value / peak * 100 + '%';
    bin.title = index * 16 + '–' + (index * 16 + 15) + ' · ' + integer(value);
    plot.append(bin);
  });
  return plot;
}

export class PixelInspector {
  #run = null;
  #picked = null;
  #cached = null;
  #pick;
  #output;
  #histogram;

  constructor(host, boardHost) {
    this.#output = element('output', 'pixel-output', '落图后点击画板取色。');
    this.#histogram = element('div', 'histogram-readout');
    this.#pick = element('button', 'quiet', '统计选中画布');
    this.#pick.type = 'button';
    this.#pick.disabled = true;
    host.replaceChildren(this.#output, this.#pick, this.#histogram);
    boardHost.addEventListener('click', event => {
      const canvas = event.target;
      if (!(canvas instanceof HTMLCanvasElement) || !this.#run) return;
      const slot = this.#run.plan.slots.find(item => this.#run.board.plane(item.key).canvas === canvas);
      if (!slot) return;
      const plane = this.#run.board.plane(slot.key);
      const point = coordinateFor(
        { x: event.clientX, y: event.clientY },
        canvas.getBoundingClientRect(),
        canvas
      );
      if (!point) return;
      const sample = inspectPixel(plane, point);
      announceSample(this.#output, sample);
      this.#pick.disabled = !sample;
      this.#picked = sample ? plane : null;
      if (this.#cached?.plane !== plane) this.#histogram.replaceChildren();
    });
    this.#pick.addEventListener('click', () => this.#plot());
  }

  reset(run) {
    this.#run = run;
    this.#picked = null;
    this.#cached = null;
    this.#pick.disabled = true;
    this.#output.textContent = '落图后点击画板取色。';
    this.#histogram.replaceChildren();
  }

  update(run) {
    if (this.#run === run && run.edition.snapshot().stopped) {
      this.#picked = null;
      this.#pick.disabled = true;
    }
  }

  #plot() {
    const plane = this.#picked;
    if (!plane?.receipt) return;
    if (this.#cached?.plane !== plane) {
      const { canvas } = plane;
      const stats = samplePlane(canvas.getContext('2d'), canvas.width, canvas.height);
      this.#cached = { plane, stats };
    }
    const { stats } = this.#cached;
    const distribution = pixelDistribution(stats);
    const values = element('p', 'observation',
      integer(stats.count) + ' 个采样点 · 步距 ' + stats.step + ' px'
      + ' · 不透明 ' + integer(stats.opaque));
    const range = stats.lowBin === null ? '—' : (stats.lowBin * 16) + '–' + (stats.highBin * 16 + 15);
    const center = distribution.median ? distribution.median.join('–') : '—';
    const { dark, mid, bright } = distribution.groups;
    const details = element('p', 'observation',
      '暗 ' + integer(dark) + ' · 中 ' + integer(mid) + ' · 亮 ' + integer(bright));
    const profile = element('p', 'observation',
      '10%–90% 亮度 ' + range + ' · 中位 ' + center + ' · 平均色 ' + (distribution.mean ?? '—'));
    const contrast = Number.isFinite(distribution.contrast) ? distribution.contrast.toFixed(1) : '—';
    const coverage = distribution.coverage === null ? '—' : (distribution.coverage * 100).toFixed(1) + '%';
    const continuity = element('p', 'observation', '有色像素 ' + coverage + ' · 横向邻点亮度差 ' + contrast);
    this.#histogram.replaceChildren(colorHistogram(stats), values, details, profile, continuity);
  }
}
