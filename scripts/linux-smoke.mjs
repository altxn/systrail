// Takes real snapshots on Linux (used by GitHub Actions on a throwaway Ubuntu machine) and
// fails if a check that should always work there fails. Then it makes harmless changes
// (systemd units that are never started, an autostart entry, cron lines, a ~/.bashrc
// line, a software source that is never used, a system account, a listening port and a
// pipx tool where pipx exists), checks that the receipt finds each one, and removes them
// again. Needs passwordless sudo.

import { mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { takeSnapshot } from '../src/snapshot.js';
import { diffSnapshots } from '../src/diff.js';
import { undoSuggestions } from '../src/undo.js';
import { renderReceipt } from '../src/receipt.js';
import { checkPrograms } from '../src/programs.js';
import { impactOf } from '../src/impact.js';
import { run } from '../src/run.js';

const MUST_WORK = ['npm', 'pytools', 'path', 'ports', 'hosts', 'gitconfig', 'githooks', 'agentconfig', 'apt', 'snap', 'env', 'systemd', 'autostart', 'cron', 'shellrc', 'accounts', 'pip', 'brew'];
let failed = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
};
const sh = (cmd) => execFileSync('sh', ['-c', cmd], { stdio: ['ignore', 'pipe', 'inherit'], timeout: 30000 }).toString();

const started = Date.now();
const before = await takeSnapshot({ cwd: process.cwd() });
for (const [name, c] of Object.entries(before.collectors)) {
  const size = c.ok ? Object.keys(c.data ?? {}).length : 0;
  console.log(`${c.ok ? 'ok  ' : MUST_WORK.includes(name) ? 'FAIL' : 'skip'} ${name.padEnd(11)} ${String(c.ms ?? '').padStart(6)} ms  ${c.ok ? `${size} entries` : c.error}`);
  if (MUST_WORK.includes(name) && !c.ok) failed++;
}
console.log(`snapshot ${Date.now() - started} ms, ${before.platform.version}`);
check(Boolean(before.platform.version), 'distribution found');
check(before.collectors.winget === undefined && before.collectors.launchd === undefined, 'Windows and Mac checks are not run');
check(Object.keys(before.collectors.apt?.data?.package ?? {}).length > 100, 'apt packages listed', `${Object.keys(before.collectors.apt?.data?.package ?? {}).length}`);
check(Object.keys(before.collectors.accounts?.data?.users ?? {}).includes('root'), 'accounts listed');
console.log('systemd:', JSON.stringify(before.collectors.systemd?.data).slice(0, 500));
console.log('ports:', JSON.stringify(before.collectors.ports?.data));
console.log('cron:', JSON.stringify(before.collectors.cron?.data).slice(0, 300));

// ---- make harmless changes ----
const home = homedir();
const userUnits = join(home, '.config', 'systemd', 'user');
const bashrc = join(home, '.bashrc');
const oldBashrc = await readFile(bashrc, 'utf8').catch(() => null);
await mkdir(join(userUnits, 'default.target.wants'), { recursive: true });
await writeFile(join(userUnits, 'systrail-smoke.service'), '[Service]\nExecStart=/bin/echo systrail-smoke\n');
await symlink('../systrail-smoke.service', join(userUnits, 'default.target.wants', 'systrail-smoke.service')).catch(() => {});
await mkdir(join(home, '.config', 'autostart'), { recursive: true });
await writeFile(join(home, '.config', 'autostart', 'systrail-smoke.desktop'), '[Desktop Entry]\nType=Application\nExec=/bin/echo systrail-smoke\n');
await writeFile(bashrc, `${oldBashrc ?? ''}\nexport PATH="$HOME/.systrail-smoke/bin:$PATH"\n`);
let cronOk = true;
try {
  sh('(crontab -l 2>/dev/null; echo "0 3 * * * /bin/echo systrail-smoke") | crontab -');
} catch {
  cronOk = false;
  console.log('skip user cron: crontab is not installed here');
}
sh(`printf '[Service]\\nExecStart=/bin/echo systrail-smoke\\nUser=nobody\\n' | sudo tee /etc/systemd/system/systrail-smoke.service >/dev/null`);
sh(`echo '0 4 * * * root /bin/echo systrail-smoke' | sudo tee /etc/cron.d/systrail-smoke >/dev/null`);
sh(`echo 'deb http://example.invalid/systrail-smoke stable main' | sudo tee /etc/apt/sources.list.d/systrail-smoke.list >/dev/null`);
sh('sudo useradd --system --no-create-home --shell /usr/sbin/nologin systrail-smoke');
// A Python tool from PyPI, only where pipx is installed (it is on GitHub's Ubuntu machines).
let pipxOk = false;
try {
  sh('pipx install pyjokes >/dev/null 2>&1');
  pipxOk = true;
} catch {
  console.log('skip pipx: not installed here or no network');
}
const server = createServer().listen(8765, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const after = await takeSnapshot({ cwd: process.cwd() });
server.close();
const diff = diffSnapshots(before, after);
diff.programs = await checkPrograms(diff, run);
const steps = undoSuggestions(diff);
console.log('diff:', JSON.stringify(Object.fromEntries(Object.entries(diff.collectors).filter(([, c]) => JSON.stringify(c).includes('"name"'))), null, 1).slice(0, 4000));
console.log('programs:', JSON.stringify(diff.programs));
console.log('undo:', JSON.stringify(steps, null, 1));

const added = (name, group) => {
  const c = group ? diff.collectors[name]?.[group] : diff.collectors[name];
  return (c?.added ?? []).map((a) => a.name ?? a);
};
check(added('systemd', '~/.config/systemd/user').includes('systrail-smoke.service'), 'new user service found');
check(added('systemd', '~/.config/systemd/user').includes('default.target.wants/systrail-smoke.service'), 'enabled user service found');
check(added('systemd', '/etc/systemd/system').includes('systrail-smoke.service'), 'new system service found');
check(added('autostart', '~/.config/autostart').includes('systrail-smoke.desktop'), 'new desktop autostart found');
check(added('shellrc', '~/.bashrc').includes('export PATH="$HOME/.systrail-smoke/bin:$PATH"'), 'new ~/.bashrc line found');
if (cronOk) check(added('cron').includes('0 3 * * * /bin/echo systrail-smoke'), 'new user cron line found');
check(added('cron').includes('/etc/cron.d/systrail-smoke: 0 4 * * * root /bin/echo systrail-smoke'), 'new system cron line found');
check(added('apt', 'source').some((s) => s.includes('systrail-smoke')), 'new apt source found');
check(impactOf('apt', diff.collectors.apt)?.level === 'medium', 'new apt source is medium impact');
check(added('accounts', 'users').includes('systrail-smoke'), 'new system account found');
if (pipxOk) check(added('pytools', 'pipx').includes('pyjokes') && steps.some((s) => s.command === 'pipx uninstall pyjokes'), 'new pipx tool found', JSON.stringify(diff.collectors.pytools));
check(added('ports').includes('127.0.0.1:8765'), 'new listening port found', JSON.stringify(diff.collectors.ports));
const program = diff.programs?.['systemd|/etc/systemd/system|systrail-smoke.service'];
check(program?.status === 'Package' && /coreutils$/.test(program.signer), 'program owner read with dpkg', JSON.stringify(program));
check(steps.some((s) => s.command === 'sudo systemctl disable --now systrail-smoke.service; sudo rm "/etc/systemd/system/systrail-smoke.service"'), 'systemd undo step');
check(steps.some((s) => s.command === 'sudo userdel systrail-smoke'), 'account undo step');
const html = renderReceipt(diff, { agent: 'Claude Code', platform: 'linux', os: after.platform.version });
check(html.includes('in Terminal') && html.includes('Linux'), 'receipt uses Linux wording');
await writeFile('linux-smoke-receipt.html', html);

// ---- clean up ----
await rm(join(userUnits, 'default.target.wants', 'systrail-smoke.service'), { force: true });
await rm(join(userUnits, 'systrail-smoke.service'), { force: true });
await rm(join(home, '.config', 'autostart', 'systrail-smoke.desktop'), { force: true });
if (oldBashrc === null) await rm(bashrc, { force: true });
else await writeFile(bashrc, oldBashrc);
if (cronOk) sh('crontab -l | grep -v systrail-smoke | crontab - || true');
sh('sudo rm -f /etc/systemd/system/systrail-smoke.service /etc/cron.d/systrail-smoke /etc/apt/sources.list.d/systrail-smoke.list');
sh('sudo userdel systrail-smoke');
if (pipxOk) sh('pipx uninstall pyjokes >/dev/null 2>&1 || true');

console.log(`total ${Date.now() - started} ms`);
process.exit(failed ? 1 : 0);
