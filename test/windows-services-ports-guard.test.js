import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parsePowerShellJson } from '../src/powershell.js';
import { parseServices } from '../src/collectors/services.js';
import { parseTasks } from '../src/collectors/tasks.js';
import { parsePorts } from '../src/collectors/ports.js';
import { parseRegValues } from '../src/collectors/runkeys.js';
import { undoSuggestions } from '../src/undo.js';
import { checkCommand, guardDecision } from '../src/guard.js';
import { renderReceipt } from '../src/receipt.js';

const fixture = (name) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

test('PowerShell JSON: array, single object and empty output', () => {
  assert.equal(parsePowerShellJson(fixture('services.json')).length, 2);
  assert.equal(parsePowerShellJson(fixture('ports.json')).length, 1);
  assert.deepEqual(parsePowerShellJson('\r\n'), []);
});

test('services, tasks, ports parse into name -> value maps', () => {
  assert.deepEqual(parseServices(parsePowerShellJson(fixture('services.json'))), {
    AdobeARMservice: 'Automatic (Adobe Acrobat Update Service)',
    wuauserv: 'Manual (Windows Update)',
  });
  const tasks = parseTasks(parsePowerShellJson(fixture('tasks.json')));
  assert.equal(tasks['\\Microsoft\\Windows\\Defrag\\ScheduledDefrag'], '%windir%\\system32\\defrag.exe -c -h -o -$');
  assert.deepEqual(parsePorts(parsePowerShellJson(fixture('ports.json'))), { '0.0.0.0:135': 'svchost' });
});

test('Run keys: value names with spaces', () => {
  assert.deepEqual(parseRegValues(fixture('reg-run.txt')), {
    OneDrive: '"C:\\Users\\example\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe" /background',
    'Docker Desktop': 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe -Autostart',
  });
});

const diff = {
  before: 'a',
  after: 'b',
  totalChanges: 6,
  npmPrefix: 'C:\\test prefix',
  commands: [{ command: 'npm install -g cowsay --prefix "C:\\test prefix"', exitCode: 0 }],
  collectors: {
    npm: { added: [{ name: 'cowsay', version: '1.6.0' }], removed: [], changed: [] },
    pip: { 'C:\\Program Files\\Python313\\python.exe': { added: [{ name: 'requests', version: '2.32.3' }], removed: [], changed: [] } },
    winget: { skipped: true, reason: 'x' },
    services: { added: [], removed: [], changed: [{ name: 'Svc', from: 'Manual (S)', to: 'Automatic (S)' }] },
    tasks: { added: [{ name: '\\Evil\\Updater', version: 'evil.exe' }], removed: [], changed: [] },
    runkeys: { 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run': { added: [{ name: 'My App', version: 'app.exe' }], removed: [], changed: [] } },
    ports: { added: [{ name: '0.0.0.0:3000', version: 'node' }], removed: [], changed: [] },
  },
};

test('undo suggestions cover each collector and skip skipped ones', () => {
  const commands = undoSuggestions(diff).map((s) => s.command);
  assert.deepEqual(commands, [
    "npm uninstall -g cowsay --prefix 'C:\\test prefix'",
    '& "C:\\Program Files\\Python313\\python.exe" -m pip uninstall -y requests',
    "Set-Service -Name 'Svc' -StartupType Manual",
    "Unregister-ScheduledTask -TaskPath '\\Evil\\' -TaskName 'Updater' -Confirm:$false",
    'reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "My App" /f',
    "Stop-Process -Name 'node'",
  ]);
});

test('receipt shows undo steps', () => {
  const html = renderReceipt(diff);
  assert.match(html, /<details class="group-undo"><summary>Show undo/);
  assert.match(html, /npm uninstall -g cowsay/);
  assert.match(html, /Requires Administrator/);
  assert.match(html, /class="btn ghost copy" aria-label="Copy command">[\s\S]*?<span>Copy<\/span>/);
});

test('guard flags system-changing commands only', () => {
  for (const cmd of [
    'npm install -g cowsay',
    'npm i typescript --global',
    'pip install x --break-system-packages',
    'winget install Git.Git',
    'setx PATH "%PATH%;C:\\x"',
    '[Environment]::SetEnvironmentVariable("Path", $p, "User")',
    'reg add HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run /v x /d y',
    'Set-ItemProperty -Path HKCU:\\Environment -Name X -Value 1',
    'sc.exe create mysvc binPath= C:\\x.exe',
    'schtasks /create /tn x /tr y /sc daily',
    'Register-ScheduledTask -TaskName x',
  ]) assert.ok(checkCommand(cmd), cmd);
  for (const cmd of ['npm install', 'npm i -D vitest', 'pip install -r requirements.txt', 'git status', 'reg query HKCU\\Environment', 'echo setxy']) {
    assert.equal(checkCommand(cmd), null, cmd);
  }
});

test('guard answers "ask" in Claude Code hook format', () => {
  const out = guardDecision({ tool_name: 'Bash', tool_input: { command: 'npm i -g cowsay' } });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(guardDecision({ tool_name: 'Bash', tool_input: { command: 'ls' } }), null);
});

test('ports: random loopback ports are grouped per program', () => {
  const before = parsePorts([{ LocalAddress: '127.0.0.1', LocalPort: 53619, Process: 'codex' }, { LocalAddress: '0.0.0.0', LocalPort: 3000, Process: 'node' }]);
  const after = parsePorts([{ LocalAddress: '127.0.0.1', LocalPort: 58176, Process: 'codex' }, { LocalAddress: '0.0.0.0', LocalPort: 3000, Process: 'node' }]);
  assert.deepEqual(before, after);
  assert.ok('0.0.0.0:3000' in after);
  const added = parsePorts([{ LocalAddress: '127.0.0.1', LocalPort: 60000, Process: 'evil' }]);
  assert.deepEqual(Object.keys(added), ['127.0.0.1:random (evil)']);
});
