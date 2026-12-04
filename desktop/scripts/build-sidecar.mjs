import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const BUILD_DIR = path.join(ROOT, '.sidecar-build');
const BIN_DIR = path.join(ROOT, 'src-tauri', 'binaries');
const BUNDLE_OUT = path.join(BUILD_DIR, 'engine.cjs');
const SEA_CFG = path.join(BUILD_DIR, 'sea-config.json');
const TARGET_EXE = path.join(BIN_DIR, 'steroids-engine-x86_64-pc-windows-msvc.exe');

fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.mkdirSync(BIN_DIR, { recursive: true });

console.log('[sidecar] 1/2 Bundling desktop/engine/index.mjs with esbuild...');
await esbuild.build({
  entryPoints: [path.join(ROOT, 'engine', 'index.mjs')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: BUNDLE_OUT,
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'info',
});

console.log('[sidecar] 2/2 Building Node SEA binary with node --build-sea...');
fs.writeFileSync(
  SEA_CFG,
  JSON.stringify(
    {
      main: BUNDLE_OUT,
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

const stat = fs.statSync(TARGET_EXE);
console.log(`[sidecar] Done -> ${TARGET_EXE} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
