import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDefender } from '../src/collectors/defender.js';
import { parseProfiles } from '../src/collectors/profile.js';
import { parseHosts } from '../src/collectors/hosts.js';
import { parseFirewall, opensToPublic } from '../src/collectors/firewall.js';
import { parseGitConfig } from '../src/collectors/gitconfig.js';
import { undoSuggestions } from '../src/undo.js';
import { impactOf } from '../src/impact.js';
import { likelyCause } from '../src/present.js';

test('defender exclusions, hidden without admin', () => {
  assert.deepEqual(parseDefender([{ ExclusionPath: ['C:\\x'], ExclusionProcess: null, ExclusionExtension: '.ps1' }]), {
    'Folder or file C:\\x': 'excluded from virus scans',
    'File type .ps1': 'excluded from virus scans',
  });
  assert.throws(() => parseDefender([{ ExclusionPath: ['N/A: Must be an administrator to view exclusions'] }]), /Administrator/);
});

test('profiles, hosts, firewall, git config', () => {
  assert.deepEqual(parseProfiles([{ Path: 'C:\\p.ps1', Hash: 'ABCDEF1234', Lines: 1 }]), { 'C:\\p.ps1': '1 line · fingerprint abcdef12' });
  assert.deepEqual(parseHosts('# comment\r\n127.0.0.1   localhost  # x\r\n\r\n1.2.3.4 example.com'), { '127.0.0.1 localhost': '', '1.2.3.4 example.com': '' });
  assert.deepEqual(parseFirewall([{ DisplayName: 'Node', Direction: 'Inbound', Action: 'Allow', Enabled: 'False' }]), { 'Node · Inbound': 'Allow (off)' });
  assert.deepEqual(parseGitConfig('user.name=A\ncore.hooksPath=C:\\h\nurl.x.insteadof=a=b\nurl.x.insteadof=c'), {
    'user.name': 'A', 'core.hooksPath': 'C:\\h', 'url.x.insteadof': 'a=b ; c',
  });
});

test('undo and impact for the new areas', () => {
  const diff = { collectors: {
    defender: { added: [{ name: 'Folder or file C:\\x', version: 'excluded from virus scans' }], removed: [], changed: [] },
    firewall: { added: [{ name: 'Node · Inbound', version: 'Allow' }], removed: [], changed: [] },
    gitconfig: { added: [{ name: 'core.hooksPath', version: 'C:\\h' }], removed: [], changed: [] },
  } };
  const cmds = undoSuggestions(diff).map((s) => s.command);
  assert.ok(cmds.includes("Remove-MpPreference -ExclusionPath 'C:\\x'"));
  assert.ok(cmds.includes("Remove-NetFirewallRule -DisplayName 'Node'"));
  assert.ok(cmds.includes('git config --global --unset-all core.hooksPath'));
  assert.equal(impactOf('defender', diff.collectors.defender).level, 'high');
  assert.equal(impactOf('gitconfig', diff.collectors.gitconfig).level, 'high'); // core.hooksPath runs programs
  assert.equal(impactOf('gitconfig', { added: [{ name: 'user.name', version: 'A' }], removed: [], changed: [] }).level, 'medium');
  assert.match(impactOf('gitconfig', { added: [{ name: 'credential.helper', version: 'store' }], removed: [], changed: [] }).text, /unencrypted/);
});

test('defender real-time protection: shown, high when turned off, undo', () => {
  assert.deepEqual(parseDefender([{ ExclusionPath: null, ExclusionProcess: ['node.exe'], DisableRealtimeMonitoring: true }]), {
    'Program node.exe': 'excluded from virus scans',
    'Real-time protection': 'off',
  });
  const off = { added: [], removed: [], changed: [{ name: 'Real-time protection', from: 'on', to: 'off' }] };
  assert.equal(impactOf('defender', off).level, 'high');
  assert.match(impactOf('defender', off).text, /turned off/);
  const on = { added: [], removed: [], changed: [{ name: 'Real-time protection', from: 'off', to: 'on' }] };
  assert.equal(impactOf('defender', on).level, 'low');
  const cmds = undoSuggestions({ collectors: { defender: off } }).map((s) => s.command);
  assert.deepEqual(cmds, ['Set-MpPreference -DisableRealtimeMonitoring $false']);
  const cause = likelyCause('defender', { name: 'Program node.exe' }, [
    { command: 'npm install' },
    { command: "Add-MpPreference -ExclusionProcess 'node.exe'", risk: 'changes Windows Defender' },
  ]);
  assert.match(cause.command, /ExclusionProcess/);
  assert.match(likelyCause('defender', { name: 'Real-time protection' }, [{ command: 'Set-MpPreference -DisableRealtimeMonitoring $true' }]).command, /Realtime/);
});

test('firewall rules show port and networks; open on public networks is high', () => {
  const rules = parseFirewall([
    { DisplayName: 'Dev server 8080', Direction: 'Inbound', Action: 'Allow', Enabled: 'True', Profile: 'Any', Port: 'TCP|8080' },
    { DisplayName: 'Node.js', Direction: 'Inbound', Action: 'Allow', Enabled: 'True', Profile: 'Private', Port: 'UDP|Any' },
    { DisplayName: 'Node.js', Direction: 'Inbound', Action: 'Allow', Enabled: 'True', Profile: 'Private', Port: 'TCP|Any' },
    { DisplayName: 'Ping', Direction: 'Inbound', Action: 'Allow', Enabled: 'False', Profile: 'Private, Public', Port: 'ICMPv4|Any' },
    { DisplayName: 'Old', Direction: 'Outbound', Action: 'Block', Enabled: 'True', Profile: 'Domain, Private, Public', Port: 'Any|Any' },
  ]);
  assert.deepEqual(rules, {
    'Dev server 8080 · Inbound': 'Allow · TCP 8080 · all networks',
    'Node.js · Inbound': 'Allow · TCP any port · private networks ; Allow · UDP any port · private networks',
    'Ping · Inbound': 'Allow (off) · ICMPv4 · private and public networks',
    'Old · Outbound': 'Block · all networks',
  });
  assert.equal(opensToPublic(rules['Dev server 8080 · Inbound']), true);
  assert.equal(opensToPublic(rules['Node.js · Inbound']), false);
  assert.equal(opensToPublic(rules['Ping · Inbound']), false);
  const open = { added: [{ name: 'Dev server 8080 · Inbound', version: rules['Dev server 8080 · Inbound'] }], removed: [], changed: [] };
  assert.equal(impactOf('firewall', open).level, 'high');
  const privateOnly = { added: [{ name: 'Node.js · Inbound', version: rules['Node.js · Inbound'] }], removed: [], changed: [] };
  assert.equal(impactOf('firewall', privateOnly).level, 'medium');
  const turnedOn = { added: [], removed: [], changed: [{ name: 'Ping · Inbound', from: 'Allow (off) · ICMPv4 · public networks', to: 'Allow · ICMPv4 · public networks' }] };
  assert.equal(impactOf('firewall', turnedOn).level, 'high');
  const cause = likelyCause('firewall', { name: 'Dev server 8080 · Inbound' }, [
    { command: 'New-NetFirewallRule -DisplayName "Dev server 8080" -Direction Inbound -LocalPort 8080 -Protocol TCP -Action Allow', risk: 'changes firewall rules' },
  ]);
  assert.ok(cause);
});
