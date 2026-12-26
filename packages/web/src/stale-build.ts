/**
 * A window left open across a rebuild reloads itself instead of going blank.
 *
 * Screens and Dashboard cards are separate files, fetched the first time they
 * are shown, under names that change with every build. A window opened before
 * the app was rebuilt still asks for the old names, the server no longer has
 * them, and the failed import took the whole page down with it: a blank window
 * with nothing on it saying why. Reloading picks up the new build, and the
 * service worker fetches the page network-first, so it is the new one.
 *
 * Vite announces a failed import as `vite:preloadError`, and cancelling that
 * event stops the error. It is cancelled only when the page is about to reload:
 * cancelled and not reloaded, the import would hand React nothing, which fails
 * worse than the error it replaced.
 *
 * Twice in a minute is not a stale window any more, so the second time the
 * error is let through rather than reloading forever. And not while offline:
 * reloading then would swap what is on screen for the cached shell, and the
 * part being opened still could not be fetched.
 */
import { connectivity } from './offline-sync';

const LAST_RELOAD = 'everything-stale-reload';
const NOT_AGAIN_WITHIN_MS = 60_000;

/** Records a reload about to happen; false when one happened within the minute, or storage refused the record. */
function mayReload(): boolean {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(LAST_RELOAD)) || 0;
  } catch {
    // Storage refused: no record, so this counts as the first time.
  }
  if (Date.now() - last < NOT_AGAIN_WITHIN_MS) return false;
  try {
    sessionStorage.setItem(LAST_RELOAD, String(Date.now()));
  } catch {
    // Without the record a broken build could reload in a loop, so not at all.
    return false;
  }
  return true;
}

export function reloadOnStaleBuild(): void {
  window.addEventListener('vite:preloadError', (event: Event) => {
    if (connectivity().offline) return;
    if (!mayReload()) return;
    event.preventDefault();
    location.reload();
  });
  reloadOnResumeAfterUpdate();
}

/** The main script a page names, as a path: `/assets/index-<hash>.js`, which changes with every build. */
const MAIN_SCRIPT = /<script[^>]*type="module"[^>]*src="(\/assets\/index-[^"]+\.js)"/;

/**
 * Coming back to an app left open across an update, reload before anything is
 * tapped (2026-12-05).
 *
 * Reported from an Android phone after 0.6.5 as long loading and freezing on
 * every tab change, gone after closing the app fully. An installed app put in
 * the background is kept in memory as it was, so coming back to it is the old
 * build: each screen not yet opened is a file the server no longer has, and
 * `vite:preloadError` above reloads only once a minute, so changing tabs was a
 * reload, or a failure, at a time. The PC's window is reopened far more often
 * and rarely meets it.
 *
 * So on becoming visible again the page asks for the page the server now
 * serves and compares the main script it names with its own. Different is a
 * new build: reload then, with the same once-a-minute record. One small
 * request per return to the app, none while hidden, and nothing offline. The
 * page is asked for afresh (`no-store`; the service worker fetches pages
 * network-first and falls back to its copy only when the server cannot answer,
 * which then names the running build and changes nothing).
 */
function reloadOnResumeAfterUpdate(): void {
  const own = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  const ownPath = own ? new URL(own.src, location.href).pathname : null;
  // The development server serves `/src/main.tsx`: there is no build to compare.
  if (!ownPath) return;
  let asking = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || asking || connectivity().offline) return;
    asking = true;
    fetch('/', { cache: 'no-store' })
      .then((response) => (response.ok ? response.text() : ''))
      .then((page) => {
        const served = MAIN_SCRIPT.exec(page)?.[1];
        if (served && served !== ownPath && mayReload()) location.reload();
      })
      .catch(() => undefined)
      .finally(() => {
        asking = false;
      });
  });
}
