import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNpm, collectNpm } from '../src/collectors/npm.js';
import { parsePyLauncher, parsePipList, collectPip } from '../src/collectors/pip.js';
import { parseWingetExport } from '../src/collectors/winget.js';
import { parseRegPath } from '../src/collectors/path.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('npm: parses npm ls -g --json', () => {
  assert.deepEqual(parseNpm(fixture('npm-ls.json')), {
    corepack: '0.29.4',
    npm: '10.9.2',
    '@anthropic-ai/claude-code': '2.1.0',
  });
});

test('npm: collect uses the runner and fails clearly when npm is missing', async () => {
  const data = await collectNpm(async () => fixture('npm-ls.json'));
  assert.equal(data.npm, '10.9.2');
  await assert.rejects(collectNpm(async () => null), /npm not found/);
});

test('pip: finds Pythons from py -0p (new and old formats, paths with spaces)', () => {
  assert.deepEqual(parsePyLauncher(fixture('py-0p.txt')), [
    'C:\\Users\\example\\AppData\\Local\\Programs\\Python\\Python313\\python.exe',
    'C:\\Program Files\\Python311\\python.exe',
    'C:\\Python39\\python.exe',
  ]);
});

test('pip: parses pip list and lowercases names', () => {
  assert.deepEqual(parsePipList(fixture('pip-list.json')), {
    pip: '24.3.1',
    requests: '2.32.3',
    certifi: '2024.8.30',
  });
});

test('pip: collects per Python and skips ones without pip', async () => {
  const run = async (python) => (python === 'A.exe' ? fixture('pip-list.json') : null);
  const data = await collectPip(run, ['A.exe', 'B.exe']);
  assert.deepEqual(Object.keys(data), ['A.exe']);
  // Windows says so when no Python has pip; macOS and Linux often ship Python without pip.
  if (process.platform === 'win32') await assert.rejects(collectPip(async () => null, ['B.exe']), /no Python/);
  else assert.deepEqual(await collectPip(async () => null, ['B.exe']), {});
});

test('winget: parses winget export JSON (with BOM)', () => {
  assert.deepEqual(parseWingetExport(fixture('winget-export.json')), {
    'Git.Git': '2.47.1',
    'OpenJS.NodeJS.LTS': '22.12.0',
  });
});

test('path: parses reg query output for user and machine', () => {
  assert.deepEqual(parseRegPath(fixture('reg-path-user.txt')), [
    '%USERPROFILE%\\AppData\\Local\\Microsoft\\WindowsApps',
    'C:\\Users\\example\\AppData\\Roaming\\npm',
  ]);
  assert.deepEqual(parseRegPath(fixture('reg-path-machine.txt')), [
    '%SystemRoot%\\system32',
    '%SystemRoot%',
    'C:\\Program Files\\Git\\cmd',
    'C:\\Program Files\\nodejs\\',
  ]);
  assert.deepEqual(parseRegPath('ERROR: The system was unable to find the specified registry key or value.'), []);
});

test('pipx and uv tools are read, and missing tools are left out', async () => {
  const { parsePipxList, parseUvToolList, collectPytools } = await import('../src/collectors/pytools.js');
  const pipxJson = JSON.stringify({ pipx_spec_version: '0.1', venvs: { httpie: { metadata: { main_package: { package: 'httpie', package_version: '3.2.4', apps: ['http', 'https'] } } } } });
  assert.deepEqual(parsePipxList(pipxJson), { httpie: '3.2.4' });
  assert.deepEqual(parseUvToolList('httpie v3.2.4\n- http\n- https\nruff v0.9.1\n- ruff\n'), { httpie: '3.2.4', ruff: '0.9.1' });
  assert.deepEqual(parseUvToolList('No tools installed\n'), {});
  const run = async (cmd) => (cmd === 'pipx' ? pipxJson : null);
  assert.deepEqual(await collectPytools(run), { pipx: { httpie: '3.2.4' } });
  assert.deepEqual(await collectPytools(async () => null), {});
});

test('pipx tools get an uninstall step and a likely cause', async () => {
  const { diffSnapshots } = await import('../src/diff.js');
  const { undoSuggestions: undoSteps } = await import('../src/undo.js');
  const { likelyCause } = await import('../src/present.js');
  const snap = (tools) => ({ createdAt: 'x', platform: { os: 'darwin' }, collectors: { pytools: { ok: true, data: { pipx: tools } } } });
  const diff = diffSnapshots(snap({}), snap({ httpie: '3.2.4' }));
  assert.equal(diff.totalChanges, 1);
  assert.ok(undoSteps(diff).some((s) => s.command === 'pipx uninstall httpie'));
  assert.equal(likelyCause('pytools', { name: 'httpie' }, [{ command: 'pipx install httpie 2>&1 | tail -15', risk: 'installs a global Python tool' }])?.command, 'pipx install httpie 2>&1 | tail -15');
});
