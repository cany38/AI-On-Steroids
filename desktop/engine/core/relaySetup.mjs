import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getRelayTemplates } from './embeddedAssets.mjs';

const WRANGLER = 'npx --yes wrangler@4.151.2';
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

function hasNpx() {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const r = spawnSync(cmd, ['npx'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 && Boolean(String(r.stdout || '').trim());
}

function materializeRelayDir(platformId) {
  const files = getRelayTemplates(platformId);
  if (!files) {
    throw new Error(`Relay template files for ${platformId} were not found.`);
  }
  const dir = path.join(os.homedir(), '.ai-steroids-desktop', 'relay', platformId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'worker.mjs'), files['worker.mjs'], 'utf8');
  fs.writeFileSync(path.join(dir, 'wrangler.toml'), files['wrangler.toml'], 'utf8');
  return dir;
}

function runWrangler(cwd, args, { timeoutMs = 180_000, env = {}, onOutput } = {}) {
  return new Promise((resolve) => {
    const child = spawn(`${WRANGLER} ${args}`, {
      cwd,
      shell: true,
      windowsHide: true,
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const take = (b) => {
      const s = b.toString('utf8').replace(ANSI, '');
      out += s;
      onOutput?.(s, out);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
    }, timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out: out + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}

const accountIds = (text) => [...new Set(String(text).match(/\b[0-9a-f]{32}\b/g) || [])];
const workersUrl = (text) => (String(text).match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i) || [])[0] || '';
const needsSubdomain = (text) => /workers\.dev subdomain|register a workers\.dev|no workers\.dev subdomain/i.test(text);
const lastLine = (text) => String(text).trim().split('\n').filter(Boolean).pop()?.slice(0, 200) || '';

async function registerSubdomain(cwd, prefix, accountId) {
  const t = await runWrangler(cwd, 'auth token', { timeoutMs: 60_000 });
  const token = (t.out.match(/[A-Za-z0-9_-]{30,}(?:\.[A-Za-z0-9_-]+)*/g) || []).pop();
  if (!token) return { ok: false, error: 'Could not read the Cloudflare sign-in token.' };
  for (let i = 0; i < 3; i++) {
    const name = `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/subdomain`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subdomain: name }),
    })
      .then((x) => x.json())
      .catch((e) => ({ success: false, errors: [{ message: e.message }] }));
    if (r.success) return { ok: true, name };
    const msg = r.errors?.[0]?.message || 'unknown error';
    if (!/taken|unavailable|exists/i.test(msg)) return { ok: false, error: msg };
  }
  return { ok: false, error: 'No free workers.dev subdomain was found.' };
}

export function createRelaySetup({ platformId, prefix, onChange }) {
  const state = { step: 'idle', message: '', loginUrl: '', url: '', error: '' };
  let running = false;

  const set = (patch) => {
    Object.assign(state, patch);
    onChange?.({ ...state });
  };

  async function run() {
    if (running) return null;
    running = true;
    try {
      if (!hasNpx()) {
        throw new Error(
          'Node.js (npx) is required for automatic Cloudflare relay setup. Install Node.js from nodejs.org, or click Install Quick Tunnel instead.'
        );
      }
      const relayDir = materializeRelayDir(platformId);
      set({
        step: 'checking',
        message: 'Checking Cloudflare sign-in (first run downloads Wrangler, about a minute)...',
        loginUrl: '',
        url: '',
        error: '',
      });

      let who = await runWrangler(relayDir, 'whoami', { timeoutMs: 240_000 });
      if (/not authenticated|wrangler login/i.test(who.out) || !accountIds(who.out).length) {
        set({
          step: 'login',
          message: 'A Cloudflare sign-in page opened in your browser. Sign in (or create a free account) and click Allow.',
        });
        const login = await runWrangler(relayDir, 'login', {
          timeoutMs: 600_000,
          onOutput: (_s, all) => {
            const u = (all.match(/https:\/\/dash\.cloudflare\.com\/oauth2\/auth\S+/) || [])[0];
            if (u && !state.loginUrl) set({ loginUrl: u });
          },
        });
        if (!/successfully logged in/i.test(login.out)) {
          throw new Error(
            /denied|cancel/i.test(login.out)
              ? 'Cloudflare sign-in was cancelled.'
              : 'Cloudflare sign-in did not finish within 10 minutes. Click Try Again to retry.'
          );
        }
        who = await runWrangler(relayDir, 'whoami', { timeoutMs: 60_000 });
      }

      const accounts = accountIds(who.out);
      if (!accounts.length) {
        throw new Error(`Signed in, but no Cloudflare account was found. ${lastLine(who.out)}`);
      }
      const env = { CLOUDFLARE_ACCOUNT_ID: accounts[0] };

      set({
        step: 'deploying',
        message: `Deploying ${prefix}-relay Worker to your Cloudflare account...`,
        loginUrl: '',
      });
      let dep = await runWrangler(relayDir, 'deploy', { env });
      if (!workersUrl(dep.out) && needsSubdomain(dep.out)) {
        set({ message: 'Registering a workers.dev subdomain for your Cloudflare account...' });
        const sub = await registerSubdomain(relayDir, prefix, accounts[0]);
        if (!sub.ok) throw new Error(`Could not register a workers.dev subdomain: ${sub.error}`);
        dep = await runWrangler(relayDir, 'deploy', { env });
      }

      const url = workersUrl(dep.out);
      if (!url) {
        throw new Error(`Cloudflare did not return a relay URL. ${lastLine(dep.out)}`);
      }
      set({ step: 'done', url, message: 'Permanent Cloudflare relay is ready.' });
      return url;
    } catch (e) {
      set({ step: 'error', error: e.message, message: '' });
      return null;
    } finally {
      running = false;
    }
  }

  return {
    get state() {
      return { ...state };
    },
    get running() {
      return running;
    },
    run,
  };
}
