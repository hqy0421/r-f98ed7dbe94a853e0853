import { compareAgainstEnvelope, editionEnvelope } from '../plan/envelope.mjs';
import { capacityBytes } from '../plan/settings.mjs';
import { deliveryTimeline, resourceCoverage } from '../measure/timeline.mjs';
import { card, element, expandable, integer, makeTable, ms, size } from './dom.mjs';

function position(slot) {
  return slot.label + ' · ' + slot.scene;
}

function targetLabel(target) {
  return target ? target.widths.map(width => width + 'w').join(' / ') : '无完整档';
}

function nominalTable(envelope, limit) {
  const rows = [];
  for (const slot of envelope.slots) {
    for (const candidate of slot.candidates) {
      const css = slot.cssWidth + ' × ' + slot.cssHeight;
      const backing = slot.backing.width + ' × ' + slot.backing.height;
      const rgba = candidate.sourcePixels * 4;
      rows.push([
        position(slot),
        candidate.width + 'w',
        css,
        backing,
        candidate.sampling.toFixed(2) + '×',
        size(candidate.wireBody),
        size(rgba),
        rgba <= limit ? '可容纳' : '超额度',
        candidate.coversTarget ? '足以覆盖' : '需放大'
      ]);
    }
  }
  return makeTable(
    ['版位', '候选档', 'CSS px', '画布 px', '最小采样比', '响应体', '源 RGBA', '额度容纳', '预计适配'],
    rows,
    [1, 2, 3, 4, 5, 6]
  );
}

function provisionalMetrics(envelope, limit) {
  const metrics = element('div', 'metrics');
  metrics.append(
    card('必需位最小响应体', size(envelope.minimum.bytes), targetLabel(envelope.minimum)),
    card('足尺寸组合响应体', size(envelope.sufficient?.bytes), targetLabel(envelope.sufficient)),
    card('计划画布像素', integer(envelope.backingPixels), '包含附属位'),
    card('解码容量', size(limit), '按源像素 RGBA 计 · 超档版位取可容纳低档')
  );
  return metrics;
}

export class DiagnosticView {
  constructor(host) {
    this.host = host;
  }

  update(plan) {
    const envelope = editionEnvelope(plan);
    const limit = capacityBytes(plan.settings);
    const open = this.host.querySelector('details')?.open || false;
    const panel = element('div');
    panel.append(
      element('p', 'observation', '以下按目录中的响应体与位图尺寸推算。浏览器选择、重试和协议开销见本轮测量。'),
      provisionalMetrics(envelope, limit),
      nominalTable(envelope, limit)
    );
    this.host.replaceChildren(expandable('估算打样成本', panel, open));
  }
}

function deltaSize(delta) {
  if (delta === null) return '—';
  return (delta > 0 ? '+' : '') + size(delta);
}

export function envelopeComparison(plan, edition) {
  const envelope = editionEnvelope(plan);
  const rows = envelope.slots.map(slot => {
    const entry = edition.slots.find(item => item.key === slot.key);
    const delta = compareAgainstEnvelope(slot, entry.selected);
    return [
      slot.label,
      slot.nominal.width + 'w',
      entry.selected ? entry.selected.width + 'w' : '—',
      deltaSize(delta?.bodyDelta ?? null),
      delta ? delta.sampleRatio.toFixed(2) + '×' : '—',
      delta ? delta.croppedPercent.toFixed(1) + '%' : '—'
    ];
  });
  return expandable('预计档与实际落图', makeTable(
    ['版位', '预计足尺寸档', '落图档', '候选响应体差值', '实际最小采样比', '裁掉面积'],
    rows,
    [1, 2, 3, 4, 5]
  ));
}

export function deliveryBreakdown(report) {
  const timeline = deliveryTimeline(report);
  const { known, attempts } = resourceCoverage(timeline);
  const remarks = [];
  if (timeline.trigger) {
    remarks.push(timeline.trigger.key + ' 最后满足首屏 · 提交到帧边界 ' + ms(timeline.frameGap));
  } else if (timeline.missing.length) {
    remarks.push('仍缺必需位 · ' + timeline.missing.map(slot => slot.key).join('、'));
  }
  remarks.push(known + ' / ' + attempts + ' 次尝试有同轮资源条目');
  const rows = timeline.slots.flatMap(slot => slot.attempts.map(attempt => [
    slot.key,
    attempt.attempt,
    ms(attempt.wait),
    ms(attempt.inTransfer),
    ms(attempt.afterReceive),
    ms(attempt.beforeReceive)
  ]));
  const body = element('div');
  body.append(element('p', 'observation', remarks.join('。')),
    makeTable(['版位', '尝试', '等待', '重叠网络', '网络结束后', '网络开始前'], rows, [1, 2, 3, 4, 5]));
  return expandable('首屏前后等待拆分', body);
}
