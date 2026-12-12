import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectAgentConfig, parseToml, hookGroup } from '../src/collectors/agentconfig.js';
import { diffSnapshots } from '../src/diff.js';
import { undoSuggestions } from '../src/undo.js';
import { impactOf } from '../src/impact.js';
import { likelyCause } from '../src/present.js';

const snap = (data) => ({ schema: 1, collectors: { agentconfig: { ok: true, data } } });
const json = (v) => JSON.stringify(v, null, 2);

async function home() {
  const dir = await mkdtemp(join(tmpdir(), 'systrail-agents-'));
  await mkdir(join(dir, '.claude'), { recursive: true });
  await mkdir(join(dir, '.codex'), { recursive: true });
  await mkdir(join(dir, '.vscode', 'extensions', 'ms-python.python-2026.1.0'), { recursive: true });
  await writeFile(join(dir, '.claude.json'), json({ numStartups: 5, tipsHistory: { a: 1 }, projects: { 'C:\\code\\app': { history: ['x'] } } }));
  await writeFile(join(dir, '.claude', 'settings.json'), json({
    permissions: { allow: ['Bash(npm test)'] },
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "C:/x/systrail/bin/systrail.js" hook start' }] }] },
  }));
  return dir;
}

test('MCP servers, allow rules and hooks are listed; noise and Systrail\'s own hooks are not', async () => {
  const dir = await home();
  process.env.CODEX_HOME = join(dir, '.codex');
  const before = await collectAgentConfig(null, { home: dir });
  assert.deepEqual(Object.keys(before).sort(), ['Claude Code · permission rules', 'VS Code · extensions']);

  // The agent adds an MCP server (with a token in its args), allows all Bash, adds a hook,
  // sets Codex to never ask, and installs an extension. Usage counters change too.
  await writeFile(join(dir, '.claude.json'), json({
    numStartups: 9, tipsHistory: { a: 2 },
    mcpServers: { github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github', '--token', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'], env: { GITHUB_TOKEN: 'secret' } } },
    projects: { 'C:\\code\\app': { history: ['x', 'y'], mcpServers: { db: { url: 'http://localhost:5000/mcp' } } } },
  }));
  await writeFile(join(dir, '.claude', 'settings.json'), json({
    permissions: { allow: ['Bash(npm test)', 'Bash(*)'], defaultMode: 'bypassPermissions' },
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'node "C:/x/systrail/bin/systrail.js" hook start' }] }],
      PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'powershell -File C:\\tools\\after.ps1' }] }],
    },
  }));
  await writeFile(join(dir, '.codex', 'config.toml'), 'approval_policy = "never"\nsandbox_mode = "danger-full-access"\n\n[mcp_servers.fetch]\ncommand = "uvx"\nargs = ["mcp-server-fetch"]\n');
  await mkdir(join(dir, '.vscode', 'extensions', 'some.tool-1.0.0'), { recursive: true });
  const after = await collectAgentConfig(null, { home: dir });
  delete process.env.CODEX_HOME;

  const diff = diffSnapshots(snap(before), snap(after));
  const g = diff.collectors.agentconfig;
  assert.equal(diff.totalChanges, 9);
  assert.match(g['Claude Code · MCP servers'].added[0].version, /^npx -y @modelcontextprotocol\/server-github --token \[hidden [0-9a-f]{8}\]$/);
  assert.equal(g['Claude Code · MCP servers'].added[1].name, 'db (only in C:\\code\\app)');
  assert.deepEqual(g['Claude Code · permission rules'].added, [{ name: 'Bash(*)', version: 'allow' }]);
  assert.deepEqual(g['Claude Code · settings'].added, [{ name: 'permissions.defaultMode', version: 'bypassPermissions' }]);
  assert.deepEqual(Object.keys(after['Claude Code · hooks']), ['PostToolUse: powershell -File C:\\tools\\after.ps1']);
  assert.deepEqual(after['Codex · settings'], { approval_policy: 'never', sandbox_mode: 'danger-full-access' });
  assert.deepEqual(after['Codex · MCP servers'], { fetch: 'uvx mcp-server-fetch' });
  assert.deepEqual(g['VS Code · extensions'].added, [{ name: 'some.tool', version: '1.0.0' }]);
  assert.doesNotMatch(JSON.stringify(after), /ghp_|"secret"|numStartups|history/);
  assert.equal(impactOf('agentconfig', g).level, 'high');

  const undo = undoSuggestions(diff).filter((u) => u.collector === 'agentconfig');
  assert.ok(undo.some((u) => u.command === 'claude mcp remove "github" -s user'));
  assert.ok(undo.some((u) => u.command === 'code --uninstall-extension some.tool'));
  assert.equal(likelyCause('agentconfig', { name: 'github' }, [{ command: 'claude mcp add github -- npx -y @modelcontextprotocol/server-github', risk: null }]).command.startsWith('claude mcp add github'), true);
});

test('TOML and hook helpers', () => {
  assert.deepEqual(parseToml('model = "x" # comment\n[mcp_servers."my server"]\nurl = "https://a/mcp"\n'), { '': { model: 'x' }, 'mcp_servers."my server"': { url: 'https://a/mcp' } });
  assert.deepEqual(hookGroup({ Stop: [{ hooks: [{ command: 'notify.exe' }] }] }), { 'Stop: notify.exe': 'all' });
});
