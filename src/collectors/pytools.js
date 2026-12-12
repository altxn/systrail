// Python command-line tools installed with pipx or `uv tool`. Each gets its own hidden
// virtual environment and puts its commands on PATH for every project, so `pip list`
// never shows them.

// `pipx list --json`: { venvs: { httpie: { metadata: { main_package: { package, package_version } } } } }
export function parsePipxList(stdout) {
  const json = JSON.parse(stdout);
  const result = {};
  for (const [venv, info] of Object.entries(json.venvs ?? {})) {
    const main = info?.metadata?.main_package ?? {};
    result[main.package ?? venv] = main.package_version ?? '';
  }
  return result;
}

// `uv tool list`: "httpie v3.2.4" followed by "- http" lines for its commands.
export function parseUvToolList(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9][\w.-]*)\s+v(\S+)/);
    if (m) result[m[1]] = m[2];
  }
  return result;
}

// Returns { pipx: {...}, uv: {...} } for the tools that are installed, or {} if neither is.
export async function collectPytools(run) {
  const [pipx, uv] = await Promise.all([
    run('pipx', ['list', '--json']),
    run('uv', ['tool', 'list']),
  ]);
  const result = {};
  if (pipx !== null) {
    try {
      result.pipx = parsePipxList(pipx);
    } catch {
      // An old pipx without --json: leave it out rather than guess.
    }
  }
  if (uv !== null) result.uv = parseUvToolList(uv);
  return result;
}
