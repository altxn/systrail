// Run keys: registry lists of programs Windows starts automatically when you log in
// (HKCU for your user, HKLM for everyone). RunOnce entries run once at next login.
// An entry here means something will start every time you sign in.
// The Startup folders do the same with files (usually shortcuts), and many installers
// use them instead of the registry, so they are listed here too.

import { requireWindows, runPowerShellJson } from '../powershell.js';

export const RUN_KEYS = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce',
];

// Parses `reg query <key>` into { valueName: command }. reg separates columns with
// four spaces, which lets value names themselves contain single spaces.
export function parseRegValues(stdout) {
  const values = {};
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(/^ {4}(.+?) {4}(REG_\w+) {4}(.*)$/);
    if (match) values[match[1]] = match[3];
  }
  return values;
}

// Group names for the two Startup folders, written with the environment variable so
// they read the same on every computer and can be used in an undo command.
export const STARTUP_FOLDERS = {
  user: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
  common: '%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\StartUp',
};

export const isStartupFolder = (group) => /\\Start Menu\\Programs\\Startup$/i.test(group);

// Lists both Startup folders. A shortcut is shown as the program it opens, so the
// receipt can say what will start (and check its signature), not just "Ollama.lnk".
const STARTUP_SCRIPT =
  "$shell = New-Object -ComObject WScript.Shell; " +
  "@(@{ k = 'user'; p = [Environment]::GetFolderPath('Startup') }, @{ k = 'common'; p = [Environment]::GetFolderPath('CommonStartup') }) | ForEach-Object { $scope = $_.k; " +
  "if ($_.p -and (Test-Path -LiteralPath $_.p)) { Get-ChildItem -LiteralPath $_.p -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object { " +
  "$t = $_.FullName; if ($_.Extension -eq '.lnk') { $l = $shell.CreateShortcut($_.FullName); if ($l.TargetPath) { $t = ('\"' + $l.TargetPath + '\" ' + $l.Arguments).Trim() } }; " +
  "[pscustomobject]@{ Scope = $scope; Name = $_.Name; Target = $t } } } }";

// Returns { [STARTUP_FOLDERS.user]: { name: target }, [STARTUP_FOLDERS.common]: {...} }.
export function parseStartup(items) {
  const out = { [STARTUP_FOLDERS.user]: {}, [STARTUP_FOLDERS.common]: {} };
  for (const item of items) {
    const group = STARTUP_FOLDERS[item.Scope];
    if (group && item.Name) out[group][item.Name] = item.Target ?? '';
  }
  return out;
}

export async function collectRunKeys(run) {
  requireWindows('Run keys');
  const result = {};
  for (const key of RUN_KEYS) {
    const stdout = await run('reg', ['query', key]);
    result[key] = stdout === null ? {} : parseRegValues(stdout);
  }
  try {
    Object.assign(result, parseStartup(await runPowerShellJson(run, STARTUP_SCRIPT)));
  } catch {
    // Leave the Startup folders out; the diff then skips them instead of guessing.
  }
  return result;
}
