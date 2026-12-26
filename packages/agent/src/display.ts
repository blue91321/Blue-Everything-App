/**
 * The popup's drawing half for this machine: `overlay.ts` (its own window,
 * drawn with GDI above games) on Windows, `overlay-linux.ts` (a desktop
 * notification) on Linux. Only the one for this machine is imported, so koffi
 * never asks for `user32.dll` where there is none. `popup.ts` owns the
 * lifecycle either way.
 */
import type * as Windows from './overlay.js';

type Drawing = Pick<typeof Windows, 'createOverlay' | 'forgetAvatar' | 'setAccent'>;

const drawing: Drawing = process.platform === 'win32' ? await import('./overlay.js') : await import('./overlay-linux.js');

export const { createOverlay, forgetAvatar, setAccent } = drawing;
