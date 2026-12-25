import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import WebSocket from 'ws';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const relayId = (prefix, secret) => sha(`${prefix}-relay-id:${secret}`).slice(0, 24);
const relayAuth = (prefix, secret) => sha(`${prefix}-relay-auth:${secret}`);
const SKIP_RES = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length', 'upgrade', 'proxy-connection']);

export function findCloudflared() {
  const binDir = path.join(os.homedir(), '.claude-on-steroids', 'bin');
  const localWin = path.join(binDir, 'cloudflared.exe');
  if (fs.existsSync(localWin)) return localWin;
  const r = spawnSync('where', ['cloudflared'], { encoding: 'utf8', windowsHide: true });
  if (r.status === 0 && r.stdout) {
    const first = r.stdout.trim().split(/\r?\n/)[0];
    if (first) return first.trim();
  }
  return '';
}

const CLOUDFLARED_ASSETS = {
  'win32/x64': 'cloudflared-windows-amd64.exe',
  'win32/arm64': 'cloudflared-windows-amd64.exe',
  'linux/x64': 'cloudflared-linux-amd64',
  'linux/arm64': 'cloudflared-linux-arm64',
};

export async function installCloudflared() {
  const asset = CLOUDFLARED_ASSETS[`${process.platform}/${process.arch}`];
  if (!asset) {
    return { ok: false, error: 'Automatic download is supported on Windows and Linux. On macOS run: brew install cloudflared' };
  }
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`;
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  if (!res.ok) return { ok: false, error: `Download failed: HTTP ${res.status}` };
  const buf = Buffer.from(await res.arrayBuffer());
  const validMagic =
    process.platform === 'win32'
      ? buf.subarray(0, 2).toString('latin1') === 'MZ'
      : buf.subarray(1, 4).toString('latin1') === 'ELF';
  if (!validMagic || buf.length < 1_000_000) {
    return { ok: false, error: 'Downloaded file is not a valid cloudflared binary.' };
  }
  const dir = path.join(os.homedir(), '.claude-on-steroids', 'bin');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  fs.writeFileSync(dest, buf, { mode: 0o755 });
  return { ok: true, path: dest, bytes: buf.length };
}

export function connectRelay({ prefix, viaHeader, relayUrl, secret, port, onUp, onDown }) {
  const base = String(relayUrl).replace(/\/+$/, '');
  const id = relayId(prefix, secret);
  const publicUrl = `${base}/${id}`;
  const wsUrl = `${base.replace(/^http/i, 'ws')}/_connect/${id}`;
  const reqs = new Map();
  let ws = null;
  let pingTimer = null;
  let retryTimer = null;
  let attempt = 0;
  let everUp = false;
  let stopped = false;

  const send = (o) => {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
  };
  const dropReqs = () => {
    for (const r of reqs.values()) r.destroy();
    reqs.clear();
  };

  const onReq = (m) => {
    if (!/^\/mcp\/[0-9a-f]{64}(\/mcp)?\/?(\?|$)/.test(String(m.path))) {
      send({ t: 'head', id: m.id, status: 404, headers: {} });
      send({ t: 'end', id: m.id });
      return;
    }
    const headers = { ...m.headers, host: `127.0.0.1:${port}` };
    if (viaHeader) headers[viaHeader] = 'relay';
    const req = http.request(
      { host: '127.0.0.1', port, method: m.method, path: m.path, headers },
      (res) => {
        const resHeaders = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (!SKIP_RES.has(k)) resHeaders[k] = v;
        }
        send({ t: 'head', id: m.id, status: res.statusCode, headers: resHeaders });
        res.on('data', (d) => send({ t: 'data', id: m.id, d: d.toString('base64') }));
        res.on('end', () => {
          send({ t: 'end', id: m.id });
          reqs.delete(m.id);
        });
        res.on('error', (e) => {
          send({ t: 'error', id: m.id, message: e.message });
          reqs.delete(m.id);
        });
      }
    );
    req.on('error', (e) => {
      send({ t: 'error', id: m.id, message: e.message });
      reqs.delete(m.id);
    });
    reqs.set(m.id, req);
  };

  const open = () => {
    if (stopped) return;
    const sock = new WebSocket(wsUrl, {
      headers: { 'x-relay-auth': relayAuth(prefix, secret) },
      handshakeTimeout: 10_000,
    });
    ws = sock;
    let lastErr = '';
    let lastHeard = Date.now();

    sock.on('open', () => {
      everUp = true;
      attempt = 0;
      lastHeard = Date.now();
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (Date.now() - lastHeard > 60_000) {
          lastErr = 'no answer from the relay';
          try { sock.terminate(); } catch {}
          return;
        }
        try { sock.send('ping'); } catch {}
      }, 25_000);
      pingTimer.unref();
      onUp(publicUrl);
    });

    sock.on('message', (data, isBinary) => {
      lastHeard = Date.now();
      if (isBinary) return;
      const s = data.toString();
      if (s === 'pong') return;
      let m;
      try { m = JSON.parse(s); } catch { return; }
      if (m.t === 'req') onReq(m);
      else if (m.t === 'body') reqs.get(m.id)?.write(Buffer.from(String(m.d), 'base64'));
      else if (m.t === 'reqend') reqs.get(m.id)?.end();
      else if (m.t === 'cancel') {
        reqs.get(m.id)?.destroy();
        reqs.delete(m.id);
      }
    });

    sock.on('error', (e) => {
      lastErr = e.message;
    });

    sock.on('close', (code) => {
      clearInterval(pingTimer);
      dropReqs();
      if (stopped || ws !== sock) return;
      const refused = /Unexpected server response: (401|403|404)/.test(lastErr);
      const why = code === 4000 ? 'another instance took this address' : (lastErr || `closed (${code})`);
      if (!everUp || refused || code === 4000) {
        stopped = true;
        onDown(why, true);
        return;
      }
      onDown(why, false);
      retryTimer = setTimeout(open, Math.min(30_000, 1000 * 2 ** attempt++));
      retryTimer.unref();
    });
  };

  open();
  return {
    publicUrl,
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      dropReqs();
      try { ws?.terminate(); } catch {}
    },
  };
}

export function startTunnel({ mode = 'auto', port, prefix, viaHeader, relayUrl = '', secret, publicUrl = '', onChange }) {
  const state = {
    kind: null,
    status: 'off',
    url: '',
    error: '',
    detail: '',
    stable: false,
  };
  let stopped = false;
  let activeStop = () => {};

  const emit = () => {
    if (onChange) onChange({ ...state });
  };
  const set = (patch) => {
    Object.assign(state, patch);
    emit();
  };

  function runCloudflared() {
    const bin = findCloudflared();
    if (!bin) {
      set({ kind: 'cloudflared', status: 'error', url: '', error: 'cloudflared not found', stable: false });
      return;
    }
    set({ kind: 'cloudflared', status: 'starting', url: '', error: '', detail: 'Starting cloudflared...', stable: false });
    const child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const onChunk = (buf) => {
      const m = buf.toString('utf8').match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !stopped && state.url !== m[0]) {
        set({ kind: 'cloudflared', status: 'up', url: m[0], error: '', detail: 'Temporary quick tunnel active', stable: false });
      }
    };
    child.stdout.on('data', onChunk);
    child.stderr.on('data', onChunk);
    child.on('exit', (code) => {
      if (stopped) return;
      set({ kind: 'cloudflared', status: 'error', url: '', error: `cloudflared exited (${code})`, stable: false });
    });
    activeStop = () => {
      try { child.kill(); } catch {}
    };
  }

  function runRelay(fallbackToQuick) {
    if (!relayUrl) {
      if (fallbackToQuick) return runCloudflared();
      set({ kind: 'relay', status: 'off', url: '', error: 'Relay URL not configured', stable: false });
      return;
    }
    set({ kind: 'relay', status: 'starting', url: '', error: '', detail: 'Connecting to permanent relay...', stable: true });
    const client = connectRelay({
      prefix,
      viaHeader,
      relayUrl,
      secret,
      port,
      onUp: (u) => {
        if (stopped) return;
        set({ kind: 'relay', status: 'up', url: u, error: '', detail: 'Permanent Cloudflare relay connected', stable: true });
      },
      onDown: (why, gaveUp) => {
        if (stopped) return;
        if (gaveUp && fallbackToQuick && findCloudflared()) {
          runCloudflared();
          return;
        }
        set({
          kind: 'relay',
          status: gaveUp ? 'error' : 'reconnecting',
          url: gaveUp ? '' : state.url,
          error: why,
          detail: gaveUp ? why : 'Reconnecting...',
          stable: true,
        });
      },
    });
    activeStop = () => client.stop();
  }

  if (mode === 'none') {
    set({ kind: 'none', status: 'off', url: '', error: '', detail: 'Tunnel off (local only)', stable: false });
  } else if (mode === 'manual') {
    const clean = String(publicUrl || '').replace(/\/+$/, '');
    set({
      kind: 'manual',
      status: clean ? 'up' : 'off',
      url: clean,
      error: clean ? '' : 'Manual URL not set',
      detail: clean ? 'Manual public URL' : '',
      stable: true,
    });
  } else if (mode === 'cloudflared') {
    runCloudflared();
  } else if (mode === 'relay') {
    runRelay(false);
  } else {
    // auto
    if (relayUrl) runRelay(true);
    else if (findCloudflared()) runCloudflared();
    else set({ kind: 'none', status: 'off', url: '', error: 'No relay or quick tunnel configured yet', detail: 'Local port active only — set up Cloudflare relay or quick tunnel', stable: false });
  }

  return {
    state,
    stop() {
      stopped = true;
      try { activeStop(); } catch {}
    },
  };
}
