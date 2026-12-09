import { channelActivity, transferBreakdown } from '../measure/transfer.mjs';
import { element, expandable, integer, makeTable, ms, size } from './dom.mjs';

const labels = {
  printed: '用于落图',
  failed: '失败响应',
  interrupted: '中途停止',
  unused: '成功但未落图',
  unknown: '状态未知'
};

function timingCells(row) {
  return [
    row.browserKnown ? size(row.browserBytes) : '—',
    row.browserKnown ? size(row.encodedBytes) : '—',
    row.receiptKnown ? size(row.receiptBytes) : '—',
    ms(row.meanFirstByte),
    ms(row.bodyBusy)
  ];
}

function summaryTable(classes) {
  const rows = classes.map(row => [labels[row.kind], row.deliveries, ...timingCells(row)]);
  return makeTable(
    ['用途', '交付数', '浏览器传输', '资源体', '回环写出', '平均首字节', '收取区间并集'],
    rows,
    [1, 2, 3, 4, 5, 6]
  );
}

function sceneTable(scenes) {
  const rows = scenes.flatMap(entry => entry.slots.map(slot => [
    entry.scene,
    slot.kind,
    slot.deliveries,
    ...timingCells(slot)
  ]));
  return makeTable(
    ['图集', '版位', '交付数', '浏览器传输', '资源体', '回环写出', '平均首字节', '收取区间并集'],
    rows,
    [2, 3, 4, 5, 6, 7]
  );
}

function activityView(report) {
  const { resources, ledger } = report;
  const bins = channelActivity(resources, ledger.start, ledger.end ?? ledger.start);
  const wrap = element('div', 'traffic-activity');
  const bar = element('div', 'traffic-bins');
  const output = element('output', 'chart-readout', '选择时间格查看收取占用。');
  let selected;
  for (const bin of bins) {
    const fill = element('span', 'traffic-fill');
    fill.style.height = bin.occupied * 100 + '%';
    const cell = element('button', 'traffic-bin');
    cell.type = 'button';
    const label = ms(bin.start) + ' — ' + ms(bin.end);
    const summary = label + ' · 收取占用 ' + integer(bin.occupied * 100)
      + '% · 涉及 ' + bin.touching + ' 个响应 · 完成资源体 ' + size(bin.arrivals);
    cell.title = summary;
    cell.setAttribute('aria-label', summary);
    cell.setAttribute('aria-pressed', 'false');
    cell.append(fill);
    cell.addEventListener('focus', () => { output.textContent = summary; });
    cell.addEventListener('pointerenter', () => { output.textContent = summary; });
    cell.addEventListener('click', () => {
      selected?.setAttribute('aria-pressed', 'false');
      selected = cell;
      selected.setAttribute('aria-pressed', 'true');
      output.textContent = summary;
    });
    bar.append(cell);
  }
  wrap.append(bar, output);
  return wrap;
}

export function trafficView(report) {
  const result = transferBreakdown(report);
  const body = element('div');
  const coverage = '两端匹配 ' + result.matched
    + ' · 仅回环实录 ' + result.fromOriginOnly
    + ' · 仅浏览器记录 ' + result.fromBrowserOnly;
  body.append(element('p', 'observation', coverage));
  body.append(summaryTable(result.classes), activityView(report));
  body.append(expandable('按图集与版位查看传输', sceneTable(result.scenes)));
  return expandable('传输去向与收取占用', body);
}
