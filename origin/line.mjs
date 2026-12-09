import { setTimeout as pause } from 'node:timers/promises';

const lines = {
  clear: { latency: 3, chunk: 128 * 1024, spacing: 0 },
  radio: { latency: 45, chunk: 16 * 1024, spacing: 9 },
  shelf: { latency: 12, chunk: 64 * 1024, spacing: 2 },
  closed: { latency: 5, chunk: 64 * 1024, spacing: 0 }
};

export function deliveryFor(line, candidate) {
  const config = lines[line];
  if (!Object.hasOwn(lines, line)) throw new RangeError('Unknown line profile');
  const unavailable = line === 'closed'
    || (line === 'shelf' && candidate.scene === 'estuary' && candidate.width > 192);
  return {
    ...config,
    status: unavailable ? 404 : 200
  };
}

function waitForDrain(response, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const clean = () => {
      response.off('drain', ok);
      signal.removeEventListener('abort', stop);
    };
    function ok() {
      clean();
      resolve();
    }
    function stop() {
      clean();
      reject(signal.reason);
    }
    response.once('drain', ok);
    signal.addEventListener('abort', stop, { once: true });
  });
}

export async function deliverPlate(response, entry, config, record) {
  const controller = new AbortController();
  const { signal } = controller;
  const closed = () => controller.abort(new Error('Image request closed'));
  response.once('close', closed);
  try {
    await pause(config.latency, undefined, { signal });
    const ok = config.status === 200;
    const bytes = ok ? entry.bytes : Buffer.from('Plate unavailable on this line');
    response.writeHead(config.status, {
      'Content-Type': ok ? 'image/png' : 'text/plain',
      'Content-Length': bytes.length,
      'Cache-Control': 'no-store',
      'Server-Timing': 'line;dur=' + config.latency
    });
    for (let start = 0; start < bytes.length; start += config.chunk) {
      if (start > 0 && config.spacing) {
        await pause(config.spacing, undefined, { signal });
      }
      const part = bytes.subarray(start, start + config.chunk);
      const ready = response.write(part);
      record.written += part.length;
      if (!ready) await waitForDrain(response, signal);
    }
    response.end();
    record.outcome = 'sent';
  } catch (error) {
    if (!signal.aborted) throw error;
    record.outcome = 'closed';
  } finally {
    response.off('close', closed);
    record.end = performance.now();
  }
}

export class RequestJournal {
  #records = [];
  #sequence = 0;

  start(url, candidate, status) {
    const record = {
      sequence: ++this.#sequence,
      run: url.searchParams.get('run'),
      slot: url.searchParams.get('slot'),
      attempt: url.searchParams.get('try'),
      path: candidate.path,
      status,
      written: 0,
      start: performance.now(),
      end: null,
      outcome: 'writing'
    };
    this.#records.push(record);
    if (this.#records.length > 2048) this.#records.shift();
    return record;
  }

  forRun(run) {
    return this.#records
      .filter(record => record.run === run)
      .map(record => ({ ...record }));
  }
}
