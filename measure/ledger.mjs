export class RunLedger {
  #events = [];
  #attempts = [];
  #queue = new Map();
  #admit = new Map();

  constructor(run, now = () => performance.now()) {
    this.run = run;
    this.now = now;
    this.start = now();
    this.end = null;
  }

  event(kind, key = '', detail = '', at = this.now()) {
    this.#events.push({
      index: this.#events.length,
      time: at - this.start,
      kind,
      key,
      detail
    });
  }

  queue(slot) {
    const at = this.now();
    this.#queue.set(slot.key, at);
    this.event('queued', slot.key, slot.asset.name, at);
  }

  admit(slot) {
    const at = this.now();
    this.#admit.set(slot.key, at);
    this.event('admitted', slot.key, slot.w + ' CSS px', at);
  }

  attempt(slot, sample) {
    this.#attempts.push({ ...sample, slot: slot.key });
    const tag = sample.responsive ? 'srcset' : '单档补取';
    const size = sample.width ? sample.width + 'w' : '未识别';
    this.event(sample.outcome, slot.key, tag + ' / ' + size, sample.ended);
  }

  finish() {
    if (this.end === null) {
      this.end = this.now();
      this.event('settled', '', '', this.end);
    }
  }

  snapshot() {
    const queues = Array.from(this.#queue, ([key, queued]) => {
      const admitted = this.#admit.get(key);
      return {
        key,
        queued: queued - this.start,
        admitted: admitted === undefined ? null : admitted - this.start,
        wait: admitted === undefined ? null : admitted - queued
      };
    });
    return {
      run: this.run,
      start: this.start,
      end: this.end,
      events: this.#events.map(item => ({ ...item })),
      queues,
      attempts: this.#attempts.map(item => ({ ...item }))
    };
  }
}

export function orderedEvents(ledger) {
  return [...ledger.events].sort((a, b) => a.time - b.time || a.index - b.index);
}

export function frameBoundary(signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve(null);
    let id;
    function stop() {
      cancelAnimationFrame(id);
      resolve(null);
    }
    function finish() {
      signal.removeEventListener('abort', stop);
      resolve(performance.now());
    }
    signal.addEventListener('abort', stop, { once: true });
    id = requestAnimationFrame(() => {
      id = requestAnimationFrame(finish);
    });
  });
}
