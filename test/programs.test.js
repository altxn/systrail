import { test } from 'node:test';
import assert from 'node:assert/strict';
import { programPath, programTargets, describeProgram } from '../src/programs.js';
import { renderReceipt } from '../src/receipt.js';

test('program path from a command line', () => {
  assert.equal(programPath('"C:\\Program Files\\X\\x.exe" --flag'), 'C:\\Program Files\\X\\x.exe');
  assert.equal(programPath('C:\\Tools\\y.exe /s'), 'C:\\Tools\\y.exe');
  assert.equal(programPath('rundll32.exe shell32.dll,Foo'), 'rundll32.exe');
  assert.equal(programPath(''), '');
});

test('targets: added and changed autostart, tasks, services', () => {
  const diff = { collectors: {
    runkeys: { 'HKCU\\Run': { added: [{ name: 'Tray', version: '"C:\\t\\tray.exe" -m' }], removed: [{ name: 'Old', version: 'x.exe' }], changed: [] } },
    tasks: { added: [{ name: '\\Check', version: 'C:\\u.exe --check' }], removed: [], changed: [] },
    services: { added: [{ name: 'Svc', version: 'Automatic (Svc)' }], removed: [], changed: [] },
  } };
  const t = programTargets(diff);
  assert.deepEqual(t.map((x) => x.key), ['runkeys|HKCU\\Run|Tray', 'tasks|\\Check', 'services|Svc']);
  assert.equal(t[0].command, '"C:\\t\\tray.exe" -m');
});

test('receipt shows signature, unexplained changes and file name', () => {
  const diff = { before: '2026-12-10T21:00:00Z', totalChanges: 2, collectors: {
    tasks: { added: [{ name: '\\Check', version: 'C:\\u.exe --check' }], removed: [], changed: [] },
    npm: { added: [{ name: 'cowsay', version: '1' }], removed: [], changed: [] },
  }, commands: [{ time: '2026-12-10T21:01:00Z', command: 'git status', risk: null }],
  programs: { 'tasks|\\Check': { path: 'C:\\u.exe', exists: true, status: 'NotSigned', signer: '' } } };
  const html = renderReceipt(diff, { agent: 'Codex', startedAt: '2026-12-10T21:00:00Z' });
  assert.match(html, /C:\\u\.exe<\/span> · not signed/);
  assert.doesNotMatch(html, /Check that you expected these/);
  assert.match(html, /2 changes no command explains/);
  assert.match(html, /systrail-codex-2026-12-10-/);
  assert.equal(describeProgram({ path: 'a.exe', exists: true, status: 'Valid', signer: 'Git' }).text, 'a.exe · signed by Git');
});
