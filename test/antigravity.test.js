import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInput, hookConfig } from '../src/hook.js';
import { addHooks, removeHooks } from '../src/install.js';
import { commandEntry } from '../src/activity.js';
import { fileEntries } from '../src/files.js';
import { guardDecision } from '../src/guard.js';

const shell = {
  conversationId: 'abc-123', cwd: 'C:\\proj', modelName: 'gemini-3-pro',
  toolCall: { name: 'run_command', args: { CommandLine: 'npm install -g cowsay' } },
};

test('Antigravity input becomes the usual shape', () => {
  const input = normalizeInput(shell, 'antigravity');
  assert.equal(input.session_id, 'abc-123');
  assert.equal(input.tool_name, 'run_command');
  assert.equal(input.tool_input.command, 'npm install -g cowsay');
  assert.equal(commandEntry(input).risk, 'installs a global npm package');
  assert.ok(guardDecision(input));
  const write = normalizeInput({ conversationId: 'x', workspacePaths: ['/proj'], toolCall: { name: 'write_file', args: { Path: '/home/a/.npmrc' } } }, 'antigravity');
  assert.equal(write.cwd, '/proj');
  assert.equal(fileEntries(write).length, 1);
  assert.deepEqual(normalizeInput({ session_id: 'y' }, 'claude'), { session_id: 'y' });
});

test('Antigravity hooks go under their own name and come out cleanly', () => {
  const config = hookConfig('antigravity');
  assert.ok(config.systrail.SessionStart[0].command.includes('hook start --agent antigravity'));
  assert.equal(config.systrail.PreToolUse[0].matcher, 'run_command|write_file|edit_file');
  const mine = { other: { Stop: [{ type: 'command', command: 'echo hi' }] } };
  const installed = addHooks(mine, config);
  assert.ok(installed.systrail && installed.other);
  assert.deepEqual(removeHooks(installed), mine);
});

test('antigravity args: string JSON and other spellings', () => {
  const a = normalizeInput({ conversationId: 'c', toolCall: { name: 'run_command', args: JSON.stringify({ CommandLine: 'npm i -g x' }) } }, 'antigravity');
  assert.equal(a.tool_input.command, 'npm i -g x');
  const b = normalizeInput({ toolCall: { name: 'run_command', args: { command: 'npm i -g y' } } }, 'antigravity');
  assert.equal(b.tool_input.command, 'npm i -g y');
  const c = normalizeInput({ toolCall: { name: 'write_file', args: { TargetFile: 'C:\\x.txt' } } }, 'antigravity');
  assert.equal(c.tool_input.file_path, 'C:\\x.txt');
});

test('antigravity guard always answers with a decision', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = mkdtempSync(join(tmpdir(), 'systrail-ag-'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const guard = (input) =>
    JSON.parse(execFileSync(process.execPath, ['bin/systrail.js', 'hook', 'guard', '--agent', 'antigravity'], { input, env }).toString());
  const call = (cmd) => JSON.stringify({ conversationId: 'c', toolCall: { name: 'run_command', args: { CommandLine: cmd } } });
  assert.deepEqual(guard(call('git status')), { decision: 'allow' });
  assert.equal(guard(call('npm install -g cowsay')).decision, 'ask');
  assert.deepEqual(guard('not json'), { decision: 'allow' });
});
