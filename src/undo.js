// Turns a diff into suggested undo steps. Systrail never runs these: they are shown
// in the receipt for you to review. "admin" means run in an Administrator terminal
// (Windows) or with sudo (macOS).
import { isStartupFolder } from './collectors/runkeys.js';
import { REALTIME } from './collectors/defender.js';

const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

// Only suggest uninstall when the inventories agree on the prefix and a successful,
// direct, explicitly scoped install names this exact package. A mention is not evidence.
function verifiedInstall(pkg, prefix, commands, unix) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name)) return false;
  if (typeof prefix !== 'string' || !/^[\p{L}\p{N} ._():@/\\-]+$/u.test(prefix)) return false;
  if (!(unix ? prefix.startsWith('/') : /^(?:[A-Za-z]:[/\\]|\\\\)/.test(prefix))) return false;
  const comparable = value => unix ? value : value.replaceAll('\\', '/').toLowerCase();
  return commands.some(({ command, exitCode }) => {
    if (exitCode !== 0 || typeof command !== 'string' || /[\r\n]/.test(command)) return false;
    const tokens = command.trim().match(/"[^"]*"|'[^']*'|[^\s"']+/g) ?? [];
    // Adjacent quoted fragments, substitutions and other shell syntax are outside this grammar.
    if (tokens.join(' ') !== command.trim().replace(/[ \t]+/g, ' ')) return false;
    if (!/^npm(?:\.cmd)?$/i.test(tokens.shift())) return false;
    const option = tokens.indexOf('--prefix');
    if (option < 0 || !tokens[option + 1]) return false;
    const location = tokens.splice(option, 2)[1].replace(/^(["'])(.*)\1$/, '$2');
    if (comparable(location) !== comparable(prefix) || tokens.length !== 3) return false;
    const global = tokens.findIndex(t => t === '-g' || t === '--global');
    if (global < 0) return false;
    tokens.splice(global, 1);
    return ['install', 'i', 'add'].includes(tokens[0]) &&
      (tokens[1] === pkg.name || tokens[1] === pkg.name + '@' + pkg.version);
  });
}

function npm(changes, { unix, receipt }) {
  const prefix = receipt?.npmPrefix;
  const manual = 'Check the package and its global npm prefix manually before changing anything.';
  return [
    ...changes.added.map(pkg => {
      const what = 'npm package ' + pkg.name + ' was added';
      if (!verifiedInstall(pkg, prefix, receipt?.commands ?? [], unix)) return { what, note: manual };
      return { what, command: 'npm uninstall -g ' + pkg.name + ' --prefix ' + psq(prefix), note: 'Check that this version is still installed in that prefix.' };
    }),
    ...changes.removed.map(pkg => ({ what: 'npm package ' + pkg.name + ' was removed', note: manual })),
    ...changes.changed.map(pkg => ({ what: 'npm package ' + pkg.name + ' changed version', note: manual })),
  ];
}

// "1.2.3 (from file:///...)" -> "1.2.3"
const bare = (v) => String(v).split(' (from ')[0];

function pip(groups, ctx = {}) {
  // PowerShell needs "&" to run a quoted path; a Mac terminal does not.
  const py = (python) => (ctx.unix ? q(python) : `& ${q(python)}`);
  const fromNote = (v) => (String(v).includes(' (from ') ? { note: `It was installed from ${String(v).split(' (from ')[1].slice(0, -1)}, not PyPI; this reinstalls the PyPI release.` } : {});
  return Object.entries(groups).flatMap(([python, c]) => [
    ...c.added.map((p) => ({ what: `pip package ${p.name} was added`, command: `${py(python)} -m pip uninstall -y ${p.name}` })),
    ...c.removed.map((p) => ({ what: `pip package ${p.name} was removed`, command: `${py(python)} -m pip install ${p.name}==${bare(p.version)}`, ...fromNote(p.version) })),
    ...c.changed.map((p) => ({ what: `pip package ${p.name} went from ${p.from} to ${p.to}`, command: `${py(python)} -m pip install --force-reinstall ${p.name}==${bare(p.from)}`, ...fromNote(p.from) })),
  ]);
}

// pipx and uv each keep a tool in its own environment, so removing one touches nothing else.
function pytools(groups) {
  const name = (kind) => (kind === 'uv' ? 'uv tool' : 'pipx');
  return Object.entries(groups).flatMap(([kind, c]) => [
    ...c.added.map((p) => ({ what: `${name(kind)} ${p.name} ${p.version} was installed`, command: `${name(kind)} uninstall ${p.name}` })),
    ...c.removed.map((p) => ({ what: `${name(kind)} ${p.name} was removed`, command: `${name(kind)} install ${p.name}==${p.version}` })),
    ...c.changed.map((p) => ({ what: `${name(kind)} ${p.name} went from ${p.from} to ${p.to}`, command: kind === 'uv' ? `uv tool install --force ${p.name}==${p.from}` : `pipx install --force ${p.name}==${p.from}` })),
  ]);
}

function winget(c) {
  return [
    ...c.added.map((p) => ({ what: `App ${p.name} was installed`, command: `winget uninstall --id ${p.name} --exact` })),
    ...c.removed.map((p) => ({ what: `App ${p.name} was removed`, command: `winget install --id ${p.name} --exact --version ${p.version}` })),
    ...c.changed.map((p) => ({ what: `App ${p.name} went from ${p.from} to ${p.to}`, command: `winget install --id ${p.name} --exact --version ${p.from} --force` })),
  ];
}

function path(groups, ctx = {}) {
  if (ctx.unix) return macPath(groups);
  // Editing PATH by command is easy to get wrong (setx cuts long values), so we point
  // to the built-in editor instead.
  const editor = 'rundll32 sysdm.cpl,EditEnvironmentVariables';
  return Object.entries(groups).flatMap(([scope, c]) => [
    ...c.added.map((dir) => ({ what: `${scope} PATH got ${dir}`, command: editor, note: `Remove ${dir} from the ${scope === 'user' ? 'user' : 'system'} Path.`, admin: scope === 'machine' })),
    ...c.removed.map((dir) => ({ what: `${scope} PATH lost ${dir}`, command: editor, note: `Add ${dir} back to the ${scope === 'user' ? 'user' : 'system'} Path.`, admin: scope === 'machine' })),
  ]);
}

function services(c) {
  return [
    ...c.added.map((s) => ({ what: `Service ${s.name} was created`, command: `Stop-Service -Name ${psq(s.name)}; sc.exe delete ${q(s.name)}`, admin: true, note: 'Check what the service is before deleting it.' })),
    ...c.removed.map((s) => ({ what: `Service ${s.name} was removed`, note: 'No automatic undo. Reinstall the program that owned it.' })),
    ...c.changed.map((s) => ({ what: `Service ${s.name} changed from ${s.from} to ${s.to}`, command: `Set-Service -Name ${psq(s.name)} -StartupType ${s.from.split(' ')[0]}`, admin: true })),
  ];
}

function splitTask(full) {
  const i = full.lastIndexOf('\\');
  return { taskPath: full.slice(0, i + 1), taskName: full.slice(i + 1) };
}

function tasks(c) {
  return [
    ...c.added.map((t) => {
      const { taskPath, taskName } = splitTask(t.name);
      return { what: `Scheduled task ${t.name} was created (runs: ${t.version})`, command: `Unregister-ScheduledTask -TaskPath ${psq(taskPath)} -TaskName ${psq(taskName)} -Confirm:$false` };
    }),
    ...c.removed.map((t) => ({ what: `Scheduled task ${t.name} was removed`, note: 'No automatic undo.' })),
    ...c.changed.map((t) => ({ what: `Scheduled task ${t.name} now runs ${t.to} (was ${t.from})`, note: 'Check the task in Task Scheduler (taskschd.msc).' })),
  ];
}

function ports(c, ctx = {}) {
  return c.added.map((p) => (p.version === 'unknown' ? {
    // Without admin rights ss/lsof can't name another user's program (a system service).
    what: `A program is now listening on ${p.name}`,
    command: ctx.linux ? `sudo ss -tlnp | grep ':${p.name.split(':').pop()} '` : `sudo lsof -nP -iTCP:${p.name.split(':').pop()} -sTCP:LISTEN`,
    admin: true,
    note: 'This shows which program it is. It runs as another user (often a system service), so stop it through that service.',
  } : {
    what: `${p.version} is now listening on ${p.name}`,
    command: ctx.unix ? `pkill -x ${q(p.version)}` : `Stop-Process -Name ${psq(p.version)}`,
    note: 'Only if you do not need this program running.',
  }));
}

// '%APPDATA%\\...' -> '$env:APPDATA\\...', so the path works in PowerShell.
const psPath = (path) => path.replace(/%(\w+)%/g, (_, name) => `$env:${name}`);

function startupFolder(folder, c) {
  const admin = /^%ProgramData%/i.test(folder);
  const file = (name) => q(`${psPath(folder)}\\${name}`);
  return [
    ...c.added.map((v) => ({ what: `${v.name} was added to the Startup folder (${v.version})`, command: `Remove-Item -LiteralPath ${file(v.name)}`, admin })),
    ...c.removed.map((v) => ({ what: `${v.name} was removed from the Startup folder`, note: 'No automatic undo. Reinstall the program or recreate the shortcut if you still want it to start at login.' })),
    ...c.changed.map((v) => ({ what: `${v.name} in the Startup folder now opens ${v.to}`, note: `It used to open ${v.from}. Recreate the shortcut to go back.` })),
  ];
}

function runkeys(groups) {
  return Object.entries(groups).flatMap(([key, c]) => {
    if (isStartupFolder(key)) return startupFolder(key, c);
    const admin = key.startsWith('HKLM');
    return [
      ...c.added.map((v) => ({ what: `Startup entry ${v.name} was added (${v.version})`, command: `reg delete ${q(key)} /v ${q(v.name)} /f`, admin })),
      ...c.removed.map((v) => ({ what: `Startup entry ${v.name} was removed`, command: `reg add ${q(key)} /v ${q(v.name)} /t REG_SZ /d ${q(v.version)} /f`, admin })),
      ...c.changed.map((v) => ({ what: `Startup entry ${v.name} changed`, command: `reg add ${q(key)} /v ${q(v.name)} /t REG_SZ /d ${q(v.from)} /f`, admin })),
    ];
  });
}

function choco(c) {
  return [
    ...c.added.map((p) => ({ what: `Chocolatey package ${p.name} was installed`, command: `choco uninstall ${p.name} -y`, admin: true })),
    ...c.removed.map((p) => ({ what: `Chocolatey package ${p.name} was removed`, command: `choco install ${p.name} --version ${p.version} -y`, admin: true })),
    ...c.changed.map((p) => ({ what: `Chocolatey package ${p.name} went from ${p.from} to ${p.to}`, command: `choco install ${p.name} --version ${p.from} -y --allow-downgrade`, admin: true })),
  ];
}

function scoop(c) {
  return [
    ...c.added.map((p) => ({ what: `Scoop app ${p.name} was installed`, command: `scoop uninstall ${p.name}` })),
    ...c.removed.map((p) => ({ what: `Scoop app ${p.name} was removed`, command: `scoop install ${p.name}@${p.version}` })),
    ...c.changed.map((p) => ({ what: `Scoop app ${p.name} went from ${p.from} to ${p.to}`, command: `scoop reset ${p.name}@${p.from}`, note: 'Works if the old version is still installed; otherwise reinstall it.' })),
  ];
}

function uninstall(groups) {
  // Each installer has its own uninstaller; Settings > Apps runs the right one.
  return Object.entries(groups).flatMap(([scope, c]) => [
    ...c.added.map((p) => ({ what: `Program ${p.name} ${p.version} was installed (${scope})`, command: 'start ms-settings:appsfeatures', note: `Find "${p.name}" in the list and uninstall it.` })),
    ...c.removed.map((p) => ({ what: `Program ${p.name} was uninstalled (${scope})`, note: 'No automatic undo. Reinstall it from its website or installer.' })),
    ...c.changed.map((p) => ({ what: `Program ${p.name} went from ${p.from} to ${p.to} (${scope})`, note: 'To go back, uninstall it and install the old version.' })),
  ]);
}

function env(groups, ctx = {}) {
  if (ctx.linux) {
    // Linux: the variables live in a file; open it and change the line.
    return Object.entries(groups).flatMap(([file, c]) => {
      const system = !file.startsWith('~');
      const open = system ? `sudo nano ${q(file)}` : `nano ${q(shPath(file))}`;
      return [
        ...c.added.map((v) => ({ what: `Variable ${v.name} was added in ${file}`, command: open, admin: system, note: `Remove the ${v.name}= line.` })),
        ...c.removed.map((v) => ({ what: `Variable ${v.name} was removed from ${file}`, command: open, admin: system, note: `Add the ${v.name}= line back if you still need it.` })),
        ...c.changed.map((v) => ({ what: `Variable ${v.name} was changed in ${file}`, command: open, admin: system, note: String(v.from).startsWith('(hidden secret') ? 'The old value was a secret and was not stored.' : `It used to be ${v.from}.` })),
      ];
    });
  }
  return Object.entries(groups).flatMap(([scope, c]) => {
    const target = scope === 'user' ? 'User' : 'Machine';
    const admin = scope === 'machine';
    const hidden = (v) => String(v).startsWith('(hidden secret');
    const set = (name, value) =>
      hidden(value)
        ? { note: 'The old value was a secret and was not stored; set it again by hand.' }
        : { command: `[Environment]::SetEnvironmentVariable(${psq(name)}, ${psq(value)}, '${target}')` };
    return [
      ...c.added.map((v) => ({ what: `${target} variable ${v.name} was added`, command: `[Environment]::SetEnvironmentVariable(${psq(v.name)}, $null, '${target}')`, admin })),
      ...c.removed.map((v) => ({ what: `${target} variable ${v.name} was removed`, admin, ...set(v.name, v.version) })),
      ...c.changed.map((v) => ({ what: `${target} variable ${v.name} was changed`, admin, ...set(v.name, v.from) })),
    ];
  });
}

function files(c) {
  return c.written.map((path) => ({
    what: `${path} was written`,
    note: 'Check the file. If it existed before, restore it from a backup; if it is new, delete it if you do not need it.',
  }));
}

const MP_PARAM = { 'Folder or file': 'ExclusionPath', Program: 'ExclusionProcess', 'File type': 'ExclusionExtension' };

function defender(c) {
  const off = [...c.changed, ...c.added].filter((e) => e.name === REALTIME && (e.to ?? e.version) === 'off');
  return [
    ...off.map(() => ({ what: 'Real-time virus protection was turned off', command: 'Set-MpPreference -DisableRealtimeMonitoring $false', admin: true })),
    ...c.added.filter((e) => e.name !== REALTIME).map(defenderExclusion),
  ];
}

function defenderExclusion(e) {
  const [, label, value] = e.name.match(/^(Folder or file|Program|File type) (.*)$/) ?? [];
  return label
    ? { what: `Defender now skips ${value}`, command: `Remove-MpPreference -${MP_PARAM[label]} ${psq(value)}`, admin: true }
    : { what: `Defender exclusion ${e.name}`, note: 'Remove it in Windows Security > Virus & threat protection > Exclusions.' };
}

function profile(c) {
  return [...c.added.map((p) => p.name), ...c.changed.map((p) => p.name)].map((path) => ({
    what: `PowerShell profile ${path} was created or changed`,
    command: `notepad ${q(path)}`,
    note: 'Read it and remove lines you did not add yourself.',
  }));
}

function hosts(c, ctx = {}) {
  if (!c.added.length && !c.removed.length && !c.changed.length) return [];
  return [{
    what: 'The hosts file changed',
    command: ctx.unix ? 'sudo nano /etc/hosts' : 'Start-Process notepad "$env:SystemRoot\\System32\\drivers\\etc\\hosts" -Verb RunAs',
    admin: true,
    note: `Remove lines you did not add: ${c.added.map((e) => e.name).join(', ') || '(none added)'}.`,
  }];
}

function firewall(c) {
  return c.added.map((r) => {
    const name = r.name.replace(/ · (Inbound|Outbound)$/, '');
    return { what: `Firewall rule ${r.name} (${r.version}) was added`, command: `Remove-NetFirewallRule -DisplayName ${psq(name)}`, admin: true };
  });
}

function gitconfig(c) {
  return [
    ...c.added.map((s) => ({ what: `git setting ${s.name} was added`, command: `git config --global --unset-all ${s.name}` })),
    ...c.changed.map((s) => ({ what: `git setting ${s.name} changed`, command: `git config --global ${s.name} ${q(s.from)}`, note: 'If the setting had several values, edit ~/.gitconfig by hand instead.' })),
    ...c.removed.map((s) => ({ what: `git setting ${s.name} was removed`, command: `git config --global ${s.name} ${q(s.version)}` })),
  ];
}

function githooks(groups, ctx = {}) {
  return Object.entries(groups).flatMap(([group, c]) => {
    if (/hooks$/i.test(group)) {
      const file = (name) => (ctx.unix ? `${group}/${name}` : `${group}\\${name}`);
      return [
        ...c.added.map((h) => ({ what: `Git hook ${h.name} was added`, command: ctx.unix ? `rm ${q(file(h.name))}` : `Remove-Item -LiteralPath ${q(file(h.name))}`, note: 'Open the file first to see what it runs.' })),
        ...c.changed.map((h) => ({ what: `Git hook ${h.name} changed`, note: `Open ${file(h.name)} and check what it runs now.` })),
        ...c.removed.map((h) => ({ what: `Git hook ${h.name} was removed`, note: 'No automatic undo. Restore it from a backup if you need it.' })),
      ];
    }
    const repo = group.replace(/[\\/]\.git[\\/]config$/i, '');
    return [
      ...c.added.map((s) => ({ what: `Repo setting ${s.name} was set to ${s.version}`, command: `git -C ${q(repo)} config --local --unset-all ${s.name}` })),
      ...c.changed.map((s) => ({ what: `Repo setting ${s.name} changed`, command: `git -C ${q(repo)} config --local ${s.name} ${q(s.from)}` })),
      ...c.removed.map((s) => ({ what: `Repo setting ${s.name} was removed`, command: `git -C ${q(repo)} config --local ${s.name} ${q(s.version)}` })),
    ];
  });
}

const AGENT_FILES = {
  'Claude Code · MCP servers': '~/.claude.json (mcpServers)',
  'Claude Code · permission rules': '~/.claude/settings.json (permissions)',
  'Claude Code · settings': '~/.claude/settings.json',
  'Claude Code · hooks': '~/.claude/settings.json (hooks)',
  'Codex · MCP servers': '~/.codex/config.toml',
  'Codex · settings': '~/.codex/config.toml',
  'Codex · hooks': '~/.codex/hooks.json',
  'Gemini CLI · MCP servers': '~/.gemini/settings.json',
  'Gemini CLI · hooks': '~/.gemini/settings.json',
  'Antigravity · MCP servers': '~/.gemini/antigravity/mcp_config.json',
  'Antigravity · hooks': '~/.gemini/config/hooks.json',
  'Cursor · MCP servers': '~/.cursor/mcp.json',
};
const EDITORS = { 'VS Code · extensions': 'code', 'Cursor · extensions': 'cursor', 'Windsurf · extensions': 'windsurf' };

function agentconfig(groups) {
  return Object.entries(groups).flatMap(([group, c]) => {
    const editor = EDITORS[group];
    const file = AGENT_FILES[group] ?? 'the agent settings file';
    const claudeMcp = group === 'Claude Code · MCP servers';
    return [
      ...c.added.map((e) => {
        if (editor) return { what: `Extension ${e.name} ${e.version} was installed`, command: `${editor} --uninstall-extension ${e.name}` };
        if (claudeMcp && !/\(only in /.test(e.name)) return { what: `MCP server ${e.name} was added (${e.version})`, command: `claude mcp remove ${q(e.name)} -s user` };
        return { what: `${group}: ${e.name} was added (${e.version})`, note: `Remove it from ${file} if you did not want it.` };
      }),
      ...c.changed.map((e) => ({ what: `${group}: ${e.name} changed from ${e.from} to ${e.to}`, note: `Set it back in ${file} if you did not want this.` })),
      ...c.removed.map((e) => ({ what: `${group}: ${e.name} was removed`, note: editor ? `Reinstall it with ${editor} --install-extension ${e.name}.` : `Add it back to ${file} if you still need it.` })),
    ];
  });
}


// ---- macOS ----

// "~/x" -> "$HOME/x", so the path works inside double quotes in Terminal.
const shPath = (path) => path.replace(/^~(?=\/)/, '$HOME');

function macPath(groups) {
  // Files in /etc/paths.d are usually one line each, added by an installer: removing the
  // line (or the whole file) takes the folder off PATH for new terminals.
  // On Linux the folders sit on one PATH="a:b:c" line in /etc/environment.
  return Object.entries(groups).flatMap(([file, c]) => {
    const oneLine = file === '/etc/environment';
    return [
      ...c.added.map((dir) => ({ what: `PATH got ${dir} (${file})`, command: `sudo nano ${q(file)}`, admin: true, note: oneLine ? `Remove ${dir} from the PATH= line.` : `Remove the line ${dir}.` })),
      ...c.removed.map((dir) => ({ what: `PATH lost ${dir} (${file})`, command: `sudo nano ${q(file)}`, admin: true, note: oneLine ? `Add ${dir} back to the PATH= line.` : `Add the line ${dir} back.` })),
    ];
  });
}

function brew(groups) {
  return Object.entries(groups).flatMap(([kind, c]) => {
    if (kind === 'tap') {
      return [
        ...c.added.map((t) => ({ what: `Homebrew tap ${t.name} was added`, command: `brew untap ${t.name}`, note: 'Uninstall what you installed from it first.' })),
        ...c.removed.map((t) => ({ what: `Homebrew tap ${t.name} was removed`, command: `brew tap ${t.name}` })),
      ];
    }
    const cask = kind === 'cask' ? ' --cask' : '';
    const label = kind === 'cask' ? 'Homebrew app' : 'Homebrew package';
    return [
      ...c.added.map((p) => ({ what: `${label} ${p.name} ${p.version} was installed`, command: `brew uninstall${cask} ${p.name}`, ...(cask ? {} : { note: 'If brew says another package needs it, uninstall that one first. brew autoremove then removes what nothing needs.' }) })),
      ...c.removed.map((p) => ({ what: `${label} ${p.name} was removed`, command: `brew install${cask} ${p.name}`, note: `This installs the newest version, not ${p.version}.` })),
      ...c.changed.map((p) => ({ what: `${label} ${p.name} went from ${p.from} to ${p.to}`, note: 'Homebrew cannot easily go back to an older version. Check the release notes if something broke.' })),
    ];
  });
}

function apps(groups) {
  return Object.entries(groups).flatMap(([folder, c]) => [
    ...c.added.map((a) => ({ what: `App ${a.name}${a.version ? ` ${a.version}` : ''} was added to ${folder}`, command: `open -R ${q(shPath(`${folder}/${a.name}`))}`, note: 'This shows the app in Finder. Drag it to the Trash, or use its own uninstaller. If it came from Homebrew, use brew uninstall --cask instead.' })),
    ...c.removed.map((a) => ({ what: `App ${a.name} was removed from ${folder}`, note: 'No automatic undo. Download and install it again.' })),
    ...c.changed.map((a) => ({ what: `App ${a.name} went from ${a.from} to ${a.to}`, note: 'To go back, install the old version from the maker.' })),
  ]);
}

function launchd(groups) {
  return Object.entries(groups).flatMap(([folder, c]) => {
    const daemon = folder.endsWith('Daemons');
    const system = !folder.startsWith('~');
    const domain = daemon ? 'system' : 'gui/$(id -u)';
    const sudo = system ? 'sudo ' : '';
    const file = (name) => q(shPath(`${folder}/${name}`));
    return [
      ...c.added.map((j) => {
        // brew services names its files homebrew.mxcl.<name>.plist, or sh.brew.<name>.plist in newer Homebrew.
        const brewService = j.name.match(/^(?:homebrew\.mxcl|sh\.brew)\.(.+)\.plist$/);
        if (brewService) return { what: `${brewService[1]} now starts by itself (brew services)`, command: `${sudo}brew services stop ${brewService[1]}`, admin: system };
        return { what: `${j.name} now starts by itself (${j.version})`, command: `${daemon ? 'sudo ' : ''}launchctl bootout ${domain} ${file(j.name)}; ${sudo}rm ${file(j.name)}`, admin: system, note: 'Check what it runs first. The first part stops it, the second removes it.' };
      }),
      ...c.changed.map((j) => ({ what: `${j.name} now runs ${j.to}`, note: `It used to run ${j.from}. Open ${folder}/${j.name} to check it.` })),
      ...c.removed.map((j) => ({ what: `${j.name} no longer starts by itself`, note: 'No automatic undo. Reinstall the program if you still want it.' })),
    ];
  });
}

// System cron (Linux) keys name their file: "/etc/cron.d/x: line" or "/etc/cron.daily/x".
function cronStep(j, added) {
  const [, file, line] = j.name.match(/^(\/etc\/cron[^:]*?)(?::\s(.*))?$/) ?? [];
  if (!file) {
    return added
      ? { what: `Cron job added: ${j.name}`, command: 'crontab -e', note: 'Delete that line in the editor that opens, then save.' }
      : { what: `Cron job removed: ${j.name}`, command: 'crontab -e', note: 'Add the line back if you still want it.' };
  }
  if (!line) {
    return added
      ? { what: `Script ${file} now runs on a schedule`, command: `sudo rm ${q(file)}`, admin: true, note: 'Open it first to see what it runs.' }
      : { what: `Scheduled script ${file} was removed`, note: 'No automatic undo. Reinstall the program that owned it.' };
  }
  return { what: `${added ? 'System cron job added' : 'System cron job removed'} in ${file}: ${line}`, command: `sudo nano ${q(file)}`, admin: true, note: added ? 'Delete that line (or the whole file if it holds nothing else).' : 'Add the line back if you still want it.' };
}

function cron(c) {
  return [...c.added.map((j) => cronStep(j, true)), ...c.removed.map((j) => cronStep(j, false))];
}

function shellrc(groups, ctx = {}) {
  return Object.entries(groups).flatMap(([file, c]) => {
    const system = file.startsWith('/etc/');
    const open = system ? `sudo nano ${q(file)}` : ctx.mac ? `open -e ${q(shPath(file))}` : `nano ${q(shPath(file))}`;
    const added = c.added.map((l) => l.name);
    const removed = c.removed.map((l) => l.name);
    const steps = [];
    if (added.length) steps.push({ what: `${file} got ${added.length} new line${added.length === 1 ? '' : 's'}`, command: open, admin: system, note: `Remove the lines you did not want: ${added.join(' | ')}` });
    if (removed.length) steps.push({ what: `${file} lost ${removed.length} line${removed.length === 1 ? '' : 's'}`, command: open, admin: system, note: `Add back the lines you still want: ${removed.join(' | ')}` });
    return steps;
  });
}


// ---- Linux ----

function apt(groups) {
  return Object.entries(groups).flatMap(([kind, c]) => {
    if (kind === 'source' || kind === 'repo') {
      const update = kind === 'source' ? 'sudo apt update' : 'sudo dnf makecache';
      return [
        ...c.added.map((r) => {
          const file = r.name.split(': ')[0];
          return { what: `New software source: ${r.name}`, command: `sudo nano ${q(file)}`, admin: true, note: `Remove the line (or the whole file if it holds nothing else), then run ${update}. Uninstall what you installed from it first.` };
        }),
        ...c.removed.map((r) => ({ what: `Software source removed: ${r.name}`, note: 'Add it back if you still need it.' })),
      ];
    }
    const tool = kind === 'rpm' ? 'dnf' : 'apt';
    return [
      ...c.added.map((p) => ({ what: `Package ${p.name} ${p.version} was installed`, command: `sudo ${tool} remove ${p.name}`, admin: true, note: `${tool === 'apt' ? 'sudo apt autoremove' : 'sudo dnf autoremove'} then removes what it pulled in and nothing else needs.` })),
      ...c.removed.map((p) => ({ what: `Package ${p.name} was removed`, command: `sudo ${tool} install ${p.name}`, admin: true })),
      ...c.changed.map((p) => ({ what: `Package ${p.name} went from ${p.from} to ${p.to}`, note: `Going back needs the old version: sudo ${tool} install ${p.name}${tool === 'apt' ? '=' : '-'}${p.from}, if it is still available.` })),
    ];
  });
}

function snap(groups) {
  return Object.entries(groups).flatMap(([kind, c]) => [
    ...c.added.map((p) => ({ what: `${kind === 'snap' ? 'Snap' : 'Flatpak'} ${p.name} ${p.version} was installed`, command: kind === 'snap' ? `sudo snap remove ${p.name}` : `flatpak uninstall ${p.name}`, admin: kind === 'snap' })),
    ...c.removed.map((p) => ({ what: `${kind === 'snap' ? 'Snap' : 'Flatpak'} ${p.name} was removed`, command: kind === 'snap' ? `sudo snap install ${p.name}` : `flatpak install ${p.name}`, admin: kind === 'snap' })),
    ...c.changed.map((p) => ({ what: `${kind === 'snap' ? 'Snap' : 'Flatpak'} ${p.name} went from ${p.from} to ${p.to}`, ...(kind === 'snap' ? { command: `sudo snap revert ${p.name}`, admin: true } : { note: 'Flatpak can go back with flatpak update --commit=<old commit>.' }) })),
  ]);
}

function systemd(groups) {
  return Object.entries(groups).flatMap(([folder, c]) => {
    const user = folder.startsWith('~');
    const ctl = user ? 'systemctl --user' : 'sudo systemctl';
    const rm = user ? 'rm' : 'sudo rm';
    const path = (name) => q(shPath(`${folder}/${name}`));
    const unitOf = (name) => name.split('/').pop();
    // A new unit file and its "enabled" link come together: one step for both.
    const newFiles = new Set(c.added.filter((u) => !u.name.includes('/')).map((u) => u.name));
    const steps = [];
    for (const u of c.added) {
      if (u.name.endsWith('.conf')) {
        steps.push({ what: `Override ${u.name} changes what a unit runs (${u.version})`, command: `${rm} ${path(u.name)}; ${ctl} daemon-reload`, admin: !user });
      } else if (u.name.includes('/')) {
        if (newFiles.has(unitOf(u.name))) continue;
        steps.push({ what: `${unitOf(u.name)} now starts by itself (${u.version})`, command: `${ctl} disable --now ${unitOf(u.name)}`, admin: !user });
      } else {
        steps.push({ what: `New ${user ? 'user ' : ''}service ${u.name} (${u.version})`, command: `${ctl} disable --now ${u.name}; ${rm} ${path(u.name)}`, admin: !user, note: folder === '/etc/systemd/user' ? 'This one runs for every user who logs in.' : 'Check what it runs first. The first part stops it, the second removes it.' });
      }
    }
    for (const u of c.changed) steps.push({ what: `${u.name} now runs ${u.to}`, note: `It used to run ${u.from}. Check ${folder}/${u.name}.` });
    for (const u of c.removed) steps.push({ what: `${u.name} no longer starts by itself`, note: 'No automatic undo. Enable it again with systemctl enable if you still want it.' });
    return steps;
  });
}

function autostart(groups) {
  return Object.entries(groups).flatMap(([folder, c]) => {
    const user = folder.startsWith('~');
    return [
      ...c.added.map((e) => ({ what: `${e.name} now starts when you log in (${e.version})`, command: `${user ? 'rm' : 'sudo rm'} ${q(shPath(`${folder}/${e.name}`))}`, admin: !user })),
      ...c.changed.map((e) => ({ what: `${e.name} now starts ${e.to}`, note: `It used to start ${e.from}.` })),
      ...c.removed.map((e) => ({ what: `${e.name} no longer starts at login`, note: 'No automatic undo.' })),
    ];
  });
}

function accounts(groups) {
  const steps = [];
  const members = (v) => String(v ?? '').split(', ').filter(Boolean);
  for (const u of groups.users?.added ?? []) steps.push({ what: `User account ${u.name} was added (${u.version})`, command: `sudo userdel ${u.name}`, admin: true, note: `Only if nothing needs it: a service may run as this user. Check first with: ps -u ${u.name}` });
  for (const u of groups.users?.removed ?? []) steps.push({ what: `User account ${u.name} was removed`, note: 'No automatic undo.' });
  for (const u of groups.users?.changed ?? []) steps.push({ what: `User account ${u.name} changed from ${u.from} to ${u.to}`, note: 'Check it with: getent passwd ' + u.name });
  for (const g of groups.groups?.added ?? []) steps.push({ what: `Group ${g.name} was added${g.version ? ` (members: ${g.version})` : ''}`, command: `sudo groupdel ${g.name}`, admin: true, note: 'Only if nothing needs it.' });
  for (const g of groups.groups?.changed ?? []) {
    for (const m of members(g.to).filter((m) => !members(g.from).includes(m))) {
      steps.push({ what: `${m} was added to group ${g.name}`, command: `sudo gpasswd -d ${m} ${g.name}`, admin: true });
    }
    for (const m of members(g.from).filter((m) => !members(g.to).includes(m))) {
      steps.push({ what: `${m} was removed from group ${g.name}`, command: `sudo gpasswd -a ${m} ${g.name}`, admin: true });
    }
  }
  for (const g of groups.groups?.removed ?? []) steps.push({ what: `Group ${g.name} was removed`, note: 'No automatic undo.' });
  return steps;
}

const UNDO = { agentconfig, githooks, defender, profile, hosts, firewall, gitconfig, npm, pip, pytools, winget, choco, scoop, uninstall, path, env, services, tasks, ports, runkeys, files, brew, apps, launchd, cron, shellrc, apt, snap, systemd, autostart, accounts };

// Undo steps for one area's changes (or a single change from eachChange).
export function undoSteps(name, changes, platform = 'win32', receipt) {
  // On macOS and Linux, steps that need admin rights start with sudo (it asks for your password).
  const ctx = { mac: platform === 'darwin', linux: platform === 'linux', receipt };
  ctx.unix = ctx.mac || ctx.linux;
  if (!changes || changes.skipped || !UNDO[name]) return [];
  return UNDO[name](changes, ctx).map((step) => ({
    collector: name,
    ...step,
    ...(ctx.unix && step.admin ? { admin: 'sudo' } : {}),
    ...(step.command && commandEffect(step.command) ? { does: commandEffect(step.command) } : {}),
  }));
}

export function undoSuggestions(diff) {
  return Object.entries(diff.collectors).flatMap(([name, changes]) => undoSteps(name, changes, diff.platform, diff));
}

// What an undo command does, in plain words, so the button is never a leap of faith.
// Checked in order; the first match wins.
const EFFECTS = [
  [/^npm uninstall -g /, 'Uninstalls the package.'],
  [/^npm install -g /, 'Installs the earlier version again.'],
  [/ -m pip uninstall /, 'Uninstalls the package from this Python.'],
  [/ -m pip install /, 'Installs the earlier version again.'],
  [/^(pipx|uv tool) uninstall /, 'Uninstalls the tool.'],
  [/^(pipx|uv tool) install /, 'Installs the earlier version again.'],
  [/^(winget|scoop) uninstall /, 'Uninstalls the app.'],
  [/^choco uninstall /, 'Uninstalls the package.'],
  [/^(winget|choco|scoop) (install|reset) /, 'Goes back to the earlier version.'],
  [/^start ms-settings:appsfeatures/, 'Opens Settings > Apps, where you uninstall it.'],
  [/^rundll32 sysdm\.cpl,EditEnvironmentVariables/, 'Opens the Environment Variables window.'],
  [/^Stop-Service .*sc\.exe delete/, 'Stops the service and deletes it.'],
  [/^Set-Service .* -StartupType (\w+)/, (m) => `Sets the startup type back to ${m[1]}.`],
  [/^Unregister-ScheduledTask /, 'Deletes the scheduled task.'],
  [/^(Stop-Process|pkill) /, 'Stops the program now. It can start again if something launches it.'],
  [/^sudo (ss|lsof) /, 'Shows which program it is.'],
  [/^Remove-Item -LiteralPath .*\\Start Menu\\Programs\\Startup\\/i, 'Deletes the shortcut, so it no longer starts at login. The program stays installed.'],
  [/^reg delete /, 'Deletes the startup entry, so it no longer starts at login. The program stays installed.'],
  [/^reg add /, 'Puts the earlier startup entry back.'],
  [/^Remove-MpPreference /, 'Removes the exclusion, so Windows Defender scans it again.'],
  [/^Set-MpPreference -DisableRealtimeMonitoring \$false/, 'Turns real-time virus protection back on.'],
  [/^Remove-NetFirewallRule /, 'Deletes the firewall rule.'],
  [/^\[Environment\]::SetEnvironmentVariable\('[^']*', \$null/, 'Deletes the variable.'],
  [/^\[Environment\]::SetEnvironmentVariable\(/, 'Sets the earlier value again.'],
  [/^git config --global --unset-all /, 'Removes the setting.'],
  [/^git config --global /, 'Sets the earlier value again.'],
  [/^git -C .* --unset-all /, 'Removes the repo setting.'],
  [/^git -C .* config --local /, 'Sets the earlier value again.'],
  [/^claude mcp remove /, 'Removes the MCP server from Claude Code.'],
  [/--uninstall-extension /, 'Uninstalls the extension.'],
  [/^(Remove-Item -LiteralPath|rm) .*[\\/]\.git[\\/]hooks[\\/]/, 'Deletes the hook.'],
  [/^brew untap /, 'Removes the tap.'],
  [/^brew uninstall /, 'Uninstalls it.'],
  [/^brew install /, 'Installs it again.'],
  [/brew services stop /, 'Stops the service and keeps it from starting at login.'],
  [/^open -R /, 'Shows the app in Finder.'],
  [/launchctl bootout /, 'Stops the job and deletes its file, so it no longer starts by itself.'],
  [/^crontab -e$/, 'Opens your cron jobs in an editor.'],
  [/^sudo (apt|dnf) remove /, 'Uninstalls the package.'],
  [/^sudo (apt|dnf) install /, 'Installs it again.'],
  [/^(sudo snap remove|flatpak uninstall) /, 'Uninstalls it.'],
  [/^sudo snap revert /, 'Goes back to the earlier version.'],
  [/disable --now [^;]+; /, 'Stops it, keeps it from starting by itself, and deletes its file.'],
  [/disable --now /, 'Stops it and keeps it from starting by itself.'],
  [/daemon-reload$/, 'Deletes the override and reloads systemd.'],
  [/^sudo userdel /, 'Deletes the user account.'],
  [/^sudo groupdel /, 'Deletes the group.'],
  [/^sudo gpasswd -d /, 'Takes the user out of the group again.'],
  [/^sudo gpasswd -a /, 'Adds the user back to the group.'],
  [/^(sudo )?nano |^notepad /, 'Opens the file in an editor.'],
  [/^Start-Process notepad .*hosts/, 'Opens the hosts file in Notepad as Administrator.'],
  [/^(sudo )?rm |^Remove-Item /, 'Deletes the file.'],
];

export function commandEffect(command = '') {
  for (const [pattern, effect] of EFFECTS) {
    const m = String(command).match(pattern);
    if (m) return typeof effect === 'function' ? effect(m) : effect;
  }
  return null;
}
