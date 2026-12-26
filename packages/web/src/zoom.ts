/**
 * Pinched in, the page belongs to the fingers on it (2026-12-25).
 *
 * Reported from the phone: zooming in on something pulled it to the left, as
 * though the page were refreshing. Two things did that. The menu's swipe from
 * the edge took a finger moving around a zoomed page for one opening it. And
 * `window.scrollTo(0, y)`, which on an iPhone moves the zoomed view and not just
 * the page under it, so naming 0 for the side to side put it at the left edge,
 * and the reader's pages mode called it at every touch.
 *
 * So whatever moves the page by itself asks `isZoomed` first, and whatever has
 * to scroll goes through `scrollToY`, which leaves side to side where it is.
 */

/** Whether the page is pinched in. The hair over 1 is what a pinch back out can come to rest at. */
export const isZoomed = (): boolean => (window.visualViewport?.scale ?? 1) > 1.01;

/** Scroll up or down only: a zoomed page keeps its place side to side. */
export const scrollToY = (y: number): void => window.scrollTo({ top: y, behavior: 'auto' });

/** Where an element is in the document, whether or not the page is zoomed: `scrollY` counts the zoomed view's own offset on an iPhone, and an element's box does not. */
export const documentTop = (el: Element): number => el.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top;

/**
 * While pinched in, dragging past the page's side is not a swipe back: Chrome
 * and Edge on a touch screen would leave the screen you zoomed in on. Once, at
 * the start. An iPhone's own swipe from the edge of the glass is not a page's
 * to refuse.
 */
export function watchZoom(): void {
  window.visualViewport?.addEventListener('resize', () => {
    const want = isZoomed() ? 'none' : '';
    for (const el of [document.documentElement, document.body]) if (el.style.overscrollBehaviorX !== want) el.style.overscrollBehaviorX = want;
  });
}
