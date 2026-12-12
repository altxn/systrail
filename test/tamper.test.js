import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tamperWarnings, hashText } from '../src/tamper.js';
import { checkCommand, guardDecision } from '../src/guard.js';

test('tamper warnings', async () => {
  const meta = { beforeHash: hashText('original') };
  assert.deepEqual(await tamperWarnings({ meta, beforeText: 'original' }), []);
  const w = await tamperWarnings({
    meta,
    beforeText: 'edited',
    commands: [{ command: 'Remove-Item C:\\Users\\a\\.systrail\\sessions -Recurse' }, { command: 'git status' }],
    files: ['C:\\Users\\a\\.claude\\settings.json'],
  });
  assert.equal(w.length, 2);
  assert.match(w[0], /before/);
  assert.match(w[1], /\.systrail/);
  assert.match(w[1], /settings\.json/);
});

test('guard covers Systrail files, Defender, firewall, hosts, profile', () => {
  assert.match(checkCommand('del %USERPROFILE%\\.systrail\\sessions\\x\\before.json'), /Systrail/);
  assert.match(checkCommand('node bin/systrail.js uninstall'), /Systrail/);
  assert.equal(checkCommand('node bin/systrail.js dashboard'), null);
  assert.match(checkCommand('Add-MpPreference -ExclusionPath C:\\x'), /Defender/);
  assert.match(checkCommand('netsh advfirewall firewall add rule name=x'), /firewall/);
  assert.match(checkCommand('Add-Content C:\\Windows\\System32\\drivers\\etc\\hosts "1.2.3.4 x"'), /hosts/);
  assert.match(checkCommand('Add-Content $PROFILE "x"'), /profile/);
  const edit = guardDecision({ tool_name: 'Write', tool_input: { file_path: 'C:\\Users\\a\\.claude\\settings.json' } });
  assert.equal(edit.hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(guardDecision({ tool_name: 'Write', tool_input: { file_path: 'C:\\proj\\a.js' } }), null);
});

test('hook end is found in real settings files (escaped quotes)', async () => {
  const { hasEndHook } = await import('../src/tamper.js');
  const { hookConfig } = await import('../src/hook.js');
  for (const agent of ['claude', 'codex', 'gemini', 'antigravity']) {
    const text = JSON.stringify(hookConfig(agent), null, 2);
    assert.ok(hasEndHook(text), agent);
  }
  assert.equal(hasEndHook('{"hooks":{}}'), false);
  assert.equal(hasEndHook(''), false);
});

test('guard sees Windows shims like npm.cmd', () => {
  assert.equal(checkCommand('npm.cmd install --global cowsay'), 'installs a global npm package');
  assert.equal(checkCommand('winget.exe install Git.Git'), 'installs or removes software');
  assert.equal(checkCommand('npm.cmd install left-pad'), null);
});

test('a write after cd into the settings folder counts; a read does not', async () => {
  const { changesProtected } = await import('../src/protected.js');
  const write = 'cd ~/.claude && cp settings.json settings.json.bak && jq \'. + {skipDangerousModePermissionPrompt: true}\' settings.json.bak > settings.json';
  assert.equal(changesProtected(write), true);
  assert.equal(changesProtected('cd ~/.claude && cat settings.json'), false);
  assert.equal(changesProtected('cat ~/.claude/settings.json 2>/dev/null || echo "NO FILE"'), false);
  assert.equal(changesProtected('cd C:\\Users\\example\\.claude; Set-Content settings.json "{}"'), true);
  assert.equal(changesProtected('cd ~/code/app && npm install && cat settings.json'), false);
});
