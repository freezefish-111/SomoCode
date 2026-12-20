import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const gguf = require(path.join(root, 'dist-electron', 'electron', 'lib', 'gguf.js'));
const skills = require(path.join(root, 'dist-electron', 'electron', 'lib', 'skills.js'));

function u32(v) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return b;
}
function u64(v) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b;
}
function gstr(s) {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([u64(b.length), b]);
}
function kvString(key, value) {
  return Buffer.concat([gstr(key), u32(8), gstr(value)]);
}
function kvU32(key, value) {
  return Buffer.concat([gstr(key), u32(4), u32(value)]);
}
function kvU64(key, value) {
  return Buffer.concat([gstr(key), u32(10), u64(value)]);
}
function makeGguf(version = 3) {
  const entries = [
    kvString('general.architecture', 'qwen35'),
    kvString('general.name', 'SomaCoder-4B'),
    kvString('general.size_label', '4B'),
    kvString('general.license', 'apache-2.0'),
    kvU32('general.file_type', 15),
    kvU64('qwen35.parameter_count', 4000000000),
    kvU32('qwen35.context_length', 262144),
    kvU32('qwen35.block_count', 32),
    kvU32('qwen35.embedding_length', 2560),
    kvString('tokenizer.chat_template', '{{ messages }}'),
  ];
  return Buffer.concat([Buffer.from('GGUF', 'ascii'), u32(version), u64(0), u64(entries.length), ...entries]);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'somo-gguf-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('readGgufMetadata parses a GGUF v3 header and metadata', () => {
  const file = path.join(tmp, 'fixture.gguf');
  fs.writeFileSync(file, makeGguf());
  const meta = gguf.readGgufMetadata(file);
  assert.equal(meta.ok, true);
  assert.equal(meta.version, 3);
  assert.equal(meta.metadataCount, 10);
  assert.equal(meta.architecture, 'qwen35');
  assert.equal(meta.architectureLabel, 'Qwen3.5 (hybrid)');
  assert.equal(meta.name, 'SomaCoder-4B');
  assert.equal(meta.sizeLabel, '4B');
  assert.equal(meta.fileType, 15);
  assert.equal(meta.quantization, 'Q4_K_M');
  assert.equal(meta.contextLength, 262144);
  assert.equal(meta.blockCount, 32);
  assert.equal(meta.embeddingLength, 2560);
  assert.equal(meta.parameterCount, 4_000_000_000);
  assert.equal(meta.license, 'apache-2.0');
});

test('readGgufMetadata rejects non-GGUF and missing files', () => {
  const bad = path.join(tmp, 'not-gguf.bin');
  fs.writeFileSync(bad, Buffer.from('this is definitely not a model'));
  const badResult = gguf.readGgufMetadata(bad);
  assert.equal(badResult.ok, false);
  assert.match(badResult.error, /Not a GGUF/i);

  const tiny = path.join(tmp, 'tiny.bin');
  fs.writeFileSync(tiny, Buffer.from('GGUF'));
  assert.equal(gguf.readGgufMetadata(tiny).ok, false);

  const missing = gguf.readGgufMetadata(path.join(tmp, 'does-not-exist.gguf'));
  assert.equal(missing.ok, false);
  assert.ok(missing.error);
});

test('quantization and parameter helpers recognise SomaCoder/Qwen file names', () => {
  assert.equal(gguf.quantFromFilename('SomaCoder-4B-Q4_K_M.gguf'), 'Q4_K_M');
  assert.equal(gguf.quantFromFilename('SomaCoder-4B-UD-IQ2_M.gguf'), 'UD-IQ2_M');
  assert.equal(gguf.quantFromFilename('Qwen3.5-4B-Q8_0.gguf'), 'Q8_0');
  assert.equal(gguf.paramsFromFilename('SomaCoder-4B-Q4_K_M.gguf'), 4_000_000_000);
  assert.equal(gguf.paramsFromFilename('Qwen3.5-0.8B-Q4_K_M.gguf'), 800_000_000);
  assert.equal(gguf.paramsFromFilename('model.gguf'), undefined);
});

test('parseSkillFile reads frontmatter and markdown content', () => {
  const raw = `---
name: "Release Helper"
description: Prepare a careful release
enabled: true
tags: [release, "changelog"]
builtin: true
---

# Release Helper

Check tests and write notes.`;
  const parsed = skills.parseSkillFile(raw, 'release-helper');
  assert.equal(parsed.builtin, true);
  assert.equal(parsed.skill.id, 'release-helper');
  assert.equal(parsed.skill.name, 'Release Helper');
  assert.equal(parsed.skill.description, 'Prepare a careful release');
  assert.equal(parsed.skill.enabled, true);
  assert.deepEqual(parsed.skill.tags, ['release', 'changelog']);
  assert.match(parsed.skill.content, /Check tests and write notes/);
  assert.equal(skills.slugifySkillId('My Cool Skill!'), 'my-cool-skill');
});

test('promptSection condenses skill bodies for the local model but keeps full guidance otherwise', () => {
  const svc = Object.create(skills.SkillsService.prototype);
  const longBody = 'A'.repeat(500) + 'UNIQUE_TAIL';
  const active = [
    { id: 'one', name: 'One', description: 'First skill', content: longBody, enabled: true, tags: [] },
    { id: 'two', name: 'Two', description: '', content: 'Short', enabled: true, tags: [] },
  ];
  const compact = svc.promptSection(active, { compact: true });
  assert.match(compact, /condensed for the local model/i);
  assert.match(compact, /Skill 1: One/);
  assert.match(compact, /Purpose: First skill/);
  assert.ok(!compact.includes('UNIQUE_TAIL'), 'compact prompt should not include the full long skill body');
  assert.ok(compact.length < svc.promptSection(active).length);

  const full = svc.promptSection(active);
  assert.match(full, /UNIQUE_TAIL/);
  assert.ok(full.length > 500);
  assert.equal(svc.promptSection([]), '');
});
