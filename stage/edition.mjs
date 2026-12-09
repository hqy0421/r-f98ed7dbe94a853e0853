export class Edition {
  #entries = new Map();
  #stopped = false;
  #firstReady = null;

  constructor(plan) {
    this.run = plan.run;
    for (const slot of plan.slots) {
      this.#entries.set(slot.key, {
        key: slot.key,
        scene: slot.scene,
        required: slot.required,
        phase: 'waiting',
        selected: null,
        committedAt: null,
        attempts: 0
      });
    }
  }

  admit(key) {
    const entry = this.#entry(key);
    if (entry.phase !== 'waiting') return false;
    entry.phase = 'loading';
    return true;
  }

  recordAttempt(key) {
    const entry = this.#entry(key);
    if (entry.phase === 'loading') entry.attempts += 1;
  }

  commit(receipt) {
    if (this.#stopped || receipt.run !== this.run) return false;
    const entry = this.#entry(receipt.key);
    if (entry.phase !== 'loading' || entry.scene !== receipt.scene) return false;
    entry.phase = 'printed';
    entry.selected = receipt;
    entry.committedAt = receipt.at;
    if (this.canProof && this.#firstReady === null) this.#firstReady = receipt.at;
    return true;
  }

  miss(key) {
    const entry = this.#entry(key);
    if (entry.phase !== 'loading') return false;
    entry.phase = 'missing';
    return true;
  }

  stop() {
    this.#stopped = true;
    for (const entry of this.#entries.values()) {
      if (entry.phase === 'waiting' || entry.phase === 'loading') entry.phase = 'stopped';
    }
  }

  #entry(key) {
    const entry = this.#entries.get(key);
    if (!entry) throw new RangeError('Unknown plate slot: ' + key);
    return entry;
  }

  get canProof() {
    if (this.#stopped) return false;
    for (const entry of this.#entries.values()) {
      if (entry.required && entry.phase !== 'printed') return false;
    }
    return true;
  }

  get firstReady() {
    return this.#firstReady;
  }

  snapshot() {
    return {
      run: this.run,
      stopped: this.#stopped,
      canProof: this.canProof,
      firstReady: this.#firstReady,
      slots: Array.from(this.#entries.values(), entry => ({
        ...entry,
        selected: entry.selected ? { ...entry.selected } : null
      }))
    };
  }
}
