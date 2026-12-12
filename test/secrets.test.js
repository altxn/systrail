import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hideSecrets } from '../src/secrets.js';
import { commandEntry } from '../src/activity.js';

test('secrets in commands are replaced by a fingerprint', () => {
  const cases = [
    ['setx OPENAI_API_KEY sk-proj-abcdefghijklmnopqrstuvwxyz123456', /^setx OPENAI_API_KEY \[hidden [0-9a-f]{8}\]$/],
    ['$env:GITHUB_TOKEN = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"', /^\$env:GITHUB_TOKEN = "\[hidden [0-9a-f]{8}\]"$/],
    [`curl -H "Authorization: Bearer ${'example'.repeat(3)}" https://example.org`, /Authorization: Bearer \[hidden [0-9a-f]{8}\]"/],
    ['git clone https://user:hunter2pass@github.com/x/y', /user:\[hidden [0-9a-f]{8}\]@github\.com/],
    ["[Environment]::SetEnvironmentVariable('DB_PASSWORD', 'P@ssw0rd!', 'User')", /'DB_PASSWORD', '\[hidden [0-9a-f]{8}\]', 'User'/],
    ['mytool --api-key=abc123456 --verbose', /--api-key=\[hidden [0-9a-f]{8}\] --verbose/],
  ];
  for (const [input, expected] of cases) {
    const out = hideSecrets(input);
    assert.match(out, expected, input);
    assert.doesNotMatch(out, /sk-proj|ghp_|hunter2|P@ssw0rd|abc123456|ghijklmnop/, input);
  }
  // Same secret, same fingerprint.
  assert.equal(hideSecrets('setx A_TOKEN abcdefgh'), hideSecrets('setx A_TOKEN abcdefgh'));
});

test('ordinary commands are left alone', () => {
  for (const c of [
    'npm install -g typescript tsx prettier',
    'winget install --id Ollama.Ollama -e --silent',
    "$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine')",
    'python -m pip install keyring',
    'git commit --author="Al <a@b.c>" -m x',
  ]) assert.equal(hideSecrets(c), c);
});

test('the command log never stores the secret, but the guard still sees the command', () => {
  const e = commandEntry({ tool_name: 'PowerShell', tool_input: { command: 'setx OPENAI_API_KEY sk-ant-abcdefghijklmnopqrstuvwxyz' } });
  assert.doesNotMatch(e.command, /sk-ant/);
  assert.equal(e.risk, 'permanently changes an environment variable');
});
