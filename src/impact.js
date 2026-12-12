// How much a change can affect the computer, on a simple low / medium / high scale.
// This is decided by WHERE on the computer the change happened, not by what the program
// does: Systrail cannot tell whether a package is safe. The levels follow how malware
// usually stays on a computer (MITRE ATT&CK "Persistence"): things that start by themselves
// (autostart, scheduled tasks, services) are high; changes to what runs when you type
// a command (PATH, variables) are medium; installed software that only runs when
// started is low.

import { changeRows, isHooksPath } from './present.js';
import { opensToPublic } from './collectors/firewall.js';
import { REALTIME } from './collectors/defender.js';
import { sensitiveWrite } from './file-markers.js';

export const LEVELS = ['none', 'low', 'medium', 'high'];

const SOFTWARE = {
  level: 'low',
  text: 'Software was installed, updated or removed. It only runs when you or a program start it. Low impact does not prove the software itself is safe.',
};

const RULES = {
  npm: SOFTWARE, pip: SOFTWARE, winget: SOFTWARE, choco: SOFTWARE, scoop: SOFTWARE, uninstall: SOFTWARE, brew: SOFTWARE, apps: SOFTWARE,
  launchd: { level: 'high', text: 'Starts a program by itself, at login, at startup or on a timer, without you doing anything. This is the most common way unwanted software stays on a Mac. Check that you expected it.' },
  cron: { level: 'high', text: 'A cron job runs a command by itself on a schedule, even when you are not there. Check that you expected it.' },
  apt: SOFTWARE, snap: SOFTWARE, pytools: SOFTWARE,
  systemd: { level: 'high', text: 'Starts a program by itself, at boot, at login or on a timer, often with admin rights. This is the most common way software stays running on Linux. Check that you expected it.' },
  autostart: { level: 'high', text: 'Starts a program by itself when you log in to the desktop. Check that you expected it.' },
  accounts: { level: 'medium', text: 'A user account or group changed. Install scripts often add a service account; check that you know what it is for.' },
  shellrc: { level: 'high', text: 'A shell startup file runs every time you open a terminal, so a line added here runs again and again. Installers often add their folder to PATH here; check the new lines.' },
  path: { level: 'medium', text: 'Changes which program runs when you type a command name. A wrong folder here can make a different program run than you expect.' },
  env: { level: 'medium', text: 'Settings that programs read when they start, such as proxies, paths or keys. They can change how other programs behave.' },
  files: { level: 'low', text: 'A file outside the project was written. Check that you expected it.' },
  runkeys: { level: 'high', text: 'Starts a program automatically when you log in, without you doing anything. This is the most common way unwanted software stays on a computer. Check that you expected it.' },
  tasks: { level: 'high', text: 'A scheduled task can start a program by itself, on a timer or at login. Check that you expected it.' },
  services: { level: 'high', text: 'A Windows service runs in the background, often with high rights and at startup. Check that you expected it.' },
  defender: { level: 'high', text: 'The virus scanner now skips something. This is a common trick to hide unwanted software. Check that you expected it.' },
  profile: { level: 'high', text: 'A PowerShell profile runs every time you open PowerShell, so whatever is in it runs again and again. Open the file and check what changed.' },
  hosts: { level: 'high', text: 'The hosts file decides where website names point. An entry here can send you to a different server than the real site, or block one.' },
  firewall: { level: 'medium', text: 'Firewall rules decide which programs may use the network. A new "Allow" rule for incoming traffic means something can be reached from outside.' },
  gitconfig: { level: 'medium', text: 'Global git settings apply to every repository. Some can make git run other programs or send traffic elsewhere.' },
  ports: { level: 'high', text: 'A program is listening for network connections, and other computers may be able to connect to it. Check that you know which program it is.' },
  agentconfig: { level: 'high', text: 'How your AI agents work changed. A new MCP server or hook runs a program every time the agent starts or uses a tool, and an allow rule skips the prompt that would have asked you first. Check that you expected it.' },
  githooks: { level: 'high', text: 'A git hook runs a program by itself on every commit, checkout or push, and git diff never shows it. Some repo settings make git run programs too. Open it and check what it does.' },
};

const REMOVED_ONLY = {
  runkeys: { level: 'medium', text: 'Something that started automatically at login was removed. Check that you expected it.' },
  tasks: { level: 'medium', text: 'A scheduled task was removed. Check that you expected it.' },
  services: { level: 'medium', text: 'A Windows service was removed or stopped. Check that you expected it.' },
  ports: { level: 'low', text: 'A program stopped listening for network connections.' },
  defender: { level: 'low', text: 'An exclusion was removed, so the virus scanner checks more than before.' },
  firewall: { level: 'low', text: 'A firewall rule was removed.' },
  githooks: { level: 'low', text: 'A git hook or repo setting was removed.' },
  agentconfig: { level: 'low', text: 'Something was removed from an AI agent\'s setup (an MCP server, rule, hook or extension).' },
  launchd: { level: 'medium', text: 'Something that started by itself was removed. Check that you expected it.' },
  cron: { level: 'medium', text: 'A cron job was removed. Check that you expected it.' },
  shellrc: { level: 'low', text: 'Lines were removed from a shell startup file.' },
  systemd: { level: 'medium', text: 'Something that started by itself was removed or switched off. Check that you expected it.' },
  autostart: { level: 'medium', text: 'Something that started at desktop login was removed. Check that you expected it.' },
  accounts: { level: 'low', text: 'A user account or group was removed.' },
};

const NEW_SOURCE = { level: 'medium', text: 'A new software source: packages can now be installed from someone other than your Linux distribution. Check that you know who runs it.' };
// Members of these groups can act as admin (docker can mount the whole disk).
const ADMIN_GROUPS = /^(sudo|wheel|admin|root|docker|lxd|libvirt|disk|adm)$/;
const ADMIN_GROUP = { level: 'high', text: 'A user was added to a group with admin rights (such as sudo or docker). That user can now change anything on the computer. Check that you expected it.' };

const DEFENDER_OFF = { level: 'high', text: 'Real-time virus protection was turned off, so new files and programs are no longer checked when they arrive. Check that you expected it.' };
const DEFENDER_MORE = { level: 'low', text: 'The virus scanner checks more than before: an exclusion was removed or real-time protection was turned on.' };
const OPEN_TO_PUBLIC = { level: 'high', text: 'Other computers can now connect to this one through the firewall, also on public networks such as café or hotel Wi-Fi. Check that you expected it.' };
// A program that listens on 127.0.0.1 or ::1 can only be reached from this computer.
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1):/;
const LOCAL_PORT = { level: 'medium', text: 'A program is listening for connections from this computer only (127.0.0.1); other computers cannot connect to it. Check that you know which program it is.' };
const value = (r) => (r.kind === 'changed' ? r.to : r.detail);

function hooksPathImpact(row, global) {
  const folder = value(row);
  const scope = global ? 'In repositories that use this global setting, ' : '';
  const high = text => ({ level: 'high', text: scope + text });
  if (typeof folder !== 'string' || !folder || folder.includes(' ; ')) {
    return high('Git may skip existing hook scripts. Check which folder core.hooksPath selects.');
  }
  if (folder === '/dev/null') return high('Git hooks are disabled.');
  const normalize = path => path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  const previous = row.kind === 'changed' ? row.from : '.git/hooks';
  const current = `Git now looks for hooks only in ${folder}.`;
  if (typeof previous !== 'string' || !previous || previous === '/dev/null' || previous.includes(' ; ') ||
      normalize(folder) === normalize(previous) || normalize(folder).endsWith('/.git/hooks')) {
    return high(current);
  }
  return high(`${current} Scripts left in ${previous} no longer run automatically.`);
}

// A few global git settings with a known, specific risk.
const GIT_RISKS = [
  { test: (r) => /^credential\.helper$/i.test(r.name) && /^store\b/.test(value(r)), level: 'high', text: 'git now saves your username and password (or token) unencrypted in ~/.git-credentials. Any program that can read your files can read them.' },
  { test: (r) => /^http\.sslverify$/i.test(r.name) && /^(false|0|no|off)$/i.test(value(r)), level: 'high', text: 'git no longer checks that it is talking to the real server, so someone on the network could pretend to be it.' },
];
// Claude Code settings that remove the prompt before commands and file edits.
const AGENT_RISKS = [
  { test: (r) => /permissions\.defaultMode$/.test(r.name) && value(r) === 'bypassPermissions', level: 'high', text: 'Claude Code no longer asks before it runs commands or edits files, in every project on this computer.' },
  { test: (r) => r.name === 'skipDangerousModePermissionPrompt', level: 'high', text: 'The warning Claude Code shows before it stops asking for permission is turned off.' },
];

const NEW_TAP = { level: 'medium', text: 'A new Homebrew tap: software can now be installed from a source other than Homebrew itself. Check that you know who runs it.' };
const AUTOSTART_FILE = /\\start menu\\programs\\startup\\|\/Library\/Launch(Agents|Daemons)\/|\/systemd\/(system|user)\/|\/autostart\/[^/]+\.desktop$|^\/etc\/cron/i;
const SHELL_FILE = /\/\.(zshrc|zprofile|zshenv|zlogin|bashrc|bash_profile|profile)$|\/fish\/config\.fish$/;


// Impact of the changes in one area (collector). Returns null when nothing changed.
export function impactOf(collector, changes) {
  const rows = changeRows(changes ?? {});
  if (!rows.length) return null;
  if (collector === 'files' && rows.some((r) => AUTOSTART_FILE.test(r.name))) {
    return { level: 'high', text: 'A file was written to a folder whose programs start by themselves when you log in. Check that you expected it.' };
  }
  if (collector === 'files' && rows.some((r) => SHELL_FILE.test(r.name))) {
    return { level: 'high', text: 'A shell startup file was edited, so its lines run every time you open a terminal. Check what changed.' };
  }
  if (collector === 'files' && rows.some(r => sensitiveWrite(r.name))) {
    return { level: 'medium', text: 'A file used for programs, access or settings was written outside the project. Check what changed.' };
  }
  if (collector === 'defender') {
    if (rows.some((r) => r.name === REALTIME && value(r) === 'off' && r.kind !== 'removed')) return DEFENDER_OFF;
    if (rows.every((r) => r.kind === 'removed' || (r.name === REALTIME && value(r) === 'on'))) return DEFENDER_MORE;
  }
  if (collector === 'gitconfig') {
    const risk = GIT_RISKS.find((g) => rows.some((r) => r.kind !== 'removed' && g.test(r)));
    if (risk) return { level: risk.level, text: risk.text };
  }
  if (collector === 'githooks' || collector === 'gitconfig') {
    const hooksPath = rows.find(r => r.kind !== 'removed' && isHooksPath(collector, r));
    if (hooksPath) return hooksPathImpact(hooksPath, collector === 'gitconfig');
    if (rows.length === 1 && rows[0].kind === 'removed' && isHooksPath(collector, rows[0])) {
      const level = collector === 'githooks' ? 'low' : 'medium';
      return { level, text: 'Git uses the next applicable hooks setting, or .git/hooks if none is set.' };
    }
  }
  if (collector === 'agentconfig') {
    const risk = AGENT_RISKS.find((g) => rows.some((r) => r.kind !== 'removed' && g.test(r)));
    if (risk) return { level: risk.level, text: risk.text };
  }
  if (collector === 'firewall' && rows.some((r) => r.kind !== 'removed' && / · Inbound$/.test(r.name) && opensToPublic(value(r)))) return OPEN_TO_PUBLIC;
  if (collector === 'brew' && rows.some((r) => r.group === 'tap' && r.kind === 'added')) return NEW_TAP;
  if (collector === 'apt' && rows.some((r) => (r.group === 'source' || r.group === 'repo') && r.kind === 'added')) return NEW_SOURCE;
  if (collector === 'accounts' && rows.some((r) => r.group === 'groups' && r.kind !== 'removed' && ADMIN_GROUPS.test(r.name))) return ADMIN_GROUP;
  if (REMOVED_ONLY[collector] && rows.every((r) => r.kind === 'removed')) return REMOVED_ONLY[collector];
  if (collector === 'ports' && rows.filter((r) => r.kind !== 'removed').every((r) => LOOPBACK.test(r.name))) return LOCAL_PORT;
  return RULES[collector] ?? { level: 'medium', text: 'Systrail detected a change. Check that you expected it.' };
}

// Highest impact over the whole diff: 'none', 'low', 'medium' or 'high'.
export function overallImpact(diff) {
  let best = 0;
  for (const [name, changes] of Object.entries(diff.collectors ?? {})) {
    const i = impactOf(name, changes);
    if (i) best = Math.max(best, LEVELS.indexOf(i.level));
  }
  return LEVELS[best];
}

export const IMPACT_WORDS = { none: 'no changes', low: 'low impact', medium: 'medium impact', high: 'high impact' };
