import { axisFor, waterfallRows } from '../measure/waterfall.mjs';
import { element, ms } from './dom.mjs';

const inks = {
  queue: '#b6bbae',
  blocked: '#8e7ba6',
  latency: '#d9af65',
  transfer: '#548986',
  decode: '#436984',
  miss: '#c47b62',
  commit: '#263e33'
};

const names = {
  queue: '排队',
  blocked: '额度等待',
  latency: '等待响应',
  transfer: '收取响应',
  decode: 'decode 等待',
  miss: '未取得图像',
  commit: '落图'
};

function tracks(kind) {
  if (kind === 'queue' || kind === 'blocked') return 0;
  if (kind === 'latency' || kind === 'transfer') return 1;
  if (kind === 'commit') return 3;
  return 2;
}

function paintChart(canvas, report, rows) {
  const cssWidth = Math.max(240, Math.floor(canvas.clientWidth));
  const inset = 56;
  const right = 16;
  const plot = cssWidth - right - inset;
  const rowHeight = 56;
  const header = 25;
  const cssHeight = header + rows.length * rowHeight + 12;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(cssWidth * scale);
  canvas.height = Math.round(cssHeight * scale);
  canvas.style.height = cssHeight + 'px';
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#faf9f4';
  ctx.fillRect(0, 0, cssWidth, cssHeight);
  const axis = axisFor(report.summary.elapsed ?? 1, plot);
  const at = value => inset + Math.max(0, value / axis.end) * plot;
  ctx.font = '10px Consolas, monospace';
  ctx.textBaseline = 'middle';
  for (const tick of axis.ticks) {
    const x = at(tick);
    ctx.strokeStyle = '#dfdfd4';
    ctx.beginPath();
    ctx.moveTo(x, header);
    ctx.lineTo(x, cssHeight - 5);
    ctx.stroke();
    ctx.fillStyle = '#536456';
    ctx.textAlign = tick === axis.end ? 'right' : 'left';
    ctx.fillText(String(tick), x, 12);
  }
  const areas = [];
  rows.forEach((row, index) => {
    const top = header + index * rowHeight;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#324739';
    ctx.fillText(row.key, 4, top + 17);
    for (const piece of row.pieces) {
      const x = at(piece.start);
      const y = top + 4 + tracks(piece.kind) * 10;
      const w = Math.max(2, at(piece.end) - x);
      ctx.fillStyle = inks[piece.kind];
      ctx.fillRect(x, y, w, 8);
      areas.push({ piece, x, y, w, h: 8 });
    }
  });
  const first = report.summary.firstFrame;
  if (first !== null) {
    ctx.strokeStyle = '#682f44';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(at(first), header);
    ctx.lineTo(at(first), cssHeight - 5);
    ctx.stroke();
  }
  return areas;
}

export class Waterfall {
  #observer;

  constructor(host, report) {
    const rows = waterfallRows(report);
    const canvas = element('canvas', 'waterfall');
    canvas.setAttribute('aria-label', '按版位排列的资源及解码等待时间轴，单位毫秒');
    const legend = element('div', 'legend');
    for (const [kind, label] of Object.entries(names)) {
      const chip = element('span');
      const swatch = element('i');
      swatch.style.backgroundColor = inks[kind];
      chip.append(swatch, document.createTextNode(label));
      legend.append(chip);
    }
    const readout = element('output', 'chart-readout', '虚线为首屏提交后的帧边界');
    host.replaceChildren(canvas, legend, readout);
    let areas = [];
    const draw = () => {
      areas = paintChart(canvas, report, rows);
    };
    this.#observer = new ResizeObserver(draw);
    this.#observer.observe(host);
    draw();
    canvas.addEventListener('pointermove', event => {
      const bounds = canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      const hit = areas.find(area => x >= area.x && x <= area.x + area.w
        && y >= area.y && y <= area.y + area.h);
      if (!hit) return;
      const { piece } = hit;
      readout.textContent = [
        piece.slot,
        names[piece.kind],
        ms(piece.start) + ' — ' + ms(piece.end),
        piece.text
      ].join(' · ');
    });
  }

  disconnect() {
    this.#observer.disconnect();
  }
}
