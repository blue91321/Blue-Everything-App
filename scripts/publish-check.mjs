/**
 * Is this repository safe to make public?
 *
 *   npm run publish-check
 *
 * Three questions, in the order they can bite:
 *
 *   1. Are the sensitive paths *actually* ignored? Asked of git itself, not by
 *      re-reading .gitignore — the failure that prompted this script was a rule
 *      that lived in a global config and therefore did not survive a clone.
 *   2. Is anything sensitive already tracked? .gitignore does nothing for a file
 *      git is already following.
 *   3. Does any tracked file *contain* a secret or a personal identifier?
 *
 * Exit code 1 means do not push. Warnings do not fail — they are things you
 * should decide about rather than things that are wrong.
 *
 * Node only, no dependencies, so it runs on a fresh clone before `npm install`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });

const problems = [];
const warnings = [];

/* ------------------------------------------------------------------ */
/* 1. The paths that must never be committed                           */
/* ------------------------------------------------------------------ */

/**
 * Representative paths rather than glob patterns: `check-ignore` answers for a
 * path, which is the question that actually matters. They need not exist.
 */
const MUST_BE_IGNORED = [
  'packages/server/data/everything.db',
  'packages/server/data/everything.db-wal',
  'packages/server/data/everything.db.bak-1115',
  'packages/server/data/avatar.png',
  'packages/server/data/logo.png',
  'packages/agent/agent.config.json',
  'packages/server/.env',
  '.claude/settings.local.json',
  'features.json',
  'logs/agent.log',
  'backups/20260101-000000-v0.4.0.zip',
  'instances/sam/data/everything.db',
  'instances/sam/host-key',
  'instances/sam/features.json',
  'packages/agent/src/features/voice/models/libvosk.dll',
  'packages/agent/src/features/voice/models/vosk-model-small-en-us-0.15/README',
  // Where the models actually are now. The two above name a folder that moved
  // twice, so the check had been proving a path nothing used any more.
  'packages/modules/voice/agent/models/command/encoder.onnx',
  'packages/modules/voice/agent/models/speaker.onnx',
  'packages/modules/voice/agent/models/.download/x.tar.bz2',
  // Trips: confirmation codes, and the flight service key.
  'packages/server/data/trips.json',
  'secrets/anything',
  'private.pem',
];

for (const path of MUST_BE_IGNORED) {
  try {
    execFileSync('git', ['check-ignore', '-q', '--', path], { cwd: repo });
  } catch {
    problems.push(`not ignored: ${path}`);
  }
}

/* ------------------------------------------------------------------ */
/* 2. Nothing sensitive already tracked                                */
/* ------------------------------------------------------------------ */

// New files too, unless ignored: they go in with the next `git add -A`, and a
// check run before that commit read none of the 42 there were (2026-12-22).
const committed = git(['ls-files']).split('\n').filter(Boolean);
const added = git(['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean);
const tracked = [...new Set([...committed, ...added])];

const FORBIDDEN_TRACKED = [
  [/(^|\/)data\//, 'the personal database lives here'],
  [/\.(db|sqlite3?)($|[-.])/, 'a database file'],
  [/(^|\/)\.env($|\.)/, 'environment file', (p) => p.endsWith('.env.example')],
  [/agent\.config\.json$/, "holds this machine's bearer token"],
  [/^features\.json$/, 'a local deployment choice, not a project fact'],
  [/(^|\/)avatar\./, 'a photo of you'],
  [/(^|\/)data\/logo\./, 'an uploaded app icon'],
  [/\.(pem|key|p12|pfx)$/, 'key material'],
  [/(^|\/)logs?\//, 'runtime logs record every window title'],
  [/settings\.local\.json$/, 'local tool config with absolute paths'],
  [/(^|\/)models\//, '~150MB of third-party binaries'],
];

for (const path of tracked) {
  for (const [pattern, why, exempt] of FORBIDDEN_TRACKED) {
    if (pattern.test(path) && !exempt?.(path)) problems.push(`tracked but should not be: ${path} — ${why}`);
  }
}

/* ------------------------------------------------------------------ */
/* 3. Secrets and personal identifiers inside tracked files            */
/* ------------------------------------------------------------------ */

/**
 * Known-good matches, with the reason each is fine. An allowlist of specific
 * places beats loosening the pattern: loosening would silently stop catching
 * the real thing everywhere else.
 */
const ALLOWED = [
  ['packages/server/src/cli/smoke.ts', /100\.64\.0\.9/, 'a test fixture proving forwarded headers are refused'],
  ['packages/server/src/cli/smoke.ts', /desktop-abc\.tail1234\.ts\.net/, 'an obviously-invented hostname in a test'],
  ['packages/server/src/routes/connect.ts', /100\.64\.0\.0/, 'documentation of the CGNAT range'],
  ['packages/modules/vault/server/crypto.ts', /[A-Z0-9]{32}/, 'the Crockford base32 alphabet'],
  ['packages/shared/src/voice-commands.ts', /[a-z0-9]{36}/, 'the letters and digits a hotkey may end on'],
  ['scripts/publish-check.mjs', /./, 'this file describes the patterns it looks for'],
];

const SECRET_PATTERNS = [
  [/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, 'a JWT'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\bBQ[A-Za-z0-9_=-]{60,}/, 'a web-push subscription key'],
  [/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/, 'a signed token'],
  [/(token|secret|password|api[_-]?key|auth)\s*[:=]\s*['"][A-Za-z0-9+/_-]{16,}['"]/i, 'a hard-coded credential'],
];

const PERSONAL_PATTERNS = [
  [/\b[a-z0-9-]+\.[a-z0-9-]*tail[a-z0-9]+\.ts\.net\b/i, 'a real tailnet hostname'],
  [/\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/, 'a real Tailscale address'],
  [/C:\\Users\\(?!<)[A-Za-z0-9._-]+\\/, 'an absolute path naming a Windows user'],
  [
    // Documentation addresses and GitHub noreply addresses are exempt. A
    // noreply address is the *fix* for publishing a personal one, so flagging
    // it would train whoever runs this to ignore the one warning that matters.
    // So is the app's feedback address, made to be public (`feedback-text.ts`):
    // exempted by name, so any other address still warns.
    /\b(?!blueeverythingapp@gmail\.com\b)[A-Za-z0-9._%+-]+@(?!example\.(com|org|net)\b)(?!domain\.tld\b)(?!users\.noreply\.github\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
    'a real email address',
  ],
];

const SKIP_CONTENT = /(package-lock\.json|\.(png|ico|jpg|jpeg|gif|webp|woff2?|zip|db)$)/;

for (const path of tracked) {
  if (SKIP_CONTENT.test(path)) continue;

  let text;
  try {
    text = readFileSync(resolve(repo, path), 'utf8');
  } catch {
    continue; // deleted, or genuinely binary
  }

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const allowedHere = ALLOWED.filter(([p]) => path.startsWith(p) || path === p);

    for (const [pattern, what] of [...SECRET_PATTERNS, ...PERSONAL_PATTERNS]) {
      const hit = line.match(pattern);
      if (!hit) continue;
      if (allowedHere.some(([, allow]) => allow.test(hit[0]))) continue;

      const where = `${path}:${i + 1}`;
      const secret = SECRET_PATTERNS.some(([p]) => p === pattern);
      // Secrets fail. Personal identifiers are a judgement call — a tailnet
      // name grants nothing on its own, but there is no reason to publish it.
      (secret ? problems : warnings).push(`${where} — ${what}: ${hit[0].slice(0, 60)}`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 4. Things git itself will publish                                   */
/* ------------------------------------------------------------------ */

/*
 * `--branches`, not `--all`.
 *
 * `--all` includes `refs/original/*`, the pre-rewrite backup git leaves behind
 * after a filter-branch. Those refs are never pushed — `git push` sends refs
 * You name, and even `--all` means `refs/heads/*` — so warning about an address
 * that only survives there reports a problem that has already been fixed.
 */
const authors = new Set(git(['log', '--branches', '--pretty=%an <%ae>']).split('\n').filter(Boolean));
for (const author of authors) {
  if (!/noreply|users\.noreply\.github\.com/.test(author)) {
    warnings.push(
      `every commit is authored by ${author} — that email becomes public. ` +
        `GitHub can supply a noreply address (Settings → Emails → Keep my email address private).`
    );
  }
}

/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* 5. PowerShell scripts that Windows PowerShell can read              */
/* ------------------------------------------------------------------ */

/*
 * Windows PowerShell 5.1 — the one on every Windows PC — reads a script with no
 * byte-order mark as ANSI, not UTF-8. An em dash is then three characters, and
 * one of them is a curly quote PowerShell accepts as a string delimiter: inside
 * a string, that ends the string and the script does not parse at all.
 * `create-shortcut.ps1` shipped broken this way, so "Create Desktop Icon.cmd"
 * failed on every PC. Any script with a non-ASCII byte must carry the mark.
 */
for (const path of tracked.filter((p) => p.endsWith('.ps1'))) {
  const bytes = readFileSync(resolve(repo, path));
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (!bom && bytes.some((b) => b > 127)) {
    problems.push(`${path} has non-ASCII characters and no UTF-8 byte-order mark — Windows PowerShell will misread it`);
  }
}

/*
 * A control byte that is not a line ending, in a script.
 *
 * Two of these have shipped now, both from the same cause: an escape sequence
 * written into the file as the byte it names rather than as the two characters
 * it is. A lone `\r` ends a PowerShell line; `\a` is a bell, which prints
 * nothing and eats the letter after it. `start.ps1` said
 * `"Check $logDir\agent.err.log"` with the `\a` stored as 0x07, so PowerShell
 * read `$logDirgent` — an undefined variable — and the message for a failed
 * agent start came out as `Check .err.log` and a beep.
 *
 * The carriage return is the one that cost a debugging session:
 *
 * Second time in this same file, and the first one cost a debugging session
 * because the damage is invisible: `create-shortcut.ps1` carried a comment
 * reading `see scripts\register-protocol.ps1`, except the `\r` was stored as an
 * actual 0x0D. PowerShell treats a lone CR as a line terminator, so the comment
 * ended in the middle of the sentence and `egister-protocol.ps1 for why that is
 * narrow.` became a command — thrown at the top level, outside the try/catch
 * meant to make that step survivable. "Create Desktop Icon.cmd" made both
 * shortcuts, then died in red text without registering the `everything:` link.
 *
 * Both read perfectly in every editor, which is the whole problem: the file
 * says one thing and PowerShell runs another, and nothing anywhere says so. So
 * the rule is the general one rather than a check per byte — tab, newline and a
 * CR that is part of a CRLF are the only control bytes a script has any use
 * for, and anything else in one got there by accident.
 *
 * The same accident reached the TypeScript and the docs (2026-10-27): two
 * imports ending `\r\r\n`, regexes holding raw 0x00–0x1f bytes instead of
 * `\x00`, and CLAUDE.md naming `logs` + CR + `estart.log`. Git treats a file
 * with a lone CR or a NUL as binary, so its changes showed as "Binary files
 * differ" and could not be reviewed. So every text file is held to it.
 */
for (const path of tracked.filter((p) => /\.(ps1|cmd|bat|ts|tsx|mts|mjs|js|css|json|md|html|yml)$/i.test(p))) {
  const bytes = readFileSync(resolve(repo, path));
  let at = -1;
  for (let i = 0; i < bytes.length && at < 0; i++) {
    const b = bytes[i];
    if (b === 0x09 || b === 0x0a) continue;
    if (b === 0x0d && bytes[i + 1] === 0x0a) continue;
    if (b < 0x20 || b === 0x7f) at = i;
  }
  if (at >= 0) {
    const b = bytes[at];
    problems.push(
      `${path} has a control byte at ${at} (0x${b.toString(16).padStart(2, '0')}) that is not a line ending — ` +
        (b === 0x0d && /\.(ps1|cmd|bat)$/i.test(path)
          ? 'PowerShell ends the line there, so what follows is run rather than read'
          : 'it is almost certainly an escape sequence written as the byte it names (write \\x0d, \\x00 and so on instead)')
    );
  }
}

const label = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

if (warnings.length > 0) {
  console.log(`\n${label(warnings.length, 'warning')} — your call:\n`);
  for (const w of warnings) console.log(`  ? ${w}`);
}

if (problems.length > 0) {
  console.error(`\n${label(problems.length, 'problem')} — do not push:\n`);
  for (const p of problems) console.error(`  ! ${p}`);
  console.error('');
  process.exit(1);
}

console.log(`\nSafe to publish. ${label(tracked.length, 'file')} tracked, no secrets found.\n`);
