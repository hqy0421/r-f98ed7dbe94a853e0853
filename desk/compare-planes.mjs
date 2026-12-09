import { candidatePairs, comparePlanes } from '../measure/same-scene.mjs';
import { element, expandable, integer } from './dom.mjs';

function resultText(result) {
  if (!result || !result.sampled) return '没有共同可读的落图区域。';
  return '共同图幅 ' + (result.coverage * 100).toFixed(1) + '%'
    + ' · ' + integer(result.sampled) + ' 个对齐取样点'
    + ' · RGB 平均差 ' + result.mean.toFixed(1)
    + ' · 最大差 ' + result.peak.toFixed(1);
}

export function planeComparison(run) {
  const pairs = candidatePairs(run);
  if (!pairs.length) return null;
  const panel = element('div');
  panel.append(element('p', 'observation', '比较两块已提交画布覆盖的共同地貌范围。颜色差包含降档与画布重采样的影响。'));
  for (const [a, b] of pairs) {
    const left = run.board.plane(a);
    const right = run.board.plane(b);
    const label = left.slot.label + ' / ' + right.slot.label;
    const button = element('button', 'quiet', '读取 ' + label);
    button.type = 'button';
    const result = element('output', 'chart-readout');
    result.setAttribute('aria-live', 'polite');
    button.addEventListener('click', () => {
      result.textContent = resultText(comparePlanes(left, right));
    });
    panel.append(button, result);
  }
  return expandable('同景落图对照', panel);
}
