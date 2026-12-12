// Firewall rules: which programs may receive (inbound) or send (outbound) network
// traffic. A new "allow inbound" rule means something can be reached from the network;
// the port and the kinds of network it applies to (public Wi-Fi too?) say how far.

import { runPowerShellJson, requireWindows } from '../powershell.js';

// Ports: Get-NetFirewallPortFilter takes many seconds on a normal computer, so they are
// read from the registry instead, where every rule is one line such as
// "v2.33|Action=Allow|Dir=In|Protocol=6|LPort=8080|Profile=Private|Name=...". The value
// name is the rule's id (Name in Get-NetFirewallRule). If that fails, rules are still
// listed without ports. Rules set by Group Policy live elsewhere and show no port.
const SCRIPT =
  "$p = @{}; $proto = @{ '1' = 'ICMPv4'; '6' = 'TCP'; '17' = 'UDP'; '58' = 'ICMPv6' }; " +
  "try { $k = Get-Item 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules' -ErrorAction Stop; " +
  "foreach ($n in $k.GetValueNames()) { $v = [string]$k.GetValue($n); " +
  "$pr = if ($v -match '\\|Protocol=(\\d+)') { if ($proto[$Matches[1]]) { $proto[$Matches[1]] } else { $Matches[1] } } else { 'Any' }; " +
  "$lp = @([regex]::Matches($v, '\\|LPort(?:2_10)?=([^|]+)') | ForEach-Object { $_.Groups[1].Value }); " +
  "$p[$n] = $pr + '|' + $(if ($lp.Count) { $lp -join ',' } else { 'Any' }) } } catch {}; " +
  "Get-NetFirewallRule | Select-Object DisplayName,@{n='Direction';e={[string]$_.Direction}},@{n='Action';e={[string]$_.Action}},@{n='Enabled';e={[string]$_.Enabled}},@{n='Profile';e={[string]$_.Profile}},@{n='Port';e={$p[$_.Name]}}";

const NETWORKS = { Domain: 'work', Private: 'private', Public: 'public' };

// "Any" -> "all networks", "Private, Public" -> "private and public networks".
export function networksText(profile) {
  if (!profile) return '';
  if (profile === 'Any') return 'all networks';
  const names = String(profile).split(/,\s*/).filter((p) => p in NETWORKS).map((p) => NETWORKS[p]);
  if (names.length === 3) return 'all networks';
  if (!names.length) return '';
  return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} networks`;
}

// "TCP|8080" -> "TCP 8080", "TCP|Any" -> "TCP any port", "Any|Any" -> "".
export function portText(port) {
  const [protocol, local] = String(port ?? '').split('|');
  if (!protocol || protocol === 'Any') return '';
  if (!/^(TCP|UDP)$/i.test(protocol)) return protocol;
  return !local || local === 'Any' ? `${protocol} any port` : `${protocol} ${local}`;
}

// Returns { "Rule name · Inbound": "Allow · TCP 8080 · all networks" }. Rules with the same
// name and direction are merged (sorted, joined with " ; "); that is enough to notice new ones.
export function parseFirewall(items) {
  const values = {};
  for (const r of items) {
    const key = `${r.DisplayName} · ${r.Direction}`;
    const value = [`${r.Action}${r.Enabled === 'True' ? '' : ' (off)'}`, portText(r.Port), networksText(r.Profile)].filter(Boolean).join(' · ');
    (values[key] ??= new Set()).add(value);
  }
  return Object.fromEntries(Object.entries(values).map(([key, set]) => [key, [...set].sort().join(' ; ')]));
}

// True when one of the rule's parts lets traffic in on public networks (or all of them).
export function opensToPublic(value = '') {
  return String(value).split(' ; ').some((v) => /^Allow( ·|$)/.test(v) && /· (all networks|[^·]*public networks)$/.test(v));
}

export async function collectFirewall(run) {
  requireWindows('firewall');
  return parseFirewall(await runPowerShellJson(run, SCRIPT));
}
