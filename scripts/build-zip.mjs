// Builds the portable ZIP from release/win-unpacked.
// The multi-GB GGUF weights are stored uncompressed (-mx=0) and everything else
// is deflated quickly (-mx=1): electron-builder's default zip is extremely slow
// on the model file and has produced truncated archives in the past.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const srcDir = path.join(root, 'release', 'win-unpacked');
const outFile = path.join(root, 'release', `${pkg.productName}-Portable-${pkg.version}-x64.zip`);

if (!fs.existsSync(path.join(srcDir, 'SomoCode.exe'))) {
  console.error(`[build-zip] ${srcDir} does not contain SomoCode.exe. Run the dir packaging step first.`);
  process.exit(1);
}

function find7za() {
  const candidates = [];
  if (process.env.SEVEN_ZIP) candidates.push(process.env.SEVEN_ZIP);
  const cache = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
  try {
    for (const entry of fs.readdirSync(cache)) {
      if (!entry.startsWith('7zip@')) continue;
      const base = path.join(cache, entry);
      for (const sub of fs.readdirSync(base)) {
        for (const rel of [path.join('bin', '7za.exe'), '7za.exe', '7za']) {
          const candidate = path.join(base, sub, rel);
          if (fs.existsSync(candidate)) candidates.push(candidate);
        }
      }
    }
  } catch {
    /* no cache */
  }
  return candidates[0];
}

const sevenZip = find7za() || '7za';

function run7za(args) {
  console.log(`[build-zip] ${path.basename(sevenZip)} ${args.join(' ')}`);
  const res = spawnSync(sevenZip, args, { cwd: srcDir, stdio: 'inherit', windowsHide: true });
  if (res.error) {
    console.error(`[build-zip] could not start 7za (${sevenZip}): ${res.error.message}`);
    console.error('[build-zip] Set SEVEN_ZIP to a 7za.exe path or install 7-Zip.');
    process.exit(1);
  }
  if (res.status !== 0) {
    console.error(`[build-zip] 7za exited with code ${res.status}`);
    process.exit(res.status ?? 1);
  }
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const ggufFiles = walk(srcDir)
  .filter((file) => /\.gguf$/i.test(file))
  .map((file) => path.relative(srcDir, file));

fs.rmSync(outFile, { force: true });

// Pass 1: app files and runtime, excluding the model weights.
run7za(['a', '-tzip', '-mx=1', '-mm=Deflate', '-mcu', '-y', outFile, '.', '-xr!*.gguf']);

// Pass 2: add the weights stored (not compressed) so this stays fast.
if (ggufFiles.length > 0) {
  run7za(['a', '-tzip', '-mx=0', '-y', outFile, ...ggufFiles]);
}

const listing = spawnSync(sevenZip, ['l', '-ba', outFile], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
if (listing.status !== 0) {
  console.error('[build-zip] could not list the finished archive');
  process.exit(1);
}
const names = listing.stdout || '';
for (const required of ['SomoCode.exe', ...ggufFiles]) {
  const needle = required.split(path.sep).join('/');
  if (!names.includes(path.basename(needle)) && !names.includes(needle)) {
    console.error(`[build-zip] archive is missing ${required}`);
    process.exit(1);
  }
}

const size = fs.statSync(outFile).size;
console.log(`[build-zip] ✓ ${outFile}`);
console.log(`[build-zip]   ${size.toLocaleString('en-US')} bytes (${(size / 1048576).toFixed(1)} MiB), ${ggufFiles.length} model file(s) stored`);
