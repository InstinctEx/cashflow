import http from 'node:http';
import type { LedgerSnapshot } from '../src/domain/types';
import { loadActualLocalSnapshot } from './actualAdapter';

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const ALLOWED_ORIGINS = new Set(['http://127.0.0.1:5173', 'http://localhost:5173']);

const host = process.env.CASHFLOW_API_HOST ?? '127.0.0.1';
const port = Number(process.env.CASHFLOW_API_PORT ?? '5174');
const sourcePath = process.env.CASHFLOW_ACTUAL_SOURCE;
const budgetId = process.env.CASHFLOW_BUDGET_ID;
const includeOffBudget = process.env.CASHFLOW_INCLUDE_OFFBUDGET === '1';

if (!ALLOWED_LOOPBACK_HOSTS.has(host)) {
  console.error(
    `Refusing to bind to non-localhost host "${host}". Cashflow only binds to 127.0.0.1 / localhost.`,
  );
  process.exit(1);
}

if (!sourcePath) {
  console.error(
    'Missing CASHFLOW_ACTUAL_SOURCE environment variable.\n' +
      'Example:\n' +
      '  CASHFLOW_ACTUAL_SOURCE=~/Documents/Actual/<Your-Budget-Folder>/backups/<latest>.zip npm run actual:serve',
  );
  process.exit(1);
}

let cachedSnapshot: LedgerSnapshot | null = null;
let loadedAtIso: string | null = null;
let inflightLoad: Promise<LedgerSnapshot> | null = null;

async function getSnapshot(forceRefresh: boolean): Promise<LedgerSnapshot> {
  if (!forceRefresh && cachedSnapshot) {
    return cachedSnapshot;
  }
  if (!inflightLoad) {
    inflightLoad = loadActualLocalSnapshot({
      sourcePath: sourcePath!,
      budgetId,
      includeOffBudget,
    })
      .then((snap) => {
        cachedSnapshot = snap;
        loadedAtIso = new Date().toISOString();
        return snap;
      })
      .finally(() => {
        inflightLoad = null;
      });
  }
  return inflightLoad;
}

function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const trimmed = hostHeader.trim().toLowerCase();
  const hostname = trimmed.startsWith('[')
    ? trimmed.slice(0, trimmed.indexOf(']') + 1)
    : trimmed.split(':')[0];
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}

function setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(payload);
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);

  if (!isLoopbackHostHeader(req.headers.host)) {
    sendJson(res, 403, { error: 'Forbidden host.' });
    return;
  }

  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(res, 403, { error: 'Forbidden origin.' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Strictly read-only API: reject any non-GET verb
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Read-only Cashflow local adapter only accepts GET requests.' });
    return;
  }

  const url = new URL(req.url ?? '/', `http://${host}:${port}`);

  if (url.pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      readOnly: true,
      loaded: cachedSnapshot !== null,
      sourceLabel: cachedSnapshot?.sourceLabel ?? 'Actual Local Copy',
      loadedAt: loadedAtIso,
    });
    return;
  }

  if (url.pathname === '/api/snapshot') {
    try {
      const forceRefresh = url.searchParams.get('refresh') === '1';
      const snapshot = await getSnapshot(forceRefresh);
      sendJson(res, 200, snapshot);
    } catch (err) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Failed to load local Actual copy.',
      });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

// Warm-load once on startup so errors surface immediately (no financial numbers printed!)
getSnapshot(true)
  .then((snap) => {
    server.listen(port, host, () => {
      console.log(
        `Cashflow read-only Actual adapter listening on http://${host}:${port} (${snap.sourceLabel}, ${snap.accounts.length} accounts).`,
      );
      console.log('Bound strictly to localhost. Zero writes, zero sync calls, zero external telemetry.');
    });
  })
  .catch((err: unknown) => {
    console.error(
      'Failed to initialize read-only Actual local copy:',
      err instanceof Error ? err.message : String(err),
    );
    process.exit(1);
  });
