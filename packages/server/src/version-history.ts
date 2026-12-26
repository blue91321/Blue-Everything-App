/**
 * Which versions this install has run, and from when (2026-12-05).
 *
 * Asked for after a bug report saying only "since I updated": the report
 * carried the version running and nothing about the one before, which is the
 * first question when something got worse. So the server notes its version at
 * each start, and a bug report lists the last few (`Feedback.tsx`).
 *
 * A start on the same version as the last entry writes nothing, so the file
 * grows by one line per update, not per restart, and keeps the last
 * `KEEP`. It begins the day this shipped: what ran before was never written
 * down anywhere and is not guessed at.
 *
 * Per install, in `dataDir`, so a friend's copy keeps its own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from './atomic-write.js';
import { dataDir } from './paths.js';
import { VERSION } from './version.js';

export interface VersionSeen {
  version: string;
  /** When this server first started as that version, ms. */
  since: number;
}

const FILE = join(dataDir, 'version-history.json');
const KEEP = 20;

function readHistory(): VersionSeen[] {
  try {
    const parsed = JSON.parse(readFileSync(FILE, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is VersionSeen => typeof v === 'object' && v !== null && typeof v.version === 'string' && typeof v.since === 'number'
    );
  } catch {
    // None yet, or unreadable: history starts again from this start. Nothing depends on it.
    return [];
  }
}

/** Notes the running version if it is not the last one seen. Once, at boot. */
export function recordVersion(): void {
  if (VERSION === 'unknown') return;
  const history = readHistory();
  if (history.at(-1)?.version === VERSION) return;
  history.push({ version: VERSION, since: Date.now() });
  try {
    writeFileAtomic(FILE, JSON.stringify(history.slice(-KEEP), null, 2));
  } catch {
    // Not written: the next start tries again.
  }
}

/** The last few versions, oldest first, for a bug report. */
export function versionHistory(count = 5): VersionSeen[] {
  return readHistory().slice(-count);
}
