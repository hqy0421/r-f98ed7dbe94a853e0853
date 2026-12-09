import { indexCatalog } from '../plan/catalog.mjs';
import { createPlan } from '../plan/settings.mjs';
import { PrintRun } from '../stage/run.mjs';
import { downloadProof } from '../stage/proof.mjs';
import { appendHistory, historyRecord, restoreHistory } from '../measure/history.mjs';
import { Controls, watchWidth } from './controls.mjs';
import { ResultsView, renderStatus } from './results.mjs';
import { HistoryView } from './history.mjs';
import { PixelInspector } from './inspector.mjs';
import { DiagnosticView } from './diagnostics.mjs';
import { planeComparison } from './compare-planes.mjs';
import { integer, size } from './dom.mjs';

function node(id) {
  return document.getElementById(id);
}

export class Desk {
  #active = null;
  #busy = false;
  #saving = false;
  #history = [];

  constructor(catalog) {
    this.catalog = catalog;
    this.host = node('board');
    this.proof = node('proof');
    this.state = node('run-state');
    this.proofState = node('proof-state');
    this.results = new ResultsView(node('results'));
    this.inspector = new PixelInspector(node('inspection'), this.host);
    this.diagnostics = new DiagnosticView(node('diagnostics'));
    this.controls = new Controls(node('controls'), catalog,
      settings => this.start(settings), settings => this.#estimate(settings));
    this.history = new HistoryView(node('history'), settings => this.controls.restore(settings));
    this.#history = restoreHistory(localStorage);
    this.history.render(this.#history);
    this.controls.stop.addEventListener('click', () => this.#active?.stop());
    this.proof.addEventListener('click', () => this.save());
    watchWidth(this.host, node('geometry'), () => this.#estimate(this.controls.value()));
    this.state.textContent = '选择版式和供图线路后开始打样。';
  }

  #estimate(settings) {
    const available = this.host.getBoundingClientRect().width;
    this.diagnostics.update(createPlan(settings, this.catalog, available, devicePixelRatio, 'estimate'));
  }

  #refresh(run) {
    if (this.#active !== run) return;
    const edition = run.edition.snapshot();
    this.proof.disabled = this.#saving || !edition.canProof;
    renderStatus(node('slots'), run);
    this.inspector.update(run);
    if (edition.stopped) {
      this.state.textContent = '本轮已停止。';
    } else if (run.report) {
      this.state.textContent = edition.canProof ? '首屏已落图，可保存留样。' : '必需位缺片，无法保存首屏。';
    } else if (edition.canProof) {
      this.state.textContent = '首屏已落图，正在收集余下版位和时序。';
    } else {
      this.state.textContent = '正在等待首屏必需位落图。';
    }
  }

  async start(settings) {
    if (this.#busy) this.#active.stop();
    this.#saving = false;
    this.#busy = true;
    this.controls.setBusy(true);
    this.proofState.textContent = '';
    this.results.clear();
    const width = this.host.getBoundingClientRect().width;
    const plan = createPlan(settings, this.catalog, width, devicePixelRatio, crypto.randomUUID());
    const run = new PrintRun(plan, this.host, current => this.#refresh(current));
    this.#active = run;
    this.#refresh(run);
    this.inspector.reset(run);
    try {
      const report = await run.execute();
      if (this.#active !== run) return;
      this.results.render(report, plan);
      const comparison = planeComparison(run);
      if (comparison) node('results').append(comparison);
      if (!report.edition.stopped) {
        const saved = appendHistory(this.#history, historyRecord(plan, report.summary), localStorage);
        this.#history = saved.updated;
        this.history.render(saved.updated, saved.persisted);
      }
    } catch (error) {
      if (this.#active === run) this.state.textContent = '本轮测量中断。' + error.message;
    } finally {
      if (this.#active === run) {
        this.#busy = false;
        this.controls.setBusy(false);
      }
    }
  }

  async save() {
    const run = this.#active;
    if (!run?.edition.canProof || this.#saving) return;
    this.#saving = true;
    this.proof.disabled = true;
    this.proofState.textContent = '正在编码 PNG…';
    try {
      const proof = await downloadProof(run.board, run.edition, () => run === this.#active);
      if (run === this.#active) {
        this.proofState.textContent = proof.width + ' × ' + proof.height + ' · ' + size(proof.bytes)
          + ' · 实绘 ' + integer(proof.pixels.touched) + ' px';
      }
    } catch (error) {
      if (run === this.#active) this.proofState.textContent = error.message;
    } finally {
      if (run === this.#active) {
        this.#saving = false;
        this.proof.disabled = !run.edition.canProof;
      }
    }
  }
}

async function boot() {
  try {
    const response = await fetch('/api/catalog');
    if (!response.ok) throw new Error('无法读取图集');
    new Desk(indexCatalog(await response.json()));
  } catch (error) {
    node('run-state').textContent = '工作台启动失败。' + error.message;
  }
}

boot();
