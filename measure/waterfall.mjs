function interval(slot, kind, start, end, text) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null;
  return { slot, kind, start, end, text };
}

export function waterfallRows(report) {
  const { ledger, edition, resources } = report;
  const rows = [];
  for (const entry of edition.slots) {
    const key = entry.key;
    const pieces = [];
    const queue = ledger.queues.find(value => value.key === key);
    if (queue && queue.admitted !== null) {
      pieces.push(interval(key, 'queue', queue.queued, queue.admitted, '排队'));
    }
    const held = report.capacity?.blocked ?? [];
    for (const hold of held.filter(row => row.key === key)) {
      const start = hold.queued - ledger.start;
      const end = hold.admitted - ledger.start;
      pieces.push(interval(key, 'blocked', start, end, Math.round(hold.estimate / 1024) + ' KiB 估算'));
    }
    for (const resource of resources.filter(row => row.slot === key)) {
      const start = resource.start - ledger.start;
      const end = resource.end - ledger.start;
      const first = resource.firstByte - ledger.start;
      const byteTime = resource.firstByte > 0 ? Math.min(end, Math.max(first, start)) : start;
      pieces.push(interval(key, 'latency', start, byteTime, resource.path));
      pieces.push(interval(key, 'transfer', byteTime, end, resource.encoded + ' B'));
    }
    for (const sample of ledger.attempts.filter(row => row.slot === key)) {
      const start = sample.called - ledger.start;
      const end = sample.ended - ledger.start;
      const kind = sample.outcome === 'decoded' ? 'decode' : 'miss';
      const title = sample.responsive ? '宽度描述符' : '补取 #' + sample.attempt;
      pieces.push(interval(key, kind, start, end, title));
    }
    if (entry.committedAt !== null) {
      const t = entry.committedAt - ledger.start;
      pieces.push(interval(key, 'commit', t, t, '实际绘入'));
    }
    rows.push({ key, pieces: pieces.filter(Boolean) });
  }
  return rows;
}

export function axisFor(duration, available) {
  const maxTicks = Math.max(2, Math.min(10, Math.floor(available / 65)));
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(1, duration / maxTicks))));
  const choices = [1, 2, 5, 10].map(step => step * magnitude);
  const step = choices.find(unit => Math.ceil(duration / unit) <= maxTicks) || magnitude * 10;
  const end = Math.max(step, Math.ceil(duration / step) * step);
  const ticks = [];
  for (let time = 0; time <= end; time += step) ticks.push(time);
  return { end, ticks };
}

export function longestLane(summary) {
  const required = summary.slots.filter(slot => slot.required && slot.phase === 'printed');
  if (!required.length) return null;
  return required.map(slot => {
    const wait = slot.wait ?? 0;
    const after = slot.afterResponse ?? 0;
    return {
      key: slot.key,
      wait,
      after,
      // decode() was called at assignment, so its wait overlaps the transfer.
      active: slot.decodeWait ?? 0,
      commit: slot.commitDelay ?? 0,
      tail: wait + (slot.decodeWait ?? 0) + (slot.commitDelay ?? 0)
    };
  }).sort((a, b) => b.tail - a.tail)[0];
}
