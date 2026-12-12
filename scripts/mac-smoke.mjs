// Takes real snapshots on macOS (used by GitHub Actions on a throwaway Mac) and fails if a
// check that should always work there fails. Then it makes a few harmless changes (a
// launchd job that is never loaded, a cron line, a ~/.zshrc line, a listening port),
// checks that the receipt finds each one, and removes them again.

import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { takeSnapshot } from '../src/snapshot.js';
import { diffSnapshots } from '../src/diff.js';
import { undoSuggestions } from '../src/undo.js';
import { renderReceipt } from '../src/receipt.js';
import { checkPrograms } from '../src/programs.js';
import { run } from '../src/run.js';

const MUST_WORK = ['npm', 'path', 'ports', 'hosts', 'gitconfig', 'githooks', 'agentconfig', 'brew', 'apps', 'launchd', 'cron', 'shellrc'];
let failed = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
};

const started = Date.now();
const before = await takeSnapshot({ cwd: process.cwd() });
for (const [name, c] of Object.entries(before.collectors)) {
  const size = c.ok ? Object.keys(c.data ?? {}).length : 0;
  console.log(`${c.ok ? 'ok  ' : MUST_WORK.includes(name) ? 'FAIL' : 'skip'} ${name.padEnd(11)} ${String(c.ms ?? '').padStart(6)} ms  ${c.ok ? `${size} entries` : c.error}`);
  if (MUST_WORK.includes(name) && !c.ok) failed++;
}
console.log(`snapshot ${Date.now() - started} ms, macOS ${before.platform.version}`);
check(Boolean(before.platform.version), 'macOS version found');
check(before.collectors.winget === undefined && before.collectors.services === undefined, 'Windows checks are not run');
check(Object.keys(before.collectors.brew?.data?.formula ?? {}).length > 0, 'Homebrew packages listed');
check(Object.keys(before.collectors.apps?.data?.['/Applications'] ?? {}).length > 0, 'apps listed', Object.entries(before.collectors.apps?.data?.['/Applications'] ?? {}).slice(0, 3).map((e) => e.join(' ')).join(', '));
check((before.collectors.path?.data?.['/etc/paths'] ?? []).length > 0, '/etc/paths read');
console.log('launchd:', JSON.stringify(before.collectors.launchd?.data).slice(0, 400));
console.log('ports:', JSON.stringify(before.collectors.ports?.data));

// ---- make harmless changes ----
const home = homedir();
const plist = join(home, 'Library', 'LaunchAgents', 'com.systrail.smoke.plist');
const zshrc = join(home, '.zshrc');
const oldZshrc = await readFile(zshrc, 'utf8').catch(() => null);
await mkdir(join(home, 'Library', 'LaunchAgents'), { recursive: true });
await writeFile(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>com.systrail.smoke</string>
<key>ProgramArguments</key><array><string>/bin/echo</string><string>systrail-smoke</string></array>
<key>RunAtLoad</key><true/></dict></plist>
`);
await writeFile(zshrc, `${oldZshrc ?? ''}\nexport PATH="$HOME/.systrail-smoke/bin:$PATH"\n`);
let cronOk = true;
try {
  execFileSync('sh', ['-c', '(crontab -l 2>/dev/null; echo "0 3 * * * /bin/echo systrail-smoke") | crontab -'], { timeout: 15000 });
} catch (err) {
  cronOk = false;
  console.log(`skip cron: could not write a crontab here (${err.message.split('\n')[0]})`);
}
const server = createServer().listen(47123, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

const after = await takeSnapshot({ cwd: process.cwd() });
server.close();
const diff = diffSnapshots(before, after);
diff.programs = await checkPrograms(diff, run);
const steps = undoSuggestions(diff);
console.log('diff:', JSON.stringify(diff.collectors, null, 1).slice(0, 3000));
console.log('programs:', JSON.stringify(diff.programs));
console.log('undo:', JSON.stringify(steps, null, 1));

const added = (name, group) => {
  const c = group ? diff.collectors[name]?.[group] : diff.collectors[name];
  return (c?.added ?? []).map((a) => a.name ?? a);
};
check(added('launchd', '~/Library/LaunchAgents').includes('com.systrail.smoke.plist'), 'new launchd job found');
check(added('shellrc', '~/.zshrc').includes('export PATH="$HOME/.systrail-smoke/bin:$PATH"'), 'new ~/.zshrc line found');
if (cronOk) check(added('cron').includes('0 3 * * * /bin/echo systrail-smoke'), 'new cron line found');
check(added('ports').includes('127.0.0.1:47123'), 'new listening port found', JSON.stringify(diff.collectors.ports));
const program = diff.programs?.['launchd|~/Library/LaunchAgents|com.systrail.smoke.plist'];
check(program?.exists && program.signer === 'Apple' && program.status === 'Valid', 'program signature read with codesign', JSON.stringify(program));
check(steps.some((s) => s.command?.startsWith('launchctl bootout gui/$(id -u)')), 'launchd undo step');
const html = renderReceipt(diff, { agent: 'Claude Code', platform: 'darwin', os: after.platform.version });
check(html.includes('in Terminal') && html.includes('macOS'), 'receipt uses macOS wording');
await writeFile('mac-smoke-receipt.html', html);

// ---- clean up ----
await rm(plist, { force: true });
if (oldZshrc === null) await rm(zshrc, { force: true });
else await writeFile(zshrc, oldZshrc);
if (cronOk) execFileSync('sh', ['-c', 'crontab -l | grep -v systrail-smoke | crontab -']);

console.log(`total ${Date.now() - started} ms`);
process.exit(failed ? 1 : 0);
