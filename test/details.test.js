import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandEntry, logActivity } from '../src/activity.js';
import { likelyCause, sessionFacts } from '../src/present.js';
import { renderMarkdown } from '../src/markdown.js';
import { renderReceipt } from '../src/receipt.js';
import { parsePipInspect } from '../src/collectors/pip.js';
import { undoSuggestions } from '../src/undo.js';
import { startSession, finishSession } from '../src/session.js';

const fixture = (name) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

test('commandEntry logs shell commands with risk and permission mode', () => {
  const e = commandEntry({ tool_name: 'Bash', tool_input: { command: 'npm i -g cowsay' }, permission_mode: 'acceptEdits' });
  assert.equal(e.command, 'npm i -g cowsay');
  assert.match(e.risk, /global npm/);
  assert.equal(e.permissionMode, 'acceptEdits');
  assert.equal(commandEntry({ tool_name: 'Write', tool_input: { file_path: 'x' } }), null);
  assert.equal(commandEntry({ tool_name: 'run_shell_command', tool_input: { command: 'ls' } }).risk, null);
});

test('likelyCause finds the most recent command that mentions the change', () => {
  const commands = [
    { time: '2026-12-10T10:00:00Z', command: 'npm install -g cowsay@1.5' },
    { time: '2026-12-10T10:05:00Z', command: 'npm install -g cowsay' },
    { time: '2026-12-10T10:06:00Z', command: 'git status' },
  ];
  assert.equal(likelyCause('npm', { name: 'cowsay' }, commands).command, 'npm install -g cowsay');
  assert.equal(likelyCause('npm', { name: 'typescript' }, commands), null);
  assert.equal(likelyCause('ports', { name: '0.0.0.0:3000' }, commands), null);
  assert.equal(likelyCause('path', { name: 'C:\\Users\\me\\.local\\bin' }, [{ command: 'setx PATH "%PATH%;C:\\Users\\me\\.local\\bin"' }]).command.startsWith('setx'), true);
});

test('pip inspect shows where a package came from, and undo says so', () => {
  const pkgs = parsePipInspect(fixture('pip-inspect.json'));
  assert.equal(pkgs.requests, '2.32.3');
  assert.equal(pkgs.mytool, '0.4.0 (from file:///C:/src/mytool, editable)');
  const steps = undoSuggestions({ collectors: { pip: { py: { added: [], removed: [], changed: [{ name: 'mytool', from: '0.3.0', to: pkgs.mytool }] } } } });
  assert.match(steps[0].command, /mytool==0\.3\.0$/);
  const steps2 = undoSuggestions({ collectors: { pip: { py: { added: [], removed: [], changed: [{ name: 'mytool', from: pkgs.mytool, to: '0.5' }] } } } });
  assert.match(steps2[0].command, /mytool==0\.4\.0$/);
  assert.match(steps2[0].note, /not PyPI/);
});

const diff = {
  before: '2026-12-10T10:00:00Z',
  after: '2026-12-10T10:03:00Z',
  totalChanges: 1,
  collectors: { npm: { added: [{ name: 'cowsay', version: '1.6.0' }], removed: [], changed: [] }, winget: { added: [], removed: [], changed: [] } },
  commands: [{ time: '2026-12-10T10:01:00Z', tool: 'Bash', command: 'npm install -g cowsay', risk: 'installs a global npm package' }],
};
const meta = { agent: 'Claude Code', agentVersion: '2.1.341', model: 'claude-opus-5-5', permissionMode: 'default', cwd: 'C:\\proj', os: '10.0.26100' };

test('session facts include model, permission mode, version and Windows build', () => {
  const facts = Object.fromEntries(sessionFacts(diff, meta));
  assert.equal(facts.Agent, 'Claude Code 2.1.341');
  assert.equal(facts.Model, 'claude-opus-5-5');
  assert.equal(facts['Permission mode'], 'default');
  assert.equal(facts.Windows, '10.0.26100');
});

test('markdown export has changes, cause, undo and timeline', () => {
  const md = renderMarkdown(diff, meta);
  assert.match(md, /## Global npm packages \(1\)/);
  assert.match(md, /Likely cause: the command at .* names "cowsay": `npm install -g cowsay`/);
  assert.match(md, /Undo \(by hand\): Check the package and its global npm prefix manually/);
  assert.match(md, /## Commands the agent ran \(1\)/);
  assert.match(md, /## Check coverage/);
});

test('HTML receipt has export buttons, timeline and safe embedded data', () => {
  const evil = structuredClone(diff);
  evil.commands[0].command = 'echo </script><script>alert(1)</script>';
  const html = renderReceipt(evil, meta);
  assert.match(html, /Copy as Markdown/);
  assert.match(html, /Download JSON/);
  assert.match(html, /Commands the agent ran/);
  assert.ok(!html.includes('</script><script>alert(1)'));
});

test('finishSession picks up logged commands and writes receipt.md', async () => {
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-details-'));
  const run = async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: {} });
  await startSession('d1', {}, { run, only: ['npm'] });
  await logActivity({ session_id: 'd1', cwd: '/p', tool_name: 'Bash', tool_input: { command: 'npm i -g x' }, permission_mode: 'plan' });
  const { diff: d, dir } = await finishSession('d1', { run, only: ['npm'] });
  assert.equal(d.commands.length, 1);
  assert.equal(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')).permissionMode, 'plan');
  assert.match(readFileSync(join(dir, 'receipt.md'), 'utf8'), /npm i -g x/);
});

test('dashboard lists sessions newest first, with search text and running ones', async () => {
  const { loadSessions, renderDashboard } = await import('../src/dashboard.js');
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-dash-'));
  const run = async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: {} });
  await startSession('old', { agent: 'Codex', cwd: 'C:\\a' }, { run, only: ['npm'] });
  await finishSession('old', { run: async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: { cowsay: { version: '1' } } }), only: ['npm'] });
  await new Promise((r) => setTimeout(r, 5));
  await startSession('new', { agent: 'Claude Code', cwd: 'C:\\b' }, { run, only: ['npm'] });
  const sessions = await loadSessions();
  assert.deepEqual(sessions.map((s) => s.id), ['new', 'old']);
  assert.equal(sessions[0].total, null, 'not finished yet');
  assert.equal(sessions[1].total, 1);
  assert.match(sessions[1].text, /cowsay/);
  const html = renderDashboard(sessions);
  assert.match(html, /Systrail sessions/);
  assert.ok(readFileSync(join(process.env.SYSTRAIL_HOME, 'index.html'), 'utf8').includes('Systrail sessions'), 'written on finish');
});

test('dashboard and archived receipts agree on review groups and Windows rotation counts', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { diffSnapshots } = await import('../src/diff.js');
  const { loadSessions, writeDashboard } = await import('../src/dashboard.js');
  const { decisionGroups } = await import('../src/decision-groups.js');
  const home = mkdtempSync(join(tmpdir(), 'systrail-review-'));
  const dir = join(home, 'sessions', 'rotation');
  mkdirSync(dir, { recursive: true });
  const snap = (id, mode) => ({
    createdAt: '2026-12-11T10:00:00Z',
    collectors: { services: { ok: true, data: { ['service_' + id]: 'Manual (Example_' + id + ')', TrustedInstaller: mode } } },
  });
  const diff = diffSnapshots(snap('1234a', 'Manual'), snap('3456b', 'Automatic'));
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: 'rotation', agent: 'Codex' }));
  writeFileSync(join(dir, 'diff.json'), JSON.stringify(diff));
  writeFileSync(join(dir, 'receipt.html'), '<html>Archived receipt</html>');
  const [session] = await loadSessions(home);
  assert.equal(session.total, 3);
  assert.equal(session.finding, 'Windows Modules Installer startup changed');
  const groups = decisionGroups(session.items);
  assert.equal(groups.filter(g => g.section === 'review').length, 1);
  assert.equal(groups.find(g => g.section === 'routine').records.length, 2);
  await writeDashboard(home);
  assert.match(readFileSync(join(home, 'sessions.js'), 'utf8'), /"archiveView":true/);
  assert.equal(readFileSync(join(dir, 'receipt.html'), 'utf8'), '<html>Archived receipt</html>');
  const report = readFileSync(join(dir, 'receipt-review.html'), 'utf8');
  assert.ok(report.includes(session.reviewKey));
  assert.match(report, /id="no-automatic-undo"/);
});

test('receipt keeps the dashboard wordmark and offers Ignore only for eligible source records', async () => {
  const { renderDashboard } = await import('../src/dashboard.js');
  const diff = {
    before: '2026-12-10T22:00:00Z', after: '2026-12-10T22:03:00Z', totalChanges: 2,
    collectors: {
      npm: { added: [{ name: 'cowsay', version: '1.6.0' }], removed: [], changed: [] },
      services: { added: [], removed: [], changed: [{ name: 'TrustedInstaller', from: 'Manual', to: 'Automatic' }] },
    },
  };
  const receipt = renderReceipt(diff, { id: 'navbar' });
  const dashboard = renderDashboard([]);
  for (const page of [receipt, dashboard]) {
    const header = page.slice(page.indexOf('<header class="bar">'), page.indexOf('</header>'));
    assert.match(header, /<a class="brand"[^>]+><svg class="wordmark"/);
    assert.match(header, /id="ignored-settings"/);
    assert.match(header, /id="ignored-list"/);
    assert.match(header, /<use href="#lucide-settings"/);
    const markup = page.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
    const symbols = new Set([...markup.matchAll(/<symbol id="([^"]+)"/g)].map(match => match[1]));
    for (const [, name] of markup.matchAll(/<use href="#([^"]+)"/g)) {
      assert.ok(symbols.has(name), 'Missing local icon ' + name);
    }
  }
  const view = receipt.split('<div id="decision-view">')[1].split('<div class="review-status">')[0];
  assert.equal((view.match(/class="ignore-record"/g) ?? []).length, 1);
  assert.match(view, /aria-label="Ignore cowsay/);
});

test('export then import into another home brings sessions and receipts back', async () => {
  const { exportSessions, importSessions } = await import('../src/transfer.js');
  const { writeFileSync, existsSync } = await import('node:fs');
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-exp-'));
  const run = async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: {} });
  await startSession('e1', { agent: 'Codex', cwd: 'C:\\a' }, { run, only: ['npm'] });
  await finishSession('e1', { run: async () => JSON.stringify({ path: join(tmpdir(), 'lib'), dependencies: { cowsay: { version: '1' } } }), only: ['npm'] });
  const bundle = await exportSessions();
  assert.equal(bundle.sessions.length, 1);
  const file = join(process.env.SYSTRAIL_HOME, 'export.json');
  writeFileSync(file, JSON.stringify(bundle));
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-imp-'));
  assert.deepEqual(await importSessions(file), { added: 1, skipped: 0 });
  assert.deepEqual(await importSessions(file), { added: 0, skipped: 1 });
  const receipt = readFileSync(join(process.env.SYSTRAIL_HOME, 'sessions', 'e1', 'receipt.html'), 'utf8');
  assert.match(receipt, /All sessions/);
  assert.match(readFileSync(join(process.env.SYSTRAIL_HOME, 'index.html'), 'utf8'), /"imported":true/);
  assert.ok(existsSync(join(process.env.SYSTRAIL_HOME, 'sessions', 'e1', 'receipt.md')));
});

test('auto-open can be turned off and on', async () => {
  const { readConfig, setConfig } = await import('../src/config.js');
  process.env.SYSTRAIL_HOME = mkdtempSync(join(tmpdir(), 'systrail-cfg-'));
  assert.equal((await readConfig()).autoOpen, true);
  await setConfig('autoOpen', false);
  assert.equal((await readConfig()).autoOpen, false);
});

test('import accepts a single receipt JSON', async () => {
  const { mkdtemp, writeFile, readdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = await mkdtemp(join(tmpdir(), 'systrail-imp-'));
  process.env.SYSTRAIL_HOME = home;
  const { importSessions } = await import('../src/transfer.js');
  const file = join(home, 'r.json');
  await writeFile(file, JSON.stringify({ meta: { id: 'abc', agent: 'Codex' }, diff: { before: 'x', totalChanges: 0, collectors: {} } }));
  await importSessions(file);
  const assert = (await import('node:assert/strict')).default;
  assert.deepEqual(await readdir(join(home, 'sessions')), ['abc']);
});

test('likely cause needs a whole word and prefers system-changing commands', async () => {
  const { likelyCause } = await import('../src/present.js');
  const assert = (await import('node:assert/strict')).default;
  const commands = [
    { command: 'npm install -g http-server', risk: 'installs a global npm package' },
    { command: 'sc.exe create DemoUpdater binPath= C:\\x\\updater.exe', risk: 'creates a service' },
    { command: 'reg add HKCU\\...\\Run /v DemoTray /d tray.exe', risk: 'adds a startup entry' },
    { command: 'npx http-server -p 8080', risk: null },
  ];
  assert.equal(likelyCause('path', { name: 'C:\\Users\\a\\.tools\\bin' }, commands), null);
  assert.equal(likelyCause('uninstall', { name: 'Demo Helper' }, commands), null);
  assert.equal(likelyCause('npm', { name: 'http-server' }, commands)?.command, commands[0].command);
});
