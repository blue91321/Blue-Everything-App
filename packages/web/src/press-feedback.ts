/**
 * A button that starts a request says so until it is answered (2026-11-26).
 *
 * Asked for as buttons giving immediate feedback when they take a few seconds,
 * "like the favourite button on a series". Most of this app's buttons make one
 * request and wait for it, and with the PC across Tailscale that can be
 * seconds of a button that looks as though it was never pressed, which invites
 * pressing it again.
 *
 * Rather than a busy state written into every screen, the press and the request
 * are joined here: a click on a button is remembered for a moment, and any
 * request started in that moment (`attachToPress`, called by `api.ts` for every
 * request) marks that button `aria-busy` until it settles. The stylesheet pulses
 * a busy button, after a quarter of a second, so one answered at once never
 * flickers (`controls.css`). It works for packages' buttons too, since their
 * clients go through `apiRequest`.
 *
 * Two limits, both on the safe side: a request started later than the moment
 * (after an `await`, or by an effect a render later) marks nothing, and a
 * request that happened to start in the moment for another reason marks the
 * button a little longer. Neither can stop a button working: the attribute is
 * only looked at by the stylesheet and screen readers, and React does not set
 * it, so nothing is overwritten.
 *
 * A screen that can show the change at once does better still and does not
 * wait at all (the favourite chip, the rating and the shelves draw the new
 * state the moment they are tapped).
 */

/** How long after a click a request still counts as that click's. */
const PRESS_WINDOW_MS = 60;

let pressed: { el: HTMLElement; at: number } | null = null;
const busy = new WeakMap<HTMLElement, number>();

/** Starts listening for presses. Once, before the first render. */
export function watchPresses(): void {
  const remember = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const el = target?.closest<HTMLElement>('button, [role="button"], [role="menuitem"], a.btn, select, input[type="checkbox"]');
    if (el) pressed = { el, at: performance.now() };
  };
  document.addEventListener('click', remember, true);
  // A select's choice is a change, not a click on it.
  document.addEventListener('change', remember, true);
  /*
   * iOS draws `:active` (the button pressing in) only on a page that listens
   * for touches at all; without this a tap on the phone showed nothing until
   * the answer came.
   */
  document.addEventListener('touchstart', () => undefined, { passive: true });
}

/** Counts the next moment's requests as `el`'s: a menu item's, whose menu closes as it is chosen. */
export function pressedOn(el: HTMLElement): void {
  pressed = { el, at: performance.now() };
}

/** Marks the button just pressed busy until `work` settles, when it was started by that press. */
export function attachToPress<T>(work: Promise<T>): Promise<T> {
  if (!pressed || performance.now() - pressed.at > PRESS_WINDOW_MS) return work;
  const el = pressed.el;
  busy.set(el, (busy.get(el) ?? 0) + 1);
  el.setAttribute('aria-busy', 'true');
  const done = () => {
    const left = (busy.get(el) ?? 1) - 1;
    if (left > 0) busy.set(el, left);
    else {
      busy.delete(el);
      el.removeAttribute('aria-busy');
    }
  };
  work.then(done, done);
  return work;
}
