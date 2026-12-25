import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { createCore } from '../shared/claudeCore.mjs';
import { createCallsStore } from '../core/callsStore.mjs';
import { startTunnel, findCloudflared } from '../core/relayClient.mjs';
import { createRelaySetup } from '../core/relaySetup.mjs';
import { findPortOwner, takeoverPort } from '../core/ports.mjs';

const VERSION = '0.1.0';
const DATA_DIR = process.env.CC_DATA || path.join(os.homedir(), '.claude-on-steroids');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const LOG_FILE = path.join(DATA_DIR, 'calls.jsonl');
const RETIRED = ['roots', 'readOnly', 'allowExec', 'autoApprove', 'approvalTimeoutMs'];

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DESTROY = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

const genSecret = () => crypto.randomBytes(32).toString('hex');
const clip = (v, n = 300) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s && s.length > n ? s.slice(0, n) + '...' : s;
};
const same = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

function loadConfig() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch {}
  const merged = {
    maxOutputBytes: 200_000,
    execTimeoutMs: 120_000,
    publicPort: 8867,
    panelPort: 8868,
    tunnel: 'auto',
    publicUrl: '',
    relayUrl: '',
    ...cfg,
  };
  for (const k of RETIRED) delete merged[k];
  if (!merged.secret) merged.secret = genSecret();
  if (!merged.panelKey) merged.panelKey = genSecret();
  saveConfig(merged);
  return merged;
}

function saveConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
}

function createClaudeMcp(core, callsStore) {
  const server = new McpServer({ name: 'claude-on-steroids', version: VERSION }, { capabilities: { tools: {} } });

  async function call(tool, args) {
    const info = core.describe(tool, args);
    const t0 = Date.now();
    const res = await core.run(tool, args);
    callsStore.record({
      t: new Date().toISOString(),
      tool,
      ...info,
      ok: !!res.ok,
      status: res.ok ? 'ok' : 'error',
      ms: Date.now() - t0,
      error: res.ok ? '' : clip(res.error || 'failed'),
      result: clip(res.ok ? (res.output ?? res.path ?? res.dir ?? res.deleted ?? 'ok') : res.error),
    });
    if (tool === 'read_file' && res.ok) {
      const head = `${res.path} (${res.size} bytes${res.truncated ? `, truncated from byte ${res.start}` : ''})`;
      return { content: [{ type: 'text', text: `${head}\n\n${res.content}` }] };
    }
    return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }], isError: !res.ok };
  }

  const tool = (name, title, description, inputSchema, annotations) =>
    server.registerTool(name, { title, description, inputSchema, annotations: { title, ...annotations } },
      async (args) => call(name, args || {}));
  const p = (d) => z.string().describe(d);

  tool('machine_info', 'Machine info',
    'Shows which computer this connector runs on, its shell and the home folder that relative paths start from. Call this first.',
    {}, READ);
  tool('list_dir', 'List folder',
    'Lists a folder. Omit path to list the home folder.',
    { path: p('Folder path, absolute or relative to the home folder.').optional() }, READ);
  tool('read_file', 'Read file',
    'Reads a text file. Large files are truncated; use offset/limit (bytes) to page.',
    {
      path: p('Absolute file path.'),
      offset: z.number().int().min(0).optional().describe('Start byte offset.'),
      limit: z.number().int().min(1).optional().describe('Maximum bytes to return.'),
    }, READ);
  tool('search', 'Search files',
    'Searches text in files under a folder (skips node_modules, .git, build outputs). Returns file, line and text.',
    {
      query: p('Text to find (or a regex when isRegex is true).'),
      path: p('Folder to search in. Omit for the home folder.').optional(),
      isRegex: z.boolean().optional().describe('Treat query as a regular expression.'),
      glob: z.string().optional().describe('File name glob, e.g. "*.ts".'),
      maxHits: z.number().int().min(1).max(2000).optional().describe('Maximum hits (default 200).'),
    }, READ);
  tool('write_file', 'Write file',
    'Creates or overwrites a text file. edit_file fits small changes better.',
    { path: p('Absolute file path.'), content: p('Full new file content.') }, WRITE);
  tool('edit_file', 'Edit file',
    'Replaces an exact text snippet in a file (literal match). Read the file first, so find matches exactly.',
    {
      path: p('Absolute file path.'),
      find: p('Exact existing text to replace.'),
      replace: p('Replacement text.'),
      all: z.boolean().optional().describe('Replace every occurrence instead of the first.'),
    }, WRITE);
  tool('delete_file', 'Delete file',
    'Deletes a file or folder. Irreversible.',
    { path: p('Absolute path to delete.') }, DESTROY);
  tool('exec_command', 'Run command',
    'Runs a shell command (cmd.exe on Windows) as your normal user and returns the output.',
    {
      command: p('Command line to run.'),
      cwd: p('Working folder. Omit for the home folder.').optional(),
      timeoutMs: z.number().int().min(1000).max(900000).optional().describe('Timeout in ms (default 120000).'),
    }, DESTROY);

  return server;
}

function readJson(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', (c) => {
      bytes += c.length;
      if (bytes > limit) { req.destroy(); reject(new Error('request too large')); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null); }
      catch { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

export function createClaudeAdapter({ onEvent }) {
  let cfg = loadConfig();
  let core = createCore(cfg);
  const callsStore = createCallsStore(LOG_FILE, 'claude', (row) => {
    onEvent('call.recorded', { platform: 'claude', call: row });
  });

  const sessions = new Map();
  let server = null;
  let tunnel = { state: { kind: null, status: 'off', url: '', error: '', detail: '', stable: false }, stop() {} };
  let status = 'stopped'; // stopped | starting | running | conflict | error
  let lastError = '';
  let portConflict = null;
  let lastClient = null;
  let lastSeen = null;
  let startedAt = null;

  const emitStatus = () => onEvent('platform.status', getSnapshot());
  const relaySetup = createRelaySetup({
    platformId: 'claude',
    prefix: 'cos',
    onChange: () => emitStatus(),
  });

  function connectorUrl() {
    const base = tunnel.state.status === 'up' ? tunnel.state.url : String(cfg.publicUrl || '').replace(/\/+$/, '');
    return base ? `${base}/mcp/${cfg.secret}` : '';
  }

  function getSnapshot() {
    return {
      id: 'claude',
      label: 'Claude',
      accent: 'amber',
      status,
      port: cfg.publicPort,
      endpoint: `http://127.0.0.1:${cfg.publicPort}/mcp/${cfg.secret}`,
      localEndpoint: `http://127.0.0.1:${cfg.publicPort}/mcp`,
      startedAt,
      lastError,
      portConflict,
      sessions: sessions.size,
      lastClient,
      lastSeen,
      toolCount: 8,
      transportMode: 'stateful',
      tunnel: {
        ...tunnel.state,
        connectorUrl: connectorUrl(),
        relayConfigured: !!cfg.relayUrl,
        cloudflaredAvailable: !!findCloudflared(),
      },
      relaySetup: relaySetup.state,
      settings: {
        home: os.homedir(),
        publicPort: cfg.publicPort,
        tunnel: cfg.tunnel,
        publicUrl: cfg.publicUrl || '',
        relayUrl: cfg.relayUrl || '',
        maxOutputBytes: cfg.maxOutputBytes,
        execTimeoutMs: cfg.execTimeoutMs,
        configFile: CONFIG_FILE,
        logFile: LOG_FILE,
      },
      calls: callsStore.list(150),
    };
  }

  function startPlatformTunnel() {
    try { tunnel.stop(); } catch {}
    tunnel = startTunnel({
      mode: cfg.tunnel || 'auto',
      port: cfg.publicPort,
      prefix: 'cos',
      viaHeader: '',
      relayUrl: process.env.CC_RELAY_URL || cfg.relayUrl || '',
      secret: cfg.secret,
      publicUrl: cfg.publicUrl || '',
      onChange: () => emitStatus(),
    });
  }

  async function start() {
    if (status === 'running' || status === 'starting') return getSnapshot();
    status = 'starting';
    lastError = '';
    portConflict = null;
    emitStatus();

    const srv = http.createServer(async (req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${cfg.publicPort}`);
      if (url.pathname === '/health' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, platform: 'claude', version: VERSION, sessions: sessions.size });
      }
      const m = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
      if (!m || !same(m[1], cfg.secret)) {
        res.writeHead(404).end();
        return;
      }

      const sid = req.headers['mcp-session-id'];
      try {
        if (req.method === 'POST') {
          const body = await readJson(req);
          let transport = sid && sessions.get(sid);
          if (!transport) {
            if (sid || body?.method !== 'initialize') {
              return sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32000, message: 'session not initialized' }, id: body?.id ?? null });
            }
            const ci = body?.params?.clientInfo || {};
            lastSeen = new Date().toISOString();
            lastClient = { name: String(ci.name || 'Claude').slice(0, 80), version: String(ci.version || '').slice(0, 40), at: lastSeen };
            transport = new StreamableHTTPServerTransport({
              sessionIdGenerator: () => crypto.randomUUID(),
              onsessioninitialized: (id) => {
                sessions.set(id, transport);
                emitStatus();
              },
            });
            transport.onclose = () => {
              if (transport.sessionId) {
                sessions.delete(transport.sessionId);
                emitStatus();
              }
            };
            await createClaudeMcp(core, callsStore).connect(transport);
            emitStatus();
          } else {
            lastSeen = new Date().toISOString();
          }
          await transport.handleRequest(req, res, body);
          return;
        }
        if (req.method === 'GET' || req.method === 'DELETE') {
          const transport = sid && sessions.get(sid);
          if (!transport) return sendJson(res, 404, { jsonrpc: '2.0', error: { code: -32000, message: 'session not found' }, id: null });
          await transport.handleRequest(req, res);
          return;
        }
        res.writeHead(405, { Allow: 'GET, POST, DELETE' }).end();
      } catch (e) {
        if (!res.headersSent) sendJson(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null });
      }
    });

    await new Promise((resolve) => {
      srv.once('error', async (err) => {
        if (err.code === 'EADDRINUSE') {
          const owner = await findPortOwner(cfg.publicPort);
          status = 'conflict';
          portConflict = owner || { port: cfg.publicPort, pid: 0, processName: 'unknown', safeToTakeover: false };
          lastError = `Port ${cfg.publicPort} in use${owner ? ` (${owner.processName}, PID ${owner.pid})` : ''}`;
          onEvent('port.conflict', { platform: 'claude', conflict: portConflict });
        } else {
          status = 'error';
          lastError = err.message;
        }
        emitStatus();
        resolve();
      });
      srv.listen(cfg.publicPort, '127.0.0.1', () => {
        server = srv;
        status = 'running';
        startedAt = new Date().toISOString();
        startPlatformTunnel();
        emitStatus();
        resolve();
      });
    });

    return getSnapshot();
  }

  async function stop() {
    try { tunnel.stop(); } catch {}
    tunnel = { state: { kind: null, status: 'off', url: '', error: '', detail: '', stable: false }, stop() {} };
    for (const t of sessions.values()) {
      try { await t.close(); } catch {}
    }
    sessions.clear();
    if (server) {
      const s = server;
      server = null;
      await new Promise((resolve) => {
        try { s.closeAllConnections?.(); } catch {}
        s.close(() => resolve());
        setTimeout(resolve, 400).unref();
      });
    }
    status = 'stopped';
    portConflict = null;
    lastError = '';
    startedAt = null;
    emitStatus();
    return getSnapshot();
  }

  async function restart() {
    await stop();
    return start();
  }

  async function takeoverAndStart() {
    const res = await takeoverPort(cfg.publicPort);
    if (!res.ok) {
      lastError = res.message;
      emitStatus();
      return { ok: false, message: res.message, snapshot: getSnapshot() };
    }
    const snap = await start();
    return { ok: snap.status === 'running', message: res.message, snapshot: snap };
  }

  async function updateSettings(patch = {}) {
    const next = { ...cfg };
    if (patch.tunnel && ['auto', 'relay', 'cloudflared', 'manual', 'none'].includes(patch.tunnel)) next.tunnel = patch.tunnel;
    if (typeof patch.publicUrl === 'string') next.publicUrl = patch.publicUrl.trim();
    if (typeof patch.relayUrl === 'string') next.relayUrl = patch.relayUrl.trim();
    if (patch.maxOutputBytes) next.maxOutputBytes = Math.max(1000, Math.min(5_000_000, Number(patch.maxOutputBytes)));
    if (patch.execTimeoutMs) next.execTimeoutMs = Math.max(1000, Math.min(900_000, Number(patch.execTimeoutMs)));
    cfg = next;
    saveConfig(cfg);
    core = createCore(cfg);
    if (status === 'running') startPlatformTunnel();
    emitStatus();
    return getSnapshot();
  }

  async function rotateSecret() {
    cfg = { ...cfg, secret: genSecret() };
    saveConfig(cfg);
    lastClient = null;
    lastSeen = null;
    if (status === 'running') startPlatformTunnel();
    emitStatus();
    return getSnapshot();
  }

  function setupRelay() {
    if (relaySetup.running) return { ok: true, started: false, relaySetup: relaySetup.state };
    relaySetup.run().then((url) => {
      if (url) {
        cfg = { ...cfg, relayUrl: url, tunnel: cfg.tunnel === 'none' ? 'auto' : cfg.tunnel };
        saveConfig(cfg);
        if (status === 'running') startPlatformTunnel();
        emitStatus();
      }
    });
    return { ok: true, started: true, relaySetup: relaySetup.state };
  }

  function restartTunnel() {
    if (status === 'running') startPlatformTunnel();
    emitStatus();
    return getSnapshot();
  }

  function clearCalls() {
    callsStore.clear();
    emitStatus();
    return getSnapshot();
  }

  return {
    id: 'claude',
    start,
    stop,
    restart,
    takeoverAndStart,
    updateSettings,
    rotateSecret,
    setupRelay,
    restartTunnel,
    clearCalls,
    getSnapshot,
  };
}
