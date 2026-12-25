import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getStudioTemplates } from '../core/embeddedAssets.mjs';

const execFileAsync = promisify(execFile);

function detectAiStudioDir(prefsDir) {
  const candidates = [
    prefsDir,
    path.resolve(process.cwd(), 'studio'),
    path.resolve(process.cwd(), '..', 'studio'),
    path.resolve(process.cwd(), 'aistudio-on-steroids'),
    path.resolve(process.cwd(), '..', 'aistudio-on-steroids'),
    path.join(os.homedir(), 'Desktop', 'ai-steroids', 'studio'),
    path.join(os.homedir(), 'Desktop', 'ai-steroids', 'aistudio-on-steroids'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'package.json')) || fs.existsSync(path.join(c, 'app', 'package.json'))) return c;
  }
  return '';
}

function readCgtState() {
  const statePath = path.join(os.homedir(), '.chatgpt-on-steroids', 'state.json');
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }
}

export function createAiStudioAdapter({ chatgpt, getPrefs, onEvent }) {
  let lastPing = null;
  let lastZip = null;
  let busy = false;

  function getConnectorInfo() {
    const st = readCgtState();
    if (!st || !st.relayUrl || !st.secret) return { configured: false, connectorUrl: '', maskedUrl: '' };
    const id = crypto.createHash('sha256').update('cgt-relay-id:' + st.secret).digest('hex').slice(0, 24);
    const clean = String(st.relayUrl).replace(/\/+$/, '');
    return {
      configured: true,
      connectorUrl: `${clean}/${id}/mcp/${st.secret}`,
      maskedUrl: `${clean}/${id}/mcp/<secret>`,
    };
  }

  function getSnapshot() {
    const cgt = chatgpt.getSnapshot();
    const baseDir = detectAiStudioDir(getPrefs().aiStudioAppDir);
    const hasEmbedded = Boolean(getStudioTemplates());
    const desktopDir = path.join(os.homedir(), 'Desktop');
    const defaultOutDir = baseDir ? path.resolve(baseDir, '..') : (fs.existsSync(desktopDir) ? desktopDir : os.homedir());
    const zipPath = path.join(defaultOutDir, 'upload-to-studio.zip');
    const zipExists = zipPath && fs.existsSync(zipPath);
    const zipStat = zipExists ? fs.statSync(zipPath) : null;
    const conn = getConnectorInfo();

    return {
      id: 'aistudio',
      label: 'AI Studio',
      accent: 'cyan',
      status: cgt.status,
      port: cgt.port,
      sharedWith: 'chatgpt',
      busy,
      baseDir,
      dirFound: Boolean(baseDir || hasEmbedded),
      connectorUrl: conn.connectorUrl,
      maskedUrl: conn.maskedUrl,
      relayConfigured: conn.configured,
      relayActive: cgt.tunnel?.status === 'up',
      relaySetup: cgt.relaySetup,
      lastPing,
      lastZip: lastZip || (zipStat ? {
        ok: true,
        zipPath,
        bytes: zipStat.size,
        updatedAt: zipStat.mtime.toISOString(),
      } : null),
    };
  }

  async function ping() {
    const t0 = Date.now();
    try {
      const cgt = chatgpt.getSnapshot();
      if (cgt.status !== 'running') {
        lastPing = { ok: false, ms: Date.now() - t0, error: 'ChatGPT (8877) bridge is not running.', at: new Date().toISOString() };
        onEvent('platform.status', getSnapshot());
        return lastPing;
      }
      const res = await fetch(`http://127.0.0.1:${cgt.port}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'cgt_ping', arguments: {} },
        }),
        signal: AbortSignal.timeout(5000),
      });
      const text = await res.text();
      let payload = null;
      const dataLine = text.split(/\r?\n/).find((l) => l.startsWith('data: '));
      const jsonStr = dataLine ? dataLine.slice(6) : text;
      try {
        const outer = JSON.parse(jsonStr);
        const innerText = outer?.result?.content?.[0]?.text;
        payload = innerText ? JSON.parse(innerText) : outer;
      } catch {}

      lastPing = {
        ok: res.ok && !!payload?.ok,
        ms: Date.now() - t0,
        machine: payload?.machine || os.hostname(),
        home: payload?.home || os.homedir(),
        platform: payload?.platform || `${process.platform}/${process.arch}`,
        error: res.ok ? '' : `HTTP ${res.status}`,
        at: new Date().toISOString(),
      };
    } catch (e) {
      lastPing = { ok: false, ms: Date.now() - t0, error: e.message, at: new Date().toISOString() };
    }
    onEvent('platform.status', getSnapshot());
    return lastPing;
  }

  async function syncAndZip() {
    busy = true;
    onEvent('platform.status', getSnapshot());
    let tempStage = '';
    try {
      const conn = getConnectorInfo();
      if (!conn.configured) {
        throw new Error('No permanent Cloudflare relay configured for ChatGPT yet. Set up the ChatGPT Cloudflare relay first.');
      }

      const baseDir = detectAiStudioDir(getPrefs().aiStudioAppDir);
      let appDir = baseDir
        ? (fs.existsSync(path.join(baseDir, 'package.json')) ? baseDir : path.join(baseDir, 'app'))
        : '';
      let zipPath = '';

      if (appDir && fs.existsSync(path.join(appDir, 'package.json'))) {
        zipPath = path.join(path.resolve(baseDir, '..'), 'upload-to-studio.zip');
      } else {
        const templates = getStudioTemplates();
        if (!templates) {
          throw new Error('Could not find studio template files.');
        }
        tempStage = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-steroids-studio-'));
        for (const [rel, content] of Object.entries(templates)) {
          const dest = path.join(tempStage, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, content, 'utf8');
        }
        appDir = tempStage;
        const desktopDir = path.join(os.homedir(), 'Desktop');
        const outDir = fs.existsSync(desktopDir) ? desktopDir : os.homedir();
        zipPath = path.join(outDir, 'upload-to-studio.zip');
      }

      const pcConfigPath = path.join(appDir, 'bridge', 'pc-config.ts');
      let defaultRoot = os.homedir();
      try {
        const prev = fs.readFileSync(pcConfigPath, 'utf8');
        const m = prev.match(/export const DEFAULT_ROOT = (".*?");/);
        if (m) defaultRoot = JSON.parse(m[1]);
      } catch {}

      const pcConfigContent = `// Auto-generated by AI Steroids Desktop from ~/.chatgpt-on-steroids/state.json\nexport const DEFAULT_CONNECTOR_URL = ${JSON.stringify(conn.connectorUrl)};\nexport const DEFAULT_ROOT = ${JSON.stringify(defaultRoot)};\n`;
      fs.mkdirSync(path.dirname(pcConfigPath), { recursive: true });
      fs.writeFileSync(pcConfigPath, pcConfigContent, 'utf8');

      const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = ${JSON.stringify(appDir)}
$dst = ${JSON.stringify(zipPath)}
if (Test-Path $dst) { Remove-Item -Force $dst }
$include = @('AI_STUDIO_INSTRUCTIONS.md','App.tsx','index.css','index.html','index.tsx','metadata.json','package.json','README.md','tsconfig.json','vite.config.ts','bridge\\pc-bridge.ts','bridge\\pc-config.ts','bridge\\pc-relay.ts')
$zip = [System.IO.Compression.ZipFile]::Open($dst, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($rel in $include) {
    $full = Join-Path $src $rel
    if (Test-Path $full) {
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $full, ($rel -replace '\\\\','/'), [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  }
  foreach ($tpl in @('pc-request.json','pc-response.json')) {
    $entry = $zip.CreateEntry($tpl, [System.IO.Compression.CompressionLevel]::Optimal)
    $sw = New-Object System.IO.StreamWriter($entry.Open())
    $sw.Write("{}\`n")
    $sw.Dispose()
  }
} finally {
  $zip.Dispose()
}
`;
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        windowsHide: true,
        timeout: 30_000,
      });

      const stat = fs.statSync(zipPath);
      lastZip = {
        ok: true,
        zipPath,
        bytes: stat.size,
        maskedUrl: conn.maskedUrl,
        updatedAt: new Date().toISOString(),
      };
      onEvent('aistudio.zipReady', lastZip);
      return lastZip;
    } catch (e) {
      lastZip = { ok: false, error: e.message, updatedAt: new Date().toISOString() };
      return lastZip;
    } finally {
      if (tempStage) {
        try { fs.rmSync(tempStage, { recursive: true, force: true }); } catch {}
      }
      busy = false;
      onEvent('platform.status', getSnapshot());
    }
  }

  return {
    id: 'aistudio',
    getSnapshot,
    ping,
    syncAndZip,
  };
}


