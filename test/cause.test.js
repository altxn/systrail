import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readsOnly } from '../src/protected.js';
import { likelyCause } from '../src/present.js';
import { renderReceipt } from '../src/receipt.js';
import { renderMarkdown } from '../src/markdown.js';
import { impactOf } from '../src/impact.js';

test('commands that only read are not counted as doing anything', () => {
  for (const c of ['cat ~/.claude/settings.json 2>&1', "jq -e '.permissions.defaultMode' ~/.claude/settings.json", 'id -nG | grep docker', 'grep -q docker /etc/group 2>/dev/null', 'Get-Content C:\\x.txt']) {
    assert.equal(readsOnly(c), true, c);
  }
  for (const c of ['jq . a.json > /tmp/x && mv /tmp/x a.json', 'sudo usermod -aG docker $USER', 'echo hi >> ~/.bashrc', 'npm install -g x']) {
    assert.equal(readsOnly(c), false, c);
  }
});

test('a read is never the likely cause; the agent file tool can be', () => {
  const row = { kind: 'added', group: 'Claude Code · settings', name: 'permissions.defaultMode', detail: 'bypassPermissions' };
  const commands = [{ time: '2026-12-11T06:09:39Z', command: "jq -e '.permissions.defaultMode' ~/.claude/settings.json" }];
  assert.equal(likelyCause('agentconfig', row, commands), null);
  assert.deepEqual(likelyCause('agentconfig', row, commands, ['/home/example/.claude/settings.json']), { file: '/home/example/.claude/settings.json' });

  const diff = {
    before: '2026-12-11T06:09:20Z', after: '2026-12-11T06:09:42Z', totalChanges: 2, platform: 'linux', commands,
    collectors: {
      agentconfig: { 'Claude Code · settings': { added: [{ name: 'permissions.defaultMode', version: 'bypassPermissions' }], removed: [], changed: [] } },
      files: { written: ['/home/example/.claude/settings.json'] },
    },
  };
  const html = renderReceipt(diff, { agent: 'Claude Code' });
  assert.match(html, /Likely cause<\/dt><dd>the agent's file tool wrote <a href="#f-\d">\/home\/example\/\.claude\/settings\.json<\/a>/);
  assert.doesNotMatch(html, /Likely cause<\/span> <a href="#cmd-1">/);
  assert.match(renderMarkdown(diff, { agent: 'Claude Code' }), /Likely cause: the agent's file tool wrote `\/home\/example\/\.claude\/settings\.json`/);
});

test('a port only this computer can reach is medium; one others can reach is high', () => {
  const port = (name) => ({ added: [{ name, version: 'ollama' }], removed: [], changed: [] });
  assert.equal(impactOf('ports', port('127.0.0.1:11434')).level, 'medium');
  assert.equal(impactOf('ports', port('::1:8080')).level, 'medium');
  assert.equal(impactOf('ports', port('127.0.0.1:random (ollama app)')).level, 'medium');
  assert.equal(impactOf('ports', port('0.0.0.0:8080')).level, 'high');
  assert.equal(impactOf('ports', port('::8080')).level, 'high');
  assert.equal(impactOf('ports', port('192.168.1.20:3000')).level, 'high');
});
