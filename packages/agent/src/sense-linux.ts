/**
 * The Linux answers to `sense.ts`'s questions (2026-11-29, for a Steam Frame,
 * which is SteamOS on an arm64 chip, and any other Linux PC).
 *
 * Read-only, like `win32.ts`: it reads `/proc` and asks the session's D-Bus a
 * question or two. It never presses, closes or moves anything.
 *
 * ### What Linux can and cannot say
 *
 * - **What is running: yes**, from `/proc`. A Windows game under Proton runs
 *   as `wine64-preloader`, but Wine rewrites its `argv[0]` to the Windows path
 *   (`Z:\home\deck\…\steamapps\common\Game\Game.exe`), so the name the games
 *   list knows it by on Windows is the name it has here too.
 * - **Which window is in front: no.** Wayland gives no app the window list,
 *   by design, so there is no "covers the screen" and no game found by its
 *   window. Games are found by where they are installed instead
 *   (`libraryGames`): anything running out of a Steam library's `common`
 *   folder, apart from Steam's own runtimes.
 * - **Idle time: usually not.** GNOME answers (Mutter's idle monitor, in
 *   milliseconds). KDE's `GetSessionIdleTime` answers 0 for ever under
 *   Wayland (KDE bug 449488), which is worse than no answer, so it is not
 *   asked; SteamOS's game mode has neither. Unknown is reported as unknown
 *   (`idleKnown`), never as "just touched".
 * - **Do Not Disturb: yes, on KDE and anything else implementing the
 *   notification spec's `Inhibited` property**, asked once a minute.
 * - **Sound: through `pactl`**, PipeWire's PulseAudio face, and only while
 *   idle time is known, since all it decides is whether an idle chair is a
 *   film or an empty room.
 *
 * ### Nothing here blocks a tick on another process
 *
 * Every D-Bus question is a `gdbus` (or `pactl`) child run in the background,
 * and a tick reads the last answer. One that fails three times running is not
 * asked again until the agent restarts, so a machine without GNOME spawns
 * nothing for idle time at all.
 */
import { execFile } from 'node:child_process';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { NotificationState } from './notification-state.js';
import type { ForegroundWindowInfo } from './win32.js';

/* ------------------------------------------------------------------ */
/* Processes                                                           */
/* ------------------------------------------------------------------ */

const BACKSLASH = String.fromCharCode(92);

/**
 * The path a process says it is.
 *
 * `argv[0]` first, because for a Proton game it is the only place the game's
 * own name appears: `/proc/<pid>/exe` is Wine's loader for every one of them.
 * A `Z:` path is Wine's name for `/` and is turned back into one, so the Steam
 * library lookup (`steam.ts`) can read the manifests beside it.
 */
export function exePathForPid(pid: number): string {
  let argv0 = '';
  try {
    argv0 = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0] ?? '';
  } catch {
    return '';
  }
  const said = pathFromArgv0(argv0);
  if (said) return said;
  try {
    return readlinkSync(`/proc/${pid}/exe`);
  } catch {
    // Another user's process, or a kernel thread: nothing to say.
    return '';
  }
}

/**
 * A path from what a process gave as `argv[0]`, or null when it gave a bare
 * name. Wine's `Z:` drive is `/`; another drive letter stays a Windows path,
 * which still ends in the right file name.
 */
export function pathFromArgv0(argv0: string): string | null {
  if (/^[a-z]:[\\/]/i.test(argv0)) {
    const forward = argv0.split(BACKSLASH).join('/');
    return /^z:/i.test(forward) ? forward.slice(2) : forward;
  }
  return argv0.startsWith('/') ? argv0 : null;
}

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? '';

/** The last scan, with paths, so `libraryGames` does not walk `/proc` twice. */
let lastScan: { name: string; pid: number; path: string }[] = [];

/**
 * Every running process, lowercased name to PID.
 *
 * The name is the file name from `exePathForPid`, so a Proton game is
 * `warframe.x64.exe` here as on Windows, and a native one is its binary's
 * name. `comm` is the fallback, and it is cut to 15 characters by the kernel.
 */
export function listProcesses(): Map<string, number> {
  const found = new Map<string, number>();
  const scan: typeof lastScan = [];
  let entries: string[] = [];
  try {
    entries = readdirSync('/proc');
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    const path = exePathForPid(pid);
    let name = baseName(path).toLowerCase();
    if (!name) {
      try {
        name = readFileSync(`/proc/${pid}/comm`, 'utf8').trim().toLowerCase();
      } catch {
        continue; // gone between the listing and the read
      }
    }
    if (!name) continue;
    scan.push({ name, pid, path });
    // First PID wins, as on Windows: any live instance answers "is it running".
    if (!found.has(name)) found.set(name, pid);
  }
  lastScan = scan;
  return found;
}

/**
 * Folders under `steamapps/common` that are Steam's, not a game's: Proton,
 * the container runtimes every Linux game runs inside, the shared redists,
 * and SteamVR, whose compositor runs whenever the headset does and so would
 * read as a game being played for as long as the Frame is on.
 */
const NOT_GAMES = /^(proton|steamlinuxruntime|steamworks shared|steam controller configs|steamvr)/i;

/** Processes in a game's folder that are not the game: they come and go with it, and would be a second row. */
const HELPERS = /crash|reporter|handler|^wineserver$|preloader|^pressure-vessel|^pv-|^srt-|^bwrap$|^reaper$/i;

/**
 * Games found by where they are installed, from the last `listProcesses`.
 *
 * Read from that scan rather than walking `/proc` again, so the attention
 * model calls it straight after `listProcesses`, and it costs a loop.
 */
export function libraryGames(): Map<string, number> {
  const found = new Map<string, number>();
  for (const { name, pid, path } of lastScan) {
    if (isLibraryGame(name, path) && !found.has(name)) found.set(name, pid);
  }
  return found;
}

/** Is a process with this name, at this path, a game in a Steam library? */
export function isLibraryGame(name: string, path: string): boolean {
  if (HELPERS.test(name)) return false;
  const at = path.toLowerCase().lastIndexOf('/steamapps/common/');
  if (at === -1) return false;
  const folder = path.slice(at + '/steamapps/common/'.length).split('/')[0] ?? '';
  return folder !== '' && !NOT_GAMES.test(folder);
}

/** Signal 0 checks a process exists without touching it. EPERM is "exists, not yours". */
export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Wayland lets no app see the window list, so there is never a window in front to report. */
export function getForegroundWindow(): ForegroundWindowInfo | null {
  return null;
}

/* ------------------------------------------------------------------ */
/* Questions asked in the background                                   */
/* ------------------------------------------------------------------ */

/**
 * A question answered by another program, asked at most every `everyMs`, in
 * the background, with the last answer kept. Three failures in a row and it
 * is not asked again: the program or the service is not on this machine.
 */
function probe<T>(command: string, args: string[], everyMs: number, parse: (out: string) => T | null) {
  let value: T | null = null;
  let askedAt = 0;
  let inFlight = false;
  let failures = 0;
  return {
    read(now = Date.now()): T | null {
      if (failures < 3 && !inFlight && now - askedAt >= everyMs) {
        inFlight = true;
        askedAt = now;
        execFile(command, args, { timeout: 3000, windowsHide: true }, (error, stdout) => {
          inFlight = false;
          const parsed = error ? null : parse(String(stdout));
          if (parsed === null) {
            failures++;
            value = null;
          } else {
            failures = 0;
            value = parsed;
          }
        });
      }
      return value;
    },
  };
}

const gdbusCall = (dest: string, path: string, method: string, ...args: string[]): string[] => [
  'call',
  '--session',
  '--dest',
  dest,
  '--object-path',
  path,
  '--method',
  method,
  ...args,
];

/** GNOME's idle time, in milliseconds: `(uint64 12345,)`. */
const idle = probe(
  'gdbus',
  gdbusCall('org.gnome.Mutter.IdleMonitor', '/org/gnome/Mutter/IdleMonitor/Core', 'org.gnome.Mutter.IdleMonitor.GetIdletime'),
  0,
  (out) => {
    const match = /uint64 (\d+)/.exec(out);
    return match ? Number(match[1]) : null;
  }
);

/** The notification spec's Do Not Disturb, as KDE and others implement it: `(<true>,)`. */
const inhibited = probe(
  'gdbus',
  gdbusCall(
    'org.freedesktop.Notifications',
    '/org/freedesktop/Notifications',
    'org.freedesktop.DBus.Properties.Get',
    'org.freedesktop.Notifications',
    'Inhibited'
  ),
  60_000,
  (out) => (/<true>/.test(out) ? true : /<false>/.test(out) ? false : null)
);

/** Any stream PipeWire is playing and has not paused. */
const playing = probe('pactl', ['list', 'sink-inputs'], 0, (out) => /Corked:\s*no/i.test(out));

export function getIdleMs(): number {
  return idle.read() ?? 0;
}

export function idleKnown(): boolean {
  return idle.read() !== null;
}

export function getNotificationState(): number {
  return inhibited.read() ? NotificationState.QUIET_TIME : NotificationState.ACCEPTS_NOTIFICATIONS;
}

/** How long after the last sound the machine still counts as playing, as on Windows (`audio.ts`). */
const AUDIO_MEMORY_MS = 2 * 60_000;
let lastHeardAt = 0;

export function audioRecentlyPlaying(now = Date.now()): { playing: boolean; peak: number; available: boolean } {
  // Only worth a process when idle time is known: all it decides is whether an idle chair is a film.
  if (!idleKnown()) return { playing: false, peak: 0, available: false };
  const heard = playing.read(now);
  if (heard === null) return { playing: false, peak: 0, available: false };
  if (heard) lastHeardAt = now;
  return { playing: now - lastHeardAt < AUDIO_MEMORY_MS, peak: heard ? 1 : 0, available: true };
}
