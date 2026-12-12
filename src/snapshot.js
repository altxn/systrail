import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { run as defaultRun } from './run.js';
import { collectNpm, npmInventory } from './collectors/npm.js';
import { collectPip } from './collectors/pip.js';
import { collectWinget } from './collectors/winget.js';
import { collectPath } from './collectors/path.js';
import { collectServices } from './collectors/services.js';
import { collectTasks } from './collectors/tasks.js';
import { collectPorts } from './collectors/ports.js';
import { collectRunKeys } from './collectors/runkeys.js';
import { collectChoco } from './collectors/choco.js';
import { collectScoop } from './collectors/scoop.js';
import { collectEnv } from './collectors/env.js';
import { collectUninstall } from './collectors/uninstall.js';
import { collectDefender } from './collectors/defender.js';
import { collectProfile } from './collectors/profile.js';
import { collectHosts } from './collectors/hosts.js';
import { collectFirewall } from './collectors/firewall.js';
import { collectGitConfig } from './collectors/gitconfig.js';
import { collectGitHooks } from './collectors/githooks.js';
import { collectAgentConfig } from './collectors/agentconfig.js';
import { collectBrew } from './collectors/brew.js';
import { collectApps } from './collectors/apps.js';
import { collectLaunchd } from './collectors/launchd.js';
import { collectCron } from './collectors/cron.js';
import { collectShellRc } from './collectors/shellrc.js';
import { collectApt } from './collectors/apt.js';
import { collectSnap } from './collectors/snap.js';
import { collectSystemd } from './collectors/systemd.js';
import { collectAutostart } from './collectors/autostart.js';
import { collectAccounts } from './collectors/accounts.js';
import { collectPytools } from './collectors/pytools.js';

export const COLLECTORS = {
  npm: collectNpm,
  pip: collectPip,
  pytools: collectPytools,
  winget: collectWinget,
  choco: collectChoco,
  scoop: collectScoop,
  uninstall: collectUninstall,
  path: collectPath,
  env: collectEnv,
  services: collectServices,
  tasks: collectTasks,
  ports: collectPorts,
  runkeys: collectRunKeys,
  defender: collectDefender,
  profile: collectProfile,
  hosts: collectHosts,
  firewall: collectFirewall,
  gitconfig: collectGitConfig,
  githooks: collectGitHooks,
  agentconfig: collectAgentConfig,
  brew: collectBrew,
  apps: collectApps,
  launchd: collectLaunchd,
  cron: collectCron,
  shellrc: collectShellRc,
  apt: collectApt,
  snap: collectSnap,
  systemd: collectSystemd,
  autostart: collectAutostart,
  accounts: collectAccounts,
};

// Which checks run on which system. Windows-only checks are not even tried on a Mac (and
// the other way round), so the receipt doesn't list them as "not checked".
const COMMON = ['npm', 'pip', 'pytools', 'path', 'ports', 'hosts', 'gitconfig', 'githooks', 'agentconfig'];
const BY_PLATFORM = {
  win32: ['winget', 'choco', 'scoop', 'uninstall', 'env', 'services', 'tasks', 'runkeys', 'defender', 'profile', 'firewall'],
  darwin: ['brew', 'apps', 'launchd', 'cron', 'shellrc'],
  linux: ['apt', 'snap', 'brew', 'env', 'systemd', 'autostart', 'cron', 'shellrc', 'accounts'],
};
export function collectorsFor(platform = process.platform) {
  const wanted = new Set([...COMMON, ...(BY_PLATFORM[platform] ?? [])]);
  return Object.keys(COLLECTORS).filter((name) => wanted.has(name));
}

// Runs every collector and returns one JSON-friendly snapshot.
// A collector that fails is recorded with its error instead of stopping the whole snapshot.
// cwd is the project folder (for its git hooks); collectors that don't need it ignore it.
export async function takeSnapshot({ run = defaultRun, only, cwd, platform = process.platform, npmPrefix } = {}) {
  const snapshot = {
    schema: 1,
    createdAt: new Date().toISOString(),
    platform: { os: platform, release: os.release() },
    collectors: {},
  };
  // os.release() on a Mac is the kernel version (24.1.0); the macOS version is more useful.
  if (platform === 'darwin') {
    const version = (await run('sw_vers', ['-productVersion']))?.trim();
    if (version) snapshot.platform.version = version;
  }
  // Linux: the distribution name ("Ubuntu 24.04.1 LTS") from /etc/os-release.
  if (platform === 'linux') {
    const text = await readFile('/etc/os-release', 'utf8').catch(() => '');
    const name = text.match(/^PRETTY_NAME="?([^"\n]*)"?/m)?.[1];
    if (name) snapshot.platform.version = name;
  }
  // Collectors run at the same time; most of the wait is starting PowerShell, npm and
  // winget, so running them side by side cuts the total to roughly the slowest one.
  const names = (only ? Object.keys(COLLECTORS) : collectorsFor(platform)).filter((name) => !only || only.includes(name));
  const results = await Promise.all(
    names.map(async (name) => {
      const started = Date.now();
      try {
        const result = name === 'npm' ? await npmInventory(run, { cwd, npmPrefix }) : { data: await COLLECTORS[name](run, { cwd }) };
        return [name, { ok: true, ...result, ms: Date.now() - started }];
      } catch (err) {
        return [name, { ok: false, error: err.message, ms: Date.now() - started }];
      }
    }),
  );
  for (const [name, result] of results) snapshot.collectors[name] = result;
  return snapshot;
}
