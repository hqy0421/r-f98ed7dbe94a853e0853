function cancelled() {
  return new DOMException('Print run stopped', 'AbortError');
}

// Byte semaphore for decode workspace. Occupancy is the RGBA space the source
// pixels of each in-flight attempt need (naturalWidth × naturalHeight × 4),
// never the CSS box the image lands in. Admission is strict FIFO: the head
// enters once it fits, or once nothing else occupies the pool, so a single
// oversize plate can always make progress alone instead of starving.
export class DecodeCapacity {
  #limit;
  #now;
  #used = 0;
  #queue = [];
  #peak = 0;
  #blocked = [];

  constructor(limit, now = () => performance.now()) {
    if (!Number.isFinite(limit) || limit < 1) throw new RangeError('Invalid decode capacity');
    this.#limit = limit;
    this.#now = now;
  }

  get limit() {
    return this.#limit;
  }

  get snapshot() {
    return {
      limit: this.#limit,
      used: this.#used,
      queued: this.#queue.length,
      peak: this.#peak,
      blocked: this.#blocked.map(item => ({ ...item }))
    };
  }

  acquire(estimate, key, signal) {
    if (signal.aborted) return Promise.reject(cancelled());
    const amount = Math.max(0, Math.ceil(estimate));
    return new Promise((resolve, reject) => {
      const job = { key, estimate: amount, signal, resolve, reject, queued: this.#now(), granted: 0 };
      let released = false;
      job.permit = {
        adjust: actual => {
          if (released) return;
          const next = Math.max(0, Math.ceil(actual));
          this.#used += next - job.granted;
          job.granted = next;
          this.#peak = Math.max(this.#peak, this.#used);
          this.#drain();
        },
        release: () => {
          if (released) return;
          released = true;
          this.#used -= job.granted;
          job.granted = 0;
          this.#drain();
        }
      };
      job.drop = () => {
        const index = this.#queue.indexOf(job);
        if (index >= 0) {
          this.#queue.splice(index, 1);
          reject(cancelled());
        }
      };
      signal.addEventListener('abort', job.drop, { once: true });
      this.#queue.push(job);
      this.#drain();
      // Only a job still queued after its own drain pass was truly blocked.
      job.held = this.#queue.includes(job);
    });
  }

  #drain() {
    while (this.#queue.length) {
      const job = this.#queue[0];
      if (this.#used > 0 && this.#used + job.estimate > this.#limit) return;
      this.#queue.shift();
      job.signal.removeEventListener('abort', job.drop);
      if (job.signal.aborted) {
        job.reject(cancelled());
        continue;
      }
      job.granted = job.estimate;
      this.#used += job.granted;
      this.#peak = Math.max(this.#peak, this.#used);
      if (job.held) {
        this.#blocked.push({ key: job.key, estimate: job.estimate, queued: job.queued, admitted: this.#now() });
      }
      job.resolve(job.permit);
    }
  }
}
