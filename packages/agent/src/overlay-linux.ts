/**
 * The popup on Linux: a desktop notification (2026-11-29).
 *
 * `overlay.ts` draws its own window with GDI, which Linux does not have, and
 * under Wayland no app may put a window above another app's anyway. What every
 * Linux desktop does have is the notification service of the freedesktop spec
 * (KDE's, GNOME's), so a nudge is one of those: drawn by the desktop, kept in
 * its history, and sent with `gdbus`, which ships with GLib on every desktop
 * that has the service. Arguments go as separate argv entries, never through
 * a shell, and each string is quoted in GVariant's text form.
 *
 * What it cannot do: offer choices or a box to type in (voice and blueprints'
 * "Ask me", neither of which runs on Linux yet), follow the accent colour or
 * the chosen position (the desktop draws it), or show in SteamOS's game mode
 * or inside the headset, where there is no notification service to ask. It
 * says so (`available`), and the server then gives the nudge to a device that
 * can show it, or the phone, rather than to this one.
 */
import { execFile } from 'node:child_process';
import type { Avatar, Overlay, OverlayContent, OverlayPlacement } from './overlay.js';

/** GVariant's text form of a string: JSON's quoting is a subset of it. */
const gvString = (value: string): string => JSON.stringify(value);

/** Notification bodies may carry simple markup on KDE and GNOME, so text is escaped as text. */
const escapeMarkup = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** How long the desktop keeps it on screen before it goes to the history. */
const SHOW_MS = 9000;

let saidUnavailable = false;

/**
 * Is the notification service there? Asked when the heartbeat asks (`canShow`),
 * at most once a minute, in the background, and kept asking: SteamOS starts
 * one in its desktop and has none in game mode, and switches between the two.
 * No answer yet counts as no, so the first heartbeat after starting is not
 * handed a nudge that might go nowhere.
 */
let serviceUp = false;
let serviceAskedAt = 0;
let serviceAsking = false;
function askService(): void {
  if (serviceAsking || Date.now() - serviceAskedAt < 60_000) return;
  serviceAsking = true;
  serviceAskedAt = Date.now();
  execFile(
    'gdbus',
    [
      'call',
      '--session',
      '--dest',
      'org.freedesktop.Notifications',
      '--object-path',
      '/org/freedesktop/Notifications',
      '--method',
      'org.freedesktop.Notifications.GetServerInformation',
    ],
    { timeout: 3000 },
    (error) => {
      serviceAsking = false;
      serviceUp = !error;
    }
  );
}

export function createOverlay(_handlers: {
  onChoice: (id: string) => void;
  onDismiss: () => void;
  onSubmit?: (text: string) => void;
  onCancel?: () => void;
}): Overlay {
  let shownUntil = 0;
  askService();
  return {
    show(content: OverlayContent) {
      const body = (content.lines ?? []).map((line) => escapeMarkup(line.text)).join('\n');
      shownUntil = Date.now() + SHOW_MS;
      execFile(
        'gdbus',
        [
          'call',
          '--session',
          '--dest',
          'org.freedesktop.Notifications',
          '--object-path',
          '/org/freedesktop/Notifications',
          '--method',
          'org.freedesktop.Notifications.Notify',
          gvString('Blue Everything'),
          '0',
          gvString(''),
          gvString(content.title),
          gvString(body),
          '@as []',
          '@a{sv} {}',
          String(SHOW_MS),
        ],
        { timeout: 5000 },
        (error) => {
          if (error) serviceUp = false;
          if (error && !saidUnavailable) {
            saidUnavailable = true;
            console.log(
              `popups: no desktop notification service answered (${error.message.split('\n')[0]}). ` +
                'In SteamOS game mode there is none; the server sends nudges elsewhere while it is missing.'
            );
          }
        }
      );
    },
    // The desktop expires it and keeps it in its history; closing it here would take it out of both.
    hide() {
      shownUntil = 0;
    },
    get typing() {
      return false;
    },
    inputText: () => '',
    configure(_next: { placement?: OverlayPlacement; avatar?: Avatar }) {},
    get visible() {
      return Date.now() < shownUntil;
    },
    destroy() {},
    available() {
      askService();
      return serviceUp;
    },
  };
}

/** The desktop draws the notification in its own colours. */
export function setAccent(_hex: string): void {}

/** No pictures are cached: the desktop draws its own icon. */
export function forgetAvatar(_path: string): void {}
