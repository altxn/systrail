// Takes a real snapshot on Windows (used by GitHub Actions) and fails if a collector that
// should always work there fails. choco, scoop, winget and pip may be missing on a runner,
// and Defender exclusions need an Administrator, so those are only reported.

import { takeSnapshot } from '../src/snapshot.js';
import { STARTUP_FOLDERS } from '../src/collectors/runkeys.js';

const MUST_WORK = ['npm', 'uninstall', 'path', 'env', 'services', 'tasks', 'ports', 'runkeys', 'profile', 'hosts', 'firewall', 'gitconfig'];

const started = Date.now();
const snapshot = await takeSnapshot();
let failed = 0;
for (const [name, c] of Object.entries(snapshot.collectors)) {
  const must = MUST_WORK.includes(name);
  const size = c.ok ? Object.keys(c.data ?? {}).length : 0;
  console.log(`${c.ok ? 'ok  ' : must ? 'FAIL' : 'skip'} ${name.padEnd(10)} ${String(c.ms ?? '').padStart(6)} ms  ${c.ok ? `${size} entries` : c.error}`);
  if (must && !c.ok) failed++;
}
// The Startup folder check is optional inside runkeys (a failure is swallowed), so check it here.
const runkeys = snapshot.collectors.runkeys?.data ?? {};
for (const folder of Object.values(STARTUP_FOLDERS)) {
  const found = folder in runkeys;
  console.log(`${found ? 'ok  ' : 'FAIL'} startup    ${folder} ${found ? JSON.stringify(runkeys[folder]) : 'missing'}`);
  if (!found) failed++;
}
console.log(`total ${Date.now() - started} ms`);

// A firewall rule with a port must show its port and networks. The runner is an
// Administrator, so the rule can be added and removed again.
const { execFileSync } = await import('node:child_process');
const ps = (command) => execFileSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8' });
const RULE = 'Systrail smoke 8765';
try {
  ps(`New-NetFirewallRule -DisplayName '${RULE}' -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Private | Out-Null`);
  const t = Date.now();
  const again = await takeSnapshot({ only: ['firewall'] });
  const value = again.collectors.firewall?.data?.[`${RULE} · Inbound`];
  const ok = value === 'Allow · TCP 8765 · private networks';
  console.log(`${ok ? 'ok  ' : 'FAIL'} firewall   port rule: ${JSON.stringify(value)} (${Date.now() - t} ms)`);
  if (!ok) failed++;
} finally {
  ps(`Remove-NetFirewallRule -DisplayName '${RULE}' -ErrorAction SilentlyContinue`);
}
process.exit(failed ? 1 : 0);
