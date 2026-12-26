/**
 * Sanity check for what the agent can see of this machine: Win32 on Windows,
 * `/proc` and D-Bus on Linux (`sense.ts`). If the sensor ever goes quiet, run
 * this first to tell "nothing is happening" apart from "a call is failing".
 *
 *   npm run doctor -w @everything/agent
 *
 * On Linux some answers come from a program asked in the background, so they
 * are asked once, given a moment, and read again.
 */
import { sense, platformName } from './sense.js';
import { notificationStateName } from './notification-state.js';
import { GAME_PROCESSES, LAUNCHER_PROCESSES } from './games.js';
import { AWAY_FROM_PC_IDLE_MS, isAwayFromPc } from '@everything/shared';

const linux = process.platform === 'linux';

// Ask the background questions (Linux), then give them a moment to answer.
sense.getIdleMs();
sense.getNotificationState();
sense.audioRecentlyPlaying();
if (linux) await new Promise((resolve) => setTimeout(resolve, 1500));

const processes = sense.listProcesses();
const foreground = sense.getForegroundWindow();

console.log('machine:            ', `${platformName} (${process.arch})`);
console.log('processes visible:  ', processes.size);
if (linux) {
  console.log('foreground window:  ', 'not available under Wayland — games are found by where they are installed');
} else {
  console.log('foreground window:  ', foreground ? `${foreground.exe} (pid ${foreground.pid})` : 'FAILED');
  console.log('  title:            ', foreground?.title || '(none)');
  console.log('  exe path:         ', foreground?.exePath || 'FAILED');
  console.log('  fullscreen:       ', foreground?.isFullScreen);
}
const idleMs = sense.getIdleMs();
const idleKnown = sense.idleKnown();
console.log(
  'idle:               ',
  idleKnown ? `${Math.round(idleMs / 1000)}s` : 'unknown on this desktop — counted as "here" while it is awake'
);
console.log('notification state: ', notificationStateName(sense.getNotificationState()));

const audio = sense.audioRecentlyPlaying();
console.log('audio meter:        ', audio.available ? `peak ${audio.peak.toFixed(4)}` : idleKnown ? 'UNAVAILABLE' : 'not asked (idle unknown)');
console.log('sound recently:     ', audio.playing ? 'yes' : 'no');
console.log(
  'away from the PC:   ',
  !idleKnown
    ? 'never, from this machine alone: it cannot tell'
    : isAwayFromPc({ idleMs, audioPlaying: audio.playing })
      ? 'yes — phone nudges would be allowed'
      : `no — needs ${AWAY_FROM_PC_IDLE_MS / 60_000}m idle and silence`
);

const games = [...new Set([...[...GAME_PROCESSES].filter((p) => processes.has(p)), ...(sense.libraryGames?.().keys() ?? [])])];
const launchers = [...LAUNCHER_PROCESSES].filter((p) => processes.has(p));
console.log('games running:      ', games.length ? games.join(', ') : '(none)');
console.log('launchers running:  ', launchers.length ? launchers.join(', ') : '(none)');

const failures = [
  processes.size < 10 && 'process enumeration returned almost nothing',
  !linux && !foreground && 'could not read the foreground window',
  !linux && foreground && !foreground.exePath && 'could not resolve the foreground exe path',
].filter(Boolean);

console.log(failures.length ? `\nFAILED: ${failures.join('; ')}` : `\nAll ${platformName} calls healthy.`);
