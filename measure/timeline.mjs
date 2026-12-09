import { unionDuration } from './cost.mjs';

function clip(start, end, lo, hi) {
  const a = Math.max(start, lo);
  const b = Math.min(end, hi);
  return b > a ? [a, b] : null;
}

function forTicket(rows, attempt) {
  const matched = rows.filter(row => row.attempt === attempt.attempt);
  const named = matched.find(row => row.name === attempt.currentSrc);
  return named ? [named] : matched;
}

export function occupiedByAttempt(attempt, resources) {
  const selected = forTicket(resources, attempt);
  if (!selected.length) {
    return {
      attempt: attempt.attempt,
      known: false,
      wait: Math.max(0, attempt.ended - attempt.called),
      inTransfer: null,
      afterReceive: null,
      beforeReceive: null
    };
  }
  const network = [];
  const starts = [];
  const ends = [];
  for (const row of selected) {
    if (Number.isFinite(row.start)) starts.push(row.start);
    if (Number.isFinite(row.end)) ends.push(row.end);
    const segment = clip(row.start, row.end, attempt.called, attempt.ended);
    if (segment) network.push(segment);
  }
  const first = starts.length ? Math.min(...starts) : attempt.called;
  const last = ends.length ? Math.max(...ends) : attempt.ended;
  return {
    attempt: attempt.attempt,
    known: true,
    wait: Math.max(0, attempt.ended - attempt.called),
    inTransfer: unionDuration(network),
    afterReceive: Math.max(0, attempt.ended - Math.max(attempt.called, last)),
    beforeReceive: Math.max(0, Math.min(attempt.ended, first) - attempt.called)
  };
}

function bottleneckCandidate(slot, report) {
  const intervals = report.ledger.attempts.filter(row => row.slot === slot.key);
  const slotRows = report.resources.filter(row => row.slot === slot.key);
  const queue = report.ledger.queues.find(row => row.key === slot.key);
  const attempts = intervals.map(attempt => occupiedByAttempt(attempt, slotRows));
  const retry = intervals.filter(row => row.outcome === 'unavailable');
  const retryWait = unionDuration(retry.map(row => [row.called, row.ended]));
  const printed = slot.committedAt === null ? null : slot.committedAt - report.ledger.start;
  const unresolvedEnd = intervals.at(-1)?.ended ?? report.ledger.end;
  return {
    key: slot.key,
    required: slot.required,
    queue: queue?.wait ?? null,
    printed,
    terminal: printed ?? (unresolvedEnd === null ? null : unresolvedEnd - report.ledger.start),
    phase: slot.phase,
    retryWait,
    attempts
  };
}

export function deliveryTimeline(report) {
  const slots = report.edition.slots.map(slot => bottleneckCandidate(slot, report));
  const gates = slots.filter(slot => slot.required);
  const ordered = [...gates].sort((a, b) => (b.terminal ?? -Infinity) - (a.terminal ?? -Infinity));
  const missing = ordered.filter(slot => slot.phase !== 'printed');
  const trigger = report.edition.canProof ? ordered[0] ?? null : null;
  const frameGap = report.summary.firstFrame !== null && report.summary.firstCommit !== null
    ? report.summary.firstFrame - report.summary.firstCommit
    : null;
  return { slots, trigger, frameGap, missing };
}

export function resourceCoverage(timeline) {
  let attempts = 0;
  let known = 0;
  for (const slot of timeline.slots) {
    attempts += slot.attempts.length;
    known += slot.attempts.filter(attempt => attempt.known).length;
  }
  return { attempts, known };
}
