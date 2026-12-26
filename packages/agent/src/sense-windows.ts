/** The Windows answers to `sense.ts`'s questions: Win32 through koffi. */
export { getForegroundWindow, getIdleMs, getNotificationState, listProcesses, processIsAlive, exePathForPid } from './win32.js';
export { audioRecentlyPlaying } from './audio.js';

/** `GetLastInputInfo` always answers. */
export const idleKnown = (): boolean => true;
