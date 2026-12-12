// Linux packages from the system package manager: apt/dpkg (Debian, Ubuntu) and rpm
// (Fedora, RHEL, openSUSE). A "source" (an apt repository or a yum/dnf .repo file) is a
// place packages come from; a new one means software can now come from someone other
// than the distribution itself, like a Homebrew tap.

import { readFile, readdir } from 'node:fs/promises';
import { requireLinux } from '../platform.js';

// `dpkg-query -W -f='${Package}\t${Version}\t${db:Status-Abbrev}\n'`: only installed ("ii").
export function parseDpkg(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const [name, version, status] = line.split('\t');
    if (name && status?.startsWith('i')) result[name] = version ?? '';
  }
  return result;
}

// `rpm -qa --qf '%{NAME}\t%{VERSION}-%{RELEASE}\n'`.
export function parseRpm(stdout) {
  const result = {};
  for (const line of stdout.split(/\r?\n/)) {
    const [name, version] = line.split('\t');
    if (name && name !== 'gpg-pubkey') result[name] = version ?? '';
  }
  return result;
}

// One key per repository: "/etc/apt/sources.list.d/x.list: deb https://… stable main".
// The newer .sources format (deb822) has one stanza per repository: URIs + Suites.
export function parseAptSources(file, text) {
  const result = {};
  if (file.endsWith('.sources')) {
    for (const stanza of text.split(/\n\s*\n/)) {
      const field = (name) => stanza.match(new RegExp(`^${name}:[ \\t]*(.+)$`, 'mi'))?.[1]?.trim() ?? '';
      if (/^Enabled:\s*no/mi.test(stanza) || !field('URIs')) continue;
      result[`${file}: ${[field('Types'), field('URIs'), field('Suites'), field('Components')].filter(Boolean).join(' ')}`] = '';
    }
    return result;
  }
  for (const line of text.split(/\r?\n/)) {
    const entry = line.replace(/#.*/, '').trim().replace(/\s+/g, ' ');
    if (/^deb(-src)?\s/.test(entry)) result[`${file}: ${entry}`] = '';
  }
  return result;
}

// One key per enabled repo section: "/etc/yum.repos.d/x.repo: [name] https://…".
export function parseYumRepo(file, text) {
  const result = {};
  for (const section of text.split(/^(?=\[)/m)) {
    const name = section.match(/^\[([^\]]+)\]/)?.[1];
    if (!name || /^enabled\s*=\s*0/mi.test(section)) continue;
    const url = section.match(/^(baseurl|metalink|mirrorlist)\s*=\s*(\S+)/mi)?.[2] ?? '';
    result[`${file}: [${name}] ${url}`.trim()] = '';
  }
  return result;
}

async function readSources(root, dir, single, parse, suffixes) {
  const result = {};
  if (single) {
    const text = await readFile(root + single, 'utf8').catch(() => null);
    if (text !== null) Object.assign(result, parse(single, text));
  }
  for (const name of (await readdir(root + dir).catch(() => [])).sort()) {
    if (!suffixes.some((s) => name.endsWith(s))) continue;
    const file = `${dir}/${name}`;
    const text = await readFile(root + file, 'utf8').catch(() => null);
    if (text !== null) Object.assign(result, parse(file, text));
  }
  return result;
}

// Returns { package: { name: version }, source: { repo: '' } } with dpkg (apt), or
// { rpm: {...}, repo: {...} } with rpm (dnf), or {} without either.
export async function collectApt(run, { root = '', linux = false } = {}) {
  if (!linux) requireLinux('system packages');
  const dpkg = await run('dpkg-query', ['-W', '-f=${Package}\t${Version}\t${db:Status-Abbrev}\n']);
  if (dpkg !== null) {
    return {
      package: parseDpkg(dpkg),
      source: await readSources(root, '/etc/apt/sources.list.d', '/etc/apt/sources.list', parseAptSources, ['.list', '.sources']),
    };
  }
  // Fedora and friends: named rpm/repo, so undo steps can say dnf instead of apt.
  const rpm = await run('rpm', ['-qa', '--qf', '%{NAME}\t%{VERSION}-%{RELEASE}\n']);
  if (rpm !== null) {
    return {
      rpm: parseRpm(rpm),
      repo: await readSources(root, '/etc/yum.repos.d', null, parseYumRepo, ['.repo']),
    };
  }
  return {};
}
