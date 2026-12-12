// Shared helpers for showing a diff to people (HTML receipt and Markdown export).

import { readsOnly } from './protected.js';
import { osName } from './platform.js';

export const TITLES = {
  files: 'Files written outside the project',
  npm: 'Global npm packages',
  pip: 'Python packages (pip)',
  winget: 'Apps installed with winget',
  choco: 'Chocolatey packages',
  scoop: 'Scoop packages',
  uninstall: 'Installed programs (Settings > Apps)',
  path: 'PATH folders',
  env: 'Environment variables',
  services: 'Windows services',
  tasks: 'Scheduled tasks',
  runkeys: 'Programs that start at login',
  ports: 'Listening network ports',
  defender: 'Windows Defender',
  profile: 'PowerShell profiles',
  hosts: 'Hosts file',
  firewall: 'Firewall rules',
  gitconfig: 'Global git settings',
  githooks: 'Git hooks in this project',
  agentconfig: 'AI agent setup',
  brew: 'Homebrew',
  apps: 'Apps in Applications',
  launchd: 'Programs that start by themselves (launchd)',
  cron: 'Scheduled jobs (cron)',
  shellrc: 'Shell startup files',
  apt: 'System packages',
  snap: 'Snap and Flatpak apps',
  pytools: 'Python tools (pipx, uv)',
  systemd: 'Programs that start by themselves (systemd)',
  autostart: 'Programs that start at desktop login',
  accounts: 'User accounts and groups',
};

export const LABELS = { added: 'Added', removed: 'Removed', changed: 'Changed', written: 'Written' };

// Each area as it reads inside a sentence ("... was added to global npm packages").
const AREA = {
  files: 'files outside the project', npm: 'global npm packages', pip: 'Python packages', winget: 'apps installed with winget',
  choco: 'Chocolatey packages', scoop: 'Scoop packages', uninstall: 'installed programs', path: 'PATH', env: 'environment variables',
  services: 'Windows services', tasks: 'scheduled tasks', runkeys: 'programs that start at login', ports: 'listening ports',
  defender: 'Windows Defender', profile: 'PowerShell profiles', hosts: 'the hosts file', firewall: 'firewall rules',
  gitconfig: 'global git settings', githooks: 'git hooks in this project', agentconfig: 'AI agent setup', brew: 'Homebrew',
  apps: 'Applications', launchd: 'programs that start by themselves', cron: 'scheduled jobs', shellrc: 'shell startup files',
  apt: 'system packages', snap: 'Snap and Flatpak apps', pytools: 'Python tools', systemd: 'programs that start by themselves',
  autostart: 'programs that start at desktop login', accounts: 'user accounts and groups',
};
// Areas whose value is a version number, worth naming in the sentence.
const VERSIONED = new Set(['npm', 'pip', 'pytools', 'winget', 'choco', 'scoop', 'brew', 'apt', 'snap', 'uninstall']);
const clip = (v, n) => { const t = String(v ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const fits = (v, n = 28) => String(v ?? '').length <= n;
const lastPart = (path) => String(path).replace(/[\\/]+$/, '').split(/[\\/]/).pop();

// Keep stored keys intact for matching, review status and JSON export.
export function isHooksPath(collector, row) {
  return /^core\.hooksPath$/i.test(row.name) &&
    (collector === 'gitconfig' || (collector === 'githooks' && !/(^|[\\/])hooks$/i.test(row.group)));
}

// One change as a plain sentence, for headlines and the dashboard:
// "cowsay 1.6.0 was added to global npm packages", "IsolationSession startup changed from
// Manual to Automatic". Says what was observed, not why.
export function findingTitle(collector, row) {
  const { kind, name, detail, group } = row;
  const was = { added: 'was added', removed: 'was removed', changed: 'changed', written: 'was written' }[kind];
  if (isHooksPath(collector, row)) {
    return `Git setting core.hooksPath ${was} ${collector === 'gitconfig' ? 'globally' : 'in this project'}`;
  }
  switch (collector) {
    case 'services':
      if (kind === 'changed') return `${name} startup changed from ${String(row.from).split(' ')[0]} to ${String(row.to).split(' ')[0]}`;
      return `Service ${name} ${kind === 'added' ? 'was created' : was}`;
    case 'defender':
      if (name === 'Real-time protection') return `Real-time virus protection was turned ${kind === 'changed' ? row.to : detail}`;
      if (kind === 'added') return `Windows Defender no longer scans ${name.replace(/^(Folder or file|Program|File type) /, '')}`;
      break;
    case 'firewall': {
      const [rule, direction = ''] = String(name).split(' · ');
      return `${direction ? `${direction} f` : 'F'}irewall rule "${rule}" ${was}`;
    }
    case 'gitconfig':
      if (kind === 'added' && fits(detail)) return `git setting ${name} was set to ${detail}`;
      if (kind === 'changed' && fits(row.from) && fits(row.to)) return `git setting ${name} changed from ${shown(row.from)} to ${shown(row.to)}`;
      return `git setting ${name} ${was}`;
    case 'agentconfig': {
      const agent = String(group ?? '').split(' · ')[0];
      if (/settings$/.test(group ?? '') && kind === 'added' && fits(detail)) return `${agent} setting ${name} was set to ${detail}`;
      if (/settings$/.test(group ?? '') && kind === 'changed' && fits(row.from) && fits(row.to)) return `${agent} setting ${name} changed from ${shown(row.from)} to ${shown(row.to)}`;
      return `${clip(name, 60)} ${was} (${group})`;
    }
    case 'path': return `${name} ${kind === 'added' ? 'was added to' : 'was removed from'} PATH`;
    case 'env': return `${group === 'machine' ? 'System' : group === 'user' ? 'User' : ''} variable ${name} ${was}`.trim().replace(/^variable/, 'Variable');
    case 'ports': {
      // "127.0.0.1:random (ollama app)": a program that picks a new local port each run.
      const random = String(name).match(/^(.+):random \((.+)\)$/);
      const who = detail && detail !== 'unknown' ? detail : 'A program';
      if (random) return kind === 'added' ? `${random[2]} started listening on a random port (${random[1]})` : `${random[2]} stopped listening on its random port`;
      return kind === 'added' ? `${who} started listening on ${name}` : `Nothing listens on ${name} anymore`;
    }
    case 'tasks': return `Scheduled task ${lastPart(name)} ${kind === 'added' ? 'was created' : was}`;
    case 'runkeys':
      if (/\\Start Menu\\Programs\\Startup$/i.test(group ?? '')) return `${name} ${kind === 'added' ? 'was added to' : kind === 'removed' ? 'was removed from' : 'changed in'} the Startup folder`;
      break;
    case 'accounts':
      if (group === 'groups' && kind === 'changed') {
        const before = new Set(String(row.from ?? '').split(/,\s*/));
        const added = String(row.to ?? '').split(/,\s*/).filter((m) => m && !before.has(m));
        if (added.length) return `${added.join(', ')} ${added.length > 1 ? 'were' : 'was'} added to group ${name}`;
      }
      return `${group === 'users' ? 'User account' : 'Group'} ${name} ${was}`;
    case 'hosts': return `Hosts file line "${clip(name, 50)}" ${was}`;
    case 'shellrc': return `A line ${kind === 'added' ? 'was added to' : kind === 'removed' ? 'was removed from' : 'changed in'} ${lastPart(group || 'a shell startup file')}`;
    case 'files':
      if (/\\Start Menu\\Programs\\Startup\\/i.test(name)) return `${lastPart(name)} was written to the Startup folder`;
      if (/\/Library\/Launch(Agents|Daemons)\//.test(name)) return `${lastPart(name)} was written to ${name.includes('Daemons') ? 'LaunchDaemons' : 'LaunchAgents'}`;
      return `${lastPart(name)} was written outside the project`;
  }
  const area = AREA[collector] ?? 'the computer';
  const version = String(detail ?? '').split(' (from ')[0];
  if (kind === 'added') return `${name}${VERSIONED.has(collector) && version && !String(name).includes(version) ? ` ${version}` : ''} was added to ${area}`;
  if (kind === 'removed') return `${name} was removed from ${area}`;
  if (kind === 'changed') return fits(row.from) && fits(row.to) ? `${name} changed from ${shown(row.from)} to ${shown(row.to)}` : `${name} changed in ${area}`;
  return `${lastPart(name)} ${was}`;
}

// Each change on its own, in the same shape as its area's changes, so the undo steps and
// explanations can be shown next to the change they belong to. Same order as changeRows.
export function eachChange(changes, collector) {
  if (!changes || changes.skipped) return [];
  const one = (c, group, wrap) => ['added', 'removed', 'changed', 'written'].flatMap((kind) =>
    (c[kind] ?? []).map((item) => {
      const single = { added: [], removed: [], changed: [], written: [] };
      single[kind] = [item];
      const row = { ...changeRows(single)[0], group };
      // Use Git's spelling in the suggested undo command, including for older receipts.
      if (isHooksPath(collector, row)) single[kind] = [{ ...item, name: 'core.hooksPath' }];
      return { row, single: wrap(single) };
    }));
  const grouped = !('added' in changes) && !('written' in changes);
  return grouped
    ? Object.entries(changes).flatMap(([group, c]) => one(c, group, (single) => ({ [group]: single })))
    : one(changes, '', (single) => single);
}

// Files whose purpose is worth saying in plain words. Systrail only knows the file was
// written, not what was in it before.
const KNOWN_FILES = [
  [/[\\/]\.npmrc$/i, 'Your npm settings (registry, proxy, sometimes a login token). npm reads it for every install.'],
  [/[\\/]\.gitconfig$/i, 'Your global git settings. git reads them in every repository.'],
  [/[\\/]\.git-credentials$/i, 'Saved git usernames and passwords or tokens, in plain text.'],
  [/[\\/]\.ssh[\\/]/i, 'SSH keys and settings. They decide which servers you trust and how you log in to them.'],
  [/[\\/]\.claude[\\/]settings(\.local)?\.json$/i, 'Claude Code settings: permissions, hooks and plugins for every project.'],
  [/[\\/]\.codex[\\/](config\.toml|hooks\.json)$/i, 'Codex settings: how it asks for permission, its MCP servers and hooks.'],
  [/[\\/]pip[\\/]pip\.(ini|conf)$|[\\/]\.pip[\\/]pip\.conf$/i, 'Your pip settings (package index, trusted hosts).'],
];
export function fileMeaning(path) {
  return KNOWN_FILES.find(([re]) => re.test(path))?.[1] ?? null;
}

// Flattens one collector's changes into rows: { kind, group, name, detail }.
// pip, path, env, runkeys and uninstall are grouped (per Python, per scope...).
// An empty value (a group with no members) would otherwise show as nothing at all.
const shown = (v) => (v === '' || v === null || v === undefined ? '(empty)' : v);

export function changeRows(changes) {
  const flat = (c, group = '') => [
    ...(c.added ?? []).map((i) => ({ kind: 'added', group, name: i.name ?? i, detail: i.version ?? '' })),
    ...(c.removed ?? []).map((i) => ({ kind: 'removed', group, name: i.name ?? i, detail: i.version ?? '' })),
    ...(c.changed ?? []).map((i) => ({ kind: 'changed', group, name: i.name, detail: `${shown(i.from)} → ${shown(i.to)}`, from: i.from, to: i.to })),
    ...(c.written ?? []).map((path) => ({ kind: 'written', group, name: path, detail: '' })),
  ];
  if (!changes || changes.skipped) return [];
  const grouped = !('added' in changes) && !('written' in changes);
  return grouped ? Object.entries(changes).flatMap(([group, c]) => flat(c, group)) : flat(changes);
}

// Short names for long registry keys, used as the group column for Run keys.
// and for Python installs ("C:\\...\\pythoncore-3.14-64\\python.exe" -> "Python 3.14").
export function groupLabel(group) {
  const m = group.match(/^(HKCU|HKLM)\\.*\\(Run|RunOnce)$/);
  if (m) return `${m[1] === 'HKCU' ? 'you' : 'all users'} · ${m[2]}`;
  if (/[\\/]\.git[\\/]hooks$/i.test(group)) return 'hook';
  if (/[\\/]\.git[\\/]config$/i.test(group)) return 'repo setting';
  if (group === '~/.config/systemd/user') return 'you';
  if (group === '/etc/systemd/system') return 'system';
  if (group === '/etc/systemd/user') return 'all users';
  if (group === '~/.config/autostart') return 'you';
  if (group === '/etc/xdg/autostart') return 'all users';
  if (group === 'package' || group === 'rpm') return 'package';
  if (group === 'source' || group === 'repo') return 'software source';
  if (group === 'uv') return 'uv tool';
  if (group === 'users') return 'user';
  if (group === 'groups') return 'group';
  if (/^~\/Library\/LaunchAgents$/.test(group)) return 'you · at login';
  if (/^\/Library\/LaunchAgents$/.test(group)) return 'all users · at login';
  if (/^\/Library\/LaunchDaemons$/.test(group)) return 'system · runs as root';
  if (/\\Start Menu\\Programs\\Startup$/i.test(group)) return `${/^%APPDATA%/i.test(group) ? 'you' : 'all users'} · Startup folder`;
  // macOS Pythons: "/opt/homebrew/bin/python3" -> "Homebrew Python".
  if (/^\/opt\/homebrew\/.*python3?$/.test(group)) return 'Homebrew Python';
  if (/^\/Library\/Frameworks\/Python\.framework\//.test(group)) return 'python.org Python';
  if (/^\/.*python3?$/.test(group)) return group;
  if (/python\w*(\.exe)?$/i.test(group)) {
    const v = group.match(/(?:pythoncore-|Python)(\d)\.?(\d+)/i);
    if (v) return `Python ${v[1]}.${v[2]}`;
    const parts = group.split(/[\\/]/);
    return parts.slice(-2).join('\\');
  }
  return group;
}

// "10.12.2026, 22:53:07" in the computer's own locale and time zone.
export function when(iso, timeOnly = false) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  return timeOnly
    ? d.toLocaleTimeString(undefined, { timeStyle: 'medium' })
    : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
}

export function duration(from, to) {
  const seconds = Math.round((new Date(to) - new Date(from)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// Words from a change that would appear in the command that caused it.
const GENERIC = new Set(['bin', 'lib', 'cmd', 'scripts', 'tools', 'app', 'apps', 'program files', 'appdata', 'local', 'roaming']);

// Words in shell startup lines that say nothing about where the line came from.
const SHELL_WORDS = new Set(['export', 'path', 'home', 'bin', 'sbin', 'usr', 'local', 'opt', 'source', 'eval', 'alias', 'then', 'else', 'fpath', 'env', 'shell', 'init', 'zsh', 'bash', 'true', 'false', 'null', 'dev', 'the', 'and', 'install', 'completions', '[hidden']);

function needles(collector, row) {
  const name = String(row.name);
  const words = [name];
  if (collector === 'path' || collector === 'files') {
    const parts = name.replace(/[\\/]+$/, '').split(/[\\/]/);
    const last = parts.pop();
    // "C:\x\tool\bin" -> "tool\bin" too, since "bin" alone matches far too much.
    if (last && !GENERIC.has(last.toLowerCase())) words.push(last);
    else if (last && parts.length) words.push(`${parts.pop()}\\${last}`);
  }
  if (collector === 'tasks') words.push(name.split('\\').pop());
  // "Program node.exe" -> "node.exe"; "Folder or file C:\\x\\web-app" -> "web-app" too.
  // Turning off real-time protection is done with -DisableRealtimeMonitoring.
  if (collector === 'defender') {
    if (name === 'Real-time protection') return ['disablerealtimemonitoring'];
    const value = name.replace(/^(Folder or file|Program|File type) /, '');
    words.push(value, value.replace(/[\\/]+$/, '').split(/[\\/]/).pop());
  }
  // "Dev server 8080 · Inbound" -> "Dev server 8080", the name given to New-NetFirewallRule.
  if (collector === 'firewall') words.push(name.replace(/ · (Inbound|Outbound)$/, ''));
  // "Ollama.lnk" in a Startup folder -> "Ollama".
  if (collector === 'runkeys') words.push(name.replace(/\.(lnk|url|bat|cmd|exe|vbs|ps1)$/i, ''));
  // "Ollama version 0.40.21" in Settings > Apps -> "Ollama".
  if (collector === 'uninstall') words.push(name.replace(/\s+(version\s+)?v?\d[\w.+-]*$/i, ''));
  // "homebrew.mxcl.ollama.plist" -> "homebrew.mxcl.ollama", "ollama". "Ollama.app" -> "Ollama".
  if (collector === 'launchd') {
    const label = name.replace(/\.plist$/i, '');
    words.push(label, label.split('.').pop());
  }
  if (collector === 'apps') words.push(name.replace(/\.app$/i, ''));
  // "/etc/apt/sources.list.d/tailscale.list: deb …" -> "tailscale".
  if (collector === 'apt') {
    const file = name.match(/^\/etc\/(?:apt\/sources\.list\.d|yum\.repos\.d)\/([^/:]+?)\.(list|sources|repo)(:|$)/)?.[1];
    if (file) words.push(file);
  }
  // A user added to a group ("video: (empty) → ollama"): the new member names the installer.
  if (collector === 'accounts' && row.kind === 'changed') {
    const old = new Set(String(row.from ?? '').split(/,\s*/));
    words.push(...String(row.to ?? '').split(/,\s*/).filter((m) => m && !old.has(m)));
  }
  // "multi-user.target.wants/ollama.service" -> "ollama.service", "ollama".
  if (collector === 'systemd' || collector === 'autostart') {
    const unit = name.split('/').pop();
    words.push(unit, unit.replace(/\.(service|timer|socket|path|mount|target|conf|desktop)$/, '').replace(/@$/, ''));
  }
  // A new cron line comes from a command that runs crontab; a file in /etc/cron.d from
  // whatever wrote it ("/etc/cron.d/backup: …" -> "backup").
  if (collector === 'cron') {
    const file = name.match(/^\/etc\/cron[^:]*\/([^/:]+)/)?.[1];
    return file ? ['crontab', file.toLowerCase()] : ['crontab'];
  }
  // A line in ~/.zshrc: its folder names ("$HOME/.bun/bin" -> "bun") usually name the installer.
  if (collector === 'shellrc') {
    return [...new Set(name.split(/[\s"'=:${}/;()]+/).map((w) => w.replace(/^\./, '').toLowerCase()).filter((w) => w.length >= 3 && !SHELL_WORDS.has(w)))];
  }
  if (collector === 'ports') return []; // a process name like "node" says too little
  return [...new Set(words.filter((w) => w && w.length >= 2 && !GENERIC.has(w.toLowerCase())).map((w) => w.toLowerCase()))];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The word must stand on its own: "bin" must not match "binPath=", "demo" not "DemoTray".
// A dot counts as a separator, so "ollama" is found in "winget install Ollama.Ollama", and
// so does a dash, so it is found in "sh /tmp/ollama-dl/install.sh".
const mentions = (cmd, word) =>
  new RegExp(`(^|[\\s"'\\\\/=:,;.-])${escape(word)}($|[\\s"'\\\\/=:,;@.-])`).test(cmd);

// The most recent command that names the changed thing, or null. Commands Systrail marks
// as changing the system (installs, setx, reg add...) are preferred over others, such as
// "npx tool", which only runs it. A good guess, not proof.
// The files each agent keeps its settings in; agent setup groups start with the agent name.
const AGENT_FILES = {
  'Claude Code': [/[\\/]\.claude[\\/]settings(\.local)?\.json$/i, /[\\/]\.claude\.json$/i],
  Codex: [/[\\/]\.codex[\\/](config\.toml|hooks\.json)$/i],
  'Gemini CLI': [/[\\/]\.gemini[\\/]settings\.json$/i],
  Antigravity: [/[\\/]\.gemini[\\/]/i],
  Cursor: [/[\\/]\.cursor[\\/]mcp\.json$/i],
};

// The command that most likely made a change: one that names it and does more than read
// (cat, grep, jq... cannot change anything). For agent settings, the agent's own file tool
// writing the settings file counts too: { file }.
export function likelyCause(collector, row, commands = [], written = []) {
  const words = needles(collector, row);
  const acting = commands.filter((c) => !readsOnly(c.command));
  const hits = words.length ? acting.filter((c) => words.some((w) => mentions(c.command.toLowerCase(), w))) : [];
  const hit = hits.filter((c) => c.risk).pop() ?? hits.pop();
  // "word" is what links the command to the change, so the receipt can say why.
  if (hit) return { ...hit, word: words.find((w) => mentions(hit.command.toLowerCase(), w)) };
  if (collector === 'agentconfig' && row.group) {
    const patterns = AGENT_FILES[String(row.group).split(' · ')[0]] ?? [];
    const file = written.find((path) => patterns.some((re) => re.test(path)));
    if (file) return { file };
  }
  return null;
}

export function sessionFacts(diff, meta = {}) {
  const agent = [meta.agent, meta.agentVersion].filter(Boolean).join(' ');
  return [
    agent && ['Agent', agent],
    meta.model && ['Model', meta.model],
    meta.permissionMode && ['Permission mode', meta.permissionMode],
    meta.cwd && ['Project', meta.cwd],
    meta.command && !meta.cwd && ['Command', meta.command],
    ['Time', `${when(diff.before)} → ${when(diff.after)}${duration(diff.before, diff.after) ? ` (${duration(diff.before, diff.after)})` : ''}`],
    meta.os && [osName(meta.platform ?? 'win32'), meta.os],
  ].filter(Boolean);
}
