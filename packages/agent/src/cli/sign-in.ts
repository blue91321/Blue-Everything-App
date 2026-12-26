/**
 * Sign this machine's agent in to a Blue Everything somewhere else, with a
 * code from Settings → Devices → Sign in another device.
 *
 *   npm run sign-in -w @everything/agent
 *   … sign-in.ts --address https://pc.tail1234.ts.net --code ABCD-EFGH
 *   … sign-in.ts --link 'https://pc.tail1234.ts.net/#invite=ABCD-EFGH'
 *
 * The same exchange `desktop.ps1`'s window makes on Windows, in Node so it
 * runs anywhere the agent does: the Linux script (`blue-everything-linux.sh
 * sign-in`) is the reason it exists. The code is swapped once for this
 * machine's own key, which goes into `agent.config.json`, readable only by
 * this user, where the agent has always looked for it.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { agentConfig } from '../config.js';

function arg(name: string): string | null {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? null : (process.argv[at + 1] ?? null);
}

/** An address or a pasted sign-in link, as `desktop.ps1` reads one. */
function readTyped(typed: string): { url: string; code: string | null } {
  const text = typed.trim();
  const code = /#invite=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? null;
  let url = text.replace(/#.*$/, '').replace(/\/+$/, '');
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  return { url, code };
}

/** Said in the device's name, so Settings → Devices tells the two apart. Not from `sense.ts`, which would load Win32 to say it. */
const platformName = process.platform === 'linux' ? 'Linux' : process.platform === 'win32' ? 'Windows' : process.platform;

async function main(): Promise<void> {
  const ask = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  const typed = arg('link') ?? arg('address') ?? (await ask?.question('Address of your Blue Everything (or a sign-in link): ')) ?? '';
  const read = readTyped(typed);
  const code = arg('code') ?? read.code ?? (await ask?.question('Sign-in code: '))?.trim() ?? '';
  ask?.close();

  if (!read.url || !code) {
    console.error('Needs the address and a code. In the app: Settings → Devices → Sign in another device.');
    process.exit(2);
  }

  let answer: Response;
  try {
    answer = await fetch(`${read.url}/api/invite/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, name: `${hostname()} (${platformName} desktop app)`, kind: 'windows-agent' }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    console.error(`Could not reach ${read.url}. Is the address right, and is Tailscale on?`);
    process.exit(1);
  }
  const body = (await answer.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!answer.ok || !body.token) {
    console.error(body.error ?? `The app answered ${answer.status} and sent no key back.`);
    process.exit(1);
  }

  // Kept: anything else already in the file (`extraGames`).
  const path = agentConfig.configPath;
  let existing: Record<string, unknown> = {};
  if (existsSync(path)) {
    try {
      existing = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')) as Record<string, unknown>;
    } catch {
      // Unreadable: replaced, since what it held is what is being set.
    }
  }
  // Written beside and renamed over, so a cut-off write never leaves half a key.
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, JSON.stringify({ ...existing, serverUrl: read.url, token: body.token }, null, 2) + '\n', { mode: 0o600 });
  renameSync(temporary, path);
  console.log(`Signed in to ${read.url}. This machine shows in Settings → Devices.`);
}

await main();
