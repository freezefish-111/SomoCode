import fs from 'node:fs';

export interface GgufMetadata {
  ok: boolean;
  version?: number;
  tensorCount?: number;
  metadataCount?: number;
  architecture?: string;
  architectureLabel?: string;
  name?: string;
  sizeLabel?: string;
  fileType?: number;
  quantization?: string;
  contextLength?: number;
  blockCount?: number;
  embeddingLength?: number;
  parameterCount?: number;
  license?: string;
  error?: string;
}

const FILE_TYPE_QUANT: Record<number, string> = {
  0: 'F32',
  1: 'F16',
  2: 'Q4_0',
  3: 'Q4_1',
  4: 'Q4_2',
  5: 'Q4_3',
  6: 'Q5_0',
  7: 'Q5_1',
  8: 'Q8_0',
  9: 'Q8_1',
  10: 'Q2_K',
  11: 'Q3_K_S',
  12: 'Q3_K_M',
  13: 'Q3_K_L',
  14: 'Q4_K_S',
  15: 'Q4_K_M',
  16: 'Q5_K_S',
  17: 'Q5_K_M',
  18: 'Q6_K',
  19: 'IQ2_XXS',
  20: 'IQ2_XS',
  21: 'IQ3_XXS',
  22: 'IQ1_S',
  23: 'IQ4_NL',
  24: 'IQ3_S',
  25: 'IQ2_S',
  26: 'IQ4_XS',
  27: 'I8',
  28: 'I16',
  29: 'IQ1_M',
  30: 'BF16',
  31: 'Q4_0_4_4',
  32: 'Q4_0_4_8',
  33: 'Q4_0_8_8',
  34: 'TQ1_0',
  35: 'TQ2_0',
  36: 'IQ4_NL_4_4',
  37: 'IQ4_NL_4_8',
  38: 'IQ4_NL_8_8',
  39: 'MXFP4_MOE',
};

const ARCH_LABELS: Record<string, string> = {
  qwen35: 'Qwen3.5 (hybrid)',
  qwen3moe: 'Qwen3 MoE',
  qwen3: 'Qwen3',
  qwen2: 'Qwen2',
  qwen2moe: 'Qwen2 MoE',
  qwen2vl: 'Qwen2-VL',
  llama: 'Llama',
  mistral: 'Mistral',
  mixtral: 'Mixtral',
  gemma: 'Gemma',
  gemma2: 'Gemma 2',
  gemma3: 'Gemma 3',
  phi2: 'Phi-2',
  phi3: 'Phi-3',
  phimoe: 'Phi-MoE',
  deepseek2: 'DeepSeek V2/V3',
  deepseek: 'DeepSeek',
  falcon: 'Falcon',
  mamba: 'Mamba',
  rwkv6: 'RWKV-6',
  commandr: 'Command R',
  glm4: 'GLM-4',
  internlm2: 'InternLM 2',
  stablelm: 'StableLM',
  gptneox: 'GPT-NeoX',
};

export function quantFromFilename(fileName: string): string | undefined {
  const patterns = [
    /(UD-)?IQ\d_[A-Z0-9_]+/i,
    /(UD-)?Q\d_K_[SML]/i,
    /(UD-)?Q\d_K/i,
    /Q\d_\d(_\d+)?/i,
    /MXFP4/i,
    /BF16/i,
    /F16/i,
    /F32/i,
  ];
  for (const p of patterns) {
    const m = fileName.match(p);
    if (m) return m[0].toUpperCase();
  }
  return undefined;
}

export function paramsFromFilename(fileName: string): number | undefined {
  const m = fileName.match(/(?:^|[-_.])(\d+(?:\.\d+)?)B(?=[-_.]|$)/);
  if (!m) return undefined;
  const value = Number(m[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * 1e9);
}

function makeReader(buf: Buffer) {
  let pos = 0;
  const need = (n: number) => {
    if (n < 0 || pos + n > buf.length) throw new Error('EOF');
  };
  return {
    get pos() {
      return pos;
    },
    set pos(v: number) {
      pos = v;
    },
    u8() {
      need(1);
      return buf.readUInt8(pos++);
    },
    i8() {
      need(1);
      return buf.readInt8(pos++);
    },
    u16() {
      need(2);
      const v = buf.readUInt16LE(pos);
      pos += 2;
      return v;
    },
    i16() {
      need(2);
      const v = buf.readInt16LE(pos);
      pos += 2;
      return v;
    },
    u32() {
      need(4);
      const v = buf.readUInt32LE(pos);
      pos += 4;
      return v;
    },
    i32() {
      need(4);
      const v = buf.readInt32LE(pos);
      pos += 4;
      return v;
    },
    f32() {
      need(4);
      const v = buf.readFloatLE(pos);
      pos += 4;
      return v;
    },
    u64() {
      need(8);
      const v = buf.readBigUInt64LE(pos);
      pos += 8;
      return v;
    },
    i64() {
      need(8);
      const v = buf.readBigInt64LE(pos);
      pos += 8;
      return v;
    },
    f64() {
      need(8);
      const v = buf.readDoubleLE(pos);
      pos += 8;
      return v;
    },
    str() {
      const len = Number(this.u64());
      if (!Number.isFinite(len) || len < 0 || len > buf.length) throw new Error('Bad string length');
      need(len);
      const s = buf.toString('utf8', pos, pos + len);
      pos += len;
      return s;
    },
    skip(n: number) {
      need(n);
      pos += n;
    },
  };
}

// Reads value type scalar. Returns [value, bytesConsumed?] or skips when skipOnly.
function readScalar(r: ReturnType<typeof makeReader>, type: number, skipOnly = false): unknown {
  switch (type) {
    case 0: {
      const v = r.u8();
      return skipOnly ? undefined : v;
    }
    case 1: {
      const v = r.i8();
      return skipOnly ? undefined : v;
    }
    case 2: {
      const v = r.u16();
      return skipOnly ? undefined : v;
    }
    case 3: {
      const v = r.i16();
      return skipOnly ? undefined : v;
    }
    case 4: {
      const v = r.u32();
      return skipOnly ? undefined : v;
    }
    case 5: {
      const v = r.i32();
      return skipOnly ? undefined : v;
    }
    case 6: {
      const v = r.f32();
      return skipOnly ? undefined : v;
    }
    case 7: {
      const v = r.u8();
      return skipOnly ? undefined : v !== 0;
    }
    case 10: {
      const v = r.u64();
      return skipOnly ? undefined : v;
    }
    case 11: {
      const v = r.i64();
      return skipOnly ? undefined : v;
    }
    case 12: {
      const v = r.f64();
      return skipOnly ? undefined : v;
    }
    case 8: {
      const v = r.str();
      return skipOnly ? undefined : v;
    }
    default:
      throw new Error(`Unsupported GGUF value type ${type}`);
  }
}

function readValue(r: ReturnType<typeof makeReader>, type: number, depth = 0): unknown {
  if (type !== 9) {
    const v = readScalar(r, type);
    if (typeof v === 'bigint') return Number(v);
    return v;
  }
  // Array
  const elemType = r.u32();
  const count = Number(r.u64());
  if (!Number.isFinite(count) || count < 0) throw new Error('Bad array length');
  const scalarSize = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8][elemType];
  // Skip huge arrays cheaply when they have a fixed scalar size.
  if (elemType !== 8 && elemType !== 9 && scalarSize !== undefined) {
    if (count > 256 || depth > 0) {
      r.skip(count * scalarSize);
      return undefined;
    }
    const arr: unknown[] = [];
    for (let i = 0; i < count; i++) arr.push(readScalar(r, elemType));
    return arr;
  }
  // String arrays can be skipped if small, otherwise abort metadata parsing.
  if (count > 512) throw new Error('Large string array');
  const arr: unknown[] = [];
  for (let i = 0; i < count; i++) {
    if (elemType === 8) arr.push(r.str());
    else if (elemType === 9) arr.push(readValue(r, 9, depth + 1));
    else arr.push(readScalar(r, elemType));
  }
  return arr;
}

export function readGgufMetadata(filePath: string): GgufMetadata {
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(fd);
    if (stat.size < 24) return { ok: false, error: 'File is too small to be a GGUF file.' };
    const readSize = Math.min(stat.size, 12 * 1024 * 1024);
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, 0);
    if (buf.toString('ascii', 0, 4) !== 'GGUF') return { ok: false, error: 'Not a GGUF file (bad magic).' };
    const r = makeReader(buf);
    r.skip(4);
    const version = r.u32();
    if (version < 1 || version > 5) return { ok: false, error: `Unsupported GGUF version ${version}.` };
    const tensorCount = Number(r.u64());
    const metadataCount = Number(r.u64());
    const kv: Record<string, unknown> = {};
    let truncated = false;
    for (let i = 0; i < metadataCount; i++) {
      try {
        const key = r.str();
        const type = r.u32();
        const value = readValue(r, type);
        if (value !== undefined) kv[key] = value;
      } catch (err) {
        if (err instanceof Error && err.message === 'Large string array') {
          truncated = true;
          break;
        }
        throw err;
      }
    }
    const arch = typeof kv['general.architecture'] === 'string' ? (kv['general.architecture'] as string) : undefined;
    const archPrefix = arch ? `${arch}.` : '';
    const fileType = typeof kv['general.file_type'] === 'number' ? (kv['general.file_type'] as number) : undefined;
    const sizeLabel = typeof kv['general.size_label'] === 'string' ? (kv['general.size_label'] as string) : undefined;
    const fileName = filePath.split(/[\\/]/).pop() || filePath;
    let parameterCount: number | undefined;
    for (const key of [`${archPrefix}parameter_count`, 'general.parameter_count']) {
      const v = kv[key];
      if (typeof v === 'number' && v > 0) {
        parameterCount = v;
        break;
      }
    }
    if (!parameterCount && sizeLabel) {
      const m = sizeLabel.match(/(\d+(?:\.\d+)?)\s*([BM])/i);
      if (m) parameterCount = Math.round(Number(m[1]) * (m[2].toUpperCase() === 'B' ? 1e9 : 1e6));
    }
    if (!parameterCount) parameterCount = paramsFromFilename(fileName);
    const quantization = (fileType !== undefined ? FILE_TYPE_QUANT[fileType] : undefined) || quantFromFilename(fileName);
    return {
      ok: true,
      version,
      tensorCount,
      metadataCount,
      architecture: arch,
      architectureLabel: arch ? ARCH_LABELS[arch] || arch.toUpperCase() : undefined,
      name: typeof kv['general.name'] === 'string' ? (kv['general.name'] as string) : undefined,
      sizeLabel,
      fileType,
      quantization,
      contextLength: typeof kv[`${archPrefix}context_length`] === 'number' ? (kv[`${archPrefix}context_length`] as number) : undefined,
      blockCount: typeof kv[`${archPrefix}block_count`] === 'number' ? (kv[`${archPrefix}block_count`] as number) : undefined,
      embeddingLength:
        typeof kv[`${archPrefix}embedding_length`] === 'number' ? (kv[`${archPrefix}embedding_length`] as number) : undefined,
      parameterCount,
      license: typeof kv['general.license'] === 'string' ? (kv['general.license'] as string) : undefined,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}
