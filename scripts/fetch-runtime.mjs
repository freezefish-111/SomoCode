// Downloads and extracts the minimal llama.cpp Windows CPU runtime used by the built-in local engine.
// Usage: node scripts/fetch-runtime.mjs
// Optional: LLAMA_RUNTIME_URL to override the archive URL (useful with a mirror/proxy).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtimeDir = path.join(root, 'resources', 'runtime', 'llama');
const ZIP_URL =
  process.env.LLAMA_RUNTIME_URL ||
  'https://github.com/ggml-org/llama.cpp/releases/download/b13435/llama-b13435-bin-win-cpu-x64.zip';

// Only what llama-server needs; skips training/quantization/CLI tools to keep the installer small.
const KEEP = /^(llama-server\.exe|llama-server-impl\.dll|llama\.dll|llama-common\.dll|mtmd\.dll|ggml\.dll|ggml-base\.dll|ggml-rpc\.dll|ggml-cpu-[a-z0-9]+\.dll|libomp\.dll|LICENSE.*)$/i;

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} exited with ${res.status}\n${res.stderr || res.stdout || ''}`);
  return res;
}

async function main() {
  fs.mkdirSync(runtimeDir, { recursive: true });
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'somacode-runtime-'));
  const zipPath = path.join(tmp, 'llama-runtime.zip');
  try {
    console.log(`Downloading llama.cpp runtime from ${ZIP_URL} ...`);
    const res = await fetch(ZIP_URL, { redirect: 'follow', headers: { 'User-Agent': 'SomoCode-Fetch/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const total = Number(res.headers.get('content-length') || 0);
    let received = 0;
    let lastLog = Date.now();
    const out = fs.createWriteStream(zipPath);
    for await (const chunk of res.body) {
      const buf = Buffer.from(chunk);
      if (!out.write(buf)) await new Promise((resolve) => out.once('drain', resolve));
      received += buf.length;
      if (Date.now() - lastLog > 5000) {
        lastLog = Date.now();
        console.log(`  ${(received / 1048576).toFixed(1)} MB${total ? ` / ${(total / 1048576).toFixed(1)} MB` : ''}`);
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
    console.log(`  archive: ${(received / 1048576).toFixed(1)} MB`);

    const extractDir = path.join(tmp, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });
    if (process.platform === 'win32') run('tar', ['-xf', zipPath, '-C', extractDir]);
    else run('unzip', ['-q', zipPath, '-d', extractDir]);

    function findServer(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const nested = findServer(full);
          if (nested) return nested;
        } else if (/^llama-server(\.exe)?$/i.test(entry.name)) {
          return full;
        }
      }
      return null;
    }

    const serverPath = findServer(extractDir);
    if (!serverPath) throw new Error('llama-server was not found inside the runtime archive.');
    const srcDir = path.dirname(serverPath);
    let copied = 0;
    let totalBytes = 0;
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (!entry.isFile() || !KEEP.test(entry.name)) continue;
      const src = path.join(srcDir, entry.name);
      const dest = path.join(runtimeDir, entry.name);
      fs.copyFileSync(src, dest);
      copied++;
      totalBytes += fs.statSync(dest).size;
      console.log(`  + ${entry.name}`);
    }
    if (!fs.existsSync(path.join(runtimeDir, 'llama-server.exe'))) throw new Error('llama-server.exe was not copied.');

    // Attribution files are kept in the repository; refresh the llama.cpp MIT license if missing.
    const licensePath = path.join(runtimeDir, 'LICENSE-llama.cpp.txt');
    if (!fs.existsSync(licensePath)) {
      try {
        const lic = await fetch('https://raw.githubusercontent.com/ggml-org/llama.cpp/b13435/LICENSE');
        if (lic.ok) fs.writeFileSync(licensePath, await lic.text(), 'utf8');
      } catch {
        /* non-fatal */
      }
    }
    console.log(`✓ Runtime ready: ${copied} files, ${(totalBytes / 1048576).toFixed(1)} MB in ${runtimeDir}`);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(`✗ Runtime setup failed: ${err instanceof Error ? err.message : String(err)}`);
  if (/github\.com|fetch failed|ETIMEDOUT|ECONNRESET/i.test(String(err))) {
    console.error('  Tip: set LLAMA_RUNTIME_URL to a reachable mirror of llama-b13435-bin-win-cpu-x64.zip and re-run.');
  }
  process.exit(1);
});
