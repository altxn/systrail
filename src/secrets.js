// Hides secrets in command lines before they are stored. The receipt, its exports and
// the dashboard show commands, and people share those, so a token typed into a command
// (setx OPENAI_API_KEY sk-..., curl -H "Authorization: Bearer ...") must never be kept.
// A short fingerprint replaces the value, so the same secret still looks the same.

import { createHash } from 'node:crypto';

const fingerprint = (value) => `[hidden ${createHash('sha256').update(value).digest('hex').slice(0, 8)}]`;

// Names that usually hold a secret: OPENAI_API_KEY, GITHUB_TOKEN, DB_PASSWORD, client_secret...
const NAME = String.raw`(?<![A-Za-z0-9_])[A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|CREDENTIAL|AUTH(?!OR)|COOKIE|SESSION)[A-Za-z0-9_.-]*`;
// Command-line flags that take a secret: --api-key x, --token=x, --password x...
const FLAG = String.raw`--?(?:api[-_]?key|token|auth[-_]?token|access[-_]?token|secret|client[-_]?secret|password|passwd|pwd|access[-_]?key)`;
const HIDDEN = String.raw`\[hidden [0-9a-f]{8}\]`;
const VALUE = String.raw`(${HIDDEN}|"[^"]*"|'[^']*'|[^\s"';|&)]+)`;

// Well-known token formats, recognised wherever they appear.
const TOKENS = [
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/g, // OpenAI, Anthropic
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g, // GitLab
  /\bnpm_[A-Za-z0-9]{30,}/g, // npm
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bAIza[0-9A-Za-z_-]{35}\b/g, // Google API key
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
];

const strip = (v) => v.replace(/^(["'])(.*)\1$/, '$2');
const keepQuotes = (v, hidden) => (/^["']/.test(v) ? `${v[0]}${hidden}${v[0]}` : hidden);
const hideValue = (v) => (strip(v).length >= 4 && !/^\[hidden [0-9a-f]{8}\]$/.test(strip(v)) ? keepQuotes(v, fingerprint(strip(v))) : v);

const SCHEME = /^(Bearer|Basic|token)$/i;

const RULES = [
  // Authorization: Bearer xxx / Basic xxx
  [/(\b(?:Bearer|Basic|token)\s+)([A-Za-z0-9._~+/=-]{8,})/gi, (m, a, v) => `${a}${hideValue(v)}`],
  // setx NAME value
  [new RegExp(String.raw`\b(setx(?:\.exe)?\s+${NAME}\s+)${VALUE}`, 'gi'), (m, a, v) => `${a}${hideValue(v)}`],
  // [Environment]::SetEnvironmentVariable('NAME', 'value', ...)
  [new RegExp(String.raw`(SetEnvironmentVariable\s*\(\s*["']${NAME}["']\s*,\s*)${VALUE}`, 'gi'), (m, a, v) => `${a}${hideValue(v)}`],
  // NAME=value, NAME: value, $env:NAME = value
  [new RegExp(String.raw`((?:\$env:)?${NAME}\s*[=:]\s*)${VALUE}`, 'gi'), (m, a, v) => (SCHEME.test(v) ? m : `${a}${hideValue(v)}`)],
  // --api-key value, --password=value
  [new RegExp(String.raw`(${FLAG}(?:\s+|=))${VALUE}`, 'gi'), (m, a, v) => (v.startsWith('-') ? m : `${a}${hideValue(v)}`)],
  // https://user:password@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)([^\s/@]+)(@)/gi, (m, a, v, b) => `${a}${hideValue(v)}${b}`],
];

export function hideSecrets(text) {
  if (typeof text !== 'string' || !text) return text;
  let out = text;
  for (const pattern of TOKENS) out = out.replace(pattern, (m) => fingerprint(m));
  for (const [pattern, replace] of RULES) out = out.replace(pattern, replace);
  return out;
}
