// Writes the plugin files for Claude Code and Codex from the same hook settings that
// `systrail install` uses, so the two ways to install never drift apart.
// Run: node scripts/plugin.mjs   (test/plugin.test.js checks the files are up to date)
//
// Claude Code reads .claude-plugin/plugin.json + hooks/hooks.json.
// Codex reads plugin.json (root) + hooks/codex-hooks.json, and its marketplace from
// .agents/plugins/marketplace.json. Both agents set CLAUDE_PLUGIN_ROOT for hook commands.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hookConfig } from '../src/hook.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const description = pkg.description;

export function pluginFiles() {
  return {
    '.claude-plugin/plugin.json': {
      name: 'systrail',
      version: pkg.version,
      description,
      license: pkg.license,
      author: { name: 'altxn' },
      homepage: 'https://github.com/altxn/systrail',
      repository: 'https://github.com/altxn/systrail',
      keywords: pkg.keywords,
    },
    '.claude-plugin/marketplace.json': {
      name: 'systrail',
      owner: { name: 'altxn' },
      description,
      plugins: [{ name: 'systrail', source: './', description }],
    },
    'hooks/hooks.json': hookConfig('claude', { bin: '${CLAUDE_PLUGIN_ROOT}/bin/systrail.js' }),
    'plugin.json': {
      name: 'systrail',
      version: pkg.version,
      description,
      extensions: { 'com.openai': { hooks: './hooks/codex-hooks.json' } },
    },
    'hooks/codex-hooks.json': hookConfig('codex', { bin: '${PLUGIN_ROOT}/bin/systrail.js' }),
    '.agents/plugins/marketplace.json': {
      name: 'systrail',
      interface: { displayName: 'Systrail' },
      plugins: [
        {
          name: 'systrail',
          source: { source: 'local', path: './' },
          policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
          category: 'Productivity',
        },
      ],
    },
  };
}

export const asText = (value) => JSON.stringify(value, null, 2) + '\n';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [file, value] of Object.entries(pluginFiles())) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), asText(value));
    console.log(`wrote ${file}`);
  }
}
