import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { readdir, readFile } from 'node:fs/promises';
import { renderMap } from '../imaging/raster.mjs';
import { encodePng } from '../imaging/png.mjs';
import { indexCatalog, rescueOrder, sourceSet, identifySource, variantUrl, plannedVariant, rgbaEstimate } from '../plan/catalog.mjs';
import { backingSize, fitCrop } from '../plan/layout.mjs';
import { createPlan, defaults, normalizeSettings, readQuery, settingsQuery, capacityBytes } from '../plan/settings.mjs';
import { editionEnvelope } from '../plan/envelope.mjs';
import { DecodePool } from '../decode/pool.mjs';
import { DecodeCapacity } from '../decode/capacity.mjs';
import { resolvePlate } from '../decode/flight.mjs';
import { Edition } from '../stage/edition.mjs';
import { proofGeometry } from '../stage/proof.mjs';
import { paperPixels, proofSources } from '../stage/paper.mjs';
import { RunLedger, orderedEvents } from '../measure/ledger.mjs';
import { unionDuration, summarizeRun } from '../measure/cost.mjs';
import { channelActivity, transferBreakdown } from '../measure/transfer.mjs';
import { occupiedByAttempt } from '../measure/timeline.mjs';
import { compareRuns, historyRecord, appendHistory, restoreHistory } from '../measure/history.mjs';
import { coordinateFor, pixelDistribution, samplePlane, sourceCoordinate } from '../measure/pixels.mjs';
import { reconcile, resourceRows } from '../measure/resources.mjs';
import { startDesk } from '../origin/server.mjs';
import { deliveryFor } from '../origin/line.mjs';

const catalog = indexCatalog(JSON.parse(await readFile(new URL('../.build/catalog.json', import.meta.url))));
const origin = 'http://127.0.0.1:4179';
const plan = createPlan(defaults, catalog, 400, 1.25, 'foo');

test('build yields all 12 original plate variants and built browser entry', async () => {
  assert.equal((await readdir(new URL('../.build/plates/', import.meta.url))).length, 12);
  assert.equal(catalog.get('mesa').variants.length, 4);
  const index = await readFile(new URL('../.build/web/index.html', import.meta.url), 'utf8');
  assert.match(index, /\/desk\/main\.mjs/);
});

test('PNG row predictors recover all input channels exactly', () => {
  const width = 17, height = 12;
  const pixels = renderMap('estuary', width, height);
  assert.deepEqual(pixels, renderMap('estuary', width, height));
  assert.notDeepEqual(pixels, renderMap('mesa', width, height));
  const png = encodePng(width, height, pixels);
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
  assert.equal(png.toString('ascii', 37, 41), 'IDAT');
  const stride = width * 3;
  const raw = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  const decoded = Buffer.alloc(pixels.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * (stride + 1);
    for (let x = 0; x < stride; x += 1) {
      const i = y * stride + x;
      const filter = raw[row];
      assert.ok(filter === 1 || filter === 2);
      const predictor = filter === 1 ? (x < 3 ? 0 : decoded[i - 3]) : (y ? decoded[i - stride] : 0);
      decoded[i] = (predictor + raw[row + x + 1]) & 255;
    }
  }
  assert.deepEqual(decoded, pixels);
});

test('settings URL round-trip clamps dimensions and validates modes', () => {
  const settings = normalizeSettings({ width: 1000, parallel: 0, spread: 'wrong', lead: 'mesa', line: 'shelf', capacity: 0 });
  assert.deepEqual(settings, { width: 880, parallel: 1, spread: 'feature', lead: 'mesa', line: 'shelf', capacity: 1 });
  assert.deepEqual(readQuery(settingsQuery(settings)), settings);
  assert.equal(capacityBytes(settings), 1024 * 1024);
  assert.equal(capacityBytes({}), defaults.capacity * 1024 * 1024);
});

test('layout bounds, crop aspect and proof pixel scale agree', () => {
  assert.equal(plan.width, 400);
  assert.deepEqual(plan.slots.map(slot => slot.required), [true, true, false]);
  const lead = plan.slots[0];
  assert.equal(lead.target, 500);
  const size = backingSize(lead, plan.density);
  const crop = fitCrop(960, 600, size.width, size.height);
  assert.equal(crop.w, 960);
  assert.ok(Math.abs(crop.w / crop.h - size.width / size.height) < 0.0001);
  assert.equal(proofGeometry(plan).cuts.length, 2);
  assert.equal(editionEnvelope(plan).slots[0].nominal.width, 640);
});

test('responsive identity is scoped by run, slot and attempt', () => {
  const slot = plan.slots[0];
  const variants = slot.asset.variants;
  const first = variantUrl(variants[0], slot.ticket, 0, origin);
  assert.match(sourceSet(variants, slot.ticket, 0, origin), /192w.*384w.*640w.*960w/);
  assert.equal(identifySource(first, variants, slot.ticket, 0, origin), variants[0]);
  assert.equal(identifySource(first, variants, slot.ticket, 1, origin), null);
  assert.deepEqual(rescueOrder(variants, 500, new Set([variants[2].path])).map(v => v.width), [960,384,192]);
});

test('pool returns permit on rejection and discards queued cancellation', async () => {
  const pool = new DecodePool(1);
  const open = new AbortController();
  const cancelled = new AbortController();
  let rejectWork;
  const first = pool.submit(() => new Promise((_, reject) => { rejectWork = reject; }), open.signal);
  const skipped = pool.submit(() => assert.fail('cancelled job entered'), cancelled.signal);
  const third = pool.submit(() => 'third', open.signal);
  assert.deepEqual(pool.snapshot, { limit: 1, active: 1, queued: 2, peak: 1 });
  cancelled.abort();
  rejectWork(new Error('first stopped'));
  await assert.rejects(skipped, { name: 'AbortError' });
  await assert.rejects(first, /first stopped/);
  assert.equal(await third, 'third');
  assert.deepEqual(pool.snapshot, { limit: 1, active: 0, queued: 0, peak: 1 });
});

test('capacity admits by estimate in order and records peak and blocked spans', async () => {
  let clock = 10;
  const capacity = new DecodeCapacity(100, () => clock);
  const open = new AbortController();
  const a = await capacity.acquire(60, 'a', open.signal);
  const bPromise = capacity.acquire(60, 'b', open.signal);
  const cPromise = capacity.acquire(50, 'c', open.signal);
  assert.equal(capacity.snapshot.queued, 2);
  assert.equal(capacity.snapshot.blocked.length, 0);
  clock = 25;
  a.release();
  const b = await bPromise;
  assert.equal(capacity.snapshot.used, 60);
  clock = 40;
  b.release();
  const c = await cPromise;
  assert.equal(capacity.snapshot.used, 50);
  assert.equal(capacity.snapshot.peak, 60);
  const blocked = capacity.snapshot.blocked;
  assert.deepEqual(blocked.map(hold => hold.key), ['b', 'c']);
  assert.deepEqual([blocked[0].queued, blocked[0].admitted], [10, 25]);
  assert.deepEqual([blocked[1].queued, blocked[1].admitted], [10, 40]);
  c.adjust(20);
  assert.equal(capacity.snapshot.used, 20);
  c.release();
  assert.equal(capacity.snapshot.used, 0);
});

test('capacity admits a single oversize decode only once the pool is empty', async () => {
  const capacity = new DecodeCapacity(100);
  const open = new AbortController();
  const small = await capacity.acquire(30, 'small', open.signal);
  let bigAdmitted = false;
  const big = capacity.acquire(150, 'big', open.signal).then(permit => {
    bigAdmitted = true;
    return permit;
  });
  await Promise.resolve();
  assert.equal(bigAdmitted, false);
  small.release();
  const permit = await big;
  assert.equal(capacity.snapshot.used, 150);
  assert.equal(capacity.snapshot.peak, 150);
  permit.release();
  assert.equal(capacity.snapshot.used, 0);
});

test('capacity frees occupancy on release or cancel so queued slots continue', async () => {
  const capacity = new DecodeCapacity(100);
  const open = new AbortController();
  const first = await capacity.acquire(80, 'first', open.signal);
  let secondAdmitted = false;
  const second = capacity.acquire(80, 'second', open.signal).then(permit => {
    secondAdmitted = true;
    return permit;
  });
  await Promise.resolve();
  assert.equal(secondAdmitted, false);
  first.release();
  const secondPermit = await second;
  assert.equal(secondAdmitted, true);
  const cancelled = new AbortController();
  const queued = capacity.acquire(80, 'third', cancelled.signal);
  cancelled.abort();
  await assert.rejects(queued, { name: 'AbortError' });
  secondPermit.release();
  const fourth = await capacity.acquire(80, 'fourth', open.signal);
  fourth.release();
  assert.equal(capacity.snapshot.used, 0);
});

test('capacity fallback fetches a fitting lower tier by source pixels, not CSS width', async () => {
  const dense = createPlan({ ...defaults, width: 320 }, catalog, 320, 2, 'cap');
  const slot = dense.slots[0];
  assert.equal(slot.w, 320);
  assert.equal(slot.target, 640);
  const planned = plannedVariant(slot.asset.variants, slot.target);
  assert.equal(planned.width, 640);
  assert.equal(rgbaEstimate(planned), 640 * 400 * 4);
  const capacity = new DecodeCapacity(500 * 1000);
  const seen = [];
  const actual = await resolvePlate(slot, new AbortController().signal, () => {}, async (slot, variants, attempt, signal, emit) => {
    seen.push(variants.map(variant => variant.width));
    const variant = variants[0];
    const image = { naturalWidth: variant.width, naturalHeight: variant.height };
    emit({ width: variant.width, attempt, outcome: 'decoded' });
    return { image, sample: { width: variant.width }, variant };
  }, capacity);
  assert.deepEqual(seen, [[384]]);
  assert.equal(actual.variant.width, 384);
  assert.equal(capacity.snapshot.used, 0);
  assert.equal(capacity.snapshot.peak, 384 * 240 * 4);
});

test('a failed earlier plate releases its occupancy so later required slots continue', async () => {
  const runPlan = createPlan({ ...defaults, width: 640 }, catalog, 640, 2, 'caprun');
  const [lead, inset] = runPlan.slots;
  const capacity = new DecodeCapacity(1100 * 1000);
  const signal = new AbortController().signal;
  const attempts = [];
  const request = async (slot, variants, attempt, sig, emit) => {
    const variant = variants.length > 1 ? plannedVariant(variants, slot.target) : variants[0];
    attempts.push([slot.key, variant.width]);
    if (slot.key === 'lead') {
      emit({ width: variant.width, attempt, outcome: 'unavailable' });
      return { image: null, sample: { width: variant.width }, variant };
    }
    await new Promise(resolve => setTimeout(resolve, 30));
    const image = { naturalWidth: variant.width, naturalHeight: variant.height };
    emit({ width: variant.width, attempt, outcome: 'decoded' });
    return { image, sample: { width: variant.width }, variant };
  };
  const [leadResult, insetResult] = await Promise.all([
    resolvePlate(lead, signal, () => {}, request, capacity),
    resolvePlate(inset, signal, () => {}, request, capacity)
  ]);
  assert.equal(leadResult.image, null);
  assert.ok(insetResult.image);
  assert.deepEqual(attempts[0], ['lead', 640]);
  assert.deepEqual(attempts.filter(([key]) => key === 'inset'), [['inset', 640]]);
  assert.equal(capacity.snapshot.used, 0);
  assert.ok(capacity.snapshot.blocked.some(hold => hold.key === 'inset'));
  assert.equal(capacity.snapshot.peak, 960 * 600 * 4);
});

test('run summary exposes peak estimate and quota-blocked spans', () => {
  const edition = new Edition(plan).snapshot();
  const ledger = new RunLedger(plan.run).snapshot();
  const capacity = {
    limit: 100,
    used: 0,
    queued: 0,
    peak: 96,
    blocked: [
      { key: 'lead', estimate: 60, queued: 10, admitted: 25 },
      { key: 'inset', estimate: 40, queued: 30, admitted: 40 }
    ]
  };
  const summary = summarizeRun(edition, ledger, [], [], null, capacity);
  assert.equal(summary.capacityPeak, 96);
  assert.equal(summary.capacityBlocked, 25);
  const open = summarizeRun(edition, ledger, [], [], null);
  assert.equal(open.capacityPeak, null);
  assert.equal(open.capacityBlocked, null);
});

test('resolution skips the known failed responsive choice and commits the first decoded rescue', async () => {
  const observed = [];
  const slot = plan.slots[0];
  const actual = await resolvePlate(slot, new AbortController().signal, () => {}, async (slot, variants, attempt, signal, emit) => {
    const variant = attempt === 0 ? variants[2] : variants[0];
    const image = variant.width === 384 ? {} : null;
    const sample = { width: variant.width, attempt, outcome: image ? 'decoded' : 'unavailable' };
    observed.push(variant.width);
    emit(sample);
    return { image, sample, variant };
  });
  assert.deepEqual(observed, [640, 960, 384]);
  assert.equal(actual.variant.width, 384);
  assert.equal(actual.attempts.length, 3);
});

function receipt(slot, t) {
  return { run: plan.run, key: slot.key, scene: slot.scene, path: '/p', digest: 'fp',
    currentSrc: origin + '/p', crop: { x: 0 }, width: 192, at: t, rasterWidth: 100, rasterHeight: 50 };
}

test('edition requires all mandatory commits and rejects stale receipts', () => {
  const edition = new Edition(plan);
  for (const slot of plan.slots) edition.admit(slot.key);
  const [lead, inset, note] = plan.slots;
  assert.equal(edition.commit({ ...receipt(lead, 31), run: 'stale' }), false);
  assert.equal(edition.commit(receipt(note, 32)), true);
  assert.equal(edition.canProof, false);
  edition.commit(receipt(lead, 33));
  edition.commit(receipt(inset, 34));
  assert.equal(edition.firstReady, 34);
  edition.stop();
  assert.equal(edition.canProof, false);
});

test('paper rejects a different landing even inside the same edition and validates canvas size', () => {
  const edition = new Edition(plan);
  const planes = new Map();
  for (const slot of plan.slots) {
    const chosen = receipt(slot, 33);
    edition.admit(slot.key);
    edition.commit(chosen);
    planes.set(slot.key, { receipt: chosen, canvas: { width: 100, height: 50 } });
  }
  const board = { plan, plane: key => planes.get(key) };
  const geometry = proofGeometry(plan);
  const sources = proofSources(board, edition, geometry.cuts);
  assert.equal(paperPixels(geometry, sources).raster, 10000);
  planes.get('lead').receipt = receipt(plan.slots[0], 36);
  assert.throws(() => proofSources(board, edition, geometry.cuts), /回执已失效/);
});

test('time origin, ties and union avoid treating parallel work as sequential', () => {
  let clock = 50;
  const ledger = new RunLedger(plan.run, () => clock);
  ledger.queue(plan.slots[0]);
  clock = 55;
  ledger.admit(plan.slots[0]);
  ledger.event('later', '', '', 66);
  ledger.event('earlier', '', '', 61);
  ledger.finish();
  assert.equal(ledger.snapshot().queues[0].wait, 5);
  assert.deepEqual(orderedEvents(ledger.snapshot()).map(e => e.kind), ['queued','admitted','settled','earlier','later']);
  assert.equal(unionDuration([[10,15],[12,14],[15,20],[21,22]]), 11);
});

test('resource reconciliation preserves unmatched traffic and timing bounds', () => {
  const name = origin + '/plates/estuary-192.png?run=foo&slot=lead&try=0';
  const raw = { name, startTime: 5, requestStart: 7, responseStart: 10, responseEnd: 25, transferSize: 305, encodedBodySize: 5 };
  const rows = resourceRows([raw, { ...raw, name: name.replace('foo', 'old') }], origin, 'foo');
  const receipts = [
    { path: '/plates/estuary-192.png', slot: 'lead', attempt: '0', status: 404, written: 5 },
    { path: '/plates/mesa-384.png', slot: 'note', attempt: '1', status: 200, outcome: 'closed', written: 12 }
  ];
  assert.equal(rows.length, 1);
  assert.equal(reconcile(rows, receipts).filter(r => r.resource && r.receipt).length, 1);
  const report = { resources: rows, receipts, edition: new Edition(plan).snapshot() };
  assert.deepEqual(transferBreakdown(report).classes.map(r => r.kind), ['failed','interrupted']);
  assert.equal(channelActivity(rows, 0, 30, 3).map(bin => bin.occupied).join(','), '0,1,0.5');
  const wait = occupiedByAttempt({ attempt: 0, called: 1, ended: 35, currentSrc: name }, rows);
  assert.equal(wait.inTransfer, 20);
  assert.equal(wait.afterReceive, 10);
  const empty = new RunLedger(plan.run).snapshot();
  assert.equal(summarizeRun(report.edition, empty, rows, receipts, null).bodyBytes, 17);
});

test('pixel readback distinguishes empty color and maps CSS coordinates to physical pixels', () => {
  const context = { getImageData: () => ({ data: [0,0,0,0,255,255,255,255,2,2,2,180] }) };
  const stats = samplePlane(context, 3, 1);
  assert.equal(stats.opaque, 1);
  assert.equal(stats.translucent, 1);
  assert.equal(stats.empty, 1);
  assert.equal(pixelDistribution(stats).mean, '#818181');
  assert.deepEqual(coordinateFor({ x: 15, y: 10 }, { left: 10, top: 6, width: 10, height: 8 }, { width: 40, height: 24 }), { x: 20, y: 12 });
  const result = sourceCoordinate({ ...receipt(plan.slots[0], 20), height: 96, naturalWidth: 96, naturalHeight: 48, crop: { x: 0, y: 0, w: 96, h: 48 } }, { x: 49, y: 24 });
  assert.deepEqual(result, { x: 95, y: 47 });
});

test('history distinguishes missing first frame and persists exact settings', () => {
  let raw = '';
  const storage = { setItem: (label, value) => { raw = value; }, getItem: () => raw };
  const summary = { firstCommit: 20, firstFrame: null, transfers: 700, networkBusy: 9, sourcePixels: 20, misses: 0 };
  const row = historyRecord(plan, summary);
  assert.equal(appendHistory([], row, storage).persisted, true);
  assert.deepEqual(restoreHistory(storage), [row]);
  const a = compareRuns(row, { ...row, width: 600, wire: 900, ready: 33 });
  assert.deepEqual(a.changes, ['版宽']);
  assert.equal(a.deltas.frame, null);
  assert.equal(a.deltas.wire, 200);
});

test('local web endpoint exposes actual image response and matching per-run receipt', async () => {
  const desk = await startDesk();
  try {
    const base = desk.url;
    assert.match(await (await fetch(base)).text(), /图像交付实验台/);
    const profile = deliveryFor('shelf', { scene: 'estuary', width: 960 });
    assert.equal(profile.status, 404);
    const query = '?line=shelf&run=test&slot=lead&try=1';
    const unavailable = await fetch(base + '/plates/estuary-960.png' + query);
    await unavailable.arrayBuffer();
    assert.equal(unavailable.status, 404);
    const available = await fetch(base + '/plates/estuary-192.png' + query.replace('try=1', 'try=2'));
    const bytes = await available.arrayBuffer();
    assert.equal(available.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(bytes).readUInt32BE(16), 192);
    const entries = await (await fetch(base + '/api/receipts?run=test')).json();
    assert.equal(entries.length, 2);
    assert.equal(entries[1].written, bytes.byteLength);
    assert.equal(entries[0].outcome, 'sent');
    assert.equal((await fetch(base + '/plates/not-a-plate.png')).status, 404);
  } finally {
    await desk.close();
  }
});
