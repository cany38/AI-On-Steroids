import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(ROOT, '..');
const BUILD_DIR = path.join(ROOT, '.sidecar-build');
const BIN_DIR = path.join(ROOT, 'src-tauri', 'binaries');
const BUNDLE_OUT = path.join(BUILD_DIR, 'engine.cjs');
const SEA_CFG = path.join(BUILD_DIR, 'sea-config.json');
const TARGET_EXE = path.join(BIN_DIR, 'steroids-engine-x86_64-pc-windows-msvc.exe');
const TARGET_GZ = path.join(BIN_DIR, 'steroids-engine.exe.gz');

fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.mkdirSync(BIN_DIR, { recursive: true });

// Embed clean relay worker files and AI Studio template files (never private secrets)
const embedded = { relay: {}, studio: {} };
for (const plat of ['claude', 'chatgpt', 'perplexity']) {
  const dir = path.join(REPO_ROOT, 'relay', plat);
  embedded.relay[plat] = {
    'worker.mjs': fs.readFileSync(path.join(dir, 'worker.mjs'), 'utf8'),
    'wrangler.toml': fs.readFileSync(path.join(dir, 'wrangler.toml'), 'utf8'),
  };
}
const STUDIO_FILES = [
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
for (const rel of STUDIO_FILES) {
  const full = path.join(REPO_ROOT, 'studio', rel);
  if (fs.existsSync(full)) embedded.studio[rel] = fs.readFileSync(full, 'utf8');
}

console.log('[sidecar] 1/3 Bundling desktop/engine/index.mjs with esbuild...');
await esbuild.build({
  entryPoints: [path.join(ROOT, 'engine', 'index.mjs')],
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: BUNDLE_OUT,
  external: ['bufferutil', 'utf-8-validate'],
  banner: {
    js: `globalThis.__AI_STEROIDS_EMBEDDED__ = ${JSON.stringify(embedded)};`,
  },
  logLevel: 'info',
});

console.log('[sidecar] 2/3 Building Node SEA binary with node --build-sea...');
fs.writeFileSync(
  SEA_CFG,
  JSON.stringify(
    {
      // Node stores this path in the binary, so keep it relative to ROOT.
      main: path.relative(ROOT, BUNDLE_OUT),
      output: TARGET_EXE,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
    },
    null,
    2
  )
);

execFileSync(process.execPath, ['--build-sea', SEA_CFG], {
  cwd: ROOT,
  stdio: 'inherit',
});

console.log('[sidecar] 3/3 Compressing sidecar into steroids-engine.exe.gz for single-file EXE...');
const gzData = zlib.gzipSync(fs.readFileSync(TARGET_EXE), { level: 9 });
fs.writeFileSync(TARGET_GZ, gzData);
console.log(`[sidecar] Done -> ${TARGET_GZ} (${(gzData.length / 1024 / 1024).toFixed(2)} MB)`);
