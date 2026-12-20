import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const tools = require(path.join(root, 'dist-electron', 'electron', 'lib', 'tools.js'));
const { DEFAULT_SETTINGS } = require(path.join(root, 'dist-electron', 'shared', 'defaults.js'));
const { executeTool, permissionForTool, toolCategory, isToolAllowedInPlan, TOOL_DEFINITIONS } = tools;

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'somo-tools-test-'));
test.after(() => fs.rmSync(workspace, { recursive: true, force: true }));

function ctx(overrides = {}) {
  return {
    workspace,
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    signal: new AbortController().signal,
  };
}

test('tool definitions cover the core workspace tools with JSON schemas', () => {
  const names = TOOL_DEFINITIONS.map((t) => t.name);
  for (const name of ['read_file', 'write_file', 'edit_file', 'list_files', 'search_files', 'run_command', 'fetch_url', 'save_snapshot', 'list_snapshots']) {
    assert.ok(names.includes(name), `missing tool ${name}`);
  }
  for (const def of TOOL_DEFINITIONS) {
    assert.ok(def.description.length > 20);
    assert.equal(def.parameters.type, 'object');
  }
});

test('plan mode only exposes read-only research tools', () => {
  for (const name of ['read_file', 'list_files', 'search_files', 'fetch_url']) assert.equal(isToolAllowedInPlan(name), true, name);
  for (const name of ['write_file', 'edit_file', 'run_command', 'save_snapshot', 'list_snapshots']) {
    assert.equal(isToolAllowedInPlan(name), false, name);
  }
});

test('permission modes classify tools correctly', () => {
  assert.equal(toolCategory('read_file'), 'read');
  assert.equal(toolCategory('write_file'), 'write');
  assert.equal(toolCategory('edit_file'), 'write');
  assert.equal(toolCategory('run_command'), 'shell');
  assert.equal(permissionForTool('write_file', 'ask'), 'ask');
  assert.equal(permissionForTool('run_command', 'auto-edit'), 'ask');
  assert.equal(permissionForTool('write_file', 'auto-edit'), 'allow');
  assert.equal(permissionForTool('write_file', 'full-auto'), 'allow');
  assert.equal(permissionForTool('run_command', 'full-auto'), 'allow');
  assert.equal(permissionForTool('read_file', 'readonly'), 'allow');
  assert.equal(permissionForTool('write_file', 'readonly'), 'deny');
  assert.equal(permissionForTool('run_command', 'readonly'), 'deny');
});

test('write_file, read_file, edit_file and list_files round-trip inside the workspace', async () => {
  const c = ctx();
  const wrote = await executeTool('write_file', { path: 'src/app.js', content: 'const a = 1;\nconst b = 2;\nconst a = 1;\n' }, c);
  assert.equal(wrote.ok, true);
  assert.match(wrote.result, /Wrote/);
  assert.equal(fs.readFileSync(path.join(workspace, 'src', 'app.js'), 'utf8'), 'const a = 1;\nconst b = 2;\nconst a = 1;\n');

  const read = await executeTool('read_file', { path: 'src/app.js', start_line: 2, end_line: 2 }, c);
  assert.equal(read.ok, true);
  assert.match(read.result, /^src\/app\.js \(4 lines\)/);
  assert.match(read.result, /2\tconst b = 2;/);
  assert.ok(!read.result.includes('const a = 1;'));

  const ambiguous = await executeTool('edit_file', { path: 'src/app.js', old_text: 'const a = 1;', new_text: 'const a = 9;' }, c);
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.result, /matches 2 places/);

  const unique = await executeTool('edit_file', { path: 'src/app.js', old_text: 'const b = 2;', new_text: 'const b = 42;' }, c);
  assert.equal(unique.ok, true);
  assert.match(fs.readFileSync(path.join(workspace, 'src', 'app.js'), 'utf8'), /const b = 42;/);

  const all = await executeTool('edit_file', { path: 'src/app.js', old_text: 'const a = 1;', new_text: 'const a = 7;', replace_all: true }, c);
  assert.equal(all.ok, true);
  assert.match(all.result, /replaced 2 occurrence/);
  assert.equal((fs.readFileSync(path.join(workspace, 'src', 'app.js'), 'utf8').match(/const a = 7;/g) || []).length, 2);

  const listed = await executeTool('list_files', { path: '.', depth: 2 }, c);
  assert.equal(listed.ok, true);
  assert.match(listed.result, /src\//);
  assert.match(listed.result, /app\.js/);
});

test('workspace boundaries are enforced unless explicitly allowed', async () => {
  const outside = path.join(os.tmpdir(), `somo-outside-${Date.now()}.txt`);
  const blocked = await executeTool('write_file', { path: outside, content: 'nope' }, ctx());
  assert.equal(blocked.ok, false);
  assert.match(blocked.result, /outside the workspace/i);
  assert.equal(fs.existsSync(outside), false);

  const traversal = await executeTool('read_file', { path: '../secret.txt' }, ctx());
  assert.equal(traversal.ok, false);

  const allowed = await executeTool('write_file', { path: outside, content: 'allowed' }, ctx({ allowOutsideWorkspace: true }));
  assert.equal(allowed.ok, true);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'allowed');
  fs.unlinkSync(outside);
});

test('search_files finds regex matches and honours glob filters', async () => {
  const c = ctx();
  await executeTool('write_file', { path: 'src/one.js', content: 'function alpha() {}\nconst needle = 1;\n' }, c);
  await executeTool('write_file', { path: 'src/two.md', content: '# Docs\nneedle in docs\n' }, c);
  await executeTool('write_file', { path: 'node_modules/pkg/index.js', content: 'needle ignored\n' }, c);

  const found = await executeTool('search_files', { pattern: 'needle' }, c);
  assert.equal(found.ok, true);
  assert.match(found.result, /src\/one\.js:2:/);
  assert.match(found.result, /src\/two\.md:2:/);
  assert.ok(!found.result.includes('node_modules'), 'ignored directories should not be searched');

  const jsOnly = await executeTool('search_files', { pattern: 'needle', glob: '*.js' }, c);
  assert.equal(jsOnly.ok, true);
  assert.match(jsOnly.result, /src\/one\.js:2:/);
  assert.ok(!jsOnly.result.includes('src/two.md'));

  const none = await executeTool('search_files', { pattern: 'not-present-anywhere' }, c);
  assert.equal(none.ok, true);
  assert.match(none.result, /No matches/);
});

test('fetch_url reads pages over http and converts HTML to text', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/page') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<html><head><title>Test Page</title><style>.x{color:red}</style></head><body><h1>Hello</h1><script>evil()</script><p>A &amp; B</p></body></html>',
      );
    } else if (req.url === '/raw') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('line one\nline two');
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('missing');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const page = await executeTool('fetch_url', { url: `http://127.0.0.1:${port}/page` }, ctx());
    assert.equal(page.ok, true);
    assert.match(page.result, /HTTP 200/);
    assert.match(page.result, /Title: Test Page/);
    assert.match(page.result, /Hello/);
    assert.match(page.result, /A & B/);
    assert.ok(!page.result.includes('evil()'), 'scripts should be stripped');

    const raw = await executeTool('fetch_url', { url: `http://127.0.0.1:${port}/raw` }, ctx());
    assert.equal(raw.ok, true);
    assert.match(raw.result, /line one\nline two/);

    const missing = await executeTool('fetch_url', { url: `http://127.0.0.1:${port}/nope` }, ctx());
    assert.equal(missing.ok, false);
    assert.match(missing.result, /HTTP 404/);

    const invalid = await executeTool('fetch_url', { url: 'file:///etc/passwd' }, ctx());
    assert.equal(invalid.ok, false);
    assert.match(invalid.result, /http/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('save_snapshot and list_snapshots use the injected snapshot service', async () => {
  const stored = [];
  const c = ctx();
  c.snapshots = {
    create: async (workspace, label) => {
      const meta = { id: `snap_${stored.length + 1}`, label: label || 'auto', workspace, createdAt: Date.now(), totalFiles: 3, totalBytes: 1024 };
      stored.unshift(meta);
      return meta;
    },
    list: () => stored,
  };
  const saved = await executeTool('save_snapshot', { label: 'before refactor' }, c);
  assert.equal(saved.ok, true);
  assert.match(saved.result, /before refactor/);
  assert.match(saved.result, /3 file/);

  const listed = await executeTool('list_snapshots', {}, c);
  assert.equal(listed.ok, true);
  assert.match(listed.result, /snap_1/);

  const unavailable = await executeTool('save_snapshot', {}, ctx());
  assert.equal(unavailable.ok, false);
  assert.match(unavailable.result, /Snapshots are not available/);
});

test('run_command runs inside the workspace and reports exit codes', async () => {
  const c = ctx({ commandTimeoutSec: 15 });
  const ok = await executeTool('run_command', { command: process.platform === 'win32' ? 'Write-Output "hello-somo"' : 'echo hello-somo' }, c);
  assert.equal(ok.ok, true);
  assert.match(ok.result, /hello-somo/);
  assert.match(ok.result, /Exit code: 0/);

  const fail = await executeTool('run_command', { command: process.platform === 'win32' ? 'Write-Output "bad"; exit 3' : 'echo bad; exit 3' }, c);
  assert.equal(fail.ok, false);
  assert.match(fail.result, /Exit code: 3/);
  assert.match(fail.result, /bad/);

  const unknown = await executeTool('no_such_tool', {}, c);
  assert.equal(unknown.ok, false);
  assert.match(unknown.result, /Unknown tool/);
});
