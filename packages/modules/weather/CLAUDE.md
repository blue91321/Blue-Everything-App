# Weather (packages/modules/weather)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

### Weather, and what "once a day" actually means

`packages/modules/weather/` — the first thing built *as* a package rather than
migrated into one, which makes it the honest test of whether the last two
sessions' work was worth it. It needed no change to core: a tab, a Dashboard
panel, four endpoints and a file on disk.

**Open-Meteo, because it needs no account and no key.** Every alternative worth
using wants a registration, and this would then have arrived as a screen that
could only apologise until you had gone and made one. `npm run weather-check -w
@everything/server` proves the decisions; `--live` also fetches for real.

#### "Once a day" is a staleness window, not a timer

The obvious reading is a `setInterval` at 24 hours, and there deliberately isn't
one. This project requires anything on a timer to justify itself against the
attention loop's numbers, and a timer loses on all three: it fetches on a machine
nobody is looking at, it needs a handle and an `unref` and an `onClose` or
`smoke` hangs on an app that will not close, and it *still* would not guarantee
fresh data when you look — the reading could be twenty-three hours old.

So `GET /api/weather` refreshes anything older than a day as a side effect of
being read, exactly as the friends list and the live streams do. Opening the tab
five times costs one fetch; never opening it costs none. The observable behaviour
is "about once a day", and a PC left alone makes no requests at all.

The screen says so rather than letting you infer it, because somebody watching
for a fetch at midnight should know it will not come.

**Once an hour is a third window, not a third mechanism.** `STALE_AFTER` maps
each mode to its window and `manual` to null — null rather than Infinity, since
"only when I ask" is the *absence* of a window rather than a very long one. A PC
nobody is looking at still makes no requests in any mode.

#### The number moves without fetching again

A once-a-day reading taken at eight in the morning was still showing eight in the
morning's temperature at four in the afternoon — stale in the one way anybody
notices, and refetching to fix it would throw away the reason the mode exists.

But the reading already contains the answer: `hours` is the next twenty-four and
one of them is now. `nowFromReading()` reads it forward, at no request, matching
the hour by string for the reason `sliceHours` does — the timestamps are local to
the place with no offset, so arithmetic against `Date.now()` is right only while
the server and the place agree. Verified on this install: a reading fetched 100
minutes earlier said 76°, and the screen said 71°.

**It is a forecast, not a measurement, and it says so.** The hour the fetch
happened in is the real observation and keeps its own values — it is a
measurement, and it carries the humidity and wind the hourly rows do not. Every
hour after it is what the service expected, and the screen labels it rather than
presenting an expectation as a reading.

**"Feels like" had to move with it, and that took a new field.** The first
version moved the temperature and left the fetched comfort beside it, so the line
read *"71°, feels like 76°"* — contradicting itself. `apparent_temperature` is
now requested hourly and stored per hour; a reading written before that field
existed has none, so the clause is **omitted rather than guessed**.

Resolved server-side, like the gauge level: in the browser it would depend on the
*device's* clock, and a phone a few minutes out would disagree with the PC about
which hour it is.

**Manual mode never does this.** `isDue` returns false outright — a setting
called "only when I ask" has to mean it or it is not worth having, the same rule
`quietHoursEnabled` follows. `weather-check` asserts both tempting cases: never
fetched, and a reading a month old.

#### The hourly graph

Twenty-four hours as a line, drawn by hand in SVG like `Gauge.tsx`. A chart
library would be the largest dependency in this repo by some margin, for one
graph on one screen in a bundle that is 90KB and nearly all of it React. The
whole tab costs **3.1KB gzipped and only when it is opened**; the panel is
0.8KB, and the main bundle did not move.

**It fits, at every width.** This first shipped as a fixed-width SVG in an
`overflow-x: auto` box — the rule this document states for wide content, and the
wrong rule here: a graph you have to drag sideways is not one you can glance at,
which is the only reason to draw a graph instead of printing a table. Scaling it
with `viewBox` plus `width: 100%` is worse again, because it scales the *text*
and a phone gets six-pixel labels.

So the box is measured and the SVG drawn at exactly that width, text at a fixed
size — what `ContextMenu` does rather than guessing. All twenty-four hours are
always plotted; what gives way on a narrow screen is how many are **labelled**,
which is the one thing that can go without the graph becoming a different graph.
Twelve labels at 1280px, eight at 375px, and the step is chosen from divisors of
the day so they land on hours a person thinks in.

`min-width: 0` on the wrapper is what actually lets it shrink — it sits in a flex
card, and a flex child defaults to `min-width: auto` and refuses to go below its
content. That was the scrollbar.

**Three measurements, and the reason is that the test environment cannot check
the good one.** `ResizeObserver` is correct — the width that matters is the
card's, and opening the drawer narrows it without the window changing — but a
browser pane that is not compositing frames delivers **no RO callbacks at all**,
not even the initial one. So there is also a `resize` listener and a re-measure
after each render, both verified working with RO dead: 325 → 240 on a resize
event, 240 → 200 on a re-render.

Worth knowing beyond this graph: **`ResizeObserver` joins `requestAnimationFrame`
on the list of things that measure nothing in a pane nobody is looking at.**

**Which hour is "now" is not a subtraction.** Open-Meteo returns timestamps
local to the *place*, with no offset — `2026-08-22T14:00` means two in the
afternoon there. Parsing that with `new Date()` yields a value in the *server's*
zone, so comparing it against `Date.now()` is correct only while the two happen
to agree: right all year in Philadelphia, five hours out for London. So the
current hour is found by asking `Intl` what time it is there and matching the
string. String matching looks crude beside date arithmetic and is the thing that
is actually correct, because the strings are the authority. `weather-check`
asserts the same instant starts at 14:00 in New York and 19:00 in London.

**Timestamps are stored, not just values.** A reading can be days old in manual
mode, and a bare array of numbers would be drawn as though it started now.

Three smaller choices:

- **Night is darker than day**, which the first version had backwards. The band
  was `--muted` at low opacity, on the reasoning that a neutral grey is the least
  intrusive thing available — but grey over a dark card is *lighter* than the
  card, so the night hours were the bright part of the chart. It is black now, at
  0.3 on dark and 0.09 on light: the same intent needs different arithmetic over
  near-black and over white, which is why the accents are declared twice too.
- **Rain bars are scaled against the wettest hour, not against 100.** A day of
  light drizzle would otherwise draw as a flat empty strip and read as no rain
  at all.
- **The line takes `--accent`; rain keeps its own blue.** The same distinction
  the presence dots draw: the line is a shape, the blue is a meaning learned
  from every other weather app, and an amber accent would make a downpour look
  like a warning about something else. Checked across three accents.
- **Night is drawn as runs, not a rect per hour**, which leaves hairline seams at
  some zoom levels — and clamped to the chart rather than left to the SVG
  overflow default to tidy up.

A colour and a line say nothing to a screen reader, so the SVG carries an
`aria-label` giving the range, the span and the starting hour — the summary a
person would give if asked what it showed.

#### The button is always there, in both modes and on both surfaces

In `manual` it is the only way to fetch; in `daily` it is how you get a reading
*now* rather than whenever the window lapses. A control that appeared and
disappeared with a setting would be one more thing to work out.

It is on the **panel** as well as the tab, because "always there" has to mean the
screen you are actually on — having to open a settings tab to press it would make
manual mode not worth choosing.

#### The last reading is kept, and its age is always on screen

Which is what makes manual mode usable rather than a blank screen: you press the
button when you want, and what you saw last stays, labelled. A failed fetch is
**stored next to the reading it could not replace**, so the screen shows
yesterday's weather *and* why it is yesterday's — either alone is worse, since a
stale number with nothing admitting it is stale is the failure this app is
against.

#### Two smaller things

- **A package cannot add a table.** Migrations are a linear journal and the
  schema is core's whatever is installed, so state goes in `data/weather.json` —
  the same arrangement the app logo and the habit pictures use. `dataDir` is
  exported from `module-api` for exactly this, with the warning that two packages
  choosing `cache.json` would find each other's.
- **A place is searched for, not typed as coordinates.** Nobody knows their own
  latitude, so that setup step would have been "go and look it up somewhere
  else". The candidates are listed rather than the first hit taken, because there
  are a great many places called Springfield — and the live check confirms it:
  Philadelphia returns five, in two different states.

