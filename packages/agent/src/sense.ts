/**
 * What the attention model may ask the machine, on whichever machine it is.
 *
 * The questions are the same everywhere: which window is in front, how long
 * since anything was touched, is Do Not Disturb on, what is running, is
 * anything making a sound. The answers come from Win32 on Windows
 * (`sense-windows.ts`) and from `/proc` and the session's D-Bus on Linux
 * (`sense-linux.ts`), and only the one for this machine is ever imported, so
 * koffi never loads `user32.dll` on a machine that has none.
 *
 * Not every machine can answer every question, and an answer it cannot give
 * is said rather than invented: Linux under Wayland has no window in front to
 * report, and usually no idle time either (`idleKnown`), which the server
 * reads as "this device cannot tell whether you left" rather than as "you are
 * here and typing".
 */
import type { ForegroundWindowInfo } from './win32.js';

export type { ForegroundWindowInfo };

export interface Sense {
  /** The window in front, or null where the machine cannot say (Wayland). */
  getForegroundWindow(): ForegroundWindowInfo | null;
  /** Milliseconds since the last input. 0 when `idleKnown()` is false. */
  getIdleMs(): number;
  /** Whether `getIdleMs` measured anything. */
  idleKnown(): boolean;
  /** A `NotificationState` value (`notification-state.ts`). */
  getNotificationState(): number;
  /** Every running process, lowercased name to PID. */
  listProcesses(): Map<string, number>;
  processIsAlive(pid: number): boolean;
  /** The executable's full path, or '' if the process is gone or hidden. */
  exePathForPid(pid: number): string;
  audioRecentlyPlaying(now?: number): { playing: boolean; peak: number; available: boolean };
  /**
   * Processes that are games by where they are installed (a Steam library),
   * name to PID. Only where nothing else can find a game: on Windows the
   * window covering the screen does that, and the server switches it on by
   * its path; under Wayland there is no window to ask about.
   */
  libraryGames?(): Map<string, number>;
}

/** Which kind of machine this is, in the words a log line or a screen uses. */
export const platformName = process.platform === 'win32' ? 'Windows' : process.platform === 'linux' ? 'Linux' : process.platform;

async function load(): Promise<Sense> {
  if (process.platform === 'win32') return import('./sense-windows.js');
  if (process.platform === 'linux') return import('./sense-linux.js');
  throw new Error(`the agent runs on Windows and Linux, not ${process.platform} yet`);
}

export const sense: Sense = await load();
