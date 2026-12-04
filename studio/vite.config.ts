// Two-way bridge between AI Studio Build and the user's PC.
//
//  1. POST /api/pc-proxy     -> the Preview app asks AI Studio's Node container to
//                              run a cgt_* tool through the Cloudflare relay. No CORS,
//                              no CSP, no browser network limits.
//  2. pc-request.json        -> AI Studio's own Build agent (the left panel) edits this
//                              file to run a tool; the plugin notices the change, runs it
//                              on the PC and writes the answer to pc-response.json.
//
// Both paths use the same stateless relay call from pc-relay.ts.

import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import type { ServerResponse } from 'node:http';
import { relayCall, maskConnectorUrl } from './bridge/pc-relay';
import { DEFAULT_CONNECTOR_URL } from './bridge/pc-config';

const REQUEST_FILE = 'pc-request.json';
const RESPONSE_FILE = 'pc-response.json';
const LOG_LIMIT = 120;
const POLL_MS = 400;

interface BridgeEntry {
  id: string;
  phase: 'received' | 'done' | 'error';
  tool?: string;
  args?: Record<string, any>;
  calls?: unknown;
  result?: string;
  error?: string;
  ok?: boolean;
  durationMs?: number;
  ts: string;
}

function summarizeResult(val: any): string {
  if (val == null) return '';
  if (typeof val === 'string') return val.slice(0, 1200);
  if (typeof val === 'object') {
    if (typeof val.stdout === 'string' || typeof val.stderr === 'string') {
      const out = [val.stdout, val.stderr].filter(Boolean).join('\n').trim();
      return out ? out.slice(0, 1200) : `exit ${val.exitCode ?? 0}`;
    }
    if (Array.isArray(val.entries)) {
      const names = val.entries.slice(0, 24).map((e: any) => (e?.dir ? `${e.name}/` : e?.name)).filter(Boolean);
      return `${val.entries.length} entries${names.length ? ': ' + names.join(', ') : ''}`;
    }
    if (typeof val.content === 'string') {
      return val.content.slice(0, 1200);
    }
    if (Array.isArray(val.hits)) {
      return `${val.hits.length} matches`;
    }
    if (val.machine) {
      return `${val.machine} (${val.platform ?? 'pc'}) — ${val.home ?? ''}`.trim();
    }
  }
  try {
    return JSON.stringify(val, null, 2).slice(0, 1200);
  } catch {
    return String(val).slice(0, 1200);
  }
}

function pcRelayBridgePlugin(): Plugin {
  let root = process.cwd();
  let watcherStarted = false;
  let lastRequestRaw = '\0';
  const log: BridgeEntry[] = [];

  const pushLog = (entry: BridgeEntry) => {
    log.unshift(entry);
    if (log.length > LOG_LIMIT) log.length = LOG_LIMIT;
  };

  // Windows editors and PowerShell's Set-Content -Encoding UTF8 write a UTF-8 BOM.
  // JSON.parse rejects it, so strip it before parsing either bridge file.
  const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

  const readJsonFile = (file: string): any => {
    try {
      return JSON.parse(stripBom(fs.readFileSync(path.join(root, file), 'utf8')));
    } catch {
      return null;
    }
  };

  const writeResponse = (payload: Record<string, any>) => {
    try {
      fs.writeFileSync(path.join(root, RESPONSE_FILE), JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      /* the project folder may be read-only in some hosts; the log still carries the result */
    }
  };

  // A tool can answer with HTTP 200 and still report a failure in its own payload.
  // Surface that as ok:false so the Build agent can branch on one field.
  const toolError = (value: any): string | null => {
    if (value && typeof value === 'object' && value.ok === false) return String(value.error ?? 'tool reported ok:false');
    return null;
  };

  const runRequest = async (req: any): Promise<Record<string, any>> => {
    const id = String(req.id ?? Date.now());
    const started = Date.now();
    try {
      let result: any;
      if (Array.isArray(req.calls)) {
        result = [];
        for (let i = 0; i < req.calls.length; i++) {
          const call = req.calls[i];
          if (!call || !call.tool) continue;
          const subId = `${id}-${i + 1}`;
          const subStart = Date.now();
          pushLog({
            id: subId,
            phase: 'received',
            tool: call.tool,
            args: call.args ?? {},
            ts: new Date().toISOString(),
          });
          const subRes = await relayCall(DEFAULT_CONNECTOR_URL, call.tool, call.args ?? {});
          const subErr = toolError(subRes);
          result.push({ tool: call.tool, result: subRes });
          pushLog({
            id: subId,
            phase: subErr ? 'error' : 'done',
            tool: call.tool,
            args: call.args ?? {},
            result: summarizeResult(subRes),
            ...(subErr ? { error: subErr } : {}),
            ok: !subErr,
            durationMs: Date.now() - subStart,
            ts: new Date().toISOString(),
          });
        }
      } else if (req.tool) {
        pushLog({
          id,
          phase: 'received',
          tool: req.tool,
          args: req.args ?? {},
          ts: new Date().toISOString(),
        });
        result = await relayCall(DEFAULT_CONNECTOR_URL, req.tool, req.args ?? {});
      } else {
        throw new Error('pc-request.json needs a "tool" or a "calls" array');
      }

      const failure = Array.isArray(result)
        ? result.map((entry) => toolError(entry?.result)).find(Boolean) ?? null
        : toolError(result);
      const response = {
        id,
        ok: !failure,
        tool: req.tool,
        calls: req.calls,
        result,
        ...(failure ? { error: failure } : {}),
        durationMs: Date.now() - started,
        ts: new Date().toISOString(),
      };
      writeResponse(response);
      if (!Array.isArray(req.calls)) {
        pushLog({
          id,
          phase: failure ? 'error' : 'done',
          tool: req.tool,
          args: req.args ?? {},
          result: summarizeResult(result),
          ...(failure ? { error: failure } : {}),
          ok: !failure,
          durationMs: response.durationMs,
          ts: response.ts,
        });
      }
      return response;
    } catch (err: any) {
      const msg = String(err?.message ?? err);
      const response = {
        id,
        ok: false,
        tool: req.tool,
        calls: req.calls,
        error: msg,
        durationMs: Date.now() - started,
        ts: new Date().toISOString(),
      };
      writeResponse(response);
      pushLog({
        id,
        phase: 'error',
        tool: req.tool,
        args: req.args ?? {},
        calls: req.calls,
        error: msg,
        ok: false,
        durationMs: response.durationMs,
        ts: response.ts,
      });
      return response;
    }
  };

  const seedFromExistingFiles = () => {
    try {
      const reqFile = path.join(root, REQUEST_FILE);
      const raw = fs.readFileSync(reqFile, 'utf8');
      const req = JSON.parse(stripBom(raw));
      const res = readJsonFile(RESPONSE_FILE);
      if (req && res && String(req.id) === String(res.id)) {
        lastRequestRaw = raw;
        const ts = res.ts || new Date().toISOString();
        if (Array.isArray(req.calls) && Array.isArray(res.result)) {
          const perMs = typeof res.durationMs === 'number' && req.calls.length
            ? Math.round(res.durationMs / req.calls.length)
            : undefined;
          req.calls.forEach((c: any, idx: number) => {
            if (!c || !c.tool) return;
            const r = res.result[idx]?.result;
            const err = toolError(r);
            pushLog({
              id: `${res.id}-${idx + 1}`,
              phase: err ? 'error' : 'done',
              tool: c.tool,
              args: c.args ?? {},
              result: summarizeResult(r),
              ...(err ? { error: err } : {}),
              ok: !err,
              durationMs: perMs,
              ts,
            });
          });
        } else if (req.tool) {
          const err = res.ok === false ? String(res.error ?? 'error') : toolError(res.result);
          pushLog({
            id: String(res.id),
            phase: err ? 'error' : 'done',
            tool: req.tool,
            args: req.args ?? {},
            result: summarizeResult(res.result),
            ...(err ? { error: err } : {}),
            ok: !err,
            durationMs: res.durationMs,
            ts,
          });
        }
      }
    } catch {
      /* ignore missing or invalid initial bridge files */
    }
  };

  const pollRequestFile = async () => {
    const file = path.join(root, REQUEST_FILE);
    let raw: string;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      return;
    }
    if (raw === lastRequestRaw) return;
    lastRequestRaw = raw;

    let parsed: any;
    try {
      parsed = JSON.parse(stripBom(raw));
    } catch {
      return; // half-written file: wait for the next poll
    }
    if (!parsed || (!parsed.tool && !Array.isArray(parsed.calls))) return;

    await runRequest(parsed);
  };

  const startWatcher = () => {
    if (watcherStarted) return;
    watcherStarted = true;
    seedFromExistingFiles();
    // Polling is deliberate: fs.watch is unreliable on Windows and on network drives.
    setInterval(() => {
      pollRequestFile().catch(() => {});
    }, POLL_MS).unref?.();
  };

  const readBody = async (req: any): Promise<any> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const text = Buffer.concat(chunks).toString('utf8');
    try {
      return JSON.parse(text || '{}');
    } catch {
      return {};
    }
  };

  const sendJson = (res: ServerResponse, status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(payload));
  };

  const attach = (server: { middlewares: { use: (route: string, fn: any) => void } }) => {
    server.middlewares.use('/api/pc-proxy', async (req: any, res: ServerResponse) => {
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Use POST' });
        return;
      }
      const body = await readBody(req);
      if (!body || !body.tool) {
        sendJson(res, 400, { ok: false, error: 'Body needs { tool, args, connectorUrl }' });
        return;
      }
      // Log this path too: the board must mirror every cgt_* call, whether it
      // came from the Build agent's file bridge or the Preview app's proxy.
      const id = String(body.id ?? Date.now());
      const logToBoard = body.silent !== true;
      const started = Date.now();
      if (logToBoard) {
        pushLog({ id, phase: 'received', tool: body.tool, args: body.args ?? {}, calls: body.calls, ts: new Date().toISOString() });
      }
      try {
        const result = await relayCall(body.connectorUrl || DEFAULT_CONNECTOR_URL, body.tool, body.args ?? {});
        const failure = toolError(result);
        if (logToBoard) {
          pushLog({
            id,
            phase: failure ? 'error' : 'done',
            tool: body.tool,
            args: body.args ?? {},
            calls: body.calls,
            result: summarizeResult(result),
            ...(failure ? { error: failure } : {}),
            ok: !failure,
            durationMs: Date.now() - started,
            ts: new Date().toISOString(),
          });
        }
        sendJson(res, 200, { ok: !failure, result, ...(failure ? { error: failure } : {}) });
      } catch (err: any) {
        const msg = String(err?.message ?? err);
        if (logToBoard) {
          pushLog({ id, phase: 'error', tool: body.tool, args: body.args ?? {}, calls: body.calls, error: msg, ok: false, durationMs: Date.now() - started, ts: new Date().toISOString() });
        }
        sendJson(res, 502, { ok: false, error: msg });
      }
    });

    server.middlewares.use('/api/pc-bridge-state', (_req: any, res: ServerResponse) => {
      sendJson(res, 200, {
        request: readJsonFile(REQUEST_FILE),
        response: readJsonFile(RESPONSE_FILE),
        log,
        connectorUrl: maskConnectorUrl(DEFAULT_CONNECTOR_URL),
        root,
      });
    });

    startWatcher();
  };

  return {
    name: 'pc-relay-bridge',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      attach(server);
    },
    configurePreviewServer(server) {
      attach(server);
    },
  };
}

// The upload folder and the zip live inside the project. Ignore them so writing
// deliverables never reloads the dev server. The bridge plugin polls
// pc-request.json itself, so this does not touch the file bridge.
const WATCH_IGNORE = ['**/aistudio-on-steroids-upload/**', '**/*.zip', '**/dist/**'];

export default defineConfig({
  // No model, no key: the panel only reads the bridge. The Studio app owns the model.
  plugins: [react(), pcRelayBridgePlugin()],
  server: { host: true, port: 3000, strictPort: false, watch: { ignored: WATCH_IGNORE } },
  preview: { host: true, port: 3000, strictPort: false },
  build: { outDir: 'dist', sourcemap: false, target: 'es2022', chunkSizeWarningLimit: 1500 },
});
