import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const { fitMessagesToBudget } = require(path.join(root, 'dist-electron', 'electron', 'lib', 'agent.js'));

test('fitMessagesToBudget keeps history untouched when it fits', () => {
  const messages = [
    { role: 'system', content: 'system prompt' },
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi there' },
  ];
  const fitted = fitMessagesToBudget(messages, 10_000);
  assert.deepEqual(fitted, messages.map((m) => ({ ...m, tool_calls: undefined })));
});

test('fitMessagesToBudget drops the oldest complete user turn when over budget', () => {
  const messages = [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'u1'.repeat(80) },
    { role: 'assistant', content: 'a1'.repeat(80) },
    { role: 'user', content: 'u2'.repeat(80) },
    { role: 'assistant', content: 'a2'.repeat(80) },
    { role: 'user', content: 'latest question' },
  ];
  const fitted = fitMessagesToBudget(messages, 600);
  assert.equal(fitted[0].role, 'system');
  assert.ok(!fitted.some((m) => m.content === 'u1'.repeat(80)), 'oldest user turn should be dropped');
  assert.equal(fitted[fitted.length - 1].content, 'latest question');
  assert.ok(fitted.some((m) => m.content === 'u2'.repeat(80)));
  assert.ok(fitted.reduce((n, m) => n + (m.content?.length || 0) + 16, 0) <= 600);
});

test('fitMessagesToBudget trims old tool output when there is no older user turn to drop', () => {
  const big = 'x'.repeat(8000);
  const messages = [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'inspect the big file' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'call_1', name: 'read_file', arguments: '{"path":"big.txt"}' }] },
    { role: 'tool', tool_call_id: 'call_1', content: big },
  ];
  const fitted = fitMessagesToBudget(messages, 2500);
  const tool = fitted.find((m) => m.role === 'tool');
  assert.ok(tool.content.length < big.length);
  assert.match(tool.content, /trimmed to fit the model context/);
  const cost = fitted.reduce((n, m) => {
    let c = (m.content?.length || 0) + 16;
    for (const tc of m.tool_calls || []) c += tc.arguments.length + tc.name.length + 24;
    return n + c;
  }, 0);
  assert.ok(cost <= 2500, `expected cost <= 2500, got ${cost}`);
  // The original history must not be mutated.
  assert.equal(messages[3].content.length, 8000);
});

test('fitMessagesToBudget never removes the leading system message or newest user turn', () => {
  const messages = [
    { role: 'system', content: 'system' },
    { role: 'user', content: 'old '.repeat(200) },
    { role: 'assistant', content: 'old answer'.repeat(200) },
    { role: 'user', content: 'newest question' },
  ];
  const fitted = fitMessagesToBudget(messages, 100);
  assert.equal(fitted[0].role, 'system');
  assert.equal(fitted[0].content, 'system');
  assert.equal(fitted[fitted.length - 1].role, 'user');
  assert.equal(fitted[fitted.length - 1].content, 'newest question');
});
