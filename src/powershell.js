// Runs a short PowerShell script and parses its JSON output.
// The script must use only single quotes, because it is passed inside double quotes.
export async function runPowerShellJson(run, script) {
  // UTF-8 output, so names with æ, ø, å (Norwegian Windows) are not garbled.
  const utf8 = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ';
  const stdout = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', `${utf8}${script} | ConvertTo-Json -Compress -Depth 3`]);
  if (stdout === null) throw new Error('PowerShell command failed');
  return parsePowerShellJson(stdout);
}

// ConvertTo-Json gives a single object (not an array) when there is one result,
// and nothing at all when there are none. Always return an array.
export function parsePowerShellJson(stdout) {
  const text = stdout.replace(/^﻿/, '').trim();
  if (!text) return [];
  const json = JSON.parse(text);
  return Array.isArray(json) ? json : [json];
}

export function requireWindows(name) {
  if (process.platform !== 'win32') throw new Error(`${name} is Windows-only`);
}
