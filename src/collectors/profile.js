// PowerShell profiles: scripts PowerShell runs every time it opens a window, for both
// Windows PowerShell (5) and PowerShell 7. A line added here runs again and again, so it
// is a quiet way to make something start. Only a fingerprint (hash) of each file is kept.

import { runPowerShellJson, requireWindows } from '../powershell.js';

// Profile paths for both PowerShell versions, under the real Documents folder (which can
// be moved to OneDrive), plus the all-users profiles.
const SCRIPT =
  "$docs = [Environment]::GetFolderPath('MyDocuments'); " +
  "$paths = @((Join-Path $docs 'WindowsPowerShell\\profile.ps1'), (Join-Path $docs 'WindowsPowerShell\\Microsoft.PowerShell_profile.ps1'), " +
  "(Join-Path $docs 'PowerShell\\profile.ps1'), (Join-Path $docs 'PowerShell\\Microsoft.PowerShell_profile.ps1'), " +
  "(Join-Path $PSHOME 'profile.ps1'), (Join-Path $PSHOME 'Microsoft.PowerShell_profile.ps1')); " +
  "$paths | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { [pscustomobject]@{ Path = $_; Hash = (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash; Lines = @(Get-Content -LiteralPath $_).Count } }";

// Returns { path: "12 lines · fingerprint ab12cd34" }.
export function parseProfiles(items) {
  const result = {};
  for (const p of items) result[p.Path] = `${p.Lines} line${p.Lines === 1 ? '' : 's'} · fingerprint ${String(p.Hash).slice(0, 8).toLowerCase()}`;
  return result;
}

export async function collectProfile(run) {
  requireWindows('PowerShell profiles');
  return parseProfiles(await runPowerShellJson(run, SCRIPT));
}
