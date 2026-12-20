// Builds the MSI installer into an isolated staging folder so the portable
// `release/win-unpacked` folder (Q4_K_M) is never overwritten by the MSI variant
// (UD-IQ2_M), then moves the finished .msi into `release/`.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stageDir = path.join(root, 'release', 'msi-build');
const outDir = path.join(root, 'release');

fs.rmSync(stageDir, { recursive: true, force: true });

const cli = path.join(root, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js');
const args = [
  cli,
  '--win',
  'msi',
  '--x64',
  '--config',
  'electron-builder.msi.yml',
  '--publish',
  'never',
];

console.log('[build-msi] running electron-builder (staging output: release/msi-build) ...');
const res = spawnSync(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
  windowsHide: false,
});
if (res.error) {
  console.error(`[build-msi] failed to start electron-builder: ${res.error.message}`);
  process.exit(1);
}
if (res.status !== 0) {
  console.error(`[build-msi] electron-builder exited with code ${res.status}`);
  process.exit(res.status ?? 1);
}

let msi;
try {
  msi = fs.readdirSync(stageDir).find((name) => /\.msi$/i.test(name));
} catch {
  msi = undefined;
}
if (!msi) {
  console.error(`[build-msi] no .msi was produced in ${stageDir}`);
  process.exit(1);
}

const src = path.join(stageDir, msi);
const dest = path.join(outDir, msi);
fs.rmSync(dest, { force: true });
fs.renameSync(src, dest);
fs.rmSync(stageDir, { recursive: true, force: true });

const size = fs.statSync(dest).size;
console.log(`[build-msi] ✓ ${dest}`);
console.log(`[build-msi]   ${size.toLocaleString('en-US')} bytes (${(size / 1048576).toFixed(1)} MiB)`);
