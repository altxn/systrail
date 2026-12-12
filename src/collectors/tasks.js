// Scheduled tasks: commands Windows runs at set times or events (at logon, every hour).
// Tools use them for auto-updaters, but a new task is also a classic way to make
// something run again later without anyone noticing.

import { runPowerShellJson, requireWindows } from '../powershell.js';

const SCRIPT =
  "Get-ScheduledTask | Select-Object TaskPath,TaskName,@{n='Run';e={($_.Actions | ForEach-Object { ($_.Execute + ' ' + $_.Arguments).Trim() }) -join ' ; '}}";

// Returns { "\\Folder\\TaskName": "what it runs" }.
export function parseTasks(items) {
  const tasks = {};
  for (const t of items) tasks[`${t.TaskPath}${t.TaskName}`] = t.Run ?? '';
  return tasks;
}

export async function collectTasks(run) {
  requireWindows('scheduled tasks');
  return parseTasks(await runPowerShellJson(run, SCRIPT));
}
