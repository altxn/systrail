// Kept in its own file (no imports) so guard.js and tamper.js can share it without a
// circular import.

// Paths and commands that touch Systrail's records or the agents' hook settings.
export const PROTECTED = /[\\/]\.systrail([\\/]|$)|\.systrail[\\/]|[\\/]\.claude[\\/]settings(\.local)?\.json|[\\/]\.codex[\\/]hooks\.json|[\\/]\.gemini[\\/]settings\.json|[\\/]\.gemini[\\/]config[\\/]hooks\.json|\bsystrail(\.js)?\s+uninstall\b/i;

// Commands that only look at a file (cat, grep, jq, Get-Content...) do not change it.
// A part of the command that names a protected path counts as reading only when it starts
// with one of these and does not redirect output into that path.
const READERS = new Set(['cat', 'type', 'less', 'more', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'jq', 'wc', 'stat', 'ls', 'dir', 'file', 'diff', 'get-content', 'gc', 'select-string', 'sls', 'findstr', 'get-item', 'get-childitem', 'gci', 'test-path', 'resolve-path']);

// A command that only looks (every part starts with a reader) and writes no file: it
// cannot be the cause of a change. Redirects to /dev/null, $null or nul do not count.
const READ_EXTRA = new Set(['echo', 'which', 'where', 'whoami', 'id', 'groups', 'pwd']);
export function readsOnly(command = '') {
  const parts = String(command).split(/\|\||&&|[|;\n]/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return false;
  return parts.every((part) => {
    const first = part.replace(/^sudo\s+/, '').split(/\s+/)[0].toLowerCase().replace(/\.exe$/, '');
    if (!READERS.has(first) && !READ_EXTRA.has(first)) return false;
    const redirects = (part.match(/\d?>{1,2}\s*[^\s&]\S*/g) ?? []).filter((r) => !/>\s*(\/dev\/null|\$null|nul)\b/i.test(r));
    return redirects.length === 0;
  });
}

export function onlyReads(command = '') {
  const parts = String(command).split(/\|\||&&|[|;\n]/).filter((p) => PROTECTED.test(p));
  if (!parts.length) return false;
  return parts.every((part) => {
    const first = part.trim().replace(/^sudo\s+/, '').split(/\s+/)[0].toLowerCase().replace(/\.exe$/, '');
    if (!READERS.has(first)) return false;
    const redirects = part.match(/>{1,2}\s*\S+/g) ?? [];
    return !redirects.some((r) => PROTECTED.test(r));
  });
}

// "cd ~/.claude && jq ... > settings.json" names the file without its folder: put the folder
// from an earlier cd in front of bare settings and hooks file names.
function withCd(command) {
  let dir = null;
  return String(command).split(/(\|\||&&|[|;\n])/).map((part) => {
    const cd = part.match(/^\s*(?:cd|Set-Location|sl|pushd)\s+["']?([^"';&|\s]+)["']?\s*$/i);
    if (cd) {
      dir = cd[1].replace(/[\\/]+$/, '');
      return part;
    }
    return dir ? part.replace(/(^|[\s'"=>(])((?:settings(?:\.local)?|hooks)\.json)\b/g, `$1${dir}/$2`) : part;
  }).join('');
}

// True when a command changes (not only reads) Systrail's records or an agent's hook settings.
export function changesProtected(command = '') {
  const expanded = withCd(command);
  return PROTECTED.test(expanded) && !onlyReads(expanded);
}
