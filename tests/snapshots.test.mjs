import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const { SnapshotService, diffLines } = require(path.join(root, 'dist-electron', 'electron', 'lib', 'snapshots.js'));

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'somo-snapshot-ws-'));
const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'somo-snapshot-store-'));
test.after(() => {
  fs.rmSync(workspace, { recursive: true, force: true });
  fs.rmSync(storage, { recursive: true, force: true });
});

test('diffLines groups changes into hunks with accurate counts', () => {
  const oldText = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
  const newText = oldText.replace('line 10', 'line ten').replace('line 11', 'line eleven');
  const diff = diffLines(oldText, newText);
  assert.equal(diff.added, 2);
  assert.equal(diff.removed, 2);
  const hunks = diff.lines.filter((l) => l.kind === 'hunk');
  assert.equal(hunks.length, 1, 'nearby edits belong to one hunk');
  assert.match(hunks[0].text, /^@@ -\d+,\d+ \+\d+,\d+ @@$/);
  assert.ok(diff.lines.some((l) => l.kind === 'add' && l.text === 'line ten'));
  assert.ok(diff.lines.some((l) => l.kind === 'del' && l.text === 'line 10'));
  assert.ok(diff.lines.some((l) => l.kind === 'ctx' && l.text === 'line 9'));
});

test('diffLines handles pure additions, deletions and truncation', () => {
  const added = diffLines('a\nb\n', 'a\nb\nc\n');
  assert.equal(added.added, 1);
  assert.equal(added.removed, 0);

  const deleted = diffLines('a\nb\nc\n', 'a\nc\n');
  assert.equal(deleted.removed, 1);
  assert.equal(deleted.added, 0);

  const bigOld = Array.from({ length: 3000 }, (_, i) => `old ${i}`).join('\n');
  const bigNew = Array.from({ length: 3000 }, (_, i) => `new ${i}`).join('\n');
  const truncated = diffLines(bigOld, bigNew, 50);
  assert.ok(truncated.lines.length <= 50);
  assert.equal(truncated.truncated, true);
});

test('snapshot lifecycle: create, list, compare and restore', async () => {
  fs.writeFileSync(path.join(workspace, 'a.txt'), 'alpha\n');
  fs.mkdirSync(path.join(workspace, 'src'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'src', 'b.js'), 'const b = 1;\n');
  fs.mkdirSync(path.join(workspace, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'node_modules', 'pkg', 'index.js'), 'ignored\n');

  const service = new SnapshotService(() => storage);
  const meta = await service.create(workspace, 'baseline');
  assert.equal(meta.label, 'baseline');
  assert.equal(meta.totalFiles, 2, 'node_modules must be skipped');
  assert.ok(meta.totalBytes > 0);

  const list = service.list(workspace);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, meta.id);
  assert.equal(list[0].totalFiles, 2);

  fs.writeFileSync(path.join(workspace, 'a.txt'), 'alpha\nbeta\n');
  fs.writeFileSync(path.join(workspace, 'new.txt'), 'brand new\n');
  fs.unlinkSync(path.join(workspace, 'src', 'b.js'));

  const compare = await service.compare(meta.id);
  const byPath = new Map(compare.changes.map((c) => [c.path, c]));
  assert.equal(byPath.get('a.txt').status, 'modified');
  assert.equal(byPath.get('a.txt').added, 1);
  assert.ok(byPath.get('a.txt').diff.some((l) => l.kind === 'add' && l.text === 'beta'));
  assert.equal(byPath.get('new.txt').status, 'added');
  assert.equal(byPath.get('src/b.js').status, 'deleted');
  assert.equal(compare.unchanged, 0);

  const restored = await service.restore(meta.id);
  assert.equal(restored.restored, 2);
  assert.equal(restored.removed, 1);
  assert.equal(fs.readFileSync(path.join(workspace, 'a.txt'), 'utf8'), 'alpha\n');
  assert.equal(fs.readFileSync(path.join(workspace, 'src', 'b.js'), 'utf8'), 'const b = 1;\n');
  assert.equal(fs.existsSync(path.join(workspace, 'new.txt')), false);

  // Restoring first checkpoints the pre-restore state, so nothing is lost.
  const after = service.list(workspace);
  assert.equal(after.length, 2);
  assert.match(after[0].label, /^Before restore/);

  await service.remove(meta.id);
  assert.equal(service.list(workspace).length, 1);
});
