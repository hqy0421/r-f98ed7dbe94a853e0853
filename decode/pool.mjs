function cancelled() {
  return new DOMException('Print run stopped', 'AbortError');
}

export class DecodePool {
  #limit;
  #active = 0;
  #queue = [];
  #highWater = 0;

  constructor(limit) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid decode concurrency');
    this.#limit = limit;
  }

  get snapshot() {
    return {
      limit: this.#limit,
      active: this.#active,
      queued: this.#queue.length,
      peak: this.#highWater
    };
  }

  submit(work, signal) {
    if (signal.aborted) return Promise.reject(cancelled());
    return new Promise((resolve, reject) => {
      const job = { work, resolve, reject, signal };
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
    });
  }

  #drain() {
    while (this.#active < this.#limit && this.#queue.length) {
      const job = this.#queue.shift();
      job.signal.removeEventListener('abort', job.drop);
      if (job.signal.aborted) {
        job.reject(cancelled());
        continue;
      }
      this.#active += 1;
      this.#highWater = Math.max(this.#highWater, this.#active);
      this.#execute(job);
    }
  }

  async #execute(job) {
    try {
      const result = await job.work();
      job.resolve(result);
    } catch (error) {
      job.reject(error);
    } finally {
      this.#active -= 1;
      this.#drain();
    }
  }
}
