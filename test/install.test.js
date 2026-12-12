import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addHooks, removeHooks, install, uninstall } from '../src/install.js';
import { hookConfig } from '../src/hook.js';

const userSettings = {
  model: 'opus',
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-own-check.sh' }] }],
  },
};

test('addHooks keeps existing settings and hooks', () => {
  const result = addHooks(userSettings);
  assert.equal(result.model, 'opus');
  assert.equal(result.hooks.PreToolUse.length, 2);
  assert.equal(result.hooks.PreToolUse[0].hooks[0].command, 'my-own-check.sh');
  assert.ok(result.hooks.SessionStart && result.hooks.SessionEnd);
});

test('installing twice does not duplicate, uninstall restores the original', () => {
  const twice = addHooks(addHooks(userSettings));
  assert.equal(twice.hooks.PreToolUse.length, 2);
  assert.equal(twice.hooks.SessionStart.length, 1);
  assert.deepEqual(removeHooks(twice), userSettings);
  assert.deepEqual(removeHooks(addHooks({})), {});
});

test('install writes a backup and refuses invalid JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'systrail-install-'));
  const file = join(dir, 'settings.json');
  writeFileSync(file, JSON.stringify(userSettings));
  const { backup } = await install(file);
  assert.ok(backup);
  assert.deepEqual(JSON.parse(readFileSync(backup, 'utf8')), userSettings);
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).hooks.SessionStart);
  await uninstall(file);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), userSettings);

  writeFileSync(file, '{ broken');
  const before = readdirSync(dir).length;
  await assert.rejects(install(file), /not valid JSON/);
  assert.equal(readdirSync(dir).length, before, 'no backup or change on error');
});

test('install creates settings.json when missing', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'systrail-install-')), '.claude', 'settings.json');
  const { backup } = await install(file);
  assert.equal(backup, null);
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).hooks.PreToolUse);
});

test('Codex and Gemini configs use their own events and no guard', () => {
  const codex = hookConfig('codex');
  assert.deepEqual(Object.keys(codex.hooks), ['SessionStart', 'SessionEnd', 'Stop', 'PostToolUse']);
  assert.match(codex.hooks.SessionStart[0].hooks[0].command, /hook start --agent codex$/);
  assert.ok(codex.hooks.SessionEnd[0].hooks[0].timeout <= 3);
  const gemini = hookConfig('gemini');
  assert.deepEqual(Object.keys(gemini.hooks), ['SessionStart', 'SessionEnd', 'AfterAgent', 'AfterTool']);
  const both = addHooks(addHooks({}, codex), codex);
  assert.equal(both.hooks.SessionStart.length, 1, 'no duplicates');
  assert.deepEqual(removeHooks(both), {});
});
