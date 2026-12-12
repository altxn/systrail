// Scoop: a package manager that installs command-line tools into your user folder
// (~\scoop), without Administrator rights, and adds them to PATH via "shims".

import { requireWindows } from '../powershell.js';

// Parses `scoop export`, which prints JSON: { "apps": [{ "Name": ..., "Version": ... }] }.
export function parseScoop(stdout) {
  const json = JSON.parse(stdout.replace(/^﻿/, ''));
  const packages = {};
  for (const app of json.apps ?? []) packages[app.Name] = app.Version ?? null;
  return packages;
}

export async function collectScoop(run) {
  requireWindows('scoop');
  const stdout = await run('scoop', ['export']);
  // Not installed counts as "no packages": if scoop itself gets installed during the
  // session, everything it brings shows up as added.
  if (stdout === null) return {};
  return parseScoop(stdout);
}
