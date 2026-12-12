// The AI agents' own setup: MCP servers, permission rules, hooks and editor extensions.
// An agent can change these itself, outside the project. A new MCP server or hook runs a
// program every time the agent starts or uses a tool, and an "allow" rule removes the
// prompt that would have asked you first. Only these parts are read: the rest of these
// files changes all the time (history, usage, tips) and would only be noise.
// Systrail's own hooks are left out; the tamper check watches those.

import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { hideSecrets } from '../secrets.js';

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
};
const readText = (file) => readFile(file, 'utf8').catch(() => null);
const isSystrail = (text) => /systrail/i.test(String(text));

// "npx -y @modelcontextprotocol/server-github" or the URL, with secrets hidden.
// Environment values are never read: that is where MCP tokens usually are.
export function mcpLine(server = {}) {
  const line = server.url ?? server.httpUrl ?? server.serverUrl ?? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ');
  return hideSecrets(String(line || '(no command)'));
}

function mcpGroup(servers) {
  const out = {};
  for (const [name, server] of Object.entries(servers ?? {})) out[name] = mcpLine(server);
  return out;
}

// Hook commands per event, from Claude Code / Gemini / Antigravity style hook settings.
export function hookGroup(hooks) {
  const out = {};
  const walk = (event, node) => {
    if (!node) return;
    if (Array.isArray(node)) return node.forEach((n) => walk(event, n));
    if (typeof node !== 'object') return;
    if (typeof node.command === 'string') {
      if (!isSystrail(node.command)) out[`${event}: ${hideSecrets(node.command)}`] = node.matcher ? `matcher ${node.matcher}` : 'all';
      return;
    }
    if (node.hooks) {
      const matcher = node.matcher;
      for (const h of [].concat(node.hooks)) {
        if (typeof h?.command === 'string' && !isSystrail(h.command)) out[`${event}: ${hideSecrets(h.command)}`] = matcher ? `matcher ${matcher}` : 'all';
        else walk(event, h);
      }
      return;
    }
    for (const [key, value] of Object.entries(node)) walk(event || key, value);
  };
  for (const [event, value] of Object.entries(hooks ?? {})) walk(event, value);
  return out;
}

// Minimal TOML reader for Codex's config.toml: top-level keys and [section] tables.
export function parseToml(text) {
  const out = {};
  let section = '';
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const head = line.match(/^\[([^\]]+)\]$/);
    if (head) { section = head[1].trim(); continue; }
    const kv = line.match(/^("?[^=]+?"?)\s*=\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1].replace(/^"(.*)"$/, '$1');
    let value = kv[2].trim();
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1);
    else if (/^\[.*\]$/.test(value)) value = value.slice(1, -1).split(',').map((v) => v.trim().replace(/^["'](.*)["']$/, '$1')).filter(Boolean).join(' ');
    (out[section] ??= {})[key] = value;
  }
  return out;
}

async function extensions(dir) {
  const out = {};
  for (const name of await readdir(dir).catch(() => [])) {
    const m = name.match(/^([a-z0-9-]+\.[a-z0-9-]+)-(\d[\w.+-]*)$/i);
    if (m) out[m[1].toLowerCase()] = m[2];
  }
  return out;
}

// Returns groups such as "Claude Code · MCP servers": { name: "npx -y server" }.
export async function collectAgentConfig(run, { home = homedir() } = {}) {
  const groups = {};
  const add = (name, entries) => {
    if (entries && Object.keys(entries).length) groups[name] = entries;
  };

  // Claude Code: ~/.claude.json (MCP servers, also per project) and ~/.claude/settings.json.
  const claudeJson = await readJson(join(home, '.claude.json'));
  const mcp = mcpGroup(claudeJson?.mcpServers);
  for (const [project, p] of Object.entries(claudeJson?.projects ?? {})) {
    for (const [name, line] of Object.entries(mcpGroup(p?.mcpServers))) mcp[`${name} (only in ${project})`] = line;
  }
  add('Claude Code · MCP servers', mcp);
  const claude = await readJson(join(home, '.claude', 'settings.json'));
  const rules = {};
  for (const kind of ['allow', 'ask', 'deny']) for (const rule of claude?.permissions?.[kind] ?? []) rules[hideSecrets(String(rule))] = kind;
  add('Claude Code · permission rules', rules);
  const mode = {};
  if (claude?.permissions?.defaultMode) mode['permissions.defaultMode'] = String(claude.permissions.defaultMode);
  for (const dir of claude?.permissions?.additionalDirectories ?? []) mode[`permissions.additionalDirectories: ${dir}`] = 'allowed';
  for (const [plugin, on] of Object.entries(claude?.enabledPlugins ?? {})) mode[`plugin ${plugin}`] = on ? 'enabled' : 'disabled';
  // Turns off the one-time warning before "bypass permissions" mode starts.
  if (claude?.skipDangerousModePermissionPrompt) mode.skipDangerousModePermissionPrompt = 'true';
  add('Claude Code · settings', mode);
  add('Claude Code · hooks', hookGroup(claude?.hooks));

  // Codex: ~/.codex/config.toml and ~/.codex/hooks.json.
  const codexHome = process.env.CODEX_HOME || join(home, '.codex');
  const toml = parseToml(await readText(join(codexHome, 'config.toml')));
  const codexMcp = {};
  const codexSettings = {};
  for (const [section, values] of Object.entries(toml)) {
    const server = section.match(/^mcp_servers\.("?)(.+)\1$/);
    if (server) codexMcp[server[2]] = hideSecrets(values.url ?? [values.command, values.args].filter(Boolean).join(' '));
    const project = section.match(/^projects\.("?)(.+)\1$/);
    if (project && values.trust_level) codexSettings[`trust ${project[2]}`] = values.trust_level;
  }
  for (const key of ['approval_policy', 'sandbox_mode']) if (toml['']?.[key]) codexSettings[key] = toml[''][key];
  add('Codex · MCP servers', codexMcp);
  add('Codex · settings', codexSettings);
  const codexHooks = await readJson(join(codexHome, 'hooks.json'));
  add('Codex · hooks', hookGroup(codexHooks?.hooks ?? codexHooks));

  // Gemini CLI and Antigravity (both under ~/.gemini).
  const gemini = await readJson(join(home, '.gemini', 'settings.json'));
  add('Gemini CLI · MCP servers', mcpGroup(gemini?.mcpServers));
  add('Gemini CLI · hooks', hookGroup(gemini?.hooks));
  const agy = await readJson(join(home, '.gemini', 'antigravity', 'mcp_config.json'));
  add('Antigravity · MCP servers', mcpGroup(agy?.mcpServers));
  const agyHooks = await readJson(join(home, '.gemini', 'config', 'hooks.json'));
  add('Antigravity · hooks', hookGroup(agyHooks));

  // Cursor MCP servers, and editor extensions (they run with your rights inside the editor).
  const cursor = await readJson(join(home, '.cursor', 'mcp.json'));
  add('Cursor · MCP servers', mcpGroup(cursor?.mcpServers));
  add('VS Code · extensions', await extensions(join(home, '.vscode', 'extensions')));
  add('Cursor · extensions', await extensions(join(home, '.cursor', 'extensions')));
  add('Windsurf · extensions', await extensions(join(home, '.windsurf', 'extensions')));
  return groups;
}
