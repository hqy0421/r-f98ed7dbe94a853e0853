import { orderedEvents } from '../measure/ledger.mjs';
import { longestLane } from '../measure/waterfall.mjs';
import { reconcile } from '../measure/resources.mjs';
import { badge, card, element, expandable, integer, makeTable, ms, size } from './dom.mjs';
import { Waterfall } from './waterfall.mjs';
import { deliveryBreakdown, envelopeComparison } from './diagnostics.mjs';
import { trafficView } from './traffic.mjs';

const phases = {
  waiting: ['排队', 'neutral'],
  loading: ['取片', 'working'],
  printed: ['已落图', 'good'],
  missing: ['缺片', 'bad'],
  stopped: ['已停止', 'neutral']
};

function phaseBadge(phase) {
  const [label, tone] = phases[phase];
  return badge(label, tone);
}

export function renderStatus(host, run) {
  const edition = run.edition.snapshot();
  const fragment = document.createDocumentFragment();
  for (const slot of edition.slots) {
    const row = element('div', 'slot-status');
    const spec = run.plan.slots.find(item => item.key === slot.key);
    const name = element('span', '', spec.label + ' · ' + spec.asset.name);
    const tag = element('small', '', spec.required ? '必需位' : '附属位');
    row.append(name, tag, phaseBadge(slot.phase));
    fragment.append(row);
  }
  host.replaceChildren(fragment);
}

function slotTable(summary) {
  const rows = summary.slots.map(slot => [
    slot.key,
    slot.chosenWidth === null ? '—' : slot.chosenWidth + 'w',
    slot.calls,
    ms(slot.wait),
    ms(slot.decodeWait),
    ms(slot.afterResponse),
    ms(slot.commitDelay),
    size(slot.wireBytes)
  ]);
  return makeTable(
    ['版位', '落图档', '尝试', '排队', '成功 decode 等待', '响应结束至解码', '解码至落图', '传输'],
    rows, [1, 2, 3, 4, 5, 6, 7]
  );
}

function pixelTable(summary) {
  const rows = summary.slots.map(slot => {
    const p = slot.pixels;
    return [
      slot.key,
      integer(p?.sourcePixels),
      integer(p?.cropPixels),
      integer(p?.clippedPixels),
      integer(p?.rasterPixels),
      p ? p.resolutionRatio.toFixed(2) + '×' : '—',
      size(p?.rgbaEstimate),
      size(p?.backingEstimate)
    ];
  });
  return makeTable(
    ['版位', '源像素', '参与裁切', '裁掉', '画布像素', '横向采样比', '源 RGBA 估算', '画布 RGBA 估算'],
    rows, [1, 2, 3, 4, 5, 6, 7]
  );
}

function transferTable(report) {
  const rows = reconcile(report.resources, report.receipts).map(pair => {
    const r = pair.resource;
    const server = pair.receipt;
    const identity = r ?? server;
    return [
      identity.slot,
      identity.path.split('/').at(-1),
      String(identity.attempt),
      r?.status || server?.status || '—',
      r?.protocol || '—',
      size(r?.transfer),
      size(r?.encoded),
      size(server?.written),
      r && r.firstByte ? ms(r.firstByte - r.start) : '—',
      r && r.firstByte ? ms(r.end - r.firstByte) : '—'
    ];
  });
  return makeTable(
    ['版位', '资源', '轮次', 'HTTP', '协议', '传输', '资源体', '服务端写出', '至首字节', '收取'],
    rows, [2, 3, 5, 6, 7, 8, 9]
  );
}

function eventsTable(ledger) {
  const events = orderedEvents(ledger);
  return makeTable(
    ['相对起点', '版位', '事件', '详情'],
    events.map(event => [ms(event.time), event.key || '全版', event.kind, event.detail]),
    [0]
  );
}

function capacityTable(report) {
  const capacity = report.capacity;
  const body = element('div');
  body.append(element('p', 'observation',
    '峰值占用估算 ' + size(capacity.peak) + ' / 解码容量 ' + size(capacity.limit)
    + ' · 被额度阻塞合计 ' + ms(report.summary.capacityBlocked) + '。'));
  if (capacity.blocked.length) {
    const rows = capacity.blocked.map(hold => [
      hold.key,
      size(hold.estimate),
      ms(hold.queued - report.ledger.start),
      ms(hold.admitted - report.ledger.start),
      ms(hold.admitted - hold.queued)
    ]);
    body.append(makeTable(['版位', '占用估算', '阻塞开始', '阻塞解除', '阻塞时长'], rows, [1, 2, 3, 4]));
  } else {
    body.append(element('p', 'observation', '本轮没有版位被额度阻塞。'));
  }
  return expandable('解码容量与阻塞', body);
}

function decodeTable(ledger) {
  return makeTable(
    ['版位', '方式', '实际候选', '固有 CSS 宽', 'decode 等待', '加载事件', '结局'],
    ledger.attempts.map(sample => [
      sample.slot,
      sample.responsive ? 'srcset' : '单档',
      sample.currentSrc ? new URL(sample.currentSrc).pathname.split('/').at(-1) : '未取得',
      sample.naturalWidth ?? '—',
      ms(sample.ended - sample.called),
      sample.loadedAt === null ? '未观测' : ms(sample.loadedAt - sample.started),
      sample.outcome
    ]), [3, 4, 5]
  );
}

export class ResultsView {
  #chart;

  constructor(host) {
    this.host = host;
  }

  clear() {
    this.#chart?.disconnect();
    this.#chart = null;
    this.host.replaceChildren();
  }

  render(report, plan) {
    this.clear();
    const summary = report.summary;
    const metrics = element('div', 'metrics');
    metrics.append(
      card('首屏落图', ms(summary.firstCommit), '全部必需位已绘入'),
      card('首屏帧边界', ms(summary.firstFrame), '落图后第二次帧回调'),
      card('图像传输', size(summary.transfers), summary.resources + ' 个资源条目'),
      card('解码尝试', integer(summary.attempts), summary.misses + ' 次未取得图像'),
      card('解码峰值估算', size(summary.capacityPeak),
        '容量 ' + size(report.capacity.limit) + ' · 阻塞 ' + ms(summary.capacityBlocked))
    );
    const chart = element('div', 'chart');
    const lane = longestLane(summary);
    const note = lane ? element('p', 'observation',
      lane.key + ' 的排队、成功解码等待与提交合计 ' + ms(lane.tail)
      + '。资源传输与 decode 等待可重叠。') : null;
    this.host.append(metrics, element('h3', '', '交付时间轴'), chart);
    if (note) this.host.append(note);
    this.#chart = new Waterfall(chart, report);
    this.host.append(
      expandable('版位成本', slotTable(summary), true),
      deliveryBreakdown(report),
      envelopeComparison(plan, report.edition),
      capacityTable(report),
      expandable('源像素与画布', pixelTable(summary)),
      expandable('原生候选与解码', decodeTable(report.ledger)),
      trafficView(report),
      expandable('浏览器资源与回环交付', transferTable(report)),
      expandable('提交时序', eventsTable(report.ledger))
    );
  }
}
