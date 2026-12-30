import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dirname, '..');

function runGit(args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

const REQUIRED_FILES = [
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'third_party/gakumas-stage/LICENSE',
  'README.md',
  'docs/migration.md',
];

const BANNED_EXTENSIONS = new Set([
  '.jsonl',
  '.ckpt',
  '.pth',
  '.safetensors',
  '.exe',
  '.dll',
  '.gguf',
  '.wav',
  '.vmd',
]);

const BANNED_FILENAMES = [
  /(^|\/)client_secret[^/]*\.json$/i,
  /(^|\/)workspace-auth\.json$/i,
  /(^|\/)tts-config\.json$/i,
  /(^|\/)spaces\.json$/i,
  /(^|\/)cache\.json$/i,
  /(^|\/)automations\.json$/i,
  /(^|\/)agent-permissions\.json$/i,
  /(^|\/)agent-model-prefs\.json$/i,
  /(^|\/)reminder-settings\.json$/i,
  /(^|\/)calendar-notifications\.json$/i,
  /(^|\/)companion-sessions\.json$/i,
  /(^|\/)reminder-log\.json$/i,
  /(^|\/)data\//i,
  /(^|\/)\.env(\.|$)/i,
];

const SECRET_PATTERNS = [
  { name: 'Google OAuth client secret', re: /GOCSPX-[A-Za-z0-9_-]{12,}/g },
  { name: 'Google OAuth client ID', re: /\b\d{10,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com\b/gi },
  { name: 'Google API key', re: /AIzaSy[0-9A-Za-z_-]{35}/g },
  { name: 'Google OAuth access token', re: /ya29\.[0-9A-Za-z_-]{20,}/g },
  { name: 'GitHub PAT (classic)', re: /ghp_[A-Za-z0-9]{30,}/g },
  { name: 'GitHub PAT (fine-grained)', re: /github_pat_[A-Za-z0-9_]{30,}/g },
  { name: 'OpenAI/Anthropic style key', re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}\b/g },
  { name: 'PEM private key header', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
  { name: 'JSON refresh_token literal', re: /"refresh_token"\s*:\s*"[^"\r\n]{12,}"/g },
  { name: 'JSON client_secret literal', re: /"client_secret"\s*:\s*"[^"\r\n]{12,}"/g },
  { name: 'Bearer token literal', re: /Authorization["']?\s*[:=]\s*["']Bearer\s+[A-Za-z0-9._-]{20,}/gi },
];

const PERSONAL_PATH_PATTERNS = [
  { name: 'Windows user profile path', re: /[A-Za-z]:[\\/]+Users[\\/]+[A-Za-z0-9._ -]+[\\/]/gi },
  { name: 'Local D:\\AI Projects path', re: /D:[\\/]+AI Projects(?:[\\/]|$)/gi },
  { name: 'Antigravity brain scratch path', re: /\.gemini[\\/]+antigravity[\\/]+brain[\\/]+[0-9a-f-]{8,}/gi },
];

const EXCLUDED_IDENTIFIERS = [
  // Tavern-In-AGY exclusions (7)
  'story-writer-enhanced',
  'story-analyzer-enhanced',
  'bopomofo-filter',
  'prompt-padding-corpus',
  'layout_calibration_noise',
  'quickjs-emscripten',
  'pinyin-pro',
  // Gakumas-Player exclusions (6)
  'meowssiah',
  'gpGeminiJailbreak',
  'tts.sawadaz.xyz',
  'tailwindcss.com',
  'Kotone-protocol',
  'live-export-server',
  // Legacy Gemini Interface exclusions
  'bibibobo',
  'astra',
];

const BLOCKLIST_SELF_FILES = new Set([
  'scripts/secret-scan.mjs',
  'scripts/sync-gakumas-slice.mjs',
]);

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL_DOMAINS = new Set([
  'users.noreply.github.com',
  'noreply.github.com',
  'example.com',
  'example.org',
  'example.net',
  'invalid',
]);

const BINARY_SKIP_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.glb',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.wasm',
  '.zip',
]);

const MAX_PROP_GLB_BYTES = 1024 * 1024;
const tracked = runGit(['ls-files', '-z']).split('\0').filter(Boolean);
const trackedSet = new Set(tracked);
const findings = [];

for (const req of REQUIRED_FILES) {
  if (!trackedSet.has(req) && !existsSync(resolve(repoRoot, req))) {
    findings.push(`Missing required file: ${req}`);
  }
}

for (const rel of tracked) {
  const full = resolve(repoRoot, rel);
  if (!existsSync(full)) continue;
  const ext = extname(rel).toLowerCase();

  if (BANNED_EXTENSIONS.has(ext)) {
    findings.push(`Banned extension tracked: ${rel}`);
    continue;
  }
  for (const pat of BANNED_FILENAMES) {
    if (pat.test(rel)) {
      findings.push(`Banned filename tracked: ${rel}`);
    }
  }
  if (ext === '.glb') {
    const size = statSync(full).size;
    const isProp = rel.startsWith('third_party/gakumas-stage/assets/props/');
    if (!isProp && size > MAX_PROP_GLB_BYTES) {
      findings.push(`Non-prop GLB exceeds 1 MiB (${size} bytes): ${rel}`);
    }
    if (isProp && size > 2 * 1024 * 1024) {
      findings.push(`Prop GLB unexpectedly large (${size} bytes): ${rel}`);
    }
    continue;
  }

  if (BINARY_SKIP_EXT.has(ext)) continue;
  const raw = readFileSync(full);
  if (raw.includes(0)) continue;
  const text = raw.toString('utf8');

  for (const { name, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    const match = re.exec(text);
    if (match) {
      findings.push(`Secret pattern (${name}) in ${rel}: ${match[0].slice(0, 24)}...`);
    }
  }

  if (!BLOCKLIST_SELF_FILES.has(rel)) {
    const lowerText = text.toLowerCase();
    for (const ident of EXCLUDED_IDENTIFIERS) {
      if (lowerText.includes(ident.toLowerCase())) {
        findings.push(`Excluded identifier (${ident}) found in ${rel}`);
      }
    }
    for (const { name, re } of PERSONAL_PATH_PATTERNS) {
      re.lastIndex = 0;
      const match = re.exec(text);
      if (match) {
        findings.push(`Personal machine path (${name}) in ${rel}: ${match[0].slice(0, 60)}`);
      }
    }
  }

  // Skip vendored Three.js r152 author credits when scanning for personal emails.
  if (!rel.startsWith('third_party/gakumas-stage/vendor/three/') && rel !== 'package-lock.json') {
    EMAIL_RE.lastIndex = 0;
    for (const m of text.matchAll(EMAIL_RE)) {
      const addr = m[0].toLowerCase();
      const domain = addr.split('@')[1] ?? '';
      if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
        findings.push(`Unexpected email address in ${rel}: ${addr}`);
      }
    }
  }
}

// Also inspect staged diff if present.
const stagedDiff = runGit(['diff', '--cached', '--no-color', '-U0']);
if (stagedDiff.length > 0) {
  for (const { name, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    const match = re.exec(stagedDiff);
    if (match) {
      findings.push(`Secret pattern (${name}) in staged diff: ${match[0].slice(0, 24)}...`);
    }
  }
}

if (trackedSet.has('web/public/assets/avatar-default.png') || existsSync(resolve(repoRoot, 'web/public/assets/avatar-default.png'))) {
  findings.push('Legacy asset web/public/assets/avatar-default.png must stay deleted.');
}

if (findings.length > 0) {
  console.error(`secret-scan FAILED (${findings.length} finding(s)):`);
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(
  `secret-scan PASSED: ${tracked.length} tracked files scanned, 0 secrets, 0 banned assets, 0 excluded identifiers.`,
);
