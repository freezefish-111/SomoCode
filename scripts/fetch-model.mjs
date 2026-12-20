// Downloads the SomaCoder-4B GGUF weights into resources/models/SomaCoder-4B.
// Usage:
//   node scripts/fetch-model.mjs                      # Q4_K_M (portable default)
//   node scripts/fetch-model.mjs --variant UD-IQ2_M   # smaller quant used by the MSI
// Optional: HF_MIRROR (default https://hf-mirror.com), HF_ENDPOINT
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modelDir = path.join(root, 'resources', 'models', 'SomaCoder-4B');
const manifestPath = path.join(modelDir, 'manifest.json');

const VARIANTS = {
  Q4_K_M: {
    sourceFile: 'Qwen3.5-4B-Q4_K_M.gguf',
    destFile: 'SomaCoder-4B-Q4_K_M.gguf',
    expectedSha256: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4',
    expectedSize: 2740937888,
  },
  'UD-IQ2_M': {
    sourceFile: 'Qwen3.5-4B-UD-IQ2_M.gguf',
    destFile: 'SomaCoder-4B-UD-IQ2_M.gguf',
    expectedSha256: 'cb4c45ca42c0d7777667e94e3963f8e59e939b3665098328ce601feb5be129c1',
    expectedSize: 1759997088,
  },
};

const args = process.argv.slice(2);
let variantKey = 'Q4_K_M';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--variant' && args[i + 1]) variantKey = args[++i];
}
const variant = VARIANTS[variantKey];
if (!variant) {
  console.error(`Unknown variant "${variantKey}". Choose: ${Object.keys(VARIANTS).join(', ')}`);
  process.exit(1);
}
try {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const mv = variantKey === 'Q4_K_M' ? manifest.variants?.portable : manifest.variants?.msi;
  if (mv?.sha256) variant.expectedSha256 = mv.sha256;
  if (mv?.sizeBytes) variant.expectedSize = mv.sizeBytes;
} catch {
  /* manifest is optional */
}

const mirror = (process.env.HF_ENDPOINT || process.env.HF_MIRROR || 'https://hf-mirror.com').replace(/\/+$/, '');
const url = `${mirror}/unsloth/Qwen3.5-4B-GGUF/resolve/main/${variant.sourceFile}?download=true`;
const dest = path.join(modelDir, variant.destFile);
const part = `${dest}.part`;
fs.mkdirSync(modelDir, { recursive: true });

function mb(n) {
  return `${(n / 1048576).toFixed(1)} MB`;
}

async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  return hash.digest('hex');
}

async function downloadOnce() {
  let existing = 0;
  try {
    existing = fs.statSync(part).size;
  } catch {
    existing = 0;
  }
  const headers = { 'User-Agent': 'SomoCode-Fetch/1.0' };
  if (existing > 0) headers.Range = `bytes=${existing}-`;
  console.log(`Downloading ${variant.sourceFile} from ${mirror}${existing ? ` (resuming at ${mb(existing)})` : ''}...`);
  const res = await fetch(url, { headers, redirect: 'follow' });
  if (!res.ok && res.status !== 206) {
    throw new Error(`HTTP ${res.status} ${res.statusText} while downloading ${url}`);
  }
  const append = existing > 0 && res.status === 206;
  if (existing > 0 && !append) console.log('Server did not honour the range request; restarting the file.');
  const total = Number(res.headers.get('content-length') || 0) + (append ? existing : 0);
  const out = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
  let received = append ? existing : 0;
  let lastLog = Date.now();
  try {
    for await (const chunk of res.body) {
      const buf = Buffer.from(chunk);
      if (!out.write(buf)) await new Promise((resolve) => out.once('drain', resolve));
      received += buf.length;
      if (Date.now() - lastLog > 10000) {
        lastLog = Date.now();
        const pct = total > 0 ? `${((received / total) * 100).toFixed(1)}%` : '';
        console.log(`  ${mb(received)}${total ? ` / ${mb(total)} ${pct}` : ''}`);
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  } catch (err) {
    out.destroy();
    throw err;
  }
  return received;
}

async function main() {
  if (fs.existsSync(dest)) {
    const size = fs.statSync(dest).size;
    const sha = await sha256File(dest);
    if ((!variant.expectedSize || size === variant.expectedSize) && (!variant.expectedSha256 || sha === variant.expectedSha256)) {
      console.log(`✓ ${variant.destFile} already present (${mb(size)}, sha256 ${sha.slice(0, 16)}…)`);
      return;
    }
    console.log(`Existing ${variant.destFile} failed verification; downloading again.`);
    fs.rmSync(dest);
  }
  let attempt = 0;
  let lastErr;
  while (attempt < 5) {
    attempt++;
    try {
      const size = await downloadOnce();
      if (variant.expectedSize && size !== variant.expectedSize) {
        throw new Error(`Size mismatch: got ${size}, expected ${variant.expectedSize}`);
      }
      const sha = await sha256File(part);
      if (variant.expectedSha256 && sha !== variant.expectedSha256) {
        fs.rmSync(part, { force: true });
        throw new Error(`SHA-256 mismatch: got ${sha}, expected ${variant.expectedSha256}`);
      }
      fs.renameSync(part, dest);
      console.log(`✓ Saved ${dest}`);
      console.log(`  size:   ${fs.statSync(dest).size} bytes`);
      console.log(`  sha256: ${sha}`);
      if (!variant.expectedSha256) console.log('  (Record this hash/size in manifest.json and scripts/fetch-model.mjs.)');
      return;
    } catch (err) {
      lastErr = err;
      console.warn(`Attempt ${attempt} failed: ${err instanceof Error ? err.message : String(err)}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastErr || new Error('Download failed');
}

main().catch((err) => {
  console.error(`✗ Model download failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
