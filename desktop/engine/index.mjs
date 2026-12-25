import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { loadPrefs, savePrefs } from './core/prefs.mjs';
import { installCloudflared } from './core/relayClient.mjs';
import { createClaudeAdapter } from './adapters/claude.mjs';
import { createStatelessMcpAdapter } from './adapters/statelessMcp.mjs';
import { createAiStudioAdapter } from './adapters/aistudio.mjs';

const APP_VERSION = '1.1.0';
const IDLE_RELAY_SETUP = { step: 'idle', message: '', loginUrl: '', url: '', error: '' };
const NO_AUTOSTART = process.argv.includes('--no-autostart');
const DEMO_MODE = process.env.AI_STEROIDS_DEMO === '1';

function emit(event, data) {
  try {
    process.stdout.write(JSON.stringify({ type: 'event', event, data, ts: new Date().toISOString() }) + '\n');
  } catch {}
}

function reply(reqId, ok, data, error) {
  try {
    process.stdout.write(JSON.stringify({ type: 'reply', reqId, ok, data, error }) + '\n');
  } catch {}
}

function buildDemoSnapshot() {
  const now = Date.now();
  const ago = (sec) => new Date(now - sec * 1000).toISOString();
  const mkCalls = (platform, rows) => rows.map((r, i) => ({ platform, t: ago(12 + i * 27), ...r }));
  return {
    version: APP_VERSION,
    machine: 'WORKSTATION-PC',
    home: 'C:\\Users\\dev',
    pid: process.pid,
    cloudflaredInstall: { busy: false, error: '', path: '' },
    prefs: { autoStart: { claude: true, chatgpt: true, perplexity: true }, activeTab: 'claude', minimizeToTray: false, aiStudioAppDir: '' },
    platforms: {
      claude: {
        id: 'claude', label: 'Claude', accent: 'amber', status: 'running', port: 8867,
        endpoint: 'http://127.0.0.1:8867/mcp/0000000000000000',
        localEndpoint: 'http://127.0.0.1:8867/mcp',
        startedAt: ago(1800), lastError: '', portConflict: null, sessions: 1,
        lastClient: { name: 'claude-ai', version: '1.0', at: ago(15) }, lastSeen: ago(15),
        toolCount: 8, transportMode: 'stateful',
        tunnel: { kind: 'relay', status: 'up', url: 'https://cos-relay.example.workers.dev/a1b2c3d4', error: '', detail: 'Permanent Cloudflare relay connected', stable: true, connectorUrl: 'https://cos-relay.example.workers.dev/a1b2c3d4/mcp/0000000000000000', relayConfigured: true, cloudflaredAvailable: false },
        relaySetup: IDLE_RELAY_SETUP,
        settings: { home: 'C:\\Users\\dev', publicPort: 8867, tunnel: 'auto', publicUrl: '', relayUrl: 'https://cos-relay.example.workers.dev', maxOutputBytes: 200000, execTimeoutMs: 120000, configFile: '~/.claude-on-steroids/config.json', logFile: '~/.claude-on-steroids/calls.jsonl' },
        calls: mkCalls('claude', [
          { tool: 'read_file', kind: 'read', target: 'C:\\Users\\dev\\projects\\demo-app\\src\\server.ts', ok: true, status: 'ok', ms: 18 },
          { tool: 'edit_file', kind: 'write', target: 'C:\\Users\\dev\\projects\\demo-app\\src\\routes.ts', ok: true, status: 'ok', ms: 42 },
          { tool: 'exec_command', kind: 'exec', target: 'npm test', ok: true, status: 'ok', ms: 1240 },
        ]),
      },
      chatgpt: {
        id: 'chatgpt', label: 'ChatGPT', accent: 'green', status: 'running', port: 8877,
        endpoint: 'http://127.0.0.1:8877/mcp/0000000000000000',
        localEndpoint: 'http://127.0.0.1:8877/mcp',
        startedAt: ago(1800), lastError: '', portConflict: null, sessions: 0,
        lastClient: { name: 'ChatGPT', version: '1.0', at: ago(28) }, lastSeen: ago(28),
        toolCount: 14, transportMode: 'stateless',
        tunnel: { kind: 'relay', status: 'up', url: 'https://cgt-relay.example.workers.dev/e5f6a7b8', error: '', detail: 'Permanent Cloudflare relay connected', stable: true, connectorUrl: 'https://cgt-relay.example.workers.dev/e5f6a7b8/mcp/0000000000000000', relayConfigured: true, cloudflaredAvailable: false },
        relaySetup: IDLE_RELAY_SETUP,
        settings: { home: 'C:\\Users\\dev', publicPort: 8877, tunnel: 'auto', publicUrl: '', relayUrl: 'https://cgt-relay.example.workers.dev', maxOutputBytes: 200000, execTimeoutMs: 120000, configFile: '~/.chatgpt-on-steroids/state.json', logFile: '~/.chatgpt-on-steroids/calls.jsonl' },
        calls: mkCalls('chatgpt', [
          { tool: 'list_dir', kind: 'read', target: 'C:\\Users\\dev\\projects\\demo-app', ok: true, status: 'ok', ms: 14 },
          { tool: 'write_file', kind: 'write', target: 'C:\\Users\\dev\\projects\\demo-app\\README.md', ok: true, status: 'ok', ms: 29 },
          { tool: 'search', kind: 'read', target: '"createServer"', ok: true, status: 'ok', ms: 63 },
          { tool: 'exec_command', kind: 'exec', target: 'git status --short', ok: true, status: 'ok', ms: 112 },
        ]),
      },
      perplexity: {
        id: 'perplexity', label: 'Perplexity', accent: 'violet', status: 'running', port: 8857,
        endpoint: 'http://127.0.0.1:8857/mcp/0000000000000000',
        localEndpoint: 'http://127.0.0.1:8857/mcp',
        startedAt: ago(1800), lastError: '', portConflict: null, sessions: 0,
        lastClient: { name: 'Perplexity', version: '1.0', at: ago(55) }, lastSeen: ago(55),
        toolCount: 14, transportMode: 'stateless',
        tunnel: { kind: 'relay', status: 'up', url: 'https://pos-relay.example.workers.dev/c9d0e1f2', error: '', detail: 'Permanent Cloudflare relay connected', stable: true, connectorUrl: 'https://pos-relay.example.workers.dev/c9d0e1f2/mcp/0000000000000000', relayConfigured: true, cloudflaredAvailable: false },
        relaySetup: IDLE_RELAY_SETUP,
        settings: { home: 'C:\\Users\\dev', publicPort: 8857, tunnel: 'auto', publicUrl: '', relayUrl: 'https://pos-relay.example.workers.dev', maxOutputBytes: 200000, execTimeoutMs: 120000, configFile: '~/.perplexity-on-steroids/state.json', logFile: '~/.perplexity-on-steroids/calls.jsonl' },
        calls: mkCalls('perplexity', [
          { tool: 'read_file', kind: 'read', target: 'C:\\Users\\dev\\projects\\demo-app\\package.json', ok: true, status: 'ok', ms: 11 },
          { tool: 'ping', kind: 'read', target: '', ok: true, status: 'ok', ms: 5 },
        ]),
      },
      aistudio: {
        id: 'aistudio', label: 'AI Studio', accent: 'cyan', status: 'running', port: 8877, sharedWith: 'chatgpt',
        busy: false, baseDir: 'C:\\Users\\dev\\projects\\ai-steroids\\studio', dirFound: true,
        connectorUrl: 'https://cgt-relay.example.workers.dev/e5f6a7b8/mcp/0000000000000000',
        maskedUrl: 'https://cgt-relay.example.workers.dev/e5f6a7b8/mcp/<secret>',
        relayConfigured: true, relayActive: true,
        relaySetup: IDLE_RELAY_SETUP,
        lastPing: { ok: true, ms: 12, machine: 'WORKSTATION-PC', home: 'C:\\Users\\dev', platform: 'win32/x64', at: ago(10) },
        lastZip: { ok: true, zipPath: 'C:\\Users\\dev\\projects\\ai-steroids\\upload-to-studio.zip', bytes: 30100, updatedAt: ago(120) },
      },
    },
  };
}

let prefs = loadPrefs();
let cloudflaredInstall = { busy: false, error: '', path: '' };
let aistudio = null;

const claude = createClaudeAdapter({ onEvent: emit });
const chatgpt = createStatelessMcpAdapter({
  id: 'chatgpt',
  label: 'ChatGPT',
  accent: 'green',
  serverName: 'chatgpt-on-steroids',
  prefix: 'cgt_',
  relayPrefix: 'cgt',
  viaHeader: 'x-cgt-via',
  port: 8877,
  dataDir: process.env.CGT_DATA || path.join(os.homedir(), '.chatgpt-on-steroids'),
  onEvent: emit,
  onRelayChange: () => {
    if (aistudio) emit('platform.status', aistudio.getSnapshot());
  },
});
const perplexity = createStatelessMcpAdapter({
  id: 'perplexity',
  label: 'Perplexity',
  accent: 'violet',
  serverName: 'perplexity-on-steroids',
  prefix: 'pos_',
  relayPrefix: 'pos',
  viaHeader: 'x-pos-via',
  port: 8857,
  dataDir: process.env.POS_DATA || path.join(os.homedir(), '.perplexity-on-steroids'),
  onEvent: emit,
});
aistudio = createAiStudioAdapter({
  chatgpt,
  getPrefs: () => prefs,
  onEvent: emit,
});

const bridges = { claude, chatgpt, perplexity };

function fullSnapshot() {
  if (DEMO_MODE) return buildDemoSnapshot();
  return {
    version: APP_VERSION,
    machine: os.hostname(),
    home: os.homedir(),
    pid: process.pid,
    cloudflaredInstall,
    prefs,
    platforms: {
      claude: claude.getSnapshot(),
      chatgpt: chatgpt.getSnapshot(),
      perplexity: perplexity.getSnapshot(),
      aistudio: aistudio.getSnapshot(),
    },
  };
}

let shuttingDown = false;
async function shutdown(reason = 'requested') {
  if (shuttingDown) return;
  shuttingDown = true;
  if (!DEMO_MODE) {
    await Promise.allSettled([claude.stop(), chatgpt.stop(), perplexity.stop()]);
  }
  emit('engine.stopped', { reason });
  setTimeout(() => process.exit(0), 50).unref();
}

async function handleCommand(msg) {
  const { reqId, cmd, args = {} } = msg;
  try {
    let result;
    if (DEMO_MODE && cmd !== 'engine.shutdown') {
      if (reqId) reply(reqId, true, buildDemoSnapshot());
      return;
    }
    switch (cmd) {
      case 'engine.getSnapshot':
        result = fullSnapshot();
        break;
      case 'engine.startAll':
        await Promise.all([claude.start(), chatgpt.start(), perplexity.start()]);
        result = fullSnapshot();
        break;
      case 'engine.stopAll':
        await Promise.all([claude.stop(), chatgpt.stop(), perplexity.stop()]);
        result = fullSnapshot();
        break;
      case 'platform.start': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = await b.start();
        if (args.id === 'chatgpt') emit('platform.status', aistudio.getSnapshot());
        break;
      }
      case 'platform.stop': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = await b.stop();
        if (args.id === 'chatgpt') emit('platform.status', aistudio.getSnapshot());
        break;
      }
      case 'platform.restart': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = await b.restart();
        if (args.id === 'chatgpt') emit('platform.status', aistudio.getSnapshot());
        break;
      }
      case 'platform.takeoverPort': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = await b.takeoverAndStart();
        if (args.id === 'chatgpt') emit('platform.status', aistudio.getSnapshot());
        break;
      }
      case 'platform.updateSettings': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = await b.updateSettings(args.patch || {});
        break;
      }
      case 'platform.rotateSecret': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = await b.rotateSecret();
        if (args.id === 'chatgpt') emit('platform.status', aistudio.getSnapshot());
        break;
      }
      case 'platform.setupRelay': {
        const targetId = args.id === 'aistudio' ? 'chatgpt' : args.id;
        const b = bridges[targetId];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = b.setupRelay();
        break;
      }
      case 'platform.restartTunnel': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = b.restartTunnel();
        if (args.id === 'chatgpt') emit('platform.status', aistudio.getSnapshot());
        break;
      }
      case 'tunnel.installCloudflared': {
        if (cloudflaredInstall.busy) {
          result = { ok: true, started: false, state: cloudflaredInstall };
          break;
        }
        cloudflaredInstall = { busy: true, error: '', path: '' };
        emit('cloudflared.install', cloudflaredInstall);
        installCloudflared()
          .then((r) => {
            if (r.ok) {
              cloudflaredInstall = { busy: false, error: '', path: r.path };
              emit('cloudflared.install', cloudflaredInstall);
              for (const b of Object.values(bridges)) {
                const snap = b.getSnapshot();
                if (snap.status === 'running' && snap.tunnel?.status !== 'up') {
                  b.restartTunnel();
                } else {
                  emit('platform.status', snap);
                }
              }
              emit('platform.status', aistudio.getSnapshot());
            } else {
              cloudflaredInstall = { busy: false, error: r.error || 'Install failed', path: '' };
              emit('cloudflared.install', cloudflaredInstall);
            }
          })
          .catch((e) => {
            cloudflaredInstall = { busy: false, error: e.message, path: '' };
            emit('cloudflared.install', cloudflaredInstall);
          });
        result = { ok: true, started: true, state: cloudflaredInstall };
        break;
      }
      case 'platform.clearCalls': {
        const b = bridges[args.id];
        if (!b) throw new Error(`Unknown platform: ${args.id}`);
        result = b.clearCalls();
        break;
      }
      case 'prefs.update': {
        prefs = savePrefs({
          ...prefs,
          ...(args.patch || {}),
          autoStart: { ...prefs.autoStart, ...(args.patch?.autoStart || {}) },
        });
        emit('prefs.updated', prefs);
        result = prefs;
        break;
      }
      case 'aistudio.ping':
        result = await aistudio.ping();
        break;
      case 'aistudio.syncAndZip':
        result = await aistudio.syncAndZip();
        break;
      case 'engine.shutdown':
        reply(reqId, true, { shuttingDown: true });
        await shutdown('command');
        return;
      default:
        throw new Error(`Unknown command: ${cmd}`);
    }
    if (reqId) reply(reqId, true, result);
  } catch (e) {
    if (reqId) reply(reqId, false, null, e.message);
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    handleCommand(msg);
  } catch (e) {
    emit('engine.error', { error: `Invalid NDJSON command: ${e.message}` });
  }
});
rl.on('close', () => shutdown('stdin-eof'));

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => {
  emit('engine.error', { error: err.message });
});

(async () => {
  emit('engine.ready', { pid: process.pid, version: APP_VERSION });
  if (!NO_AUTOSTART && !DEMO_MODE) {
    const tasks = [];
    if (prefs.autoStart.claude) tasks.push(claude.start());
    if (prefs.autoStart.chatgpt) tasks.push(chatgpt.start());
    if (prefs.autoStart.perplexity) tasks.push(perplexity.start());
    await Promise.allSettled(tasks);
  }
  emit('state.snapshot', fullSnapshot());
})();
