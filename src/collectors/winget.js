// winget: the Windows Package Manager, which installs desktop apps and tools
// (Git, Python, VS Code...) system-wide. We use `winget export`, which writes a clean
// JSON list of installed packages to a temp file that we read and then delete.

import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function parseWingetExport(text) {
  const json = JSON.parse(text.replace(/^\uFEFF/, ''));
  const packages = {};
  for (const source of json.Sources ?? []) {
    for (const pkg of source.Packages ?? []) {
      packages[pkg.PackageIdentifier] = pkg.Version ?? null;
    }
  }
  return packages;
}

export async function collectWinget(run) {
  if (process.platform !== 'win32') throw new Error('winget is Windows-only');
  const dir = await mkdtemp(join(tmpdir(), 'systrail-'));
  const file = join(dir, 'winget.json');
  try {
    await run('winget', ['export', '-o', file, '--include-versions', '--accept-source-agreements', '--disable-interactivity']);
    return parseWingetExport(await readFile(file, 'utf8'));
  } catch {
    throw new Error('winget not found or export failed');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
