import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openCatalog } from './catalog.mjs';
import { deliveryFor, deliverPlate, RequestJournal } from './line.mjs';

const built = fileURLToPath(new URL('../.build/', import.meta.url));
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8'
};

async function staticFiles(directory, prefix = '') {
  const files = new Map();
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const route = prefix + '/' + entry.name;
    if (entry.isDirectory()) {
      const children = await staticFiles(path, route);
      for (const [name, value] of children) files.set(name, value);
    } else {
      const type = mime[extname(entry.name)];
      if (type) files.set(route, { type, bytes: await readFile(path) });
    }
  }
  return files;
}

function send(response, status, type, bytes) {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store'
  });
  response.end(bytes);
}

function json(response, data) {
  send(response, 200, 'application/json; charset=utf-8', JSON.stringify(data));
}

export async function startDesk(port = 0) {
  const { catalog, records } = await openCatalog(built);
  const files = await staticFiles(join(built, 'web'));
  const journal = new RequestJournal();
  async function route(request, response) {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method !== 'GET') {
      return send(response, 405, 'text/plain', 'GET required');
    }
    if (url.pathname === '/api/catalog') return json(response, catalog);
    if (url.pathname === '/api/receipts') {
      return json(response, journal.forRun(url.searchParams.get('run')));
    }
    const entry = records.get(url.pathname);
    if (entry) {
      let config;
      try {
        config = deliveryFor(url.searchParams.get('line') || 'clear', entry.candidate);
      } catch {
        return send(response, 400, 'text/plain', 'Unknown line');
      }
      const record = journal.start(url, entry.candidate, config.status);
      return deliverPlate(response, entry, config, record);
    }
    const page = files.get(url.pathname === '/' ? '/index.html' : url.pathname);
    if (page) return send(response, 200, page.type, page.bytes);
    return send(response, 404, 'text/plain', 'Unknown desk resource');
  }
  const server = http.createServer((request, response) => {
    route(request, response).catch(error => {
      if (!response.headersSent) send(response, 500, 'text/plain', 'Local delivery failed');
      else response.destroy();
      process.stderr.write(String(error) + '\n');
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    })
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const index = process.argv.indexOf('--port');
  const port = index < 0 ? 4179 : Number(process.argv[index + 1]);
  const desk = await startDesk(port);
  process.stdout.write('ImageDecodeDesk ' + desk.url + '\n');
}
