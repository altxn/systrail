// Installed programs ("Uninstall keys"): every normal installer registers the program
// in the registry so it shows up in Settings > Apps. This catches programs installed
// without winget/choco/scoop, for example by running a downloaded setup.exe or .msi.

import { runPowerShellJson, requireWindows } from '../powershell.js';

const SCRIPT = [
  "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
  'ForEach-Object { Get-ItemProperty $_ -ErrorAction SilentlyContinue }',
  'Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 }',
  "Select-Object DisplayName,DisplayVersion,PSChildName,@{n='Scope';e={ if ($_.PSParentPath -like '*WOW6432Node*') { 'machine-32bit' } elseif ($_.PSDrive.Name -eq 'HKCU') { 'user' } else { 'machine' } }}",
].join(' | ');

// Returns { scope: { "Program name": version } }. Hidden system components are left out.
export function parseUninstall(items) {
  const result = { user: {}, machine: {}, 'machine-32bit': {} };
  for (const p of items) {
    const group = (result[p.Scope] ??= {});
    const name = p.DisplayName in group ? `${p.DisplayName} [${p.PSChildName}]` : p.DisplayName;
    group[name] = p.DisplayVersion ?? '';
  }
  return result;
}

export async function collectUninstall(run) {
  requireWindows('installed programs');
  return parseUninstall(await runPowerShellJson(run, SCRIPT));
}
