/**
 * Drag to scroll on the manga screens, with a mouse, as the reader does
 * (2026-11-26): the Library, Browse, a chapter list, Source management and the
 * rest. A press on text is left alone, so text can still be selected and
 * copied (asked for in those words); so is a press on a box you type in or a
 * grip that drags something of its own.
 *
 * What it shares with the reader's drag (`Reader.tsx`, section 8): mouse only,
 * since a finger already scrolls; four pixels of slop before anything moves;
 * the click that ends a drag swallowed, so letting go over a cover does not
 * open it; and the slide after letting go from `glide.ts`, stopped dead by a
 * press, a wheel or a key. Off with the reader's own *Drag the page to scroll*,
 * one setting for both.
 *
 * A row of covers that goes sideways (`[data-drag-across]`, on Home) is dragged
 * along when the drag starts out sideways, and the page is when it does not.
 *
 * Its own: it scrolls the window, which is what these screens scroll, and a
 * native drag (a cover's picture, a link) is refused while it is armed, or the
 * browser would drag a ghost of the picture instead.
 */
import { useEffect, type RefObject } from 'react';
import { glideStep, releaseVelocity, STOP_SPEED, type DragSample } from './glide';

const SLOP_PX = 4;

/** Anything a press on which means something other than scrolling. */
const NOT_HERE = 'input, textarea, select, option, [contenteditable=""], [contenteditable="true"], [draggable="true"], [data-no-drag-scroll], .manga-reader';

/**
 * Whether the pointer is on text that can be selected: a text node under it,
 * not blank, actually drawn where the pointer is (the caret APIs answer with the
 * nearest text even from empty space), and not in a button, whose words select
 * nothing when pressed and which a drag should still be able to start on.
 */
export function overText(x: number, y: number): boolean {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const node = doc.caretPositionFromPoint
    ? (doc.caretPositionFromPoint(x, y)?.offsetNode ?? null)
    : (doc.caretRangeFromPoint?.(x, y)?.startContainer ?? null);
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) return false;
  const parent = node.parentElement;
  if (!parent || parent.closest('button, [role="button"], [role="menuitem"], [role="tab"], label')) return false;
  if (getComputedStyle(parent).userSelect === 'none') return false;
  const range = document.createRange();
  range.selectNodeContents(node);
  for (const r of range.getClientRects()) {
    if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) return true;
  }
  return false;
}

/** Drag to scroll the window from anywhere inside `root` (and its siblings' overlays, which share its parent). */
export function useDragScroll(root: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const area = () => root.current?.parentElement ?? null;
    let press: { id: number; x: number; y: number; lastX: number; lastY: number; dragging: boolean; across: Element | null; samples: DragSample[] } | null = null;
    let glide = 0;
    let glideTimer = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const stopGlide = () => {
      if (glide) cancelAnimationFrame(glide);
      if (glideTimer) clearTimeout(glideTimer);
      glide = 0;
      glideTimer = 0;
    };

    const startGlide = (velocity: number) => {
      if (reduced || Math.abs(velocity) < STOP_SPEED) return;
      let v = velocity;
      let at = performance.now();
      // Kept to the fraction and never read back, as the reader's slide is: whole-pixel scroll positions would stutter.
      let y = window.scrollY;
      const frame = () => {
        glide = 0;
        if (glideTimer) clearTimeout(glideTimer);
        glideTimer = 0;
        const now = performance.now();
        const step = glideStep(v, now - at);
        at = now;
        v = step.velocity;
        if (Math.abs(window.scrollY - y) > 2) y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        y = Math.max(0, Math.min(max, y + step.distance));
        window.scrollTo(window.scrollX, y);
        if (Math.abs(v) < STOP_SPEED || y <= 0 || y >= max) return;
        // Both, whichever comes first: a window that is not drawing runs no animation frames.
        glide = requestAnimationFrame(frame);
        glideTimer = window.setTimeout(frame, 34);
      };
      frame();
    };

    const swallowClick = () => {
      const eat = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
      };
      window.addEventListener('click', eat, { capture: true, once: true });
      // A drag that ends off anything clickable has no click to eat; this one must not eat the next real one.
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
    };

    const down = (event: PointerEvent) => {
      const wasGliding = glide !== 0 || glideTimer !== 0;
      stopGlide();
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.defaultPrevented) return;
      if (document.body.classList.contains('manga-reading')) return;
      const target = event.target instanceof Element ? event.target : null;
      const box = area();
      if (!target || !box || !box.contains(target) || target.closest(NOT_HERE)) return;
      if (overText(event.clientX, event.clientY)) return;
      press = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, dragging: false, across: null, samples: [] };
      // Catching a slide is not also a click on whatever is under it.
      if (wasGliding) swallowClick();
    };

    const move = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      if (!press.dragging) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < SLOP_PX) return;
        press.dragging = true;
        if (Math.abs(event.clientX - press.x) > Math.abs(event.clientY - press.y) && event.target instanceof Element) {
          press.across = event.target.closest('[data-drag-across]');
        }
        document.body.classList.add('manga-drag-scrolling');
        // Held only once it is a drag: taken at the press it would eat every ordinary click.
        try {
          (event.target as Element | null)?.setPointerCapture?.(event.pointerId);
        } catch {
          // The element went; the window still hears the moves while the pointer is over it.
        }
        window.getSelection()?.removeAllRanges();
      }
      event.preventDefault();
      if (press.across) {
        press.across.scrollLeft += press.lastX - event.clientX;
        press.lastX = event.clientX;
        return;
      }
      // By the distance since the last move, not to a place worked out at the press: a cover loading above moves the page.
      window.scrollBy(0, press.lastY - event.clientY);
      press.lastY = event.clientY;
      press.samples.push({ t: event.timeStamp, y: event.clientY });
      if (press.samples.length > 20) press.samples.shift();
    };

    const up = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      const ended = press;
      press = null;
      if (!ended.dragging) return;
      document.body.classList.remove('manga-drag-scrolling');
      swallowClick();
      startGlide(releaseVelocity(ended.samples, event.timeStamp));
    };

    // The browser's own drag of a picture or a link would take the press away.
    const nativeDrag = (event: DragEvent) => {
      if (press) event.preventDefault();
    };
    const interrupt = () => stopGlide();

    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('dragstart', nativeDrag, true);
    window.addEventListener('wheel', interrupt, { passive: true });
    window.addEventListener('keydown', interrupt);
    return () => {
      stopGlide();
      document.body.classList.remove('manga-drag-scrolling');
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('dragstart', nativeDrag, true);
      window.removeEventListener('wheel', interrupt);
      window.removeEventListener('keydown', interrupt);
    };
  }, [root, on]);
}
