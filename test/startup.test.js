import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStartup, STARTUP_FOLDERS } from '../src/collectors/runkeys.js';
import { diffSnapshots } from '../src/diff.js';
import { undoSuggestions } from '../src/undo.js';
import { groupLabel } from '../src/present.js';
import { programTargets, programPath } from '../src/programs.js';

const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const snap = (runkeys) => ({ schema: 1, collectors: { runkeys: { ok: true, data: runkeys } } });

test('Startup folders are parsed per scope, shortcuts as their target', () => {
  const out = parseStartup([
    { Scope: 'user', Name: 'Ollama.lnk', Target: '"C:\\Users\\x\\AppData\\Local\\Programs\\Ollama\\ollama app.exe"' },
    { Scope: 'common', Name: 'tool.bat', Target: 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\StartUp\\tool.bat' },
  ]);
  assert.deepEqual(Object.keys(out), [STARTUP_FOLDERS.user, STARTUP_FOLDERS.common]);
  assert.equal(out[STARTUP_FOLDERS.user]['Ollama.lnk'], '"C:\\Users\\x\\AppData\\Local\\Programs\\Ollama\\ollama app.exe"');
  assert.equal(groupLabel(STARTUP_FOLDERS.user), 'you · Startup folder');
  assert.equal(groupLabel(STARTUP_FOLDERS.common), 'all users · Startup folder');
});

test('a new Startup shortcut is a change with undo and a program to check', () => {
  const before = snap({ [RUN]: {}, [STARTUP_FOLDERS.user]: {}, [STARTUP_FOLDERS.common]: {} });
  const after = snap({ [RUN]: {}, [STARTUP_FOLDERS.user]: { 'Ollama.lnk': '"C:\\o\\ollama app.exe"' }, [STARTUP_FOLDERS.common]: {} });
  const diff = diffSnapshots(before, after);
  assert.equal(diff.collectors.runkeys[STARTUP_FOLDERS.user].added[0].name, 'Ollama.lnk');
  const undo = undoSuggestions(diff).find((u) => u.collector === 'runkeys');
  assert.match(undo.command, /^Remove-Item -LiteralPath "\$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Ollama\.lnk"$/);
  const [target] = programTargets(diff);
  assert.equal(programPath(target.command), 'C:\\o\\ollama app.exe');
});

test('a Startup folder missing from the older snapshot is skipped, not all "added"', () => {
  const before = snap({ [RUN]: {} });
  const after = snap({ [RUN]: {}, [STARTUP_FOLDERS.user]: { 'Old.lnk': 'x.exe' } });
  const diff = diffSnapshots(before, after);
  assert.equal(STARTUP_FOLDERS.user in diff.collectors.runkeys, false);
  assert.ok(RUN in diff.collectors.runkeys);
});

// An install between two read-only checks.
const OLLAMA_COMMANDS = [
  { command: 'Get-Command ollama', risk: null },
  { command: 'winget install --id Ollama.Ollama', risk: 'installs or removes software' },
  { command: 'ollama --version', risk: null },
];

test('likely cause: the winget install explains PATH, Startup shortcut and Settings > Apps entry', async () => {
  const { likelyCause } = await import('../src/present.js');
  const winget = OLLAMA_COMMANDS[1];
  assert.equal(likelyCause('path', { name: 'C:\\Users\\example\\AppData\\Local\\Programs\\Ollama' }, OLLAMA_COMMANDS)?.command, winget.command);
  assert.equal(likelyCause('runkeys', { name: 'Ollama.lnk' }, OLLAMA_COMMANDS)?.command, winget.command);
  assert.equal(likelyCause('uninstall', { name: 'Ollama version 0.40.21' }, OLLAMA_COMMANDS)?.command, winget.command);
  assert.equal(likelyCause('services', { name: 'BITS' }, OLLAMA_COMMANDS), null);
});

test('Windows flipping BITS between Manual and Automatic is not a change; Disabled still is', () => {
  const snapS = (services) => ({ schema: 1, collectors: { services: { ok: true, data: services } } });
  const before = snapS({ BITS: 'Manual (Background Intelligent Transfer Service)', wuauserv: 'Manual (Windows Update)', MyAgent: 'Manual (My agent)' });
  const after = snapS({ BITS: 'Automatic (Background Intelligent Transfer Service)', wuauserv: 'Disabled (Windows Update)', MyAgent: 'Automatic (My agent)' });
  const changed = diffSnapshots(before, after).collectors.services.changed.map((c) => c.name);
  assert.deepEqual(changed, ['wuauserv', 'MyAgent']);
});
