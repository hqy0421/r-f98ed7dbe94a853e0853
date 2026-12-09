function plateIdentity(name, origin, run) {
  let url;
  try {
    url = new URL(name);
  } catch {
    return null;
  }
  if (url.origin !== origin || !url.pathname.startsWith('/plates/')) return null;
  if (url.searchParams.get('run') !== run) return null;
  return {
    path: url.pathname,
    slot: url.searchParams.get('slot'),
    attempt: Number(url.searchParams.get('try'))
  };
}

export function resourceRows(entries, origin, run) {
  const rows = [];
  for (const entry of entries) {
    const id = plateIdentity(entry.name, origin, run);
    if (!id) continue;
    rows.push({
      ...id,
      name: entry.name,
      initiator: entry.initiatorType,
      status: entry.responseStatus ?? null,
      start: entry.startTime,
      request: entry.requestStart,
      firstByte: entry.responseStart,
      end: entry.responseEnd,
      transfer: entry.transferSize,
      encoded: entry.encodedBodySize,
      decodedBody: entry.decodedBodySize,
      protocol: entry.nextHopProtocol
    });
  }
  return rows.sort((a, b) => a.start - b.start);
}

export class ResourceWindow {
  #entries = [];
  #observer = null;

  constructor(run) {
    this.run = run;
    if (typeof PerformanceObserver === 'function') {
      this.#observer = new PerformanceObserver(list => this.#collect(list.getEntries()));
      this.#observer.observe({ type: 'resource', buffered: true });
    }
  }

  #collect(entries) {
    for (const entry of entries) {
      if (plateIdentity(entry.name, location.origin, this.run)) this.#entries.push(entry);
    }
  }

  close() {
    if (this.#observer) {
      this.#collect(this.#observer.takeRecords());
      this.#observer.disconnect();
      this.#observer = null;
    }
    const buffered = performance.getEntriesByType('resource');
    const seen = new Map();
    for (const entry of [...this.#entries, ...buffered]) {
      if (!plateIdentity(entry.name, location.origin, this.run)) continue;
      seen.set(entry.name + '|' + entry.startTime, entry);
    }
    return resourceRows(seen.values(), location.origin, this.run);
  }
}

export async function transportReceipts(run) {
  const params = new URLSearchParams({ run });
  const response = await fetch('/api/receipts?' + params);
  if (!response.ok) throw new Error('无法读取回环交付实录');
  return response.json();
}

export function reconcile(resources, receipts) {
  const remaining = [...receipts];
  const matched = resources.map(resource => {
    const index = remaining.findIndex(item =>
      item.path === resource.path
      && item.slot === resource.slot
      && Number(item.attempt) === resource.attempt
    );
    const receipt = index < 0 ? null : remaining.splice(index, 1)[0];
    return { resource, receipt };
  });
  for (const receipt of remaining) matched.push({ resource: null, receipt });
  return matched;
}
