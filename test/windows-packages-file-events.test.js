import { resolve } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChoco } from '../src/collectors/choco.js';
import { parseScoop } from '../src/collectors/scoop.js';
import { parseEnv } from '../src/collectors/env.js';
import { parseUninstall } from '../src/collectors/uninstall.js';
import { parsePowerShellJson } from '../src/powershell.js';
import { isOutside, fileEntries, pathsInPatch, logFileWrite } from '../src/files.js';
import { startSession, finishSession } from '../src/session.js';
import { undoSuggestions } from '../src/undo.js';
import { renderReceipt } from '../src/receipt.js';

const fixture = (name) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

test('choco and scoop parse', () => {
  assert.deepEqual(parseChoco(fixture('choco-list.txt')), { chocolatey: '2.4.1', git: '2.47.1', 'nodejs-lts': '22.12.0' });
  assert.deepEqual(parseScoop(fixture('scoop-export.json')), { '7zip': '24.09', ripgrep: '14.1.1' });
});

test('env skips Path and hides secrets but still detects changes', () => {
  const vars = parseEnv(fixture('reg-env.txt'));
  assert.equal(vars.Path, undefined);
  assert.equal(vars.JAVA_HOME, 'C:\\Program Files\\Java\\jdk-21');
  assert.match(vars.OPENAI_API_KEY, /^\(hidden secret, fingerprint [0-9a-f]{8}\)$/);
  assert.ok(!JSON.stringify(vars).includes('sk-test-123'));
  const changed = parseEnv(fixture('reg-env.txt').replace('sk-test-123', 'sk-other'));
  assert.notEqual(changed.OPENAI_API_KEY, vars.OPENAI_API_KEY);
});

test('uninstall groups by scope and keeps duplicate names apart', () => {
  const result = parseUninstall(parsePowerShellJson(fixture('uninstall.json')));
  assert.equal(result.machine.Git, '2.47.1');
  assert.equal(Object.keys(result['machine-32bit']).length, 2);
  assert.equal(result.user['Visual Studio Code (User)'], '1.96.0');
});

test('file log: only writes outside the project count', () => {
  const cwd = process.platform === 'win32' ? 'C:\\proj' : '/proj';
  const outside = process.platform === 'win32' ? 'C:\\Users\\me\\.npmrc' : '/home/me/.npmrc';
  assert.equal(isOutside(cwd, 'src/a.js'), false);
  assert.equal(isOutside(cwd, outside), true);
  assert.deepEqual(fileEntries({ cwd, tool_name: 'Write', tool_input: { file_path: 'src/a.js' } }), []);
  assert.equal(fileEntries({ cwd, tool_name: 'Edit', tool_input: { file_path: outside } })[0].path, outside);
  assert.equal(fileEntries({ cwd, tool_name: 'write_file', tool_input: { file_path: outside } })[0].path, outside);
  assert.deepEqual(fileEntries({ cwd, tool_name: 'Bash', tool_input: { command: 'ls' } }), []);
});

test('files written during a session end up in the diff and receipt', async () => {
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-files-'));
  const run = async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: {} });
  await startSession('f1', {}, { run, only: ['npm'] });
  const input = { session_id: 'f1', cwd: '/proj', tool_name: 'Write', tool_input: { file_path: '/etc/hosts' } };
  await logFileWrite(input);
  await logFileWrite(input);
  const { diff, receipt } = await finishSession('f1', { run, only: ['npm'] });
  assert.equal(diff.collectors.files.written.length, 1, 'same file twice counts once');
  assert.equal(diff.totalChanges, 1);
  assert.match(readFileSync(receipt, 'utf8'), /written/);
});

test('undo for new collectors', () => {
  const steps = undoSuggestions({
    collectors: {
      choco: { added: [{ name: 'git', version: '1' }], removed: [], changed: [] },
      scoop: { added: [{ name: 'ripgrep', version: '1' }], removed: [], changed: [] },
      uninstall: { machine: { added: [{ name: 'Foo', version: '1' }], removed: [], changed: [] } },
      env: {
        user: {
          added: [{ name: 'FOO', version: 'bar' }],
          removed: [],
          changed: [{ name: 'API_KEY', from: '(hidden secret, fingerprint 12345678)', to: '(hidden secret, fingerprint 87654321)' }],
        },
      },
      files: { written: ['/etc/hosts'] },
    },
  });
  const byCommand = steps.map((s) => s.command ?? s.note);
  assert.deepEqual(byCommand, [
    'choco uninstall git -y',
    'scoop uninstall ripgrep',
    'start ms-settings:appsfeatures',
    "[Environment]::SetEnvironmentVariable('FOO', $null, 'User')",
    'The old value was a secret and was not stored; set it again by hand.',
    'Check the file. If it existed before, restore it from a backup; if it is new, delete it if you do not need it.',
  ]);
  assert.match(renderReceipt({ before: 'a', after: 'b', totalChanges: 1, collectors: { files: { written: ['/x'] } } }), /Files written outside/);
});

test('Codex apply_patch: finds files in the patch text', () => {
  const patch = '*** Begin Patch\n*** Add File: /home/me/.npmrc\n+x\n*** Update File: src/a.js\n@@\n*** End Patch';
  assert.deepEqual(pathsInPatch(patch), ['/home/me/.npmrc', 'src/a.js']);
  const entries = fileEntries({ cwd: '/proj', tool_name: 'apply_patch', tool_input: { command: patch } });
  // resolve() gives the platform's form (D:\home\me\.npmrc on Windows).
  assert.deepEqual(entries.map((e) => e.path), [resolve('/proj', '/home/me/.npmrc')]);
});
