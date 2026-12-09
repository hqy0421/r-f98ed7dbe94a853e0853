import { compareRuns } from '../measure/history.mjs';
import { routes, spreads } from '../plan/settings.mjs';
import { element, integer, makeTable, ms, options, size } from './dom.mjs';

const clocks = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
});

function timeLabel(row) {
  const date = new Date(row.saved);
  return Number.isNaN(date.getTime()) ? '记录' : clocks.format(date);
}

function profile(row) {
  return (spreads[row.settings.spread] || row.settings.spread)
    + ' / ' + (routes[row.settings.line] || row.settings.line)
    + ' / ' + row.width + 'px @' + row.density;
}

function signed(value, format) {
  if (value === null) return '—';
  return (value > 0 ? '+' : '') + format(value);
}

function comparisonTable(before, after, result) {
  const fields = [
    ['ready', '首屏落图', ms],
    ['frame', '首屏帧边界', ms],
    ['wire', '传输', size],
    ['busy', '网络时间并集', ms],
    ['pixels', '落图源像素', integer],
    ['misses', '失败尝试', integer]
  ];
  return makeTable(
    ['测量', '参照', '比较', '比较 − 参照'],
    fields.map(([key, label, format]) => [
      label, format(before[key]), format(after[key]), signed(result.deltas[key], format)
    ]),
    [1, 2, 3]
  );
}

function selector(text) {
  const label = element('label', 'field');
  const input = element('select');
  label.append(element('span', 'field-name', text), input);
  return { label, input };
}

export class HistoryView {
  constructor(host, restore) {
    this.host = host;
    this.restore = restore;
  }

  render(rows, persisted = true) {
    if (!rows.length) {
      this.host.replaceChildren(element('p', 'observation', '至少完成两轮打样后可比较。'));
      return;
    }
    const rowMap = new Map(rows.map(row => [row.id, row]));
    const choices = rows.map(row => [row.id, timeLabel(row) + ' · ' + profile(row)]);
    const a = selector('参照');
    const b = selector('比较');
    options(a.input, choices, rows[1]?.id ?? rows[0].id);
    options(b.input, choices, rows[0].id);
    const output = element('div');
    const restore = element('button', 'quiet', '载入比较轮参数');
    restore.type = 'button';
    restore.addEventListener('click', () => this.restore(rowMap.get(b.input.value).settings));
    const bar = element('div', 'compare-settings');
    bar.append(a.label, b.label, restore);
    const renderPair = () => {
      const before = rowMap.get(a.input.value);
      const after = rowMap.get(b.input.value);
      if (before.id === after.id) {
        output.replaceChildren(element('p', 'observation', '请选择两个不同轮次。'));
        return;
      }
      const result = compareRuns(before, after);
      const context = result.changes.length
        ? '条件变化 · ' + result.changes.join('、')
        : '记录中的运行条件相同';
      output.replaceChildren(element('p', 'observation', context), comparisonTable(before, after, result));
    };
    a.input.addEventListener('change', renderPair);
    b.input.addEventListener('change', renderPair);
    this.host.replaceChildren(bar, output);
    if (!persisted) this.host.append(element('p', 'observation', '浏览器存储不可写，本页仍保留本轮。'));
    renderPair();
  }
}
