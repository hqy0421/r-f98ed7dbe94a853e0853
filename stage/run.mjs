import { DecodePool } from '../decode/pool.mjs';
import { DecodeCapacity } from '../decode/capacity.mjs';
import { dispatchSlots } from '../decode/flight.mjs';
import { Edition } from './edition.mjs';
import { PressBoard } from './board.mjs';
import { RunLedger, frameBoundary } from '../measure/ledger.mjs';
import { ResourceWindow, transportReceipts } from '../measure/resources.mjs';
import { summarizeRun } from '../measure/cost.mjs';
import { capacityBytes } from '../plan/settings.mjs';

export class PrintRun {
  #controller = new AbortController();
  #frames = null;
  #resources;
  #update;

  constructor(plan, host, update) {
    this.plan = plan;
    this.edition = new Edition(plan);
    this.ledger = new RunLedger(plan.run);
    this.pool = new DecodePool(plan.settings.parallel);
    this.capacity = new DecodeCapacity(capacityBytes(plan.settings));
    this.board = new PressBoard(host, plan);
    this.#resources = new ResourceWindow(plan.run);
    this.#update = update;
    this.report = null;
  }

  stop() {
    if (this.#controller.signal.aborted) return;
    this.edition.stop();
    this.#controller.abort();
    this.ledger.event('stopped');
    this.#update(this);
  }

  #consume(slot, result) {
    if (!result.image) {
      this.edition.miss(slot.key);
      this.board.markMissing(slot.key);
      this.ledger.event('missing', slot.key);
    } else {
      const receipt = this.board.print(slot, result);
      if (!receipt || !this.edition.commit(receipt)) {
        throw new Error('Image commit lost its slot');
      }
      this.ledger.event('printed', slot.key, receipt.path, receipt.at);
      if (this.edition.canProof && !this.#frames) {
        this.#frames = frameBoundary(this.#controller.signal).then(at => {
          if (at !== null) this.ledger.event('frame', '', '首屏提交后的第二次帧回调', at);
          return at;
        });
      }
    }
    this.#update(this);
  }

  async execute() {
    const signal = this.#controller.signal;
    const observer = {
      queued: slot => this.ledger.queue(slot),
      admitted: slot => {
        this.ledger.admit(slot);
        this.edition.admit(slot.key);
        this.#update(this);
      },
      attempt: (slot, sample) => {
        this.edition.recordAttempt(slot.key);
        this.ledger.attempt(slot, sample);
      }
    };
    const settled = await dispatchSlots(this.plan, this.pool, signal, observer,
      (slot, result) => this.#consume(slot, result), this.capacity);
    const resources = this.#resources.close();
    const failure = settled.find(item => item.status === 'rejected' && item.reason?.name !== 'AbortError');
    if (failure) throw failure.reason;
    const frameAt = this.#frames ? await this.#frames : null;
    this.ledger.finish();
    const receipts = await transportReceipts(this.plan.run);
    const edition = this.edition.snapshot();
    const ledger = this.ledger.snapshot();
    const summary = summarizeRun(edition, ledger, resources, receipts, frameAt, this.capacity.snapshot);
    this.report = {
      plan: {
        run: this.plan.run,
        settings: this.plan.settings,
        width: this.plan.width,
        height: this.plan.height,
        density: this.plan.density,
        viewport: this.plan.viewport
      },
      pool: this.pool.snapshot,
      capacity: this.capacity.snapshot,
      frameAt,
      ledger,
      edition,
      resources,
      receipts,
      summary
    };
    this.#update(this);
    return this.report;
  }
}
