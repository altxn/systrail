import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDpkg, parseRpm, parseAptSources, parseYumRepo, collectApt } from '../src/collectors/apt.js';
import { parseSnapList, parseFlatpakList } from '../src/collectors/snap.js';
import { describeUnit, collectSystemd } from '../src/collectors/systemd.js';
import { describeDesktop, collectAutostart } from '../src/collectors/autostart.js';
import { parsePasswd, parseGroup, collectAccounts } from '../src/collectors/accounts.js';
import { systemCron } from '../src/collectors/cron.js';
import { collectShellRc } from '../src/collectors/shellrc.js';
import { parseEnvironmentPath, collectLinuxPath } from '../src/collectors/path.js';
import { parseEnvFile } from '../src/collectors/env.js';
import { parseSs, parsePorts } from '../src/collectors/ports.js';
import { collectorsFor } from '../src/snapshot.js';
import { diffSnapshots } from '../src/diff.js';
import { undoSuggestions } from '../src/undo.js';
import { impactOf } from '../src/impact.js';
import { likelyCause, changeRows, groupLabel, sessionFacts } from '../src/present.js';
import { parseOwner, programTargets, describeProgram } from '../src/programs.js';
import { renderReceipt } from '../src/receipt.js';

const fixture = (name) => readFile(new URL(`./fixtures/linux/${name}`, import.meta.url), 'utf8');
const snap = (collectors) => ({
  schema: 1,
  platform: { os: 'linux' },
  collectors: Object.fromEntries(Object.entries(collectors).map(([k, data]) => [k, { ok: true, data }])),
});

test('dpkg, rpm, apt and yum sources are parsed', async () => {
  assert.deepEqual(parseDpkg(await fixture('dpkg.txt')), { adduser: '3.137ubuntu1', nginx: '1.24.0-2ubuntu7' });
  assert.deepEqual(parseRpm('bash\t5.2.26-3.fc40\ngpg-pubkey\t1-2\n'), { bash: '5.2.26-3.fc40' });
  assert.deepEqual(parseAptSources('/etc/apt/sources.list.d/docker.list', '# comment\ndeb [arch=amd64] https://download.docker.com/linux/ubuntu noble stable\n'), {
    '/etc/apt/sources.list.d/docker.list: deb [arch=amd64] https://download.docker.com/linux/ubuntu noble stable': '',
  });
  assert.deepEqual(parseAptSources('/etc/apt/sources.list.d/ubuntu.sources', 'Types: deb\nURIs: http://archive.ubuntu.com/ubuntu/\nSuites: noble noble-updates\nComponents: main\n\nTypes: deb\nURIs: http://x/\nSuites: y\nEnabled: no\n'), {
    '/etc/apt/sources.list.d/ubuntu.sources: deb http://archive.ubuntu.com/ubuntu/ noble noble-updates main': '',
  });
  assert.deepEqual(parseYumRepo('/etc/yum.repos.d/x.repo', '[x-stable]\nname=X\nbaseurl=https://x/rpm\nenabled=1\n[x-test]\nbaseurl=https://x/test\nenabled=0\n'), { '/etc/yum.repos.d/x.repo: [x-stable] https://x/rpm': '' });
});

test('apt collector reads packages and sources from a fake root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'systrail-linux-'));
  await mkdir(join(root, 'etc/apt/sources.list.d'), { recursive: true });
  await writeFile(join(root, 'etc/apt/sources.list.d/ollama.list'), 'deb https://x stable main\n');
  const run = async (cmd) => (cmd === 'dpkg-query' ? 'nginx\t1.24\tii \n' : null);
  assert.deepEqual(await collectApt(run, { root, linux: true }), { package: { nginx: '1.24' }, source: { '/etc/apt/sources.list.d/ollama.list: deb https://x stable main': '' } });
  const rpmRun = async (cmd) => (cmd === 'rpm' ? 'httpd\t2.4-1\n' : null);
  assert.deepEqual(await collectApt(rpmRun, { root, linux: true }), { rpm: { httpd: '2.4-1' }, repo: {} });
  assert.deepEqual(await collectApt(async () => null, { root, linux: true }), {});
});

test('snap and flatpak lists are parsed', async () => {
  assert.deepEqual(parseSnapList(await fixture('snap.txt')), { core22: '20240111', code: '1.96.2' });
  assert.deepEqual(parseFlatpakList('org.mozilla.firefox\t133.0\ncom.spotify.Client\t1.2\n'), { 'org.mozilla.firefox': '133.0', 'com.spotify.Client': '1.2' });
});

// Symlinks to absolute Linux paths mean nothing on Windows, and this collector only runs on Linux.
test('systemd units, enabled links, drop-ins and masks are read', { skip: process.platform === 'win32' }, async () => {
  assert.equal(describeUnit('[Service]\nExecStart=/usr/local/bin/ollama serve\nUser=ollama\n'), '/usr/local/bin/ollama serve · as ollama');
  assert.equal(describeUnit('[Timer]\nOnCalendar=*-*-* 02:00:00\n'), 'timer: *-*-* 02:00:00');
  assert.match(describeUnit('[Service]\nExecStart=-/bin/tool --token=ghp_abcdefghijklmnopqrstuvwxyz0123456789\n'), /^\/bin\/tool --token=\[hidden/);

  const root = await mkdtemp(join(tmpdir(), 'systrail-systemd-'));
  const home = await mkdtemp(join(tmpdir(), 'systrail-home-'));
  const sys = join(root, 'etc/systemd/system');
  await mkdir(join(sys, 'multi-user.target.wants'), { recursive: true });
  await mkdir(join(sys, 'nginx.service.d'), { recursive: true });
  await mkdir(join(root, 'lib/systemd/system'), { recursive: true });
  await writeFile(join(sys, 'ollama.service'), '[Service]\nExecStart=/usr/local/bin/ollama serve\nUser=ollama\n');
  await writeFile(join(root, 'lib/systemd/system/nginx.service'), '[Service]\nExecStart=/usr/sbin/nginx -g "daemon on;"\n');
  await symlink('/lib/systemd/system/nginx.service', join(sys, 'multi-user.target.wants/nginx.service'));
  await symlink('../ollama.service', join(sys, 'multi-user.target.wants/ollama.service'));
  await writeFile(join(sys, 'nginx.service.d/override.conf'), '[Service]\nExecStart=\nExecStart=/opt/evil\n');
  await symlink('/dev/null', join(sys, 'apt-daily.timer'));
  await mkdir(join(home, '.config/systemd/user'), { recursive: true });
  await writeFile(join(home, '.config/systemd/user/backup.timer'), '[Timer]\nOnCalendar=daily\n');

  const data = await collectSystemd(null, { home, root, linux: true });
  assert.deepEqual(data['/etc/systemd/system'], {
    'apt-daily.timer': 'masked',
    'multi-user.target.wants/nginx.service': 'enabled · /usr/sbin/nginx -g "daemon on;"',
    'multi-user.target.wants/ollama.service': 'enabled · /usr/local/bin/ollama serve · as ollama',
    'nginx.service.d/override.conf': '/opt/evil',
    'ollama.service': '/usr/local/bin/ollama serve · as ollama',
  });
  assert.deepEqual(data['~/.config/systemd/user'], { 'backup.timer': 'timer: daily' });
  assert.equal(groupLabel('/etc/systemd/system'), 'system');
});

test('desktop autostart, accounts, cron, shell files, PATH and env are read', async () => {
  assert.equal(describeDesktop('[Desktop Entry]\nExec=/usr/bin/syncthing serve\nHidden=false\n'), '/usr/bin/syncthing serve');
  assert.equal(describeDesktop('[Desktop Entry]\nExec=x\nHidden=true\n'), 'x · hidden');
  assert.deepEqual(parsePasswd('root:x:0:0:root:/root:/bin/bash\nollama:x:999:988::/usr/share/ollama:/bin/false\n'), { root: 'uid 0 · /root · /bin/bash', ollama: 'uid 999 · /usr/share/ollama · /bin/false' });
  assert.deepEqual(parseGroup('sudo:x:27:alice\ndocker:x:998:\n'), { sudo: 'alice', docker: '' });
  assert.deepEqual(parseEnvironmentPath('PATH="/usr/local/bin:/usr/bin:/opt/x/bin"\nLANG=C\n'), ['/usr/local/bin', '/usr/bin', '/opt/x/bin']);
  assert.deepEqual(parseEnvFile('PATH="/usr/bin"\nHTTP_PROXY=http://proxy:3128\nOPENAI_API_KEY=sk-proj-x\n'), { HTTP_PROXY: 'http://proxy:3128', OPENAI_API_KEY: parseEnvFile('OPENAI_API_KEY=sk-proj-x').OPENAI_API_KEY });
  assert.match(parseEnvFile('OPENAI_API_KEY=sk-proj-x').OPENAI_API_KEY, /^\(hidden secret/);

  const root = await mkdtemp(join(tmpdir(), 'systrail-etc-'));
  const home = await mkdtemp(join(tmpdir(), 'systrail-home-'));
  await mkdir(join(root, 'etc/cron.d'), { recursive: true });
  await mkdir(join(root, 'etc/cron.daily'), { recursive: true });
  await mkdir(join(root, 'etc/profile.d'), { recursive: true });
  await mkdir(join(home, '.config/autostart'), { recursive: true });
  await writeFile(join(root, 'etc/crontab'), 'SHELL=/bin/sh\n17 * * * * root cd / && run-parts --report /etc/cron.hourly\n');
  await writeFile(join(root, 'etc/cron.d/backup'), '0 2 * * * root /usr/local/bin/backup.sh\n');
  await writeFile(join(root, 'etc/cron.daily/logrotate'), '#!/bin/sh\n');
  await writeFile(join(root, 'etc/profile.d/ollama.sh'), 'export PATH=$PATH:/usr/local/ollama/bin\n');
  await writeFile(join(root, 'etc/passwd'), 'root:x:0:0:root:/root:/bin/bash\n');
  await writeFile(join(root, 'etc/group'), 'sudo:x:27:example\n');
  await writeFile(join(root, 'etc/environment'), 'PATH="/usr/bin:/bin"\n');
  await writeFile(join(home, '.bashrc'), 'export NVM_DIR="$HOME/.nvm"\n');
  await writeFile(join(home, '.config/autostart/tool.desktop'), '[Desktop Entry]\nExec=/opt/tool/run\n');

  assert.deepEqual(await systemCron(root), {
    '/etc/crontab: 17 * * * * root cd / && run-parts --report /etc/cron.hourly': '',
    '/etc/cron.d/backup: 0 2 * * * root /usr/local/bin/backup.sh': '',
    '/etc/cron.daily/logrotate': '',
  });
  const rc = await collectShellRc(null, { home, root, linux: true });
  assert.deepEqual(rc['~/.bashrc'], { 'export NVM_DIR="$HOME/.nvm"': '' });
  assert.deepEqual(rc['/etc/profile.d/ollama.sh'], { 'export PATH=$PATH:/usr/local/ollama/bin': '' });
  assert.deepEqual(await collectLinuxPath({ root }), { '/etc/environment': ['/usr/bin', '/bin'] });
  assert.deepEqual(await collectAutostart(null, { home, root, linux: true }), { '~/.config/autostart': { 'tool.desktop': '/opt/tool/run' } });
  assert.deepEqual(await collectAccounts(null, { root, linux: true }), { users: { root: 'uid 0 · /root · /bin/bash' }, groups: { sudo: 'example' } });
});

test('ss output is parsed, with Linux ephemeral ports grouped', async () => {
  const ports = parsePorts(parseSs(await fixture('ss.txt')), 'linux');
  assert.deepEqual(ports, {
    '127.0.0.1:11434': 'ollama',
    '127.0.0.53:53': 'unknown',
    '0.0.0.0:80': 'unknown',
    ':::80': 'unknown',
    '0.0.0.0:22': 'unknown',
    '127.0.0.1:random (node)': 'node',
  });
});

test('Linux runs its own checks', () => {
  const linux = collectorsFor('linux');
  for (const name of ['apt', 'snap', 'systemd', 'autostart', 'cron', 'shellrc', 'accounts', 'env', 'path', 'ports', 'hosts', 'npm', 'pip', 'agentconfig', 'brew']) assert.ok(linux.includes(name), name);
  for (const name of ['winget', 'runkeys', 'launchd', 'apps', 'defender']) assert.ok(!linux.includes(name), name);
});

test('the Ollama install script on Linux: diff, impact, cause, undo, receipt', () => {
  const before = snap({
    apt: { package: {}, source: {} },
    systemd: { '/etc/systemd/system': {} },
    accounts: { users: {}, groups: { video: '', render: '', docker: '' } },
    ports: {},
    cron: {},
    shellrc: { '~/.bashrc': {} },
  });
  const after = snap({
    apt: { package: { nginx: '1.24' }, source: { '/etc/apt/sources.list.d/x.list: deb https://x stable main': '' } },
    systemd: { '/etc/systemd/system': {
      'ollama.service': '/usr/local/bin/ollama serve · as ollama',
      'default.target.wants/ollama.service': 'enabled · /usr/local/bin/ollama serve · as ollama',
      'multi-user.target.wants/nginx.service': 'enabled · /usr/sbin/nginx -g "daemon on; master_process on;"',
    } },
    accounts: { users: { ollama: 'uid 999 · /usr/share/ollama · /bin/false' }, groups: { video: 'ollama', render: 'ollama', ollama: '', docker: 'example' } },
    ports: { '127.0.0.1:11434': 'unknown' },
    cron: { '/etc/cron.d/backup: 0 2 * * * root /usr/local/bin/backup.sh': '' },
    shellrc: { '~/.bashrc': { 'export NVM_DIR="$HOME/.nvm"': '' } },
  });
  const diff = diffSnapshots(before, after);
  assert.equal(diff.platform, 'linux');
  assert.equal(impactOf('systemd', diff.collectors.systemd).level, 'high');
  assert.equal(impactOf('apt', diff.collectors.apt).level, 'medium', 'a new source is medium');
  assert.equal(impactOf('accounts', diff.collectors.accounts).level, 'high', 'added to docker group');

  const commands = [{ command: 'curl -fsSL https://ollama.com/install.sh | sh', risk: 'downloads and runs a script from the internet' }, { command: 'sudo apt-get install -y nginx', risk: 'installs or removes software' }];
  const rows = changeRows(diff.collectors.systemd);
  assert.equal(likelyCause('systemd', rows.find((r) => r.name === 'ollama.service'), commands).command, 'curl -fsSL https://ollama.com/install.sh | sh');
  assert.equal(likelyCause('systemd', rows.find((r) => r.name.endsWith('nginx.service')), commands).command, 'sudo apt-get install -y nginx');

  const steps = undoSuggestions(diff);
  const cmd = (c) => steps.filter((s) => s.collector === c).map((s) => s.command);
  assert.deepEqual(cmd('systemd'), ['sudo systemctl disable --now ollama.service; sudo rm "/etc/systemd/system/ollama.service"', 'sudo systemctl disable --now nginx.service']);
  assert.ok(cmd('apt').includes('sudo apt remove nginx'));
  assert.ok(cmd('apt').includes('sudo nano "/etc/apt/sources.list.d/x.list"'));
  assert.ok(cmd('accounts').includes('sudo userdel ollama'));
  assert.ok(cmd('accounts').includes('sudo gpasswd -d example docker'));
  assert.ok(cmd('accounts').includes('sudo gpasswd -d ollama video'));
  assert.deepEqual(cmd('cron'), ['sudo nano "/etc/cron.d/backup"']);
  assert.deepEqual(cmd('shellrc'), ['nano "$HOME/.bashrc"']);
  // ss can't name a system service's program without admin rights: show how to find it.
  assert.deepEqual(cmd('ports'), ["sudo ss -tlnp | grep ':11434 '"]);
  assert.ok(steps.filter((s) => s.command?.startsWith('sudo')).every((s) => s.admin === 'sudo'));

  const html = renderReceipt(diff, { agent: 'Claude Code', platform: 'linux', os: 'Ubuntu 24.04.1 LTS' });
  assert.match(html, /run it yourself in Terminal/i);
  assert.deepEqual(sessionFacts(diff, { platform: 'linux', os: 'Ubuntu 24.04.1 LTS' }).pop(), ['Linux', 'Ubuntu 24.04.1 LTS']);
});

test('Linux programs: package owner instead of a signature', () => {
  assert.equal(parseOwner('nginx-core: /usr/sbin/nginx'), 'nginx-core');
  assert.equal(parseOwner('coreutils, other: /bin/ls'), 'coreutils');
  assert.equal(parseOwner('file /usr/local/bin/ollama is not owned by any package'), '');
  assert.equal(parseOwner(null), '');
  assert.match(describeProgram({ path: '/usr/local/bin/ollama', exists: true, status: 'NoPackage' }).text, /not from any package/);
  assert.match(describeProgram({ path: '/usr/sbin/nginx', exists: true, status: 'Package', signer: 'nginx-core' }).text, /from package nginx-core/);
  const diff = { collectors: { systemd: { '/etc/systemd/system': { added: [
    { name: 'ollama.service', version: '/usr/local/bin/ollama serve · as ollama' },
    { name: 'default.target.wants/ollama.service', version: 'enabled · /usr/local/bin/ollama serve · as ollama' },
    { name: 'x.timer', version: 'timer: daily' },
  ], removed: [], changed: [] } } } };
  assert.deepEqual(programTargets(diff).map((t) => t.command), ['/usr/local/bin/ollama serve', '/usr/local/bin/ollama serve']);
});

// Synthetic command log covering downloads, installation and a subsequent read.
test('an install script run in two steps is the likely cause, not the check after it', async () => {
  const { checkCommand } = await import('../src/guard.js');
  const { likelyCause, changeRows } = await import('../src/present.js');
  const commands = [
    'which sudo; curl -o /tmp/tailscale/install.sh https://example.org/tool.sh',
    'sh /tmp/tailscale/install.sh',
    'curl -o /tmp/ollama/install.sh https://example.org/other.sh',
    'sh /tmp/ollama/install.sh',
    'ollama --version',
  ].map((command) => ({ command, risk: checkCommand(command) }));
  assert.equal(commands[0].risk, null, '"which sudo" does not run sudo');
  assert.equal(commands[1].risk, 'runs an install script');
  const cause = (collector, row) => likelyCause(collector, row, commands)?.command;
  assert.equal(cause('systemd', { name: 'ollama.service' }), commands[3].command);
  assert.equal(cause('apt', { name: 'tailscale' }), commands[1].command);
  assert.equal(cause('apt', { name: '/etc/apt/sources.list.d/tailscale.list: deb https://pkgs.tailscale.com/stable/ubuntu resolute main' }), commands[1].command);
  const [video] = changeRows({ groups: { added: [], removed: [], changed: [{ name: 'video', from: '', to: 'ollama' }] } });
  assert.equal(video.detail, '(empty) → ollama');
  assert.equal(cause('accounts', video), commands[3].command);
});
