// Small round badges for each agent, drawn with plain text and colour (no downloaded
// logos, so there is nothing to license and nothing to load).

const BADGES = {
  'Claude Code': { text: 'C', bg: '#a8532f', fg: '#ffffff' },
  Codex: { text: 'Cx', bg: '#111111', fg: '#ffffff' },
  'Gemini CLI': { text: 'G', bg: '#2f66c8', fg: '#ffffff' },
  Antigravity: { text: 'Ag', bg: '#3b5bdb', fg: '#ffffff' },
  'Antigravity CLI': { text: 'Ag', bg: '#3b5bdb', fg: '#ffffff' }, // name used before 2026-12-11
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function agentBadge(agent = '') {
  const b = BADGES[agent] ?? { text: (String(agent).trim()[0] ?? '?').toUpperCase(), bg: '#5b6472', fg: '#ffffff' };
  return `<span class="agent-badge" style="background:${b.bg};color:${b.fg}" title="${esc(agent)}" aria-hidden="true">${esc(b.text)}</span>`;
}

export const AGENT_BADGE_CSS =
  '.agent-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; height: 24px; padding: 0 6px; border-radius: 999px; font-size: 12px; font-weight: 700; vertical-align: middle; margin-right: 8px; box-shadow: 0 0 0 1px rgba(255,255,255,.15); }';

// For the dashboard script, which builds rows in the browser.
export const BADGE_TABLE = BADGES;
