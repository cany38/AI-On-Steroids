import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STUDIO_FILE_LIST = [
  'AI_STUDIO_INSTRUCTIONS.md',
  'App.tsx',
  'index.css',
  'index.html',
  'index.tsx',
  'metadata.json',
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'bridge/pc-bridge.ts',
  'bridge/pc-relay.ts',
];

function guessRepoRoot() {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidate = path.resolve(here, '..', '..', '..');
    if (fs.existsSync(path.join(candidate, 'relay')) || fs.existsSync(path.join(candidate, 'studio'))) {
      return candidate;
    }
  } catch {}
  for (const base of [process.cwd(), path.resolve(process.cwd(), '..')]) {
    if (fs.existsSync(path.join(base, 'relay')) || fs.existsSync(path.join(base, 'studio'))) {
      return base;
    }
  }
  return '';
}

export function getRelayTemplates(platformId) {
  const embedded = globalThis.__AI_STEROIDS_EMBEDDED__?.relay?.[platformId];
  if (embedded && embedded['worker.mjs'] && embedded['wrangler.toml']) {
    return embedded;
  }
  const root = guessRepoRoot();
  if (!root) return null;
  const dir = path.join(root, 'relay', platformId);
  const workerPath = path.join(dir, 'worker.mjs');
  const tomlPath = path.join(dir, 'wrangler.toml');
  if (!fs.existsSync(workerPath) || !fs.existsSync(tomlPath)) return null;
  return {
    'worker.mjs': fs.readFileSync(workerPath, 'utf8'),
    'wrangler.toml': fs.readFileSync(tomlPath, 'utf8'),
  };
}

export function getStudioTemplates() {
  const embedded = globalThis.__AI_STEROIDS_EMBEDDED__?.studio;
  if (embedded && embedded['package.json']) {
    return embedded;
  }
  const root = guessRepoRoot();
  if (!root) return null;
  const dir = path.join(root, 'studio');
  if (!fs.existsSync(path.join(dir, 'package.json'))) return null;
  const out = {};
  for (const rel of STUDIO_FILE_LIST) {
    const full = path.join(dir, rel);
    if (fs.existsSync(full)) out[rel] = fs.readFileSync(full, 'utf8');
  }
  return out;
}
