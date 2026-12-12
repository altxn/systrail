// Services: programs Windows runs in the background, often from boot and often with
// high privileges. A new service (or one switched to start automatically) is a
// lasting change that keeps running after the agent session ends.

import { runPowerShellJson, requireWindows } from '../powershell.js';

const SCRIPT =
  "Get-Service | Select-Object Name,DisplayName,@{n='StartType';e={[string]$_.StartType}}";

// Returns { serviceName: "StartType (Display name)" }. Running/Stopped is left out on
// purpose: it changes all the time and would hide the real changes.
export function parseServices(items) {
  const services = {};
  for (const s of items) services[s.Name] = `${s.StartType} (${s.DisplayName})`;
  return services;
}

export async function collectServices(run) {
  requireWindows('services');
  return parseServices(await runPowerShellJson(run, SCRIPT));
}
