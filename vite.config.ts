import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { LedgerSnapshot } from './src/domain/types';
import {
  discoverDefaultActualSource,
  loadActualLocalSnapshot,
} from './server/actualAdapter';

function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const trimmed = hostHeader.trim().toLowerCase();
  const hostname = trimmed.startsWith('[')
    ? trimmed.slice(0, trimmed.indexOf(']') + 1)
    : trimmed.split(':')[0];
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}

function isAllowedLoopbackOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return true;
  try {
    const parsed = new URL(originHeader);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

function actualReadOnlyApiPlugin(): Plugin {
  let cachedSnapshot: LedgerSnapshot | null = null;
  let loadedAt: string | null = null;
  let inflight: Promise<LedgerSnapshot> | null = null;

  return {
    name: 'cashflow-actual-readonly-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) {
          return next();
        }

        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');

        if (!isLoopbackHost(req.headers.host) || !isAllowedLoopbackOrigin(req.headers.origin)) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Cashflow API only accepts loopback requests.' }));
          return;
        }

        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Read-only Cashflow API only accepts GET requests.' }));
          return;
        }

        const url = new URL(req.url, 'http://127.0.0.1:5173');

        if (url.pathname === '/api/health') {
          const discovered = await discoverDefaultActualSource();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              ok: discovered !== null,
              readOnly: true,
              loaded: cachedSnapshot !== null,
              sourceLabel: discovered ? `Actual (${discovered.budgetName})` : 'Actual Local Copy',
              loadedAt,
            }),
          );
          return;
        }

        if (url.pathname === '/api/snapshot') {
          try {
            const discovered = await discoverDefaultActualSource();
            if (!discovered) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  error:
                    'No local Actual budget found in ~/Documents/Actual. Set CASHFLOW_ACTUAL_SOURCE to your local copy or .zip backup.',
                }),
              );
              return;
            }

            const forceRefresh = url.searchParams.get('refresh') === '1';
            if (!forceRefresh && cachedSnapshot) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify(cachedSnapshot));
              return;
            }

            if (!inflight) {
              inflight = loadActualLocalSnapshot({
                sourcePath: discovered.sourcePath,
                budgetId: process.env.CASHFLOW_BUDGET_ID,
                includeOffBudget: process.env.CASHFLOW_INCLUDE_OFFBUDGET === '1',
              })
                .then((snap) => {
                  cachedSnapshot = snap;
                  loadedAt = new Date().toISOString();
                  return snap;
                })
                .finally(() => {
                  inflight = null;
                });
            }

            const snapshot = await inflight;
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(snapshot));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                error:
                  err instanceof Error ? err.message : 'Failed to read local Actual Budget copy.',
              }),
            );
          }
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), actualReadOnlyApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
