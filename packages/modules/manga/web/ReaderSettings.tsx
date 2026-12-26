/**
 * The reader's gear.
 *
 * **Pictures first, words second** (2026-11-11, asked for "in the pursuit of
 * having it be as intuitive as possible"): each choice is a tile with a drawn
 * picture and a word or two under it, chosen ones filled in the accent, and
 * what a choice does in full is in its tooltip and its accessible name rather
 * than in paragraphs on the panel. Only what applies now is shown: the strip's
 * own switch in Scroll, the pages' in Pages.
 *
 * Shaped like the panel in the app it replaced: the choices, two sliders, then
 * Refresh, Reload and More along the foot, with the rarely touched ones behind
 * More. Refresh took Reset's place (2026-11-12): Endless keeps every chapter
 * read above the one being read, and that is the way to let go of them; the
 * sliders put back brightness and size by hand. It
 * shows only what a web app can do: that app also locked the screen's rotation
 * and set the screen's own brightness, and a web app on an iPhone can do
 * neither, so the brightness slider dims the pages, and says so in its tooltip.
 *
 * Everything is kept per device — see `reader-prefs.ts`.
 */
import { useState, type ReactNode } from 'react';
import { Icon } from './Icons';
import { automaticText, QualityChoice } from './QualityChoice';
import { automaticNow, qualityPrefs, setQualityPrefs } from './quality';
import { BRIGHTNESS_MIN, HIDE_CHOICES, PAGES_PX, SCREEN_WIDTH_MIN, WIDTH_MIN, WIDTH_PX, type ReaderMode, type ReaderPrefs, type SizeBy } from './reader-prefs';
import type { KeptChapter } from './manga-api';

/**
 * One choice: a picture, a word or two, and the full sentence as its tooltip
 * and accessible name. `on` makes it a toggle or a picked option, drawn filled.
 */
function Tile({ icon, label, title, on, onClick }: { icon: ReactNode; label: string; title: string; on?: boolean; onClick: () => void }) {
  return (
    <button className="manga-tile" aria-pressed={on} title={title} aria-label={title} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function ReaderSettings({
  prefs,
  onChange,
  mode,
  onMode,
  detected = null,
  onShift,
  shifted = false,
  onShiftHere,
  shiftedHere = false,
  twoUp = false,
  missing = 0,
  reloading = false,
  onReload,
  above = 0,
  onClearAbove,
  onWrongPages,
  refetching = false,
  refetchNote = '',
  kept = null,
  onReplace,
  onKeepLooking,
  replacing = false,
  replaceNote = '',
  orderChecked = true,
  onOrderCheck,
}: {
  prefs: ReaderPrefs;
  onChange: (change: Partial<ReaderPrefs>) => void;
  /** The mode showing now, which with switching by itself on may not be `prefs.mode`. */
  mode: ReaderMode;
  onMode: (mode: ReaderMode) => void;
  /** What this series was found (or picked) to be, while switching by itself is on. */
  detected?: ReaderMode | null;
  /** Move the pairs along by one page; only offered while two pages show side by side. */
  onShift?: () => void;
  shifted?: boolean;
  /** Move the pairs along by one from the page showing on, for a page missing from the scan; offered past the first pair. */
  onShiftHere?: () => void;
  /** Whether the page showing is on its own by **From here**. */
  shiftedHere?: boolean;
  /** Whether two pages are side by side now. */
  twoUp?: boolean;
  /** Pages of this chapter not on screen yet: slow, failed, or still coming. */
  missing?: number;
  reloading?: boolean;
  /**
   * Ask for pages again, past any saved copy: the missing ones when there are
   * any, otherwise every page, for one that loaded but drew wrong.
   */
  onReload?: () => void;
  /** Chapters kept above this one in Endless, and letting go of them (2026-11-12, in Reset's place). */
  above?: number;
  onClearAbove?: () => void;
  /**
   * The pages are another chapter's: let go of every copy of this one, here and
   * on the PC, and fetch it again by its id (2026-11-18). For when the reader's
   * own check (`chapter-prints.ts`) did not notice.
   */
  onWrongPages?: () => void;
  refetching?: boolean;
  refetchNote?: string;
  /**
   * This chapter in the Local collection, when it is there (2026-11-26): for
   * **Replace it in the Local collection**, for one cut short or otherwise
   * wrong. The PC looks for a copy with more pages and keeps the old one
   * until it has one whole.
   */
  kept?: KeptChapter | null;
  onReplace?: () => void;
  /** Look again now (`false`), or stop looking (`true`). */
  onKeepLooking?: (stop: boolean) => void;
  replacing?: boolean;
  replaceNote?: string;
  /** False when this series is not checked for pages out of order (`Series.trustOrder` on the PC). */
  orderChecked?: boolean;
  /** Start (true) or stop checking this series for pages out of order. */
  onOrderCheck?: (check: boolean) => void;
}) {
  const [panel, setPanel] = useState<'main' | 'more'>('main');
  // Per device, beside the reader's own settings — see `quality.ts`.
  const [quality, setQuality] = useState(() => qualityPrefs().reading);
  const auto = automaticNow();
  const brightness = Math.round(prefs.brightness * 100);
  // The strip's share of the screen is its own number (`screenWidth`); the pages' share is `pagesZoom` either way.
  const screenStrip = prefs.sizeBy === 'screen' && mode !== 'pages';
  const zoom = mode === 'pages' ? prefs.pagesZoom : screenStrip ? prefs.screenWidth : prefs.width;
  // In `fixed` the slider is pixels: the strip's width, or a page's height.
  const fixed = prefs.sizeBy === 'fixed';
  const px = mode === 'pages' ? PAGES_PX : WIDTH_PX;
  const fixedValue = mode === 'pages' ? prefs.pagesPx : prefs.widthPx;

  if (panel === 'more') {
    return (
      <div className="manga-reader-settings" role="dialog" aria-label="More reader settings">
        <button className="btn subtle" onClick={() => setPanel('main')}>
          ‹ Back
        </button>
        <HideChoice
          icon={<Icon.timerOpen />}
          title="When a chapter opens, hide the controls after"
          value={prefs.hideOnOpenMs}
          onPick={(ms) => onChange({ hideOnOpenMs: ms })}
        />
        <HideChoice
          icon={<Icon.timerTap />}
          title="After a tap brings the controls back, hide them after"
          value={prefs.hideAfterTapMs}
          onPick={(ms) => onChange({ hideAfterTapMs: ms })}
        />
        <div className="manga-tiles">
          <Tile
            icon={<Icon.scrollbar />}
            label="Scrollbar"
            title="Show the scrollbar down the side"
            on={prefs.scrollbar}
            onClick={() => onChange({ scrollbar: !prefs.scrollbar })}
          />
          <Tile
            icon={<Icon.hand />}
            label="Drag"
            title="Drag the page with the mouse to scroll it, or in Pages to turn it. A finger already does this, so touch is left alone."
            on={prefs.dragToScroll}
            onClick={() => onChange({ dragToScroll: !prefs.dragToScroll })}
          />
        </div>
        <div className="meta">Picture size</div>
        <QualityChoice
          label="How big the pictures are while reading"
          value={quality}
          auto={automaticText(auto.level, auto.speed)}
          onPick={(q) => setQuality(setQualityPrefs({ reading: q }).reading)}
        />
        {quality === 'auto' && <div className="meta">{automaticText(auto.level, auto.speed)}</div>}
        {onWrongPages && (
          <>
            <div className="meta" style={{ marginTop: 12 }}>
              Showing another chapter’s pages?
            </div>
            <button
              className="btn"
              disabled={refetching}
              onClick={onWrongPages}
              title="Throws away every copy of this chapter, on this device and on the PC, and fetches it again from the source"
            >
              {refetching ? 'Fetching…' : 'Fetch this chapter again'}
            </button>
            {refetchNote && <div className="meta">{refetchNote}</div>}
          </>
        )}
        {kept && !kept.deleted && onReplace && (
          <>
            <div className="meta" style={{ marginTop: 12 }}>
              Cut short or broken? The Local collection keeps this chapter with {kept.pages} page{kept.pages === 1 ? '' : 's'}.
            </div>
            {kept.replace ? (
              <>
                <div className="meta">
                  Waiting for a better copy{kept.replace.note ? `: ${kept.replace.note}.` : ', being looked for.'}
                </div>
                <div className="row">
                  <button className="btn" onClick={() => onKeepLooking?.(false)}>
                    Look again now
                  </button>
                  <button className="btn subtle" onClick={() => onKeepLooking?.(true)}>
                    Stop looking
                  </button>
                </div>
              </>
            ) : (
              <button
                className="btn"
                disabled={replacing}
                onClick={onReplace}
                title="Looks on this source's other editions, your other sources and linked servers' Local collections for a copy with more pages, and keeps it in place of this one. This one stays until then."
              >
                {replacing ? 'Asking…' : 'Replace it in the Local collection'}
              </button>
            )}
            {kept.replaced && !kept.replace && (
              <div className="meta">
                Replaced {new Date(kept.replaced.at).toLocaleDateString()}: had {kept.replaced.was} pages, now from {kept.replaced.by}.
              </div>
            )}
            {replaceNote && <div className="meta">{replaceNote}</div>}
          </>
        )}
        {/* Only while switched off: switching it off is on the *Pages out of order* card, where the check was wrong. */}
        {!orderChecked && onOrderCheck && (
          <>
            <div className="meta" style={{ marginTop: 12 }}>
              This series isn’t checked for pages out of order.
            </div>
            <button
              className="btn"
              onClick={() => onOrderCheck(true)}
              title="Check this series' chapters for pages out of order again, and warn when they seem to be"
            >
              Check it again
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="manga-reader-settings" role="dialog" aria-label="Reader settings">
      <div className="manga-tiles" role="group" aria-label="How the chapter is shown">
        <Tile
          icon={<Icon.strip />}
          label="Scroll"
          title="Scroll: one long strip, for webtoons"
          on={mode === 'scroll'}
          onClick={() => onMode('scroll')}
        />
        <Tile
          icon={<Icon.book />}
          label="Pages"
          title="Pages: a page at a time, for manga printed as a book. Drag, scroll or use the arrow keys to turn them."
          on={mode === 'pages'}
          onClick={() => onMode('pages')}
        />
        <Tile
          icon={<Icon.wand />}
          label="Auto"
          title={
            "Switch by itself: black-and-white book pages open in Pages, webtoon strips in Scroll, remembered for each series" +
            (prefs.autoMode && detected ? `. This one looks like ${detected === 'pages' ? 'a printed manga' : 'a webtoon'}.` : '')
          }
          on={prefs.autoMode}
          onClick={() => onChange({ autoMode: !prefs.autoMode })}
        />
      </div>

      {mode === 'scroll' ? (
        <div className="manga-tiles">
          <Tile
            icon={<Icon.carryOn />}
            label="Endless"
            title="Carry on into the next chapter below the end of this one. The one you finished counts as read."
            on={prefs.infinite}
            onClick={() => onChange({ infinite: !prefs.infinite })}
          />
        </div>
      ) : (
        <>
          <div className="manga-tiles" role="group" aria-label="Pages side by side">
            <Tile icon={<Icon.onePage />} label="1 page" title="One page at a time" on={prefs.spread === 'one'} onClick={() => onChange({ spread: 'one' })} />
            <Tile
              icon={<Icon.twoPages />}
              label="2 pages"
              title="Two pages side by side, as the book has them"
              on={prefs.spread === 'two'}
              onClick={() => onChange({ spread: 'two' })}
            />
            <Tile
              icon={<Icon.fitPages />}
              label="Fit"
              title="Two side by side when the screen is wide enough, such as a phone held sideways; one otherwise"
              on={prefs.spread === 'auto'}
              onClick={() => onChange({ spread: 'auto' })}
            />
          </div>
          <div className="manga-tiles" role="group" aria-label="Reading direction">
            <Tile
              icon={<Icon.readLeft />}
              label="Right to left"
              title="Right to left, as Japanese manga is read: the first page of a pair on the right"
              on={prefs.rightToLeft}
              onClick={() => onChange({ rightToLeft: true })}
            />
            <Tile
              icon={<Icon.readRight />}
              label="Left to right"
              title="Left to right, as most comics outside Japan are read"
              on={!prefs.rightToLeft}
              onClick={() => onChange({ rightToLeft: false })}
            />
            {twoUp && onShift && (
              <Tile
                icon={<Icon.shiftPair />}
                label="Shift"
                title="Pages paired wrong? Move the pairs along by one page, for this chapter"
                on={shifted}
                onClick={onShift}
              />
            )}
            {twoUp && onShiftHere && (
              <Tile
                icon={<Icon.shiftFromHere />}
                label="From here"
                title={
                  shiftedHere
                    ? 'This page is on its own by hand: put it back with the page beside it'
                    : 'Pairs right until here, then wrong? A page is missing from the scan: move the pairs along by one from this page on, for this chapter'
                }
                on={shiftedHere}
                onClick={onShiftHere}
              />
            )}
          </div>
        </>
      )}

      <label className="manga-reader-slider" title="Dims the pages; the screen's own brightness is not something a web app can set">
        <Icon.sun />
        <input
          type="range"
          min={BRIGHTNESS_MIN * 100}
          max={100}
          step={1}
          value={brightness}
          aria-label="Page brightness"
          onChange={(e) => onChange({ brightness: Number(e.target.value) / 100 })}
        />
        <span className="meta">{brightness}%</span>
      </label>
      {/*
        One slider, two numbers: the strip's width in scroll mode and the pages'
        size in pages mode, kept apart so setting one does not undo the other.
      */}
      <label
        className="manga-reader-slider"
        title={
          fixed
            ? mode === 'pages'
              ? 'How tall a page is, in pixels'
              : 'How wide the pages are, in pixels'
            : `${mode === 'pages' ? 'How big the pages are, against the height' : 'How much of the width the pages take'} of the ${prefs.sizeBy === 'screen' ? 'whole screen' : 'window'}`
        }
      >
        <Icon.zoom />
        {fixed ? (
          <input
            type="range"
            min={px.min}
            max={px.max}
            step={px.step}
            value={fixedValue}
            aria-label={mode === 'pages' ? 'Page height in pixels' : 'Page width in pixels'}
            onChange={(e) => onChange(mode === 'pages' ? { pagesPx: Number(e.target.value) } : { widthPx: Number(e.target.value) })}
          />
        ) : (
          <input
            type="range"
            min={screenStrip ? SCREEN_WIDTH_MIN : WIDTH_MIN}
            max={100}
            step={screenStrip ? 1 : 5}
            value={zoom}
            aria-label={mode === 'pages' ? 'Page size' : 'Page width'}
            onChange={(e) => {
              const v = Number(e.target.value);
              onChange(mode === 'pages' ? { pagesZoom: v } : screenStrip ? { screenWidth: v } : { width: v });
            }}
          />
        )}
        <span className="meta">{fixed ? `${fixedValue}px` : `${zoom}%`}</span>
      </label>
      {/*
        What the size above is measured against (`sizeBy` in reader-prefs.ts):
        the window, as it always was, the whole screen, or a fixed size, so
        the pages stop shrinking every time the window does.
      */}
      <div className="manga-reader-choices manga-reader-size" role="group" aria-label="Size the pages by">
        {SIZE_CHOICES.map((choice) => (
          <button
            key={choice.id}
            className="btn"
            aria-pressed={prefs.sizeBy === choice.id}
            title={choice.title}
            onClick={() => onChange({ sizeBy: choice.id })}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <div className="manga-reader-settings-foot">
        <button
          className="btn subtle manga-reader-more"
          title={
            above > 0
              ? `Let go of the ${above} chapter${above === 1 ? '' : 's'} above this one, keeping your place`
              : 'Nothing above this chapter to let go of (Endless keeps the chapters you read above it)'
          }
          disabled={!onClearAbove || above === 0}
          onClick={onClearAbove}
        >
          <Icon.clearAbove /> Refresh
        </button>
        {onReload && (
          <button
            className="btn subtle manga-reader-more"
            disabled={reloading}
            onClick={onReload}
            title={
              missing > 0
                ? `Ask again for the ${missing} page${missing === 1 ? '' : 's'} not here yet`
                : 'Ask again for every page, for one that came but looks wrong'
            }
          >
            <Icon.reload /> {reloading ? '…' : missing > 0 ? missing : 'Reload'}
          </button>
        )}
        <button className="btn subtle manga-reader-more" onClick={() => setPanel('more')}>
          <Icon.more /> More
        </button>
      </div>
    </div>
  );
}

const SIZE_CHOICES: Array<{ id: SizeBy; label: string; title: string }> = [
  { id: 'window', label: 'Window', title: 'A share of the window: smaller when the window is' },
  { id: 'screen', label: 'Screen', title: 'A share of the whole screen: the same size however big the window is, while it fits' },
  { id: 'fixed', label: 'Fixed', title: 'A number of pixels: the same size on any window and any screen, while it fits' },
];

function HideChoice({
  icon,
  title,
  value,
  onPick,
}: {
  icon: ReactNode;
  title: string;
  value: number | null;
  onPick: (ms: number | null) => void;
}) {
  return (
    <div className="manga-reader-hide" role="group" aria-label={title} title={title}>
      <div className="manga-reader-choices">
        <span className="manga-reader-hide-icon">{icon}</span>
        {HIDE_CHOICES.map((choice) => (
          <button
            key={choice.label}
            className="btn"
            aria-pressed={choice.ms === value}
            aria-label={choice.ms === null ? 'Never' : choice.label}
            onClick={() => onPick(choice.ms)}
          >
            {choice.ms === null ? '∞' : choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
