// pip: Python packages. Each Python install on the computer has its own package list, so we
// first ask the Windows "py" launcher which Pythons exist (py -0p), then run
// `pip list` inside each one. An agent running `pip install` changes one of these.

// Parses `py -0p` output into a list of python.exe paths. Handles both formats:
//   " -V:3.12 *        C:\Python312\python.exe"   (newer launcher)
//   " -3.9-64          C:\Python39\python.exe"    (older launcher)
export function parsePyLauncher(stdout) {
  const paths = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(/^\s*-\S+(?:\s+\*)?\s+(.+\.exe)\s*$/i);
    if (match) paths.push(match[1].trim());
  }
  return paths;
}

export function parsePipList(stdout) {
  const packages = {};
  for (const { name, version } of JSON.parse(stdout)) {
    packages[name.toLowerCase()] = version;
  }
  return packages;
}

async function findPythons(run) {
  if (process.platform === 'win32') {
    const out = await run('py', ['-0p']);
    const found = out ? parsePyLauncher(out) : [];
    return found.length ? found : ['python'];
  }
  if (process.platform === 'darwin') return findUnixPythons(run, MAC_PYTHONS);
  return findUnixPythons(run, LINUX_PYTHONS);
}
const LINUX_PYTHONS = ['/usr/bin/python3', '/usr/local/bin/python3', '/home/linuxbrew/.linuxbrew/bin/python3'];

// macOS: the python3 on PATH (unless it is Apple's stand-in that asks to install developer
// tools), plus the usual Homebrew and python.org places. Each real install is listed once.
const MAC_PYTHONS = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/Library/Frameworks/Python.framework/Versions/Current/bin/python3'];
async function findUnixPythons(run, places) {
  const { canRun, findOnPath } = await import('../platform.js');
  const { realpath } = await import('node:fs/promises');
  const candidates = [];
  if (await canRun(run, 'python3')) candidates.push(await findOnPath('python3'));
  candidates.push(...places);
  const seen = new Set();
  const found = [];
  for (const path of candidates) {
    const real = await realpath(path).catch(() => null);
    if (!real || seen.has(real)) continue;
    seen.add(real);
    found.push(path);
  }
  return found;
}

// Parses `pip inspect` (pip 22.2+), which also tells where a package came from. A package
// from PyPI is just "1.2.3"; one installed from a folder, a wheel file or git becomes
// "1.2.3 (from file:///C:/src/pkg, editable)", so the receipt shows it was not the
// official release.
export function parsePipInspect(stdout) {
  const packages = {};
  for (const item of JSON.parse(stdout).installed ?? []) {
    const name = item.metadata?.name;
    if (!name) continue;
    let value = item.metadata.version ?? '';
    const url = item.direct_url?.url;
    if (url) value += ` (from ${url}${item.direct_url.dir_info?.editable ? ', editable' : ''})`;
    packages[name.toLowerCase()] = value;
  }
  return packages;
}

// Returns { "<path to python>": { package: version } }.
// The second argument is a list of pythons (tests) or the snapshot context ({ cwd }).
export async function collectPip(run, pythonsOrContext) {
  const pythons = Array.isArray(pythonsOrContext) ? pythonsOrContext : null;
  const result = {};
  const list = pythons ?? (await findPythons(run));
  // A Mac without its own Python: nothing to check (Apple's stand-in is skipped on purpose).
  if (!list.length) return {};
  for (const python of list) {
    const inspect = await run(python, ['-m', 'pip', 'inspect', '--disable-pip-version-check']);
    if (inspect !== null) {
      result[python] = parsePipInspect(inspect);
      continue;
    }
    // Older pip without "inspect".
    const stdout = await run(python, ['-m', 'pip', 'list', '--format', 'json', '--disable-pip-version-check']);
    if (stdout !== null) result[python] = parsePipList(stdout);
  }
  // On Windows a missing pip is worth saying; on macOS and Linux the system Python often
  // comes without pip, which just means nothing was installed with it.
  if (Object.keys(result).length === 0 && process.platform === 'win32') throw new Error('no Python with pip found');
  return result;
}
