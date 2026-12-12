import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pluginFiles, asText } from '../scripts/plugin.mjs';
import { tamperWarnings } from '../src/tamper.js';

test('plugin files are up to date (run: node scripts/plugin.mjs)', async () => {
  for (const [file, value] of Object.entries(pluginFiles())) {
    // Git on Windows may check files out with CRLF line endings; the content is what counts.
    assert.equal((await readFile(file, 'utf8')).replace(/\r\n/g, '\n'), asText(value), file);
  }
});

test('plugin hooks point into the plugin folder', () => {
  const files = pluginFiles();
  const claude = JSON.stringify(files['hooks/hooks.json']);
  assert.match(claude, /\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/systrail\.js\\" hook start/);
  assert.doesNotMatch(claude, /--agent/);
  assert.match(JSON.stringify(files['hooks/codex-hooks.json']), /\$\{PLUGIN_ROOT\}\/bin\/systrail\.js\\" hook end --agent codex/);
});

test('tamper check looks in the plugin when hooks come from a plugin', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'systrail-plugin-'));
  const meta = { agent: 'Claude Code', hookMode: true, plugin: dir };
  assert.equal((await tamperWarnings({ meta })).length, 1);
  await mkdir(join(dir, 'hooks'));
  await writeFile(join(dir, 'hooks', 'hooks.json'), asText(pluginFiles()['hooks/hooks.json']));
  assert.deepEqual(await tamperWarnings({ meta }), []);
});
