// Who is behind a new autostart entry, scheduled task or service? For each one that was
// added or changed, this finds the program file it runs and asks Windows (or macOS)
// whether that file is digitally signed, and by whom. A valid signature from a known publisher is a
// good sign; "not signed" is not proof of harm, but worth a closer look.
// Read-only and local: Get-AuthenticodeSignature only reads the file.

import { runPowerShellJson } from './powershell.js';
import { changeRows } from './present.js';

// Pulls the program path out of a command line:
// '"C:\Program Files\X\x.exe" --flag' -> 'C:\Program Files\X\x.exe'
// 'C:\Tools\y.exe /s'                   -> 'C:\Tools\y.exe'
// 'rundll32.exe shell32.dll,Foo'        -> 'rundll32.exe'
export function programPath(command) {
  const text = String(command ?? '').trim();
  if (!text) return '';
  if (text.startsWith('"')) return text.slice(1).split('"')[0];
  const match = text.match(/^(.+?\.(exe|com|bat|cmd|ps1|vbs|js|msi))(?=\s|$)/i);
  return match ? match[1] : text.split(/\s+/)[0];
}

// The added or changed autostart entries, tasks and services: [{ key, collector, name, command }].
export function programTargets(diff) {
  const out = [];
  for (const collector of ['runkeys', 'tasks', 'services', 'launchd', 'systemd', 'autostart']) {
    for (const r of changeRows(diff.collectors?.[collector])) {
      if (r.kind === 'removed') continue;
      let command = collector === 'services' ? '' : r.kind === 'changed' ? r.detail.split(' → ').pop() : r.detail;
      // launchd, systemd and autostart lines are "program args · at login · …"
      // (systemd's enabled links start with "enabled · ").
      if (['launchd', 'systemd', 'autostart'].includes(collector)) command = command.replace(/^enabled · /, '').split(' · ')[0];
      if (collector === 'systemd' && (/^(masked|fingerprint |timer: )/.test(command) || r.name.endsWith('.conf'))) continue;
      out.push({ key: `${collector}|${r.group ? `${r.group}|` : ''}${r.name}`, collector, name: r.name, command });
    }
  }
  return out;
}

const toBase64 = (value) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64');

// Services keep their program in the service settings, so ask for it by name first.
const SERVICE_PATHS = (names) =>
  `$names = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${toBase64(names)}')) | ConvertFrom-Json; ` +
  "$names | ForEach-Object { $s = Get-CimInstance Win32_Service -Filter ('Name=''' + $_ + '''') -ErrorAction SilentlyContinue; [pscustomobject]@{ Name = $_; Path = [string]$s.PathName } }";

const SIGNATURES = (paths) =>
  `$paths = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${toBase64(paths)}')) | ConvertFrom-Json; ` +
  '$paths | ForEach-Object { $p = [Environment]::ExpandEnvironmentVariables($_); ' +
  "if (-not [IO.Path]::IsPathRooted($p)) { $c = Get-Command $p -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { $p = $c.Source } }; " +
  "if (Test-Path -LiteralPath $p -PathType Leaf) { $sig = Get-AuthenticodeSignature -LiteralPath $p; " +
  "$who = if ($sig.SignerCertificate) { ($sig.SignerCertificate.Subject -split ',')[0] -replace '^CN=', '' } else { '' }; " +
  "[pscustomobject]@{ Input = $_; Path = $p; Exists = $true; Status = [string]$sig.Status; Signer = $who } } " +
  "else { [pscustomobject]@{ Input = $_; Path = $p; Exists = $false; Status = ''; Signer = '' } } }";

// Returns { key: { path, exists, status, signer } }. Empty off Windows or when nothing
// relevant changed. Never throws: a failed check just leaves the receipt without it.
export async function checkPrograms(diff, run) {
  if (process.platform === 'darwin') return checkMacPrograms(programTargets(diff), run);
  if (process.platform === 'linux') return checkLinuxPrograms(programTargets(diff), run);
  if (process.platform !== 'win32') return {};
  const targets = programTargets(diff);
  if (!targets.length) return {};
  try {
    const services = targets.filter((t) => t.collector === 'services').map((t) => t.name);
    if (services.length) {
      const found = Object.fromEntries((await runPowerShellJson(run, SERVICE_PATHS(services))).map((s) => [s.Name, s.Path]));
      for (const t of targets) if (t.collector === 'services') t.command = found[t.name] ?? '';
    }
    const paths = [...new Set(targets.map((t) => programPath(t.command)).filter(Boolean))];
    if (!paths.length) return {};
    const sigs = Object.fromEntries((await runPowerShellJson(run, SIGNATURES(paths))).map((s) => [s.Input, s]));
    const result = {};
    for (const t of targets) {
      const s = sigs[programPath(t.command)];
      if (s) result[t.key] = { path: s.Path, exists: Boolean(s.Exists), status: s.Status, signer: s.Signer };
    }
    return result;
  } catch {
    return {};
  }
}

// macOS: `codesign` reads the signature of the program file (read-only). Output parsed:
//   "Authority=Developer ID Application: Ollama Inc. (ABCDE12345)"  -> signed by Ollama Inc. (ABCDE12345)
//   "Signature=adhoc"                                               -> signed without a developer identity
//   "code object is not signed at all"                              -> not signed
export function parseCodesign(output) {
  const text = String(output ?? '');
  if (/not signed at all/i.test(text)) return { status: 'NotSigned', signer: '' };
  const authority = text.match(/^Authority=(.+)$/m)?.[1]?.trim() ?? '';
  // Apple's own programs say "Software Signing" ("macOS Software Signing" on newer macOS).
  const signer = /^(macOS )?Software Signing$|^Apple Mac OS Application Signing$/.test(authority) ? 'Apple' : authority.replace(/^Developer ID Application:\s*/, '').replace(/^Apple Development:\s*/, '');
  if (/^Signature=adhoc/m.test(text)) return { status: 'AdHoc', signer: '' };
  return { status: text.includes('SYSTRAIL-VERIFIED') ? 'Valid' : 'Invalid', signer };
}

async function checkMacPrograms(targets, run) {
  if (!targets.length) return {};
  try {
    const { stat } = await import('node:fs/promises');
    const { findOnPath } = await import('./platform.js');
    const result = {};
    const checked = new Map();
    for (const t of targets) {
      const input = programPath(t.command);
      if (!input) continue;
      if (!checked.has(input)) {
        const path = input.startsWith('/') ? input : (await findOnPath(input)) ?? input;
        const exists = await stat(path).then((s) => s.isFile(), () => false);
        let sig = { status: '', signer: '' };
        if (exists) {
          const out = await run('sh', ['-c', 'codesign --verify "$1" 2>&1 && echo SYSTRAIL-VERIFIED; codesign -dv --verbose=2 "$1" 2>&1', 'sh', path]);
          sig = parseCodesign(out);
        }
        checked.set(input, { path, exists, ...sig });
      }
      result[t.key] = checked.get(input);
    }
    return result;
  } catch {
    return {};
  }
}

// Linux has no code signing for programs; the useful question is whether the program
// came from a package (`dpkg -S` or `rpm -qf`, both read-only) or was dropped there by hand
// or by a script. Output: "ollama: /usr/bin/ollama" or "file … is not owned by any package".
export function parseOwner(output) {
  const text = String(output ?? '').trim();
  if (!text || /not owned|no path found|not found/i.test(text)) return '';
  return text.split('\n')[0].split(':')[0].split(',')[0].trim();
}

async function checkLinuxPrograms(targets, run) {
  if (!targets.length) return {};
  try {
    const { stat, realpath } = await import('node:fs/promises');
    const { findOnPath } = await import('./platform.js');
    const result = {};
    const checked = new Map();
    for (const t of targets) {
      const input = programPath(t.command).replace(/^"|"$/g, '');
      if (!input) continue;
      if (!checked.has(input)) {
        const path = input.startsWith('/') ? input : (await findOnPath(input)) ?? input;
        const exists = await stat(path).then((s) => s.isFile(), () => false);
        let owner = '';
        if (exists) {
          // Try the path as written and the real file (/bin vs /usr/bin on merged systems).
          for (const p of [...new Set([path, await realpath(path).catch(() => path)])]) {
            owner = parseOwner((await run('dpkg', ['-S', p])) ?? (await run('rpm', ['-qf', '--qf', '%{NAME}\n', p])));
            if (owner) break;
          }
        }
        checked.set(input, { path, exists, status: owner ? 'Package' : exists ? 'NoPackage' : '', signer: owner });
      }
      result[t.key] = checked.get(input);
    }
    return result;
  } catch {
    return {};
  }
}

// One line for the receipt: "C:\x\y.exe · signed by Git for Windows".
export function describeProgram(p) {
  if (!p) return null;
  if (!p.exists) return { level: 'warn', text: `${p.path} · file not found` };
  if (p.status === 'Valid') return { level: 'ok', text: `${p.path} · signed by ${p.signer || 'a valid publisher'}` };
  if (p.status === 'NotSigned') return { level: 'warn', text: `${p.path} · not signed` };
  if (p.status === 'AdHoc') return { level: 'warn', text: `${p.path} · signed without a developer identity (ad-hoc)` };
  if (p.status === 'Package') return { level: 'ok', text: `${p.path} · from package ${p.signer}` };
  if (p.status === 'NoPackage') return { level: 'warn', text: `${p.path} · not from any package (put there by hand or by a script)` };
  return { level: 'warn', text: `${p.path} · signature ${p.status || 'unknown'}${p.signer ? ` (${p.signer})` : ''}` };
}
