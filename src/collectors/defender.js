// Windows Defender: folders, programs and file types the antivirus skips, and whether
// real-time protection (checking files as they arrive) is on. Adding an exclusion is a
// classic trick to hide something from the virus scanner, and builds are a common reason
// people turn scanning off, so both are worth a look. Windows only shows exclusions to an
// Administrator; in a normal terminal this area is reported as "not checked".

import { runPowerShellJson, requireWindows } from '../powershell.js';

const SCRIPT = 'Get-MpPreference | Select-Object ExclusionPath,ExclusionProcess,ExclusionExtension,DisableRealtimeMonitoring';
const KINDS = { ExclusionPath: 'Folder or file', ExclusionProcess: 'Program', ExclusionExtension: 'File type' };
const HIDDEN = /must be an administrator/i;
export const REALTIME = 'Real-time protection';

// Returns { "Folder or file C:\x": "excluded", ..., "Real-time protection": "on" }.
// Throws when Windows hides the list.
export function parseDefender(items) {
  const result = {};
  for (const item of items) {
    for (const [field, label] of Object.entries(KINDS)) {
      const values = [item[field] ?? []].flat().filter(Boolean);
      if (values.some((v) => HIDDEN.test(v))) throw new Error('needs an Administrator terminal to read Defender exclusions');
      for (const v of values) result[`${label} ${v}`] = 'excluded from virus scans';
    }
    if (typeof item.DisableRealtimeMonitoring === 'boolean') result[REALTIME] = item.DisableRealtimeMonitoring ? 'off' : 'on';
  }
  return result;
}

export async function collectDefender(run) {
  requireWindows('Defender');
  return parseDefender(await runPowerShellJson(run, SCRIPT));
}
