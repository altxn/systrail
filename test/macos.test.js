import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, copyFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';
import { parsePlist } from '../src/plist.js';
import { describeJob, collectLaunchd } from '../src/collectors/launchd.js';
import { collectApps } from '../src/collectors/apps.js';
import { collectShellRc, parseShellFile } from '../src/collectors/shellrc.js';
import { parseCrontab } from '../src/collectors/cron.js';
import { parseBrewList, parseTaps } from '../src/collectors/brew.js';
import { parseLsof, parsePorts } from '../src/collectors/ports.js';
import { collectMacPath } from '../src/collectors/path.js';
import { collectorsFor } from '../src/snapshot.js';
import { diffSnapshots } from '../src/diff.js';
import { undoSuggestions } from '../src/undo.js';
import { impactOf } from '../src/impact.js';
import { likelyCause, groupLabel, sessionFacts, changeRows } from '../src/present.js';
import { checkCommand, checkFile, guardDecision } from '../src/guard.js';
import { hookConfig } from '../src/hook.js';
import { searchPath } from '../src/platform.js';
import { renderReceipt } from '../src/receipt.js';

const fixture = (name) => new URL(`./fixtures/mac/${name}`, import.meta.url);
const snap = (platform, collectors) => ({
  schema: 1,
  platform: { os: platform },
  collectors: Object.fromEntries(Object.entries(collectors).map(([k, data]) => [k, { ok: true, data }])),
});

test('plist: binary and XML give the same values', async () => {
  const job = parsePlist(await readFile(fixture('homebrew.mxcl.ollama.plist')));
  assert.deepEqual(job.ProgramArguments, ['/opt/homebrew/opt/ollama/bin/ollama', 'serve']);
  assert.equal(job.RunAtLoad, true);
  const xml = parsePlist('<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>a &amp; b</string><key>StartInterval</key><integer>86400</integer><key>Disabled</key><false/><key>Args</key><array><string>x</string></array></dict></plist>');
  assert.deepEqual(xml, { Label: 'a & b', StartInterval: 86400, Disabled: false, Args: ['x'] });
  assert.throws(() => parsePlist('not a plist'));
});

test('launchd jobs are described in one line', () => {
  assert.equal(describeJob({ ProgramArguments: ['/opt/homebrew/opt/ollama/bin/ollama', 'serve'], RunAtLoad: true, KeepAlive: true }), '/opt/homebrew/opt/ollama/bin/ollama serve · at login · keeps running');
  assert.equal(describeJob({ Program: '/bin/sh', ProgramArguments: ['sh', '-c', 'backup now'], StartInterval: 86400 }), '/bin/sh -c "backup now" · every 1 day');
  assert.equal(describeJob({ ProgramArguments: ['/usr/local/bin/x'], RunAtLoad: true }, true), '/usr/local/bin/x · at startup');
  assert.match(describeJob({ ProgramArguments: ['/bin/tool', '--api-key', 'sk-proj-abcdefghijklmnopqrstuvwxyz123456'] }), /\[hidden [0-9a-f]{8}\]/);
});

test('launchd, apps, shell files and /etc/paths are read from disk', async () => {
  const home = await mkdtemp(join(tmpdir(), 'systrail-mac-home-'));
  const root = await mkdtemp(join(tmpdir(), 'systrail-mac-root-'));
  await mkdir(join(home, 'Library', 'LaunchAgents'), { recursive: true });
  await copyFile(fixture('homebrew.mxcl.ollama.plist'), join(home, 'Library', 'LaunchAgents', 'homebrew.mxcl.ollama.plist'));
  await writeFile(join(home, 'Library', 'LaunchAgents', 'broken.plist'), 'garbage');
  await mkdir(join(root, 'Applications', 'Ollama.app', 'Contents'), { recursive: true });
  await copyFile(fixture('Info.plist'), join(root, 'Applications', 'Ollama.app', 'Contents', 'Info.plist'));
  await mkdir(join(root, 'Applications', 'NoInfo.app'), { recursive: true });
  await writeFile(join(home, '.zshrc'), '# comment\nexport PATH="$HOME/.bun/bin:$PATH"\n\nexport OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz123456\n');
  await mkdir(join(root, 'etc', 'paths.d'), { recursive: true });
  await writeFile(join(root, 'etc', 'paths'), '/usr/local/bin\n/usr/bin\n/bin\n');
  await writeFile(join(root, 'etc', 'paths.d', '100-rvictl'), '/Library/Apple/usr/bin\n');

  const launchd = await collectLaunchd(null, { home, root, mac: true });
  assert.equal(launchd['~/Library/LaunchAgents']['homebrew.mxcl.ollama.plist'], '/opt/homebrew/opt/ollama/bin/ollama serve · at login · keeps running');
  assert.match(launchd['~/Library/LaunchAgents']['broken.plist'], /^unreadable file · fingerprint [0-9a-f]{8}$/);
  assert.equal(launchd['/Library/LaunchDaemons'], undefined);

  const apps = await collectApps(null, { home, root, mac: true });
  assert.deepEqual(apps['/Applications'], { 'Ollama.app': '0.5.1', 'NoInfo.app': '' });

  const rc = await collectShellRc(null, { home, root, mac: true });
  const lines = Object.keys(rc['~/.zshrc']);
  assert.equal(lines.length, 2);
  assert.ok(lines.includes('export PATH="$HOME/.bun/bin:$PATH"'));
  assert.ok(!lines.some((l) => l.includes('sk-proj')), 'secret must not be stored');

  assert.deepEqual(await collectMacPath({ root }), { '/etc/paths': ['/usr/local/bin', '/usr/bin', '/bin'], '/etc/paths.d/100-rvictl': ['/Library/Apple/usr/bin'] });
});

test('cron, brew and lsof output are parsed', async () => {
  assert.deepEqual(parseCrontab('# m h dom mon dow command\n0 2 * * * /bin/bash ~/backup.sh\n\n'), { '0 2 * * * /bin/bash ~/backup.sh': '' });
  assert.deepEqual(parseBrewList('git 2.47.1\nnode 22.1.0 23.3.0\n'), { git: '2.47.1', node: '22.1.0 23.3.0' });
  assert.deepEqual(parseTaps('oven-sh/bun\n'), { 'oven-sh/bun': '' });
  const ports = parsePorts(parseLsof(await readFile(fixture('lsof.txt'), 'utf8')));
  assert.deepEqual(ports, {
    '127.0.0.1:11434': 'ollama',
    '0.0.0.0:7000': 'ControlCenter',
    '::1:3000': 'node',
    '127.0.0.1:random (node)': 'node',
  });
});

test('each system runs only its own checks', () => {
  const mac = collectorsFor('darwin');
  for (const name of ['brew', 'apps', 'launchd', 'cron', 'shellrc', 'npm', 'pip', 'path', 'ports', 'hosts', 'githooks', 'agentconfig']) assert.ok(mac.includes(name), name);
  for (const name of ['winget', 'services', 'runkeys', 'defender', 'firewall', 'profile']) assert.ok(!mac.includes(name), name);
  const win = collectorsFor('win32');
  assert.ok(win.includes('runkeys') && !win.includes('launchd') && !win.includes('brew'));
});

test('a brew service on a Mac: diff, impact, likely cause, undo and receipt', () => {
  const before = snap('darwin', {
    brew: { formula: {}, cask: {}, tap: {} },
    launchd: { '~/Library/LaunchAgents': {} },
    cron: {},
    shellrc: { '~/.zshrc': {} },
    ports: {},
    pip: { '/opt/homebrew/bin/python3': {} },
  });
  const after = snap('darwin', {
    brew: { formula: { ollama: '0.5.1' }, cask: {}, tap: { 'oven-sh/bun': '' } },
    launchd: { '~/Library/LaunchAgents': { 'homebrew.mxcl.ollama.plist': '/opt/homebrew/opt/ollama/bin/ollama serve · at login · keeps running' } },
    cron: { '0 2 * * * /bin/bash ~/backup.sh': '' },
    shellrc: { '~/.zshrc': { 'export PATH="$HOME/.bun/bin:$PATH"': '' } },
    ports: { '127.0.0.1:11434': 'ollama' },
    pip: { '/opt/homebrew/bin/python3': { requests: '2.32.3' } },
  });
  const diff = diffSnapshots(before, after);
  assert.equal(diff.platform, 'darwin');
  assert.equal(diff.totalChanges, 7);

  assert.equal(impactOf('launchd', diff.collectors.launchd).level, 'high');
  assert.equal(impactOf('cron', diff.collectors.cron).level, 'high');
  assert.equal(impactOf('shellrc', diff.collectors.shellrc).level, 'high');
  assert.equal(impactOf('brew', diff.collectors.brew).level, 'medium', 'a new tap is medium');
  assert.equal(groupLabel('~/Library/LaunchAgents'), 'you · at login');
  assert.equal(groupLabel('/Library/LaunchDaemons'), 'system · runs as root');
  assert.equal(groupLabel('/opt/homebrew/bin/python3'), 'Homebrew Python');
  assert.equal(groupLabel('/usr/local/bin/python3'), '/usr/local/bin/python3');

  const commands = [
    { command: 'brew install ollama', risk: 'installs or removes software' },
    { command: 'brew services start ollama', risk: 'makes a program start by itself (brew services)' },
    { command: 'curl -fsSL https://bun.sh/install | bash', risk: 'downloads and runs a script from the internet' },
    { command: '(crontab -l; echo "0 2 * * * /bin/bash ~/backup.sh") | crontab -', risk: 'changes scheduled jobs (cron)' },
  ];
  const [job] = changeRows(diff.collectors.launchd);
  assert.equal(likelyCause('launchd', job, commands).command, 'brew services start ollama');
  assert.equal(likelyCause('shellrc', changeRows(diff.collectors.shellrc)[0], commands).command, 'curl -fsSL https://bun.sh/install | bash');
  assert.match(likelyCause('cron', changeRows(diff.collectors.cron)[0], commands).command, /crontab -$/);

  const steps = undoSuggestions(diff);
  const cmd = (collector) => steps.filter((s) => s.collector === collector).map((s) => s.command);
  assert.deepEqual(cmd('launchd'), ['brew services stop ollama']);
  assert.ok(cmd('brew').includes('brew uninstall ollama'));
  assert.ok(cmd('brew').includes('brew untap oven-sh/bun'));
  assert.deepEqual(cmd('cron'), ['crontab -e']);
  assert.deepEqual(cmd('shellrc'), ['open -e "$HOME/.zshrc"']);
  assert.deepEqual(cmd('ports'), ['pkill -x "ollama"']);
  assert.deepEqual(cmd('pip'), ['"/opt/homebrew/bin/python3" -m pip uninstall -y requests'], 'no PowerShell & on a Mac');

  const html = renderReceipt(diff, { agent: 'Claude Code', platform: 'darwin', os: '15.1' });
  assert.match(html, /run it yourself in Terminal/i);
  assert.match(html, /<dt>macOS<\/dt>|macOS/);
  assert.doesNotMatch(html, /where in Windows/);
});

test('newer Homebrew names its service files sh.brew.<name>.plist (seen in a real run)', () => {
  const diff = diffSnapshots(
    snap('darwin', { launchd: { '~/Library/LaunchAgents': {} } }),
    snap('darwin', { launchd: { '~/Library/LaunchAgents': { 'sh.brew.ollama.plist': '/opt/homebrew/opt/ollama/bin/ollama serve · at login · keeps running' } } }),
  );
  assert.deepEqual(undoSuggestions(diff).map((s) => s.command), ['brew services stop ollama']);
  const row = changeRows(diff.collectors.launchd)[0];
  assert.equal(likelyCause('launchd', row, [{ command: 'brew install ollama && brew services start ollama', risk: 'x' }]).command, 'brew install ollama && brew services start ollama');
});

test('a plain launchd job and system folders need sudo on a Mac', () => {
  const diff = diffSnapshots(
    snap('darwin', { launchd: { '~/Library/LaunchAgents': {}, '/Library/LaunchDaemons': {} } }),
    snap('darwin', { launchd: { '~/Library/LaunchAgents': { 'com.x.agent.plist': '/Users/a/x · at login' }, '/Library/LaunchDaemons': { 'com.x.daemon.plist': '/usr/local/bin/x · at startup' } } }),
  );
  const steps = undoSuggestions(diff);
  const agent = steps.find((s) => s.what.startsWith('com.x.agent'));
  const daemon = steps.find((s) => s.what.startsWith('com.x.daemon'));
  assert.equal(agent.command, 'launchctl bootout gui/$(id -u) "$HOME/Library/LaunchAgents/com.x.agent.plist"; rm "$HOME/Library/LaunchAgents/com.x.agent.plist"');
  assert.ok(!agent.admin);
  assert.equal(daemon.command, 'sudo launchctl bootout system "/Library/LaunchDaemons/com.x.daemon.plist"; sudo rm "/Library/LaunchDaemons/com.x.daemon.plist"');
  assert.equal(daemon.admin, 'sudo');
});

test('Windows diffs keep their PowerShell undo steps', () => {
  const diff = diffSnapshots(snap('win32', { ports: {} }), snap('win32', { ports: { '127.0.0.1:11434': 'ollama' } }));
  assert.deepEqual(undoSuggestions(diff).map((s) => s.command), ["Stop-Process -Name 'ollama'"]);
});

test('guard asks first for macOS commands and files', () => {
  assert.match(checkCommand('brew install ollama'), /installs/);
  assert.match(checkCommand('brew services start ollama'), /start by itself/);
  assert.match(checkCommand('launchctl load ~/Library/LaunchAgents/x.plist'), /launchd/);
  assert.match(checkCommand('(crontab -l; echo "* * * * * x") | crontab -'), /cron/);
  assert.match(checkCommand("echo 'export X=1' >> ~/.zshrc"), /shell startup/);
  assert.match(checkCommand('sudo installer -pkg x.pkg -target /'), /./);
  assert.match(checkCommand('xattr -dr com.apple.quarantine /Applications/X.app'), /warning/);
  assert.match(checkCommand('cat > ~/Library/LaunchAgents/com.user.backup.plist <<EOF'), /launchd/);
  assert.match(checkCommand('cp x.plist ~/Library/LaunchAgents/'), /launchd/);
  // Seen in a real run: only looking at the folder must not ask.
  assert.equal(checkCommand('ls -ld ~/notes ~/Backups ~/Library/LaunchAgents ~/.local/bin 2>&1'), null);
  for (const safe of ['brew list', 'brew info node', 'crontab -l', 'launchctl list', 'cat ~/.zshrc', 'defaults read com.apple.dock']) {
    assert.equal(checkCommand(safe), null, safe);
  }
  assert.match(checkFile('/Users/a/.zshrc'), /shell startup/);
  assert.match(checkFile('/Users/a/Library/LaunchAgents/x.plist'), /launchd/);
  assert.equal(checkFile('/Users/a/project/src/index.js'), null);
  const decision = guardDecision({ tool_name: 'Write', tool_input: { file_path: '/Users/a/.zprofile' } });
  assert.equal(decision.hookSpecificOutput.permissionDecision, 'ask');
});

test('hooks can name node by full path (Mac apps started from the Dock)', () => {
  const config = hookConfig('claude', { node: '/opt/homebrew/bin/node', bin: '/x/bin/systrail.js' });
  assert.equal(config.hooks.SessionStart[0].hooks[0].command, '"/opt/homebrew/bin/node" "/x/bin/systrail.js" hook start');
  assert.equal(hookConfig('claude', { bin: '/x/bin/systrail.js' }).hooks.SessionStart[0].hooks[0].command, 'node "/x/bin/systrail.js" hook start');
});

test('Homebrew folders are added to PATH on a Mac (not on Windows)', () => {
  const path = ['/usr/bin', '/bin'].join(delimiter);
  assert.equal(searchPath(path, 'win32'), path);
  const mac = searchPath(path, 'darwin').split(delimiter);
  assert.ok(mac.includes('/opt/homebrew/bin') && mac.includes('/usr/local/bin'));
  assert.equal(mac.filter((d) => d === '/usr/bin').length, 1);
});

test('session facts name the system', () => {
  const diff = { before: '2026-12-11T00:00:00Z', after: '2026-12-11T00:01:00Z' };
  assert.deepEqual(sessionFacts(diff, { os: '15.1', platform: 'darwin' }).pop(), ['macOS', '15.1']);
  assert.deepEqual(sessionFacts(diff, { os: '10.0.26100' }).pop(), ['Windows', '10.0.26100']);
});

test('shell file lines with secrets are hidden', () => {
  const lines = Object.keys(parseShellFile('export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789\nalias ll="ls -la"'));
  assert.ok(lines.includes('alias ll="ls -la"'));
  assert.ok(!lines.some((l) => l.includes('ghp_')));
});

test('codesign output is turned into a signer', async () => {
  const { parseCodesign, programTargets, describeProgram } = await import('../src/programs.js');
  assert.deepEqual(parseCodesign('SYSTRAIL-VERIFIED\nExecutable=/Applications/Ollama.app/Contents/MacOS/Ollama\nAuthority=Developer ID Application: Ollama Inc. (3MU9H2V9Y9)\nAuthority=Developer ID Certification Authority\nAuthority=Apple Root CA\n'), { status: 'Valid', signer: 'Ollama Inc. (3MU9H2V9Y9)' });
  assert.deepEqual(parseCodesign('SYSTRAIL-VERIFIED\nAuthority=Software Signing\n'), { status: 'Valid', signer: 'Apple' });
  // Seen on a real macOS 26 runner for /bin/echo.
  assert.deepEqual(parseCodesign('SYSTRAIL-VERIFIED\nAuthority=macOS Software Signing\n'), { status: 'Valid', signer: 'Apple' });
  assert.equal(parseCodesign('/tmp/x: code object is not signed at all').status, 'NotSigned');
  assert.equal(parseCodesign('SYSTRAIL-VERIFIED\nSignature=adhoc\n').status, 'AdHoc');
  assert.match(describeProgram({ path: '/opt/homebrew/bin/x', exists: true, status: 'AdHoc' }).text, /ad-hoc/);
  const diff = { collectors: { launchd: { '~/Library/LaunchAgents': { added: [{ name: 'homebrew.mxcl.ollama.plist', version: '/opt/homebrew/opt/ollama/bin/ollama serve · at login' }], removed: [], changed: [] } } } };
  assert.deepEqual(programTargets(diff), [{ key: 'launchd|~/Library/LaunchAgents|homebrew.mxcl.ollama.plist', collector: 'launchd', name: 'homebrew.mxcl.ollama.plist', command: '/opt/homebrew/opt/ollama/bin/ollama serve' }]);
});
