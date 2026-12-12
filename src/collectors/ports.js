// Listening ports: network "doors" a program has opened and is waiting on (a dev
// server on 3000, a database on 5432). One left open after the session means a
// program is still running, and 0.0.0.0 means other computers on the network can reach it.

import { runPowerShellJson, requireWindows } from '../powershell.js';

const SCRIPT =
  "Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,@{n='Process';e={(Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName}}";

// Programs often open a random high port (49152-65535) on 127.0.0.1 just to talk to
// themselves, and pick a new one each run. Those are grouped per program so a restart
// does not look like a change; a NEW program listening still shows up.
const isLoopback = (addr) => addr === '127.0.0.1' || addr === '::1';
// Linux hands out these "ephemeral" ports from 32768 up; Windows and macOS from 49152.
const isDynamic = (port, platform) => Number(port) >= (platform === 'linux' ? 32768 : 49152);

// Returns { "address:port": "process name" }. Process ids are left out; they change.
export function parsePorts(items, platform = process.platform) {
  const ports = {};
  for (const p of items) {
    const process = p.Process ?? 'unknown';
    const key = isLoopback(p.LocalAddress) && isDynamic(p.LocalPort, platform)
      ? `${p.LocalAddress}:random (${process})`
      : `${p.LocalAddress}:${p.LocalPort}`;
    ports[key] = process;
  }
  return ports;
}

// macOS: `lsof -F` prints one field per line: "c" command name, "n" address. Without
// admin rights lsof only sees your own programs, which is where an agent's server runs.
//   cnode / n*:3000 / n127.0.0.1:5432 / n[::1]:8080
export function parseLsof(stdout) {
  const items = [];
  let process = 'unknown';
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith('c')) process = line.slice(1);
    else if (line.startsWith('p')) process = 'unknown';
    else if (line.startsWith('n')) {
      const at = line.lastIndexOf(':');
      if (at < 0) continue;
      let address = line.slice(1, at).replace(/^\[|\]$/g, '');
      if (address === '*') address = '0.0.0.0';
      items.push({ LocalAddress: address, LocalPort: Number(line.slice(at + 1)), Process: process });
    }
  }
  return items;
}

// Linux: `ss -Htlnp`, one listening socket per line:
//   LISTEN 0 4096 127.0.0.1:11434 0.0.0.0:* users:(("ollama",pid=812,fd=3))
//   LISTEN 0 511  [::]:80         [::]:*
// Without admin rights the program name is only shown for your own programs.
export function parseSs(stdout) {
  const items = [];
  for (const line of stdout.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5 || parts[0] !== 'LISTEN') continue;
    const local = parts[3];
    const at = local.lastIndexOf(':');
    let address = local.slice(0, at).replace(/%\S+$/, '').replace(/^\[|\]$/g, '');
    if (address === '*') address = '0.0.0.0';
    const process = line.match(/users:\(\("([^"]+)"/)?.[1] ?? 'unknown';
    items.push({ LocalAddress: address, LocalPort: Number(local.slice(at + 1)), Process: process });
  }
  return items;
}

export async function collectPorts(run) {
  if (process.platform === 'linux') {
    const ss = await run('ss', ['-Htlnp']);
    if (ss !== null) return parsePorts(parseSs(ss));
    const lsof = await run('lsof', ['-nP', '+c', '0', '-iTCP', '-sTCP:LISTEN', '-Fcn']);
    if (lsof === null) throw new Error('neither ss nor lsof found');
    return parsePorts(parseLsof(lsof));
  }
  if (process.platform === 'darwin') {
    // +c 0: full program names (lsof cuts them to 9 letters by default).
    const stdout = await run('lsof', ['-nP', '+c', '0', '-iTCP', '-sTCP:LISTEN', '-Fcn']);
    // lsof exits with an error when nothing is listening.
    return parsePorts(stdout === null ? [] : parseLsof(stdout));
  }
  requireWindows('ports');
  return parsePorts(await runPowerShellJson(run, SCRIPT));
}
