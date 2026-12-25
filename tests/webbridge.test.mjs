import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const bridge = require(path.join(root, 'dist-electron', 'electron', 'lib', 'webbridge.js'));
const defaults = require(path.join(root, 'dist-electron', 'shared', 'defaults.js'));

const { visibleWebText, parseWebReply, buildWebToolProtocol, flattenWebMessages } = bridge;
const { parseModelRef, refWeb, WEB_MODEL_ID, MY_CLOUD_PROVIDER_ID, DEFAULT_SETTINGS } = defaults;

test('web model refs parse and round-trip', () => {
  assert.equal(refWeb(), `web:${WEB_MODEL_ID}`);
  assert.deepEqual(parseModelRef('web:deepseek'), { source: 'web', id: 'deepseek' });
  assert.deepEqual(parseModelRef('web:'), { source: 'invalid' });
  assert.equal(MY_CLOUD_PROVIDER_ID, 'my-cloud-api');
  assert.equal(typeof DEFAULT_SETTINGS.webBridgeEnabled, 'boolean');
  assert.equal(DEFAULT_SETTINGS.webBridgePort, 47391);
  assert.equal(DEFAULT_SETTINGS.webBridgeUrl, 'https://chat.deepseek.com');
});

test('visibleWebText strips tool blocks while streaming but keeps real code blocks', () => {
  const raw = [
    'Checking the file now.',
    '```somo-tool',
    '{"name":"read_file","arguments":{"path":"a.ts"}}',
    '```',
    'Here is normal code:',
    '```ts',
    'const a = 1;',
    '```',
  ].join('\n');
  const visible = visibleWebText(raw);
  assert.match(visible, /Checking the file now\./);
  assert.doesNotMatch(visible, /somo-tool/);
  assert.doesNotMatch(visible, /read_file/);
  assert.match(visible, /```ts\nconst a = 1;\n```/);

  // A half-streamed tool block at the end is hidden until it closes.
  const open = 'Starting…\n```somo-tool\n{"name":"read_file","arguments":';
  assert.equal(visibleWebText(open).trim(), 'Starting…');
  assert.equal(visibleWebText('Starting…\n```somo-tool').trim(), 'Starting…');
  // XML-style tool tags are hidden too.
  assert.equal(visibleWebText('Hi <somo-tool>{"name":"x"}</somo-tool> there').trim(), 'Hi  there');
  assert.equal(visibleWebText('<tool_call>{"name":"x"').trim(), '');
});

test('parseWebReply extracts somo-tool blocks and removes them from visible text', () => {
  const raw = [
    'I will inspect two files.',
    '```somo-tool',
    '{"name":"read_file","arguments":{"path":"src/a.ts"}}',
    '```',
    '```somo-tool',
    '{"name":"list_files","arguments":{"path":"src"}}',
    '```',
    'After that I will summarize.',
  ].join('\n');
  const parsed = parseWebReply(raw, ['read_file', 'list_files']);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.toolCalls.length, 2);
  assert.equal(parsed.toolCalls[0].name, 'read_file');
  assert.deepEqual(JSON.parse(parsed.toolCalls[0].arguments), { path: 'src/a.ts' });
  assert.equal(parsed.toolCalls[1].name, 'list_files');
  assert.match(parsed.toolCalls[0].id, /^call_web_/);
  assert.match(parsed.text, /I will inspect two files\./);
  assert.match(parsed.text, /After that I will summarize\./);
  assert.doesNotMatch(parsed.text, /somo-tool|read_file|list_files/);
});

test('parseWebReply supports tag form, array wrappers and stringified arguments', () => {
  const wrapped = parseWebReply(
    '<somo-tool>{"tool_calls":[{"name":"read_file","arguments":"{\\"path\\":\\"x\\"}"},{"name":"save_snapshot","arguments":{"label":"before"}}]}</somo-tool>\nDone.',
  );
  assert.equal(wrapped.errors.length, 0);
  assert.equal(wrapped.toolCalls.length, 2);
  assert.deepEqual(JSON.parse(wrapped.toolCalls[0].arguments), { path: 'x' });
  assert.equal(wrapped.toolCalls[1].name, 'save_snapshot');
  assert.equal(wrapped.text, 'Done.');

  const arrayForm = parseWebReply('```somo-tool\n[{"name":"list_files","args":{}}]\n```');
  assert.equal(arrayForm.toolCalls.length, 1);
  assert.equal(arrayForm.toolCalls[0].name, 'list_files');
  assert.equal(arrayForm.toolCalls[0].arguments, '{}');
});

test('parseWebReply falls back to plain JSON fences only for real tool names', () => {
  const raw = 'Let me read it.\n```json\n{"name":"read_file","arguments":{"path":"a.txt"}}\n```';
  const parsed = parseWebReply(raw, ['read_file', 'list_files']);
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].name, 'read_file');
  assert.equal(parsed.text, 'Let me read it.');

  // Unknown tool names stay as ordinary Markdown.
  const unknown = parseWebReply('```json\n{"name":"not_a_tool","arguments":{}}\n```', ['read_file']);
  assert.equal(unknown.toolCalls.length, 0);
  assert.match(unknown.text, /not_a_tool/);

  // Without a tool whitelist only explicit somo-tool blocks are treated as calls.
  const noAllowed = parseWebReply('```json\n{"name":"read_file","arguments":{}}\n```');
  assert.equal(noAllowed.toolCalls.length, 0);

  const bareJson = parseWebReply('{"name":"list_files","arguments":{"path":"."}}', ['list_files']);
  assert.equal(bareJson.toolCalls.length, 1);
  assert.equal(bareJson.text, '');
});

test('parseWebReply reports invalid tool JSON and hides the broken block', () => {
  const raw = 'Before\n```somo-tool\n{"name":"read_file","arguments":{\n```\nAfter';
  const parsed = parseWebReply(raw, ['read_file']);
  assert.equal(parsed.toolCalls.length, 0);
  assert.equal(parsed.errors.length, 1);
  assert.match(parsed.errors[0], /not valid JSON/i);
  assert.match(parsed.text, /Before/);
  assert.match(parsed.text, /After/);
  assert.doesNotMatch(parsed.text, /somo-tool/);

  const noName = parseWebReply('```somo-tool\n{"arguments":{}}\n```');
  assert.equal(noName.toolCalls.length, 0);
  assert.equal(noName.errors.length, 1);
});

test('buildWebToolProtocol teaches the block format and lists tool schemas', () => {
  const tools = [
    {
      name: 'read_file',
      description: 'Read\na file from the workspace.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  ];
  const text = buildWebToolProtocol(tools);
  assert.match(text, /somo-tool/);
  assert.match(text, /read_file/);
  assert.match(text, /Read a file from the workspace\./);
  assert.match(text, /"required":\["path"\]/);
  assert.doesNotMatch(buildWebToolProtocol([]), /read_file/);
  assert.match(buildWebToolProtocol([]), /No tools are available/);
});

test('flattenWebMessages serializes the transcript with tool calls and results', () => {
  const prompt = flattenWebMessages([
    { role: 'system', content: 'You are SomoCode.' },
    { role: 'user', content: 'Fix the bug' },
    {
      role: 'assistant',
      content: 'Checking.',
      tool_calls: [{ id: 'call_1', name: 'read_file', arguments: '{"path":"src/a.ts"}' }],
    },
    { role: 'tool', tool_call_id: 'call_1', content: 'const x = 1;' },
    { role: 'assistant', content: '' },
  ]);
  assert.match(prompt, /SYSTEM INSTRUCTIONS/);
  assert.match(prompt, /You are SomoCode\./);
  assert.match(prompt, /USER =====\nFix the bug/);
  assert.match(prompt, /ASSISTANT =====\nChecking\./);
  assert.match(prompt, /```somo-tool\n\{"name": "read_file", "arguments": \{"path":"src\/a\.ts"\}\}\n```/);
  assert.match(prompt, /TOOL RESULT \(read_file\) =====\nconst x = 1;/);
  assert.match(prompt, /YOUR TURN/);
});
