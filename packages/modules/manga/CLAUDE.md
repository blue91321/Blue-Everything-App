# Manga (packages/modules/manga)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

The reader, the library, sources, the Local collection and the catalogue.

### Manga is laid out like a reader

`packages/modules/manga/web/view.tsx`. The screen takes the shape of the
reading app it replaced on the phone: a bar across the top with the screen's
name and a search, the library as covers three across, and tabs along the
bottom: **Browse, Library, History, Downloads, More**. A layout your thumb
already knows is worth more here than one argued from first principles.

**The top bar's left corner is the app's ☰**, not a button of its own. That
button is fixed to the top-left of the screen on every page, so the bar leaves
it a cell and the page's own title is hidden while this screen shows (this bar
is the title). The 🔍 goes to Browse → Search with the box focused; the Title
box on Library only filters what you already follow.

**The tab bar is sticky, not fixed.** Fixed pins it to the *window*, which with
the menu docked is 260px too far left; sticky pins it to the bottom of the
screen's own column, so it is one bar at every width without knowing the drawer
exists. The screen is at least the window's height, so the bar sits at the
bottom of a nearly empty tab too. Verified at 375px (0–375 across the bottom)
and at 1440px docked (260–1440). On a wide window the five items stay together
in the middle rather than spreading 240px apart.

**Each cover says four things**, and the order is how the old app drew them:

- **NEW** when the source has a chapter past the furthest you have read *or are
  partway through*, and only once you have read something. Before that every
  chapter is unread, and a badge on every cover says nothing.
- **The bar**, the newest chapter's number, across the tile: in the accent,
  or red when there is a chapter you have not read, so it says the same thing
  as NEW from across the room. Red whatever the accent, because red is what
  "something you have not seen" is on a phone.

  **WebKit gives every `<button>` `align-items: flex-start`; Chrome does not.**
  A tile is a button, so on the PC each line under the cover stretched to the
  cover's width and on the iPhone each shrank to its text: the bar became a
  small box around the number, and a long title ran into the next one instead
  of ending in "…". Found from a screenshot of the phone, since nothing on the
  PC could show it. `.manga-lib-tile` states `align-items: stretch`; a button
  used as a flex container anywhere else needs the same.
- **Where you read it**, with the language suffix stripped: it is the same on
  every tile and cost a third of the width.
- **!** on the cover when the last check failed, with the reason on hover and to
  a screen reader. The number beside it is then older than it looks, and
  saying nothing about that is the failure this app is built against.

The server resolves what the grid needs onto each series in `/api/manga`:
`latestNumber`, `readUpTo`, `lastReleaseAt` and `lastReadAt`. Only the badge's
comparison is done in the browser, since it is a comparison of two numbers the
server already decided.

**A Browse result is a cover, a title and a chapter count, in every tab.**
Search drew rows with every source that had the series, other editions and a
Follow button per row; Popular and Latest drew covers with a Follow button.
Following belongs on the series' page, after looking at it, which is where you
find out whether it is the right series and whether you want it at all. So
Search is the same grid, a tap opens the page with the other copies beside it,
and "· following" marks what you already follow.

The count is distinct chapter numbers (`distinctChapters`), not entries:
MangaFire lists two editions of most chapters. What Suwayomi has stored comes
with the results in one local query; the rest are asked for with
`/browse/chapters`, six at a time and **only for tiles that have come on
screen**, because a search can return two hundred results and a count not stored
is a request to that site: asking for all of them would be two hundred requests
for one search, which is how a source starts refusing. Measured: 8 asked for
on the first screen of a 198-result search. The observer is the same
`IntersectionObserver` the Library uses, so in a pane that is not drawing,
nothing is asked for until it is.

**Browse is at least three across too.** A column is 130px or a third of the
row, whichever is smaller (`minmax(min(130px, calc((100% - 16px) / 3)), 1fr)`),
and the covers fill their columns. It had been `minmax(130px, 1fr)` with a
fixed 110px cover centred in each cell, which on a phone was two covers and a
lot of nothing. Measured: three at 320px (85px covers) and 375px (103px), five
at 768px, ten at 1440px, with 8px between covers at every width.

**The last ten chapters opened are kept on disk** (`page-cache.ts`,
`data/manga-pages/`), page list and images, so going back to check something
is served by this machine rather than a round trip to the site through a
Suwayomi that may be asleep — a cached chapter opens with Suwayomi stopped.
Images are fetched in the background, one at a time, once a chapter's page
list is asked for, and a page the reader asks for first is kept as it passes
through. Bounded by chapters, not bytes: a long webtoon chapter is tens of
megabytes, so ten is a few hundred at most. `index.json` is the only record,
and a folder it does not name is removed on the next write.

**And a few are fetched ahead of you** (More → *Fetch ahead while reading*),
0 to 3, **one by default**. The cache above fills *behind* you — a chapter is
kept once opened — so going back was instant and going forward was not, which
is the direction people read in. One ahead is the chapter you are nearly
certainly about to open, and it costs one chapter of somebody else's bandwidth
for one you were going to ask for anyway; two is a guess and three is a guess
that costs three. Zero is genuinely off.

**Three at most, because the cache keeps ten.** A bound here is a bound on how
much of your history a guess may take: at three ahead, seven of the ten are
still chapters you opened yourself.

Four things about it are deliberate, and three are about not taking something
away to provide it:

- **It never starts Suwayomi.** `reader()` would, which is right for a chapter
  you asked for and wrong for a guess about one you have not — `on-demand`
  exists so a JVM is not resident for something used in bursts, and waking it to
  speculate would quietly undo that. So it asks whether Suwayomi is *already*
  up, the same question the release sweep asks, and does nothing if not.
- **It runs after the current chapter is filled, one chapter at a time.** The
  reader's own page requests are what must be fast; a prefetch racing them for
  the same source would make the chapter you are reading slower in order to
  serve the one you are not.
- **"Next" is by chapter number, not list position** — the rule the reader's
  arrows already follow. Verified on Eleceed, which lists two entries for most
  numbers: opening chapter 1 fetched 2 and 2.1 and skipped the duplicates at
  227 and 229. Decimal numbers are real and are not rounded past.
- **Anything already archived or already complete is skipped**, so re-reading a
  series you have saved costs nothing.

**A prefetched chapter is recorded as older than the one you are reading**, and
getting that wrong is silent. The ten are evicted by when they were opened, and
a chapter fetched ahead was never opened at all — recorded as "now" it sits in
*front* of the chapter in your hands, so at three ahead the one you are reading
is evicted before three you have not looked at.

The first version did exactly that, and the reason is worth keeping: the offset
was `Date.now() - 1 - i`, evaluated **when the prefetch runs** — which is after
the current chapter has finished downloading. Twenty seconds of downloading
later, "one millisecond behind" was ten seconds in front, and the cache ordered
itself backwards: no.4, no.3, then what was actually being read. Measured on
Archmage Curriculum before the fix and on Eleceed after it.

`readAheadAt(openedAt, nth)` is named and exported for one reason: so it can be
asserted. **The first version of that test asserted the intended numbers rather
than how they are derived, so it passed against the broken code** — it builds
the offsets through the real function now, with a twenty-second gap between the
open and the prefetch, which is the thing that was wrong.

**And the next chapter is fetched onto the device too** (2026-11-11,
`holdNext` in `manga-api.ts`). Reported as the next chapter taking a moment to
load, before and during Endless. The server's half was working: the log for
*As Written In the Lewd Notebook* showed chapter 10's page list in 29ms and
each page in 14ms, from disk. What was slow was the other leg. Its pages are 3
to 5MB, 42MB a chapter, and the device only started on them when the chapter
opened. So once every page of the chapter being read is in, the reader fetches
the next one's page list and pages, one at a time in order, and opening it
takes them (`manga.reader.pages` and `.page`, each handed over once). The next
chapter is the copy Next and finishing open (`nextId`, from `shownCopy` on the
chapter list). Limits:

- **One chapter, up to 32MB** (`HOLD_BYTES`). It is held in memory beside the
  chapter on screen and any carried above it, which matters on a phone. The
  pages past the cap load as before, three at a time from the moment the
  chapter opens.
- **The same setting as the server's.** The page list carries `readAhead`, so
  0 is off on the device too.
- **Never for a chapter saved on the device**, and not from one, nor for a
  preview. It stops once the chapter is opened, so the reader and the loop do
  not fetch the same pages.

Asking for the page list counts as opening the chapter on the server, so the
server's own read-ahead moves one on. Verified in the browser pane with writes
blocked: opening chapter 13 fetched its pages, then chapter 14's list and its
first 7 of 9 pages; Next opened 14 asking only for pages 8 and 9.

**Shelves** (More → Shelves) group the library however you like, and
**membership is many-to-many**. A series could have belonged to one shelf like a
file to a folder, which is simpler to build and answers "which one is this in"
— these behave like tags instead, because that is what somebody sorting nine
hundred series wants and a single field would have made every arrangement
exclusive. The cost is stated rather than hidden: counts overlap, so the shelves
do not add up to the total, and the screen says so rather than letting the
arithmetic look broken.

Named on the More tab and **put on from the chapter list's head**, where a row
of chips sits under the title: one per shelf, plus the star, tapped to add and
tapped again to remove.

That was a correction. The first version offered it only in the tile's
right-click menu — which is a desktop affordance, and **touch has no
right-click**, so on a phone there was no way to shelve anything at all and on a
PC it was a feature you had to already know about. Reported as not being
findable, which it was not. The chips are visible rather than behind the ⋯ beside
them for the same reason: a menu is where you put what somebody already knows to
look for. The menu keeps its ticked lines, which are quicker once you know.

**A shelf can be hidden**, which keeps what is on it out of *Everything*,
and off the Dashboard: the shelf card and "landed lately" leave it out, and a
new chapter of one is recorded without a task or a reminder (`isPutAway` in
`library.ts`, asked by both). That is for
the pile you do not want to look at, without unfollowing it and losing where you
were. It is still one tap away, and the row marks it with a ◌.

**Hidden wins over every other shelf a series is on.** With many-to-many
membership a series can be on a hidden shelf and a visible one at once, and the
two say opposite things about *Everything* — so the one answering "keep this out
of my way" takes it, because an unreliable hide is worth nothing. Picking the
shelf itself always shows what is on it.

**And the count says so**: *890 of 891 · 1 put away*. It read "891 series" with
one deliberately kept out, which is the stale-number-as-fact this app is against
— and a count that has quietly dropped is the thing somebody goes looking for a
bug in.

Two things this cost, both found by measuring rather than reading:

- **`seriesSummary` did not carry `libraries`**, so every shelf filtered to
  nothing while the counts beside them said otherwise. The counts are computed
  server-side from the store and were right; the grid had nothing to filter on.
- **"Everything" is stored as the empty string**, and `getItem` hands that back
  as `''` rather than null — so a *reload* filtered for a shelf whose id is `''`
  and drew an empty library reading "0 of 891". Only on a reload, which is
  exactly when nobody is watching the thing they just changed.

**Removing a shelf keeps every series on it**, and the button says so in full
rather than relying on the word "remove" — a file manager's "delete folder"
takes the contents and nothing here does. The only things deleted are a name and
a set of memberships. Which shelf you are looking at is per device, like the
sort.

**Filters, and shelves that fill themselves** (2026-12-22). Asked for as "dynamic
shelves, filters or better sorting": at least so many chapters, unread, tags and
other shelves in or out, rating, upload schedule, a group of sources. They are
one thing: the Library's **Filter** panel holds a rule set (`web/rules.ts`), and
a shelf saved with one (`MangaLibrary.rules`) has no list of series. Which kind
a shelf is never changes, and no series carries the id of one with rules.

- **One engine.** The grid, the Dashboard card, the chips and the notify preview
  run `rules.ts` in the browser; counts, `isPutAway` and `inReleaseScope`
  (`server/shelves.ts`) run it on the server, over the same facts (`factsOf`,
  which is what `/api/manga` sends). Checked in the pane: seven shelves, each
  count equal to what the grid drew.
- **A rule about something not known does not match**, so an unrated series is
  neither above nor below 7; "not rated" and "not known" are choices. The one
  exception is *not read in the last 30 days*, which takes in never read.
- **What is put away stays out** of a shelf with rules (`shelfShows`), unless the
  shelf is hidden itself or names the hidden shelf. A pile hidden to be out of
  sight would otherwise come back through every rule it passed. Membership
  (`onShelf`) does not know about hiding, or hidden and visible shelves asking
  about each other would never settle.
- **Shelves can ask about shelves**; a loop is refused on saving (`wouldLoop`),
  and a shelf another one asks about cannot be removed until it is taken out of
  there, since that would quietly change what the other holds.
- **Rules that would not read leave a shelf that holds nothing**, never one that
  turned into a hand-filled shelf or into everything.
- **The panel's own filters last until the app is closed** (`sessionStorage`) and
  are said in full while the panel is shut. The screen asks the server whether it
  keeps such shelves (`dynamicShelves`): an older one would drop the rules and
  make an empty shelf by hand.

**More → Shelves** (`Shelves.tsx`, the same day) is where shelves are made and
changed, asked for so that changing filters did not send you to the Library: the
covers a filter finds are drawn under it instead (twelve, then more when asked,
since each fetches its picture). The Library's + opens it; its Filter panel can
still save what it is showing.

- **The kind is picked first and the form opens for it**: by hand, fills itself,
  or a display case. It never changes afterwards. The first version was one form
  where adding a filter decided the kind, and was asked to be this instead.
- **The tab is 640px at most** (`.manga-shelves`), also asked for: at the
  window's width a name and three filters were lines a thousand pixels long.
- **It is not a `<form>`.** Enter in a filter's number box, and a cover pressed in
  the preview (a `<button>` submits by default), would each have made the shelf.
- **The Dashboard card can show one shelf** (`shelfShow: 'shelf:<id>'`), holding
  what that shelf shows when opened, hidden ones included since it was picked by
  name. A removed shelf reads as everything, and the remove question says so.
  `shelfPicks` tells the screen the server can. Its settings moved here from
  Reading.
- **A jump to a card on More asks once.** The counters behind it (`setupFocus`,
  `shelfFocus`, `newShelf`) were never cleared, and More mounts afresh each visit,
  so "Change this shelf" pressed once reopened that card on every later visit
  until the app was reloaded. Leaving More clears them.

- **The + was missing when it shipped**, because its class was `manga-lib-new`,
  already the NEW badge's: it was drawn as a badge in the corner of the screen,
  under the ☰. The test had pressed it with `querySelector().click()`, which
  works on a button nobody can see, and the screenshot beside it showed no +.
  Search the stylesheet for a class before using it, and press a new control
  where it is drawn.

**A display case** (`MangaLibrary.order`, `DisplayCase.tsx`, 2026-12-22) is a shelf
whose order is yours, asked for as "their own forced order". What was to come
after it became Home instead (below), which shows one like any shelf. Which series are on it is still `Series.libraries`, so
rules, notifying, hiding and counts needed nothing; `order` says only where each
stands, and outranks the Library's sort (its button is off there and the count
line says why) and the card's. `PATCH {order}` writes the whole case, so adding,
taking out and moving are one kind of write; a series put on from its own page
stands last (`followShelves`).

- **While one is dragged the covers move by CSS `order`**, never in the document:
  React moving the dragged element drops the pointer it holds.
- **A mouse takes a cover anywhere, a finger only by its ⠿**, so the page still
  scrolls from the rest of it. Held near the top or bottom of the screen the page
  scrolls (core's `reorder.ts`, so everywhere that drags by it).
- **Quick changes are one write at a time with only the newest waiting.** Each
  used to be sent and to bring the whole library back, 1MB here. Twenty series
  put in quickly are now 4 writes and 3 reloads.

**Home** (`Home.tsx`, `home-rows.ts`, 2026-12-22) is the first in the Library's row
of shelves: Home, Everything, then the shelves. It is several shelves on one
screen, asked for with two pictures of Steam's library home. New chapters and Recently read stand under when it was (Today, Yesterday,
This week, November); every other row has its own *Sort by*, and what it is
sorted by is written on the covers. A row goes sideways or down the page as a
grid, and folds.

- **It was a sixth tab along the bottom for a day**, and "more like a tab where a
  shelf would be" was the answer. So it is one of the ids the Library can be on
  (`HOME` in `shelf.ts`; `null` is Everything, kept as `all`, and nothing kept yet
  is Home). `view.tsx` holds which, so *See it all* can open another and back
  returns.
- **The Library's Filter, Sort and chips are not there on Home and do not apply**:
  a title typed on it searches everything. Leaving it for a shelf clears the chip
  and the tag, or Everything opened as whatever *See it all* had last left.
- **The rows are the server's** (`Store.home`, `PUT /api/manga/home` with the
  whole list), so the PC and the phone match; which are folded is per device.
  **null means nobody has changed it**: then it is everything but the hidden
  shelves, a new shelf joins by itself, and a row with nothing on it is left out.
  Any change, a sort included, fixes the list, and *Put it on Home* is offered
  when a shelf is made after that.
- **Arranging is a list of names, not the rows themselves.** Rows are of very
  different heights, and dragging a short one past a tall one swaps them back and
  forth under the pointer.
- **Covers are drawn as they come near** (`useNear`, and a strip twelve at a time
  up to sixty), since a Home of ten shelves would fetch hundreds at once. By
  scroll events and not an observer, which says nothing in a window not drawn.
- **A grid grows by its button only**: one that filled itself in, as the
  Library's does, would keep the rows under it out of reach.
- **A mouse drags a row along** when the drag starts sideways, and the page when
  it does not (`data-drag-across`, `drag-scroll.ts`).
- Its rows were first classed `manga-strip`, which is the reader's: the same
  mistake as the + above, seen in the first screenshot this time. And `home.ts`
  beside `Home.tsx` is one file to Windows.
- **A server from before Home grays out every change, and the screen says so at
  the top.** It said so only inside Arrange, so on the phone *Sort by* and the ⋯
  were gray with no reason (2026-12-23): the built screens are served at once,
  the server's half only after a restart.

**Upload schedule** is worked out by `server/pace.ts` and kept beside each count in
the catalogue (`gap`, `days`): the middle gap between the last dozen *days*
something came out, since a source taking a series over puts up a hundred
chapters in an afternoon. `fillPace` did the counts from before it out of
Suwayomi's own lists (920 series, 1.7 seconds, no site asked). **Stopped is
decided first** (`scheduleOf`): measured here, 471 of 920 had nothing new in
ninety days, so "weekly" alone listed series dead for three years. Schedules are
the linked source's, not the series': one its source dropped reads as stopped.

**`lastReleaseAt` is the source's own date now**, falling back to when the sweep
noticed a chapter, which is all it was: 325 of 930 series had one, and *Last
updated* put the rest at the bottom by title.

**Reading something you do not follow is recorded too.** Opening a chapter from
Browse used to write nothing at all — no history, no place kept — so dipping
into something and coming back a week later meant finding it again and
remembering where you were. The reader asks the server for a record the first
time a chapter opens, keyed on the source and its id, and from then on it
behaves exactly like a followed series: the same read route, the same position
route, the same History, with *not following* on the row.

**The reader's context resolves one too**, and leaving it out broke the whole
feature on its first real use: the reader asks `/api/manga/:id/chapters/:id/pages`
by id, that route's `reader()` helper looked only at `store.series`, and the
answer was **"no such series"** — a message about the one thing this exists to
avoid needing. Reported as "it says no such series but works after I add it".

Widening the helper's return to `Series | Glimpse` rather than casting is what
made the compiler name the one caller of ten that genuinely needs a followed
series: the chapter list's bookkeeping, which clears the failure flag the grid
shows and takes a baseline for the sweep. A glimpse has neither, so that block
is guarded and the rest of the route — title, source, read log, position — works
on either.

**And the series' own page reads it too**, which it did not: the details page
looked up read marks and the saved place only for a *followed* series, so a
series twenty-three chapters in drew every chapter unread and offered **"Read
chapter 1"**. `GET /api/manga/browse/manga/:mangaId` now finds the glimpse by
source and id, returns its marks and place, and hands back `glimpseId` so the
page writes into the record it has rather than asking for one. The top button is
a choice in order — *Continue ch. N* at your page, else *Next: ch. N* after the
furthest read, else *Read ch. N again* on the newest, else chapter 1 — because
always-chapter-1 was a button for the one place you were sure not to want.

**Deliberately a list of its own, not a `Series` with a flag.** 87 places in
this module read `store.series` — the sweep, the counts, the grid, the matcher,
the archive — and every one would have had to learn to skip a kind of series it
had never heard of. `store.glimpses` is a list nothing reads unless it means to.
Its fields are *named* to match `Series` where they overlap, which is not
tidiness either: `/api/manga/:id/read` and both position routes then work on one
unchanged, because they touch only those fields.

**Following one absorbs it.** The read log and the place move onto the new
series and the row goes, or History would list the same chapters twice — once as
"not following" and once not, with neither wrong. Verified: two rows before,
two rows after, and the glimpse gone.

**A record is asked for by the reader, not by Browse.** Looking at a cover is
not reading it, and a history of everything glanced at on a browse page would be
worth less than none.

**A series can be starred**, and that is a smaller set than the library. Every
series here is followed — that is what being in the library means — and the
Manga Reader import made the library *itself* "things you chose", since its
favourites became the whole shelf. So a star is the set inside it you actually
keep up with. On the ⋯ menu of a chapter list, first in that menu because it is
the only entry you would use more than once; everything below it is something
you do to a series once and never again. **Favourites** is second in the
Library's filter row, next to All rather than at the end — the other three are
fault-finding and this is the one you would leave on.

**Only `true` is ever stored.** Nine hundred series arrived from the import and
nobody starred any of them, so writing `false` onto every one would be a lot of
JSON saying nothing; `favourite` is optional and absent means no.

**The Dashboard card is `manga:shelf`**, a second panel from the same module —
`panel.tsx` branches on the id rather than becoming two chunks, since the two
share the request, the covers and the empty states. It shows the library or
only the starred, in an order that **follows the Library tab by default**.

That default is a `localStorage` read on purpose. The Library's sort is per
device — sorting the phone's shelf should not reorder the PC's — so a card that
followed a server-side copy would disagree with the screen it claims to follow.
Pinning an order instead stores it on the server, so a pinned card agrees
everywhere. The storage follows the wish rather than the other way round: "keep
these in step" is per device because the thing it follows is, and "I want this
one order" is shared because you said it once about the card itself. Verified
both ways on a real library of 890.

**The sort had to leave `Library.tsx` to be usable here.** Importing any part of
that file pulls the whole Library screen into the card's chunk — Rollup cannot
tree-shake that, which is the 9.5KB the friends panel once paid to render six
words. `shelf.ts` holds the comparators and has **no imports but a type**, the
same property `presence.ts` and `chapter-nav.ts` have, and `Library.tsx`
re-exports from it so no importer had to change.

**It draws the Library's own tile and the Library's own grid**, rather than a
list of thin rows. That was the first version and it was wrong in a way worth
naming: a card showing the same series as rows is a *second way of drawing a
shelf*, and the one you have to learn twice. The cover, the NEW badge, the
newest chapter on its bar and the source underneath are what a shelf looks like
here, so the card is those.

`Tile.tsx` is the extraction that made it possible — importing it from
`Library.tsx` would have pulled the paging, the filters and the sort row into
the card's chunk, which is the 9.5KB mistake again. Its four actions are
optional and the right-click menu is built from whichever arrived: the Library
offers all of them, the card offers only opening, because details, other-sources
and stop-following are things you do *to* a library rather than from a glance at
one.

**The card declares `container: manga-library`, the same name the Library
screen does.** The grid is three across until a `@container manga-library
(min-width: 560px)` rule widens it, so without that the card would be three
tiles across at every width including the full Dashboard. Named together rather
than the card copying the grid rules, which would be two definitions of one
shelf and the second to drift. Measured: 3 columns at 390px with 115px tiles,
5 columns at an 809px main column with 151px tiles, no sideways scroll at
either.

**Twelve tiles, and a count of the rest.** Every tile fetches its cover when it
mounts and this install follows nine hundred series — the Library draws sixty at
a time for that reason, and a Dashboard card is a glance rather than a page.
Twelve divides by three, four and six, so it ends on a full row at most of the
widths the grid produces; at five columns it does not, and a ragged last row is
what any responsive grid does. The "and N more" button underneath is what says
the list was cut rather than ended.

**"New chapters on top" is half of the order, and following only the other half
read as not following at all.** The Library's sort and its tick box are one
control there; the first version followed the sort and passed `false` for the
box, so a card claiming to mirror the Library put nothing new at the top of it.
In `follow` both come from that device. Pinned, the box is the card's own
(`shelfNewFirst`, server-side) so a pinned card agrees across devices in both
halves rather than one — and the box only *appears* in the settings while the
sort is pinned, because a second copy of it that did nothing is the lie the
disabled-slider case already argues against.

**Its settings are on the Manga tab, not in Settings.** Everything they decide
is about manga — which series, in which order — while Settings decides only
whether the card is on the Dashboard and where in the column it sits. The same
split the live panel's scope draws, from the other side.

**So the card carries its own button to them**, and that needed one thing core
had never wired. The side column has a single *Change what's here* on its
`aside`, which every panel gets free: the slot is core's, so the button about
the slot is core's. A card in the **main** column has no such shared edge — it
sits among the task sections with nothing around it — so the button has to be
the package's, and it goes somewhere core could not have sent you anyway.

`FeatureViewProps` carried `search` and not `focus`. Core has carried `focus`
for its own screens since the right-click menu, and this document already
describes it as "opaque, read differently by each screen" — it simply was never
handed to a feature, so a package's card had no way to link to the setting that
configures it. It is passed now, and `MangaView` answers `focus: 'shelf'` by
opening More and bringing that card into view with a moment of highlight, on a
`setTimeout` rather than `requestAnimationFrame` for the reason the Settings
screen took three goes to learn.

**It is not called "Change what's here".** Both buttons can be on screen at
once — this card in the main column, core's on the `aside` — and two buttons
with one label going to two different screens is worse than one name being
longer. Found by clicking the wrong one while testing.

**The More tab is four sections** (2026-11-28, asked for as "separate the
stuff in the more tab to make it easier to navigate"): **Follow** (the search,
and Needs a look, whose count is beside the tab's name), **Notifications**
(new chapters: Check now, the switch, which series, add to Tasks),
**Reading** (privately, the reading log, fetch ahead, shelves, the Dashboard
card) and **Sources** (setup, switching when one fails, the catalogue, the
Cloudflare helper, the test series). It had grown to eleven cards in one
column, with shelves and the Dashboard card inside "New chapters". The
section is remembered per device (`manga.more.section`); setup that needs
doing opens Sources, and the Dashboard card's button opens Reading before it
scrolls. Older paths in these notes ("More → Shelves") now mean the section
the card moved to.

**A fifth, Sharing** (2026-11-29): linking with a friend's own server, as
numbered steps, and each linked server's checks and switches. The card is
core's (`@app/LinkedServers`), the same one Settings → People shows compact;
the server's notes, "Linked servers", say what it does. Five tabs were 27px
too wide at 375, so under 420px they lose their gap and two pixels of padding
each (`manga.css`).

**Both of manga's notifications are also on Settings → Notifications**
(`nudge-kinds.ts` here, registered as the routes load): `manga-release` is
`releaseNudges` and `manga-elsewhere` is the catalogue's `nudge`, the same
switches, with this week's counts. Raised through `raiseNudge`. **More →
Notifications draws them with core's own `NotifyKinds`** (`@app/NotifyKinds`,
`only` the two ids), so they look and read exactly as in Settings; asked for
the same day, when one place had a checkbox and the other a switch. The
checkbox here, the one in the catalogue card and `PUT
/api/manga/release-nudges` are gone: the one switch is
`PUT /api/notifications/<kind>`. Which series notify sits under them, while
new chapters are on.

**New-chapter notifications can be switched off** (More → Notifications),
beside the task switch. Off, chapters are still noticed and recorded, so the
NEW badge, the catch-up count and "last updated" carry on; only the nudge is
skipped. Switching off also expires the ones already waiting, because "I don't
want these" said while four sit on the Dashboard means those four as well.

**The defaults, as Blake set them on 2026-11-28**: new chapters on, only for
favorites (`DEFAULT_RELEASE_SCOPE`), and more chapters elsewhere off (the
catalogue's `nudge`). A library that never stored a scope starts at
favorites, so a friend's copy with no choice moved there; one that stored any
choice, every series included, keeps it. The words on screen say *favorite*,
American, as he asked; the code's names (`favourite`, `favourites`, the API's
fields) stay as they are, since they are stored.

**And narrowed to some series** (2026-11-09, `releaseNudgesFor`): every
series you follow, or only your favourites, the series on the shelves you
pick, or both, either being enough (`inReleaseScope` in `library.ts`, which
`manga-check` asserts). Only the nudge is narrowed: the chapter is recorded
and the task switch is its own. A hidden shelf still wins, and is greyed in the
list. Choosing nothing is stored as every series (`cleanReleaseScope`), since
none is the off switch's job, so the screen does not save "only some" until a
box is ticked and says so; a removed shelf drops out of it the same way.
Narrowing expires the waiting nudges it now leaves out, as switching off does.

**Browse hides tags you choose** in Popular and Latest, per device
(`hidden-tags.ts`). **Ecchi, Mature and Adult** always come first and are on
unless switched off; any other tag (BL, Romance) is added from quick picks, your
library's own tags, or typed. They were two levels, "adult" and "adult plus
mature", because sources tag violence and seinen "Mature" as well as sex
(MangaFire's popular page had it on Kingdom, Jujutsu Kaisen, Berserk and Tokyo
Ghoul); three switches say that more plainly. A hidden tag is matched as a
family where sources disagree (`mature.ts`): Adult covers smut, hentai, 18+,
R-18 and the rest; BL covers Boys' Love, Yaoi and Shounen Ai; GL covers Girls'
Love, Yuri and Shoujo Ai. Any other tag matches as written, ignoring case,
spaces and hyphens, and only whole tags, so Romance does not hide Romantic
Comedy. The line under the tabs says how many each tag hid. The old
`manga.browse-hide` value carries over once, and the server still takes an
older screen's `safe=` as the three it meant.

Neither obvious signal works: Suwayomi marks nearly every source installed here
NSFW because each *can* carry adult titles, and a listing rarely carries genres
(3 of 50 on MangaFire's popular page). So each title's genres are looked up —
Suwayomi's stored copy first, then the site, six at a time inside an
eight-second budget — and Suwayomi keeps what it fetched, so a page is slow once
and immediate after. A title still unknown when the budget runs out is **shown
and counted**, because hiding every unknown would empty a first visit to a slow
source.

**And shows only series with tags you pick** (2026-11-16, asked for as
"positive filtering so only series with those tags can appear"). **One list of
tags, each tapped round three states** (`HideTags`, `cycle`): off, **hidden**
(red), **shown only** (blue), off again. That replaced a second section of
"show only" chips the same day, on being told that did not make sense: the same
tag was offered twice, once per section. The list's order never moves as you
tap (Ecchi, Mature and Adult, the common ones, any typed, then a dozen of your
library's own), so a tag stays under your finger; a typed one arrives red, as a
first tap leaves it. With two or more blue, **all of the blue ones** (the
default) or **any of them**. The red and blue are fixed colours, not the
accent, which may itself be red or blue. Per device beside the hidden ones
(`loadWantedTags`); sent as `&only=` (and `&any=1`), matched by `hasWanted` in
`mature.ts` with the same families the hidden ones use, so BL finds Yaoi. A
hidden tag wins over a wanted one, and hiding a wanted tag takes it out of the
wanted ones. **A title whose tags are not known in time is left out**, where
for hiding it is shown: shown, it would break "only these". Both are counted
(`missing`, `uncheckedOut`) and said under the tabs, and an empty page says it
had nothing with those tags rather than that the source listed nothing. Paged
as before, so a narrow filter may need More a few times. Measured on
MangaFire's popular page with the three hidden: 38 shown, 11 with Romance, 5
with Romance and Fantasy, 30 with either; in the pane at 375×812, Romance and
Isekai together showed none on page one and said so, and either showed 12.

**Every name a series goes by** (`names.ts`, 2026-11-12). Searching other
sources used one name, the library's, and 3 of 912 series had another stored:
*MMO! Jiyuu ni Game wo Kouryaku Shitara Ningen Banare Shitemashita* is listed
by Thunder Scans (who translate it), MangaHub and MangaDex's English entry as
*MMO! Playing the Game Freely Led to Superhuman Abilities*, and none of the
three was found. `namesFor` asks MangaDex once a month per series (a day after
a failure) for the record one of whose names is a name already known, and
keeps its English and other Latin-script names in `data/manga-names.json`.
`searchNames` on the adapter searches each of up to three names one after
another and ranks every result by the name it is closest to (`rankMatches`
takes a list). Used by the comparison screen (when it searches the series'
own title; a name typed is searched as typed), "read from another source"
and the archive's fallback (`chapterElsewhere`), Find sources, Switch sources
and the switch after two days. The comparison counts chapters only for the
results that are the series, and the rest when **Other titles** is opened: a
long title's search had spent 14 of its 16 counts on series sharing a word
with it. Measured on MMO!: the comparison's first five were the five real
copies, MangaHub and Thunder Scans "up to 13.1" beside Atsumaru, with 5 counts;
"read from another source" for 13.1 found MangaHub and Thunder Scans, where it
had found nothing; about 12 seconds for two names against 4.5 for one.

**Opening a series fetches its chapters the first time.** The chapter list is
read from Suwayomi's stored copy so opening one does not scrape a site — and a
series just linked has no stored copy, so it opened empty, on whichever source
was picked. An empty copy now falls through to asking the site once. Found on
Second Life Ranker, whose source had all 234 chapters the whole time.

**Sort** is five orders (last read, most to catch up on, last updated, title,
recently added) plus a ticked **New chapters on top**, all remembered in
`localStorage` like the folded note folders, because sorting the phone's shelf
should not reorder the PC's. "New chapters first" used to be its own order; it
is last read with the box ticked now, so "what was I reading" is available
without "what has moved" pinned over it. *Most to catch up on* counts whole
chapters between where you are and the newest, which is also what the badge
says (`12 NEW`) — an estimate, since sources skip and split numbers.

**Favourites on top** is a second box beside it, off by default. With both
ticked the order is four groups: starred with a new chapter, new chapter,
starred, the rest, each in the chosen sort. New outranks the star because that
box is about what has moved; the star then orders each half. `sorted` ranks by
`2 × new + starred`, which gives exactly that, and either box alone moves only
its own group. The Dashboard card follows it like the other box, or keeps its
own on the server when pinned (`shelfFavFirst`). `shelf.ts` now has no imports
at all: its one type import pulled `manga-api.ts` into the server's typecheck
when `manga-check` started asserting the groups, so it describes the fields it
reads as `ShelfRow`.

**"Source not answering" was three things wearing one label**, which an audit of
a real library settled: 698 linked series, 8 of them marked broken, and the 8
were two unrelated problems with two different fixes.

- **A timeout** (5 of 8) — Suwayomi busy, a site slow. Nothing is wrong by the
  time you look.
- **"No chapters found"** (3 of 8) — the source *answered*, and said it has
  nothing for that id. This file already said so in the source-comparison
  route: "an answer rather than a failure — exactly what you wanted to know".
  That reading was honoured there and nowhere else. It has its own filter now,
  **Source has nothing for it**, because waiting does not mend it: the wrong
  entry was linked, or the series has been taken off that source, and the fix is
  to find another one.

**And a failure was sticky for days.** The oldest timeout was two days old. The
first attempt at that was to make a failed row *due* sooner — an hour instead of
its daily slot — and it changed nothing, because they were already due. The
measurement is what found it: those four rows had **216, 331, 451 and 216
series queued ahead of them**, all equally due, against a back half of twelve
slots that clears about eight an hour. A row 451 deep waits more than two days.

So `RETRY_SLOTS` reserves two of the twelve for rows whose last check failed —
the same answer `RECENT_SLOTS` gives the series you are reading. Two, not more:
a source genuinely down would otherwise spend a sixth of every sweep failing,
and these are the rows least likely to reward one. Verified on the real library:
**two sweeps took it from two to zero**, and the three that genuinely have
nothing stayed, which is correct.

**A series nothing can be asked about is skipped, not failed.** With its source
down (Suwayomi stopped, which in on-demand mode is most of the time) the sweep
falls back to MangaUpdates, and a series with no MangaUpdates id has nothing
there: it was asked anyway, as `/series/` with no id, and the 405 was written on
the row. Recently read series filled "source not answering" with it. Such a row
is now passed over without a record and checked when the source is back.

**Passed over before the slots are shared, not after.** The first version
skipped it inside the sweep, after `dueForCheck` had picked the twelve.
Skipped, it kept its old `checkedAt`, so with Suwayomi stopped it was at the
front of the queue again next sweep, and the next: the slots went to series
nothing could answer for, and the ones MangaUpdates could check waited behind
them for as long as Suwayomi stayed off. `dueForCheck` takes an `askable` test
now, and `manga-check` asserts twenty unaskable series leave all the slots to
five that can be asked. Found
after Suwayomi was stopped for a few minutes: 11 rows, 10 of them fine the
moment their chapter lists were opened.

**A 404 is gone, not "not answering"** (2026-11-07). 21 series read "source
not answering", every one "HTTP error 404" from MangaFox or Mangahere, which
answered for their other 345: the site had taken those series down (fanfox.net
itself answers 404 for *Return to Player* and 200 for *Solo Leveling*).
`goneFromSource` in `web/shelf.ts` (a 404 or "no chapters") is the one rule:
the Library files both under **Source has nothing for it**, and `dueForCheck`
asks a gone series once a day in the ordinary queue rather than in a retry
slot. A cover in that filter now opens the search for another source, as it
says it does. **Switch sources** on that filter (`switchAll` in
`find-sources.ts`, the same run as Find sources with `mode: 'gone'`) searches
your other sources for each by its title and switches it only where the title
is exactly the same, the source is another one, and asking it for chapters
gives some; of up to three such, most-used first, one reaching as far as you
have read beats one that does not (`pickReplacement`). Read marks and the place
are by chapter number, so they carry over. Linking by hand now clears the old
source's error too, which a working new source otherwise wore until its first
check. Probed read-only on four of the 26 before shipping: each had two or
three replacements, and *F-Class Destiny Hunter*'s 84-chapter Asura copy would
be passed over for a 125-chapter one, being read to 99.

**FlareSolverr, on demand and locked down** (2026-11-09, `flaresolverr.ts`,
More → Cloudflare helper). Asked for when MangaHub put its site behind a
Cloudflare check, under two rules from Blake: nothing runs without a reason,
and no open port without measures and stopgaps. Suwayomi is told *this server*
is its FlareSolverr (`/manga/flaresolverr/<secret>/v1`, through its settings,
never a command line); the real one starts only when Suwayomi asks, on
127.0.0.1 and a random port, and stops ten minutes after its last request. The
door needs this PC (`isTrustedLocal`, exported from `module-api` for it), no
browser headers, and a secret new each start; `refusal` passes on only the
commands Suwayomi sends, for public http(s) sites, with names looked up so one
pointing at this PC, the home network or the tailnet is refused. Leftovers are
killed by `stop.ps1` (always, by path) and by the next server (by pid file).
Install and remove are local-only; the 378 MB download is checked against the
SHA-256 GitHub publishes, and it takes **882 MB** unpacked (its own Chrome).
Verified: 404 from the tailnet address, with a wrong secret, with an Origin and
through a forwarding header; listening on 127.0.0.1 only; started by
Suwayomi's first request and passing the check on mangahub.io's own pages.
**It did not rescue MangaHub**: the extension reads `api.mghcdn.com`, which in a
real browser answers "This app does not have permission to access the website
content", so MangaHub is shutting apps out, not merely checking for a browser;
and Mangakakalot.fun's feed is JSON, which FlareSolverr hands back wrapped in a
page (`flareSolverrAsResponseFallback` then fails to parse). Removed again the same
day on Blake's word (the code stays: More → Install puts it back); the first
removal hit EPERM on a OneDrive folder, so removing retries now.

**Two days of failing, then a new source** (2026-11-09), asked for with "explain
to the user what will happen if a source doesn't respond for 2 days, and give a
button to automatically find a new source". `Series.failingSince` is kept by
`write` alone (set when `error` appears, cleared when it goes), so every path
that records a failure keeps it right; a row already failing when it shipped
counts from its source's last answer. `autoSwitch` (from the sweep, four series
a sweep, oldest failure first, only while Suwayomi is already up) switches a
series failing for two days (`SWITCH_AFTER_MS`, `dueForSwitch`) by `switchOne`,
the same rules as Switch sources; one that finds nothing is tried again a day
later (`switchTriedAt`), and a switch is recorded (`switchedFrom`) and said on
the page for two weeks. On unless switched off on More (`autoSwitchSources`).
The series' page (`SourceTrouble.tsx`) says which case it is (gone, or not
answering since when), what will happen and when, with **Find a new source
now** (`POST /api/manga/:id/switch-source`, `switchNow`) and **Choose one** (the
comparison).

**Eligibility and priority are different things**, and that is the part worth
keeping: a queue where everything is due is a queue where "sooner" means
nothing.

**The tile says when, not just what.** "Not answering" reads as a claim about
right now and is a claim about whenever it was last asked, which for something
you have not opened in a while can be a day or two ago. The hover now carries
the age beside the message.

**Filters** across the top: new chapters, **source not answering**, source has
nothing for it, no source yet, and a tag. Not answering means the last check or the last opening of its
chapter list failed — the chapter list now records a failure on the series and
clears it when the source answers, because the sweep alone reaches a dozen
series every half hour. In that view a cover opens the search for another
source instead of a chapter list that will only fail again.

**Tags come from the linked source** (`tags.ts`): Suwayomi's own stored copy
first, in one local query, then the site for the rest, a few per sweep and all
of them after an import's search finishes. Never by starting Suwayomi. They are
tidied to one spelling each, because sources disagree about case and one writes
"Manwha". The tag is not remembered: coming back to a shelf silently narrowed
to one genre would read as series gone missing.

**Manage extensions says what each is worth** (`extension-usage.ts`): the series
linked to its sources and the chapters finished there, distinct by series and
number, and is sorted by that, so one nothing reads from sorts last. Sources
are mapped to extensions by Suwayomi (`sources { extension { pkgName } }`), and
a chapter counts where it was read, not where its series is linked now; reads
from before the log recorded a source count nowhere, which is why imported
libraries show few. Each installed one has **Browse**, opening the Browse tab on
its source in a language you read (`pick`, which works on a Browse already
open), and Browse has a **Manage extensions** button back. What there is to add
can be scrolled in your languages, forty at a time, without typing.

**Any device installs, removes and updates, which reversed "a phone flags; the
PC installs".** Installing was local-only on the grounds that an extension is
code that runs here, and a phone could only flag one for the PC to install. But
the phone already reaches Suwayomi's own interface through More (`/manga/ui`),
which installs extensions and sets repositories with no such rule, so the guard
protected nothing and only added a trip across the room. The extension routes
and the repository list are now open to any paired device, like the rest of the
manga screen; repositories are still https only. Anything flagged from before
is listed first with Install and Unflag (`data/manga-extension-flags.json`),
and nothing makes new flags.

**Updating is on the same screen.** An extension with an update has its own
**Update**, and the Installed heading carries **Update all (N)**, or **Check for
updates** when nothing is known to be waiting, since it asks the repositories
again before updating and can find one the list has not shown yet. It is
`updateWaitingExtensions`, the daily run's own function, so the button and the
automatic run cannot disagree, and it leaves the same note the setup card shows.

**Ignored sources** (More, under the import card) are left out of searching,
browsing and finding imports, by id. Mangakakalot went there first: every
search answered "Cloudflare bypass currently disabled". A series already linked
to an ignored source still opens, since asking by id is untouched.

**Tapping a cover opens its chapter list**, which now carries the series' head
(cover, source, status, when it was checked and whether that failed) and a ⋯
holding what the library row's four buttons did: details, other sources, check
the site, unlink, stop following. Nothing was lost; it moved one tap in. A
series with no source yet has no chapter list, so its cover opens the
comparison that finds one. Right-click on a cover offers the same on the PC.

The head also has the series' **description**, two lines of it, with **More**
for the rest and who made it and its genres (`About.tsx`, `/api/manga/:id/about`).
It is the same component the series' page uses before you follow, so the two
screens about one series read alike. Suwayomi's stored copy is read first and the
site only when that has no description, so opening a chapter list does not
scrape a page for a blurb. Two lines rather than a character count, measured, so
it is two lines at any width.

**The chapters can be a grid** (*List | Grid* above them, per device in
`localStorage` like *One row per chapter*): each tile the chapter's number, and
under it your page, "read", or the upload date as "Apr 30", since "4/30" beside
"p. 4/30" reads as a page. A column is 110px or a quarter of the row, whichever
is smaller, so a phone is four across (77px tiles at 375) and a 1280px window
with the menu docked is ten. Saving one chapter stays on the list's ⬇; the grid
shows ✓ for a saved one and the Save bar still saves ahead. The read and
started colours are the rows', so the two views mark the same things alike.

The head counts **distinct chapter numbers**, not entries. MangaFire lists two
editions of most chapters, and the first version read "864 chapters" for a
series at 419.

**History** lists every chapter finished and the one in progress, by day, from
what the server already keeps: the read log on each series and the saved
places. `GET /api/manga/history` writes nothing to exist. It is mounted only
while shown, so it is fetched fresh each time, because the place is saved
without announcing a change and a copy held from earlier would be missing the
page you just left.

**More** holds what is set once and visited rarely: following by name through
MangaDex, the release settings, where chapters come from, and **series that
need a look**. The last is new. Those reasons were printed on each row of the
old list, a grid of covers has no room for a sentence, and a series that
silently never nudges looks exactly like a broken feature.

#### Reading: the controls get out of the way

`Reader.tsx`. A bar across the top (Back, the chapter's number, a gear) and
one across the bottom (previous and next page, the page counter, a strip of
every page to jump to), laid out like the reading app it replaced. They show
when a chapter opens and go after a countdown; a tap on the pages toggles them;
touching the controls restarts the countdown. With them away, the chapter, page
and time sit small in a corner.

**The reader takes the whole screen by leaving the app.** It is drawn into
`body` through a portal and `body.manga-reading > #root` hides the app, the ☰
included. It opens from four places (a chapter list, a series' details, a
details card inside Browse, the offline shelf) and inside each it wore that
screen's surroundings: a card's margins, Browse's tabs, and Manga's tab bar
drawn over the page strip. One rule beats a list of things to hide that grows
with every screen that learns to open a chapter. The window still scrolls, so
the read line and `scrollY` are unchanged, and closing restores the scroll
position taken during the reader's first render, before the page shrank.

**Handing the screen back nudges the window a pixel and back** (`take-screen.ts`).
Reported from an iPhone: after reading a while, the list came back blank until
it was scrolled. Not reproducible on the PC, so both suspects are covered. The
hiding was `body:has(> .manga-reader) > #root`, and WebKit has had bugs
re-checking a `:has()` when the element it names is removed; a class set by the
reader and the waiting screen (`useTakeScreen`, counted, since one replaces the
other in a single commit) is the plainest change to notice. And Safari under the
memory pressure of 48MB page strips drops the tiles of what is hidden and does
not always repaint it when shown, so closing the reader, and lifting the Manga
tabs' `hidden` when a chapter list or other overlay closes, both scroll 1px and
back 60ms later (`repaintSoon`). It does nothing while a reader is open again,
where putting the scroll back would undo the reader finding your page.

- **The arrows go between chapters, not pages.** Scrolling and the thumbnail
  strip already move between pages; the arrows were the one way to leave a
  chapter without scrolling to its end. Next from **the end of the chapter**
  marks it read, as the button at the end does; from partway through it only
  moves on, since skipping is not finishing — and it is drawn in the accent
  when it will finish, so which of the two a press will do is visible before
  it is pressed. What "the end" means is the next bullet but three. Each screen that opens the reader
  answers "the chapter beside this one" from its own list, by number, so a
  source listing two editions of chapter 50 does not stop the arrow at the
  second.
- **After a chapter with point chapters, Next has a second destination.** A
  source may list 2, then 2.1 and 2.2, then 3 — and **nothing can know what
  those are.** Sometimes 2 is a compilation that already contains them and the
  point chapters are the same pages split up; sometimes they are side stories
  or a later correction and genuinely come next. The numbering carries no
  signal, so guessing would be wrong about half the libraries it met.

  So it is not a rule about which to show. The arrow still goes to 2.1, because
  that is what "next" means when nobody has said otherwise, and a second
  control beside it goes to 3 — which is how you say otherwise. It is labelled
  with the number rather than given an icon, because "skip" says nothing
  without saying where to, and a second arrow-like glyph beside the first is
  the one thing guaranteed to be mistaken for it.

  **Offered only when it does something different**: not when the next chapter
  is already whole, not on the last chapter, and not when there is no whole
  chapter ahead at all. Nor when the next whole chapter is not the next
  whole *number*: from 2 or 2.1 it goes to 3 and no further. A source with a hole
  after the point chapters (2.1, then 8) turned it into a six-chapter jump
  labelled as skipping the extras; Next still goes there, and asks first. A control on every chapter that did the same as the
  arrow beside it is one nobody could learn. On Eleceed it appears on 40 of 461
  chapters.

  **Finishing by it marks the chapters passed over read**, and that follows
  from what pressing it means: skipping 2.1 and 2.2 to reach 3 is the claim
  that chapter 2 contained them, so leaving them unread would put a NEW badge
  and a catch-up count on chapters you have in substance read — and nothing
  later would ever clear it. From partway through it marks nothing, which is
  the arrow's own rule.

  **The Next arrow does not move when it appears, and nothing is reserved to
  achieve that.** The skip sits *before* Next inside a group pinned to the
  right, so the group grows **leftwards** into slack the bar already has: Next
  is flush right whether or not a skip is there.

  That took two goes, and the first is the instructive one. It had the skip
  *after* Next and always rendered, hidden with `visibility`, to hold the room
  open — Next stayed put, and every chapter without a skip showed 48px of
  reserved nothing at the end of the bar. **Reserving space is not the only way
  to stop something moving**, and it is the way that costs a hole; pinning the
  far edge and letting the group grow inwards costs nothing. Reported from the
  PC, a day after the same button was reported from a phone for the counter
  below.

  **The bar is three columns rather than `space-between`**, and finding out why
  cost a report from a phone. `space-between` centres the middle item between
  its *neighbours*, not in the bar — so the moment the right-hand side became
  wider than the left the page counter sat about 24px left of centre on **every**
  chapter, including the ones with no skip. Two equal `1fr` tracks put it in the
  middle of the bar whatever the sides weigh, and the sides still reach the
  edges — which is also what gives the group its slack to grow into.

  Measured at 1280px and at 390px, with the skip showing and absent: both arrows
  10px from their own edge, the counter off centre by **0**, and 59px between
  the counter and the skip at phone width. One button has now pushed this bar
  around twice; the three numbers above are what it is checked against.

  Unlike the chrome's own hiding, this one is meant to leave the tab order:
  `visibility: hidden` plus `disabled`, because a button that would do nothing
  should not be something to tab onto.

  `chapter-nav.ts` holds `beside`, `skipTarget` and `skippedBetween`. `beside`
  had been copied into `Chapters.tsx`, `SeriesDetail.tsx` and `offline.tsx`,
  and this would have been a fourth, fifth and sixth copy — "what is next" is
  one question however many screens can open a reader. The file has **no
  imports**, the same property that lets `presence.ts` be asserted, so
  `manga-check` tests the rule directly.

  **The skip at the end of the chapter pushed the page sideways**
  (2026-12-12). Reported from an iPhone as a dark bar down the right of the
  pages, on some series and more often manga, "for a very long time". The
  row under the last page (`.manga-reader-end`) was `‹ Chapters`, *Finished —
  next chapter* and *Finished — skip to 25*, three `nowrap` buttons in a row
  that could not wrap: 448px at 375. A phone then widens the page to fit and
  lets it be pushed sideways, and since the bars are fixed they stayed put
  while every page slid left. Only on chapters with a skip, which point
  chapters (common in split manga chapters) bring. Next and the skip are now
  one group (`.manga-reader-onward`) that stacks on the right where both do
  not fit, and `.manga-reader` has `overflow-x: clip`, so nothing in the
  reader can widen the page again (`clip` makes no scroll box: the window
  still scrolls). Measured in the pane at 375×812 on that chapter: 448 wide
  before, 375 after, Back on the left with Next over the skip; 375 still with
  a 700px element put in the reader; at 1280 all three on one line.

- **Hidden is `opacity` plus `pointer-events: none`, not `visibility`**, so a
  hidden control cannot catch a tap meant for the page but can still be reached
  by keyboard, where focusing it brings the bars back.
- **The bottom of the chapter means its last page**, whatever the geometry says.
  The counter otherwise takes the first page crossing the read line, which is
  right everywhere except the very end: a chapter whose **last page is shorter
  than the screen** leaves the page before it still crossing that line at
  maximum scroll, so the counter stops one short and can never reach the end.
  Next then reads as "skipping, not finishing" however far you scrolled, and the
  chapter is never marked read.

  Reported as chapters not counting when reading several in a row, which is
  exactly when it shows: it is **deterministic per chapter**, so a run loses the
  ones with a short final page and keeps the rest — which is why the read log
  had gaps like 16→19 and 20→22 inside otherwise clean sessions. Measured at
  860px with a 120px last page: fully scrolled, the counter said page 84 of 86.
- **And "the end" is no longer the counter's answer at all**, because that fix
  covered one shape of a wider mistake. The counter names the page crossing a
  line 8px from the *top* of the screen, so the last page counted only once
  the page before it had scrolled entirely off the top — and on a phone you
  read the last page while the end of the one above is still showing, then
  tap Next. Roughly one chapter in three was lost that way in a run, and the
  server's request log showed it plainly: chapter 3's pages asked for at 5:07,
  after five minutes in chapter 2, with no "chapter 2 read" anywhere before
  them.

  `reachedTheEnd` in `chapter-nav.ts` asks the *bottom* of the screen instead,
  which is where your eyes are by the end: finished once the last page is a
  fifth of the way up the screen, or once what is left below is under a tenth
  of the chapter **and** under two and a half screens — the second for
  chapters whose last page or two are credits nobody scrolls through. Both
  halves of that are needed: a tenth alone called a chapter cut into 127 short
  strips finished eleven screens early, which measuring at phone size caught.
  Asked only once every page has loaded, since a strip of placeholders is
  short and wholly on screen the moment a chapter opens; latched per chapter,
  so scrolling back up to look again does not un-finish it.

  Measured at 390×800 on a real 131-page chapter: the arrow switched to
  finishing with 1,800px left and not at 2,100, at a counter reading 127 of
  131 — which the old rule called a skip.
- **Jumping to a page is returning to one.** Pages above a target load now
  rather than lazily and the scroll is re-applied as each lands, the same
  machinery `resume` uses. Verified: a thumbnail put page 5's top on the read
  line at 7.7px, and Next put page 6's at 8.2px.
- **Thumbnails are drawn small, not shown small.** A tiny `<img>` of the page
  decodes the whole page, and these strips run to 800×15000, about 48MB each.
  Each page is decoded once into a 60×84 JPEG, one at a time, nearest the
  current page first, and only while the controls are showing.
- **The thumbnail strip listens for the wheel, not for scroll.** The code that
  keeps the current page centred scrolls it too, and a scroll handler took that
  for a touch and held the controls up for as long as you read.

#### Leaving from the end is finishing, and Next asks at the moment it is pressed

Two more doors the same lost chapter came through, found when chapter 1 of a
not-followed series went unrecorded with every later one counted. The server's
log was decisive about *what* happened — no read was ever written on the
device — and silent about which of two ways it happened, and neither could be
reproduced. So both are closed rather than one guessed at:

- **Next and the skip ask `finishedNow()` when pressed**, rather than reading
  the latched state. That state comes from a measurement throttled to 300ms and
  paused while a jump settles, so a press inside either gap read an answer that
  was out of date.
- **Leaving a chapter from its end records it** through `onLeftAtEnd` — Back,
  the swipe, or closing to tap the next chapter in the list. Next was the only
  way a chapter counted, which made reading to the end and choosing the next
  one by hand a way to lose it. Measured before the reader closes, while the
  strip is still there to measure.

**The order inside `leave` matters, and the first version had it backwards.**
Closing saves the place you left; recording the read clears it. Recorded first,
the close then put the place back, and the page offered to *continue* the
chapter just finished — caught by driving it in the browser with the outgoing
requests intercepted, so nothing reached the real library. The server holds the
same line from its side: `PUT /position` refuses a place older than a read of
that chapter or a later one, because the two are sent in the same instant and
can arrive in either order.

**And moving on from a place at the end is finishing too.** A place left on
the last page of a chapter, or the one before it (`placeIsAtEnd`), counts as
read once you move past it: when opening a later chapter replaces that place
(`PUT /position`), or finishing a later one clears it (`settleAfterRead`). It's
recorded at the time the place was saved. Before this, both routes simply
dropped the place, and with it the only record that the chapter had been
finished. Chapter 38 of Master Swordsman's Stream went that way: read to the
end on 10/4, before leaving counted, and left with Back. On 10/7, opening 39
replaced its place, and 38 showed as unread. It looked like a chapter being
unmarked, but it had never been marked.

**Next asks before it jumps over whole chapters.** It goes by number, so a
source with a hole, or one wrongly numbered chapter, sends it to the next number
there is, however far. One press took a friend's reader from about chapter 9 to
about 126 (his server log: source position 17 straight to 252, with no read in
between), and nothing said so. `nextIsOk` asks with a `confirm()` when the next
number is more than one whole chapter on. A point chapter such as 9 → 9.5 isn't
asked about. Each screen passes `nextNumber` from the same `beside` it uses for
`hasNext`.

**The newest chapter's end button says so**: *Last chapter finished ✓*, tinted
in `--ok` rather than the accent, because there is nothing to go on to. The
offline shelf passes `lastLabel` — its last chapter is the last one *saved*,
and it must not claim to be the end of the series.

#### Saved pages that will not draw are fetched again, and mended

"Tap to try again" asked `manga.reader.page` for the page — which returns the
saved copy first — so a downloaded page that would not draw failed the same way
on every retry, for good, and on the train where nothing else can fetch it.
Reported as a worry rather than a failure, and it was a real one.

- **`{ fresh: true }` skips the saved copy**, and sends `&fresh=1` so the
  server skips its archive and page cache too: either could be the bad copy.
- **What comes back replaces the saved copy** (`replaceSavedPage`, which only
  ever replaces — reading a chapter is not asking to keep it), so a chapter
  mends itself the next time it is read with a connection.
- **Every saved copy is checked on the way in and on the way out**:
  `image-bytes.ts` looks at the two ends of the file — the type from the first
  bytes, and for JPEG, PNG and GIF the end marker, for WebP its declared length.
  A download that arrived cut off or as an error message is a missing page,
  counted and retried, rather than a saved page with a gap in it. The server's
  page cache and archive refuse the same files.

Only the ends, deliberately: a full decode per page is the 48MB the thumbnails
already avoid, to catch what the markers catch. Before trusting it, it was run
over all 445 pages in the PC's cache and three pages from each of nine working
sources — JPEG, WebP and PNG — and accepted every one, while refusing
TopManhua's error messages. A check that refused real pages would have emptied
every chapter, which is why that was measured rather than assumed.

#### A page's address names a place in the list, and that place moves

Found on *S-Class Hunter Heals with Monsters* (2026-11-18), reported as
chapters 59 and 60 being identical. **Suwayomi names a chapter in a page's
address by its position in the series' list (`sourceOrder`), not by its id**:
`/api/v1/manga/12911/chapter/60/page/0` is "page 1 of the chapter at position
60". Thunder Scans posted 60 and 61, and 59 half an hour later; Suwayomi
renumbered (59 took 60, 60 moved to 61, 61 to 62), so every address kept from
before named the chapter beside it. The Local collection held all three
correctly (60 and 61 saved at 10:26, 59 at 10:56), but both 59 and 60 listed
the address `chapter/60/page/N`, and `archivedPage` found a page by address
alone and answered with the first chapter that had it: 60 was served 59's
pages. The reading cache, the smaller-copy cache and the device's saved
copies (kept by URL) found pages the same way, and a page fetched by a kept
address asked Suwayomi for the wrong chapter. Measured at Suwayomi: positions
60, 61 and 62 now give 59, 60 and 61's pictures byte for byte.

- **A page's URL carries its chapter** (`&c=<chapterId>`, `pageUrl` in
  `routes/reading.ts`), and the Local collection, the reading cache and the
  smaller copies find a page by its chapter as well as its address
  (`archivedPage`, `cachedPage`, `cachedPageAnywhere`, `keepPage`). The
  device keeps saved pages by URL, so the chapter in it keeps two chapters
  apart there too. A URL without one (an older screen) is served as before.
- **Nothing is fetched by a kept address** (`page-path.ts`): before Suwayomi is
  asked, the chapter's position is asked afresh (`chapter(id) { sourceOrder }`,
  remembered a minute, forgotten whenever a chapter list is fetched from the
  site) and the address moved to it (`currentPagePath`, `movedPath`). In the
  page route, the reading cache's fill and a friend's copy's fetches.
- **The Local collection matches a kept page by its page number**, not its
  address, when resuming a chapter (`samePage`), and brings its address up to
  date.

**Found by itself next time, in three places**, all by the same rule
(`web/duplicate-pages.ts`, no imports, asserted by `manga-check`): two
chapters of one series whose pages are the same sizes to the byte, page for
page, at three pages or more where both have one, are the same pictures.

- **The Local collection** (`mendDuplicates`, at startup and after each chapter
  is kept): both chapters are fetched again over their own files (`refetch`),
  which are overwritten as new pages arrive and never deleted first, since
  the copy here may be the only one left. Meanwhile neither is served from the
  collection. Found the same again after that (`twiceAt`), the source itself
  gives the same pages, and it says so in the chapter's error rather than
  fetching round and round. Its first run found Eleceed 246.3 and 246.4, 92
  pages each and the same: MangaFire posts them with the same pages (its
  positions 524 and 525 give the same picture), so they are fetched once more
  and then left with that error.
- **The reading cache** (`dropDuplicateCopies`, at startup and after a chapter
  is filled): both dropped, to be fetched again.
- **The device** (`chapter-prints.ts`): each chapter read notes its pages'
  sizes as they came (a page made smaller on the way is left out), the last
  400 chapters in `localStorage`. A chapter matching another of the series
  read here is fetched again by itself, once (`fixed`, in memory too, or a
  device that refuses storage fetches it again for ever: the first version
  did, by losing the mark another way); still matching after that, a card
  says **Same pages as chapter N** with **Fetch both again**.

**And by hand**, for when none of that notices: the gear's More has *Showing
another chapter's pages? Fetch this chapter again*. `POST
/api/manga/:id/chapters/:chapterId/refetch` asks the source for the page list
by the chapter's id first, and only when it gives one lets go of the reading
cache's copy and sets the Local collection's to be fetched again
(`refetchKeptChapter`, to the front of the queue); the device drops its saved
copy and what it held ahead. A source that no longer gives the chapter leaves
every copy here alone. A friend's copy cannot change the host's collection.

Verified on the running app: 59, 60 and 61's first pages served through the
app matched their kept files (they had been 59, 59 and 61); chapter 60 asked
past every kept copy came from Suwayomi's position 61 and was 60's. In the pane
at 375×812 on Test A with a planted print: one fetch again by itself, then the
card; the gear's button fetched it again once more and redrew it.

#### Broken chapters are refused (2026-11-23)

Reported as chapter 15 of *Got a Gallery in the Wild* having its pages all out
of order, on Atsumaru, the only source that had it then. **Atsumaru did it, on
purpose as far as can be told, from between 20 and 22 November**: every edition
of that chapter (Asura's, Thunder's, Lagoon's, Deadmeat's) and Asura's 12 to 14
came in a fixed shuffled order, the same on every request, and *The Genius
Prismatic Mage* 103, kept in order on 20 November, came back as the same 20
pages shuffled. Its own reader shows pages in the order its API sends them. On
22 November it also sent The Novel's Extra as one "ATSUMARU · Read it on
atsu.moe" PNG per chapter, and the Local collection kept 171 chapters of that
as whole. No public report of either was found.

- **Out of order is told by the cuts** (`web/page-order.ts`, no imports,
  asserted by `manga-check`; read by `server/page-order.ts` with sharp, the top
  and bottom line of every page from one decode). A strip cut through a picture
  carries on across the cut; a shuffled one breaks, and the line under a
  picture very often matches the top of *another* image elsewhere in the list
  (`misplaced`), which is the sign used: two or more misplaced cuts (one
  beside many broken and few carried counted too, until 2026-11-28: see
  below). Broken cuts alone are no sign, since a printed manga's pages never
  carry on. Measured on 229 kept chapters of 16
  series: never more than one misplaced cut; 18 of 22 shuffled Atsumaru
  chapters had 3 to 17. The four that pass had too few cuts through pictures
  to tell, which is the safe way to be wrong. About a second a chapter.
- **A placeholder is a picture, by fingerprint** (`placeholderOf`, SHA-256,
  hashed only under 64KB): refused in `fetchPage` as a 4xx, not retried and
  never kept, and refused as a kept one-page chapter. Only by fingerprint: a
  rule refusing a one-page chapter that is byte for byte another's was tried
  and caught an uploader's goodbye note Eleceed's source posted twice (211.1
  and 223.1), which then went to another source and came back as whole
  chapters 211 and 223 over again. Those two were put back.
- **The Local collection refuses rather than keeps** (`refusal`, run as each
  chapter finishes): the chapter is `refused`, not served, its files left, and
  it goes straight to another source (`RefusedChapter` skips the three tries,
  since asking again gets the same pages). `reviewKept` does the same once, at
  startup and in the background, for every one-page kept chapter and every one
  kept since 19 November (`reviewed` marks each looked at): those refused are
  fetched afresh, and from another source if theirs still sends them broken.
- **The reader is told** (`/chapters/:id/order`, `chapterRefusal` in
  `page-cache.ts`): the PC judges its own copy once the reading cache has every
  page, and says so with the page list when it already knows. The pages are
  hidden (`.pages-refused`, `visibility`, so nothing moves) behind a card,
  *Pages out of order*, which looks for the chapter on your other sources at
  once and offers each, with *Read it anyway*. Not for a chapter saved on the
  device, nor in Browse's preview.

Verified on the running app: chapter 15 refused in 2.3s and, in the pane at
375×812 with writes blocked, the card offering Asura Scans, MangaFire, MangaFox
and Mangahere, and *Read it anyway* putting the pages back; Asura Scans' and
Thunder Scans' own chapter 15 judged in order. **Not verified**: a placeholder
arriving live (Atsumaru sends whole chapters again now).

**One misplaced cut is no longer enough** (2026-11-28). Reported as "pages
out of order" on chapters that were in order: *A Bottom-Tier Ojousama
Dungeon Streamer* 27 and 28, a printed manga, refused on all three sources
it was read from. Every one was the second rule, one misplaced cut beside
many broken, and a printed manga has every cut broken, so one chance match
did it: page 7's foot and page 1's head both near-black with a few flecks
(9 to 11 apart), or two grey screentones. Measured on 265 chapters (15 a
series from the Local collection, and the reading cache), each strip among
them also shuffled three times and with two pages swapped: those five were
the only chapters in order refused, and the rule caught 13 more of 960
broken ones (87.4% against 86.0%); none of the 22 real Atsumaru shuffles
needed it. So it went (`judgeOrder` refuses at two). Tried and not taken:
passing over lines mostly one tone, which is what the chance matches have
in common (94% of the line within 20 of its middle value, against 47% for a
real continuation), cost a tenth of the catches, since a webtoon's dark
backgrounds carry on as well; asking the best match to beat the next by half
again still refused two. **Verdicts the reading cache kept are made again**
under a new rule (`ORDER_RULE` in `page-cache.ts`, bumped whenever
`judgeOrder` changes what it refuses).

**And a series can be left unchecked** (`Series.trustOrder`, `PUT
/api/manga/:id/order-check`): the card has **Don't check this series**,
which hides the card and puts the pages back on every device; the gear's More
says it is off and has **Check it again**. Neither the reader nor the Local
collection (`refusal` takes the series) checks such a series' order; a
site's placeholder is still refused.

#### A kept chapter cut short is replaced (2026-11-26)

Reported as chapter 104 of *The Genius Prismatic Mage* being cut short: the
Local collection kept it with 4 pages, against 20 for 103. Atsumaru had posted
QI's edition short and was by now giving it 13, and it listed four other
editions of 104 at 13, 22, 22 and 45 pages. Nothing here could ask for a
better copy of a chapter already kept whole.

- **Flagged by hand** (`ArchiveChapter.replace`, `flagReplacement`): the
  reader's gear, *Cut short or broken? Replace it in the Local collection*,
  whenever the chapter open is kept (`/api/manga/:id/kept/chapter`, by number).
  **The kept copy is still served meanwhile**, since it may be all there is.
  Reading the chapter from another source, *Is this correct?* offers **Keep
  this copy instead**, which takes that copy as it is (`from`).
- **The worker looks in three places** (`replacementsFor` in
  `routes/shared.ts`): the series' own source asked afresh (the same entry and
  its other editions of the number), your other sources (`chapterElsewhere`),
  and linked servers' Local collections that share copies. A friend's copy's
  page list is asked for only when it has more pages than the one kept here.
- **Ranked by `rankReplacements`** (`web/likely-sources.ts`, no imports,
  asserted by `manga-check`): more pages than kept; of those that look whole
  (at least three quarters of the page count the kept neighbours usually have,
  `typicalPages`), the series' own source first, then most pages. Most pages
  alone was the first rule, and it took MangaFire's 119 slices, 800 pixels
  wide, over Atsumaru's editions, where the series is 900 to 1,532 wide. It
  was the whole chapter either way: the slices add up to about 103's height.
- **Never thrown away first** (`replaceChapter`): the new pages go into
  `<chapter>.replacing` beside it, pass `refusal` like any kept chapter, and
  only then is the old folder moved aside, the new one moved in, and the old
  one deleted. A failed copy leaves the kept one as it was, and the next
  candidate is tried. One from the series' own source becomes the chapter's
  own id (the old id joins `sameAs`); one from elsewhere is `from`, which now
  carries `peer` for a friend's copy, and `fetchChapter` and
  `refetchKeptChapter` follow it.
- **Nothing found yet** is said (`replace.note`), and the sweep looks again a
  day later until it is replaced or unflagged. Downloads lists both: waiting
  for a better copy, and replaced in the last month (from how many pages to how
  many, from where).

Verified on the running app with that chapter: flagged, it was replaced in
about 75 seconds by MangaFire's 119 pages; after the ranking was fixed, *Keep
this copy instead*'s route took Atsumaru's Vortex edition (45 pages), which
became the chapter's id, with both ids serving it and no folder left behind.
In the pane at 375×812 with writes blocked, the gear showed the kept count and
the replacement. **Not verified**: a copy from a linked server (none is linked
here), and *Keep this copy instead* pressed on screen (its route was).

#### Deleting one chapter, and marking it unread (2026-12-24)

Asked for as marking a chapter unread and deleting it from the cache or the
Local collection: "there was a wrong chapter and I wanted to switch but the
chapter was already downloaded". Nothing marked a single chapter unread, and
switching sources could not help, because **what is kept is kept by number,
whatever source the series follows**: the new source's chapter answered with
the old source's pages (`sameAs`).

- **Each chapter has its own ⋯** in the list, and a right-click on its row or
  its grid tile (`chapterItems` in `Chapters.tsx`). An iPhone has no right-click,
  so in Grid there it is the List's ⋯.
- **Mark unread** goes through the reading log like a read does, so the
  tombstone keeps another device from putting it back, and clears a place left
  in that chapter.
- **Delete the downloaded copy** is this device's saved copy and the PC's
  reading cache, by every id with that number (`DELETE
  .../chapters/:id/copies`; `cached` on the chapter list says there is one).
  Another device's saved copy is its own to delete.
- **Delete from the Local collection** (`deleteKeptChapter`, `kept=1`) does that
  too, asks first, and leaves the entry in the manifest marked `removed`.
  Without the mark the next sweep fetched the same wrong chapter back.
- **It is fetched again once the source no longer lists the id that was
  deleted**, which is how `startArchive` tells another source from the same one.
  So it works whichever order it is done in: deleted then switched, or switched
  and the old copy found after. `refillDeleted` does it at once after either,
  rather than at the next sweep. *Save in the Local collection again* is for a
  mind changed, and a copy open from another source can still be kept in its
  place (*Is this correct?*).
- **One the source has since taken down leaves the list** (`removed.gone`, set
  by `startArchive` from any answer with chapters in it). MangaFox listed a
  chapter 128 beside 110 of Ultimate Shut-in and withdrew it; deleted, it stayed
  as a row reading "deleted" with nothing behind it, since reading from the
  Local collection lists the manifest. The entry stays, unlisted, so that same
  copy is still refused if the source puts it back, and the real 128, under
  another id, is saved. `forgetRelease` lowers `latestChapter` to match and
  drops the release link: left at 128, chapters 111 to 128 would have come out
  without a word. One the source still lists stays, as deleted.
- **A chapter being fetched is written into the manifest as it is now**
  (`saveFetched`). `fetchChapter` held the manifest it read at the start and
  wrote it back after every page, so anything done to the series in the minutes
  that took was undone, a chapter flagged for replacing included.

`npm run archive-check -w @everything/server` proves these against a throwaway
collection and pictures on loopback, a delete in the middle of a chapter
included. The screens were driven on a copy of the data with Test A and Test B,
at 375 and 1235 wide.

#### Source management, and reading from the Local collection (2026-11-26)

Asked for as "when a series is fully downloaded I want the source to switch to
local collection", and the ⋯ menu's "Other sources" becoming "source
management where you can decide what is the primary source and exclude some
sources as backup sources". It is the comparison screen (`Compare.tsx`) with
**Read from first** at its top, and two fields on a series:

- **`Series.primary`**: `kept` (the Local collection) or `source` (the linked
  site), absent until chosen. **A series whose every chapter is kept becomes
  `kept` by itself** (`promoteFullyKept` in `primary.ts`: some chapters, all
  done, none waiting or failed), from the release sweep and when its chapter
  list is opened. Choosing the site is stored as `source` and never switched
  back; stopping keeping the series clears `kept` (`forgetKeptPrimary`).
  `PUT /api/manga/:id/primary`; the Local collection only for a series it keeps.
- **Read from the Local collection, the chapter list is the manifest's**
  (`keptChapterList`), with no Suwayomi asked: Archmage Curriculum's 56
  chapters in about 0.1s. **The site stays linked**, being where new chapters
  are found: the archive's sweep adds a new one to the manifest, so it is
  listed and read from the site by its id until it is kept. *Check the site
  for chapters* asks the site and adds what it lists that the collection does
  not have yet. The header reads "Local collection · new chapters from X",
  and a Library tile (and the Dashboard's shelf card, which draws the same
  tile) says "local collection" where the site was, the site in its hover.
  Only on the PC that holds the collection (`readsFromKept` is false on a
  friend's copy).
- **`Series.excludedSources`**, by source name: **Exclude as a backup** on a
  row, which lights red the moment it is tapped (drawn before the save comes
  back) and is tapped again to undo; also put back from the list under Read
  from first
  (`PUT /api/manga/:id/excluded-sources`). Such a source is never offered by
  "read from another source", never used to fill or replace a chapter in the
  Local collection (`chapterElsewhere` takes `excluded`), and never switched to
  when the site stops answering (`switchOne`). The linked source cannot be left
  out, and linking one takes it off the list.
- **Make primary** on a row (it was "Switch to this") links that copy and sets
  `primary: source` (`link(…, true)`). A row's buttons share its width and
  wrap onto two lines: three side by side ran off a phone's screen.
- **The three furthest copies' pages are checked by themselves** once every
  count has answered (`AUTO_CHECKED`), one at a time, each once per visit,
  never one left out as a backup. It was a button per row; "is it real?" is
  the next question about the copy you would switch to, and each check is a
  page list and three pictures, so only those three. The rest keep the button.
  On Surviving the Game as a Barbarian at 390 wide: Atsumaru, MangaFire and
  MangaHub checked (44, 138 and 26 pages, all loading), buttons inside the
  screen.

Verified on the running app at 375×812: every one of the 17 fully kept series
read as kept; Archmage Curriculum switched to MangaFire (its chapter list then
the site's 89 entries) and back, Weeb Central left out and put back, and no
sideways scroll. **Not verified**: a new chapter arriving on a series read from
the Local collection, which waits on a release.

**Its chapter list has two dates** (2026-12-14, asked for from the phone:
"date added, date released, or both", abbreviated if need be, in place of
"read on …, in the Local collection"). A list read from the Local collection
had no date, since the manifest kept none. `ArchiveChapter.uploadedAt` is
the source's date, taken as a chapter is listed and filled in by
`startArchive` on the sweep for chapters kept before; `keptChapterList`
sends it with `keptAt` (the chapter's `at` while it is whole). The row reads
`rel Nov 30 · add Dec 2 · read` (`shortDate`; last year or earlier adds the year,
`Nov 30 '25`), `not kept yet` for a chapter read from the site until it is, and drops
where it was read and "in the Local collection". Other lists are as they
were. About 180px at phone size beside "Ch. 109", which fits; a page number
as well wraps the line under itself, not the title. Seen working on the
phone (2026-12-16). `rel` is the site's own upload date, so a site that
posted the back catalogue in one go says 2026 for all of it: Ultimate
Shut-in's chapter 1 is May 2026 on MangaFox and November 2024 on Asura.

**The Local collection follows the series' source, not the one it was kept
from** (2026-12-13, reported as Ultimate Shut-in showing 107 chapters while
everything around it said 109). It was kept from MangaFire, switched to
MangaFox by the two-day rule, and read from the Local collection; the
manifest still named MangaFire, and `sweepArchive` asked the manifest's
source, whose stored list had stopped at 107 when MangaFire stopped
answering. So no new chapter reached the manifest, and `keptChapterList` is
the whole chapter list for a series read from it. The sweep now asks the
source the library links the series to (same adapter), and `startArchive`
records it as the manifest's; chapters are matched by number, so nothing
kept is fetched again. It was the only kept series whose source had moved.
Seen on the running app (2026-12-16): the manifest names MangaFox, and 108
and 109 are kept.

**An every-language source lists only your languages** (2026-12-13, asked
for as "when grabbing from a multilingual site like MangaDex, grab chapters
with the language of the user and only count the ones in their language in
the count in source management"). Suwayomi lists MangaDex (ALL), `lang:
all`, beside MangaDex's one-per-language sources, and its listing carries
every translation: each chapter's language is the front of its group's
name, `[en] Manga Weebs`, `[pt-br] ELYON` (all 64,534 of its chapters
stored here, 30% English). `inLanguages` in `sources.ts` keeps a chapter in
a language you read, or one that does not say (`chapterLanguage`; MangaDex's
`es-la` is the chips' `es-419`, a language without a region takes every
region of it), and the adapter applies it to every chapter list it reads
(`chapters`, `storedChapterLists`, `storedChapterCounts`), so the chapter
list, Browse's and Source management's counts, the release sweep and the
catalogue all agree. A series stored with none in your languages counts 0,
not "never counted". The adapter has no store, so `library.ts` hands it the
languages on every read and write (`rememberLanguages`). The catalogue let
go of its counts of every-language copies once (`recountEveryLanguage`,
`countedIn`), and does again whenever the languages change, since it trusts
a count for a week. Measured against Suwayomi's stored lists: Eleceed 430 to
103, *Yāo Shén Jì* 886 to 556, *The Beginning After the End* 270 to 0.
**Not verified** on the running app, which needs a restart for it.

**Library covers are kept on this PC** (2026-11-26, `cover-cache.ts`,
`data/manga-covers/`). Reported as the Local collection's covers taking a while
on the very PC the server runs on: nothing was kept, so a MangaDex cover was
fetched from MangaDex on every request and a source's from Suwayomi, which in
on-demand mode was started first. Now a library series' cover (and a
glimpse's) is answered from disk whenever there is a copy, however old, and
one older than a week is fetched again behind it, so the old picture shows
until the new one has arrived; a source's is refreshed only while Suwayomi is
already up. Browse results are fetched as before and not kept, so the folder
is bounded by the library. The release sweep keeps up to 40 missing ones a
sweep (`warmCovers`), the Local collection's first, then favourites. Measured
with Suwayomi asleep: Skeleton Soldier's cover 4.7s the first time (Suwayomi
starting), 44ms after.

**And each tile is sent a cover its own size** (2026-11-28, reported as the
library's pixelation being "really bad" on the PC, better at 110% zoom). The
kept covers are as their sites send them, many 700 to 1,050px wide, and a
desktop tile is about 153px: Chrome shrinks a picture sixfold with a cheap
filter and leaves it jagged, and zooming in helped only because the shrink was
smaller. `Cover.tsx` measures its box and asks `?w=` (its width times the
pixel ratio, `sizedCoverPath`) of the two routes that keep covers;
`sizedCover` makes a copy at the next of `COVER_WIDTHS` (96 to 640) with
libvips' Lanczos (`shrinkTo`, WebP 85), keeps it as `<key>|w<width>` and makes
it again when the cover it came from is newer. A cover within a fifth of the
width is sent as it is. Browse results are not shrunk, not being kept.
Offline, a tile falls back to the plain cover a download saved
(`savedCover`). Measured: a 59KB JPEG cover became a 16KB WebP in 83ms the
first time; every desktop tile now draws a 160px cover at 153px.

**The overview stopped stalling the server** (2026-11-26). `GET
/api/manga/archive` walked every kept page synchronously to measure the disk
(`diskUsage`): 5.5 seconds on this PC's collection, during which nothing else
was answered, and the chapter list and Source management read it after every
change, so a star saved in 15ms looked like six seconds. It is measured in the
background now, at most every ten minutes, and the last measure (null until
the first) is what the overview says: 0.24s.

#### A page that fails is asked for again before you are

Most pages that fail are **refused, not slow**. MangaFire's image server now
and then answers with a Cloudflare challenge, Suwayomi has no bypass set up,
and it gives up in under a second: "Cloudflare bypass currently disabled" was
52 of the 74 page failures in one evening's log, and only 3 were timeouts. The
challenge comes and goes, which is why tapping "try again" a few times worked.
So that tapping is now done for you, in two places:

- **The server asks three times** (`page-fetch.ts`), pausing 1.5s then 4s, on
  no answer, a 5xx or a body that isn't a whole picture. A 4xx is not retried.
  Each try now waits 45s rather than 30.
- **The reader gives what still failed a second go** once the rest of the
  chapter is in: 3s later, one page at a time, past any saved copy. Only what
  fails that too gets the button.

The background fill (`fillChapter`) used to stop at its first failure, so one
blip left the rest of the chapter to be fetched while you read. Now it passes
over a page that won't come, and stops only after three failures in a row.

The real cure for a Cloudflare-fronted source is FlareSolverr, which Suwayomi
can use. It isn't set up here: it's another program to install and keep
running.

#### A page being fetched is fetched once, however many ask

`sharedPage` in `page-fetch.ts`. Measured: two people opening the same chapter
at the same moment took 63 seconds each for twenty pages, against 27 for one
alone, because each page went to the site twice and the chapter's background
fill asked a third time. Now a page already being fetched is waited for, not
asked for again: the reader, Browse, the background fill and the archive worker
all go through it. A friend's copy fetches pages through the host
(`/api/manga/host/page`), so the host's sharing covers copies too.

**It shares, it does not cache**: an entry goes when its fetch settles, and
"try again" (`fresh`) asks on its own beside the one that may be stuck.
`manga-check` proves three asks at once make one fetch.

Measured too, and worth knowing: two people on the same source at once each
take about twice as long, since they share the site's speed and the
extension's rate limit; different sources do not slow each other; a chapter
already on the PC is 20 pages in 0.2s.

#### A page that is slow, rather than refused, says so and offers a way round

Reported from a phone: page 11 of a Thunder Scans chapter sat as a bare "11"
for over two minutes. The log showed three requests for it (the first, a fresh
retry, and a reopen), each answered 502 after about 2 minutes 20 seconds: three
tries of 45 seconds. Suwayomi's own log showed the download stalling part-way
through the body, and asking Suwayomi directly failed with "timeout" after 30 to
50 seconds, again after it re-read the page list. **The site was not the
problem**: the same image (`0012_c08906f7.jpg`, the site lists its first image
last) came straight from Thunder Scans in 0.4s over HTTP/1.1 and HTTP/2, with and
without browser headers, from all three of its Cloudflare addresses, and other
uncached pages came through Suwayomi in half a second. The page loaded fine
later the same morning. What inside Suwayomi stalled was not found.

Three changes, for whatever the cause next time:

- **A slow failure is retried once** (`page-fetch.ts`). A failure that took 20s
  or more counts as slow, and two of them end it with a 504 saying it timed out,
  about 90 seconds in. Refusals, which fail in under a second, keep their three
  tries. `manga-check` drives it with a fake clock.
- **The reader says when a page is slow.** Ten seconds without it, the slot
  reads "the site is slow to send it. Still trying…". A page that took 40s or
  more to fail skips the reader's own second go, which would be another 90
  seconds of the same, and gets the button at once.
- **Read this chapter from another source.** Offered in the first slot that is
  slow or failed. `GET /api/manga/:id/elsewhere?number=` searches your sources
  in your languages and lists chapters on up to six results whose title is the
  series' own once `titleKey` has folded it (with its old names), leaving out
  the series' own source. Strict for the import's reason: a loose match opens
  another series' chapter with nothing saying so. Picking one swaps the
  reader's chapter for that copy's id under the same series, which the pages
  route has always accepted, from the top since pages are split differently.
  Reads are kept by number, so finishing it there counts here; a saved place in
  it falls back to your source's chapter from the top. Measured on the chapter
  that started this: Manga Demon and MangaHub both had chapter 64, found in
  12.8 seconds, and Manga Demon's opened with 15 pages to Thunder Scans' 14.
- **And then "Is this correct?"** (2026-11-17, `SourceCheck` in `Reader.tsx`,
  `switched` in `Chapters.tsx`). Once a chapter has been read from another
  source, a button hangs under the top bar, *Reading from X · keep it?*, going
  with the controls so it never covers a page. Pressing it opens **Is this
  correct?**: not a dialog but a card under the bar, 70px tall at 375px with
  the three answers on one row, nothing dimmed and nothing to dismiss, so the
  pages can be scrolled and looked at before answering (asked for as "so the
  user can actually check", after a first version covered them). It stays in
  one place as the controls come and go: it moved up into the bar's place at
  first, and a tap meant for the gear landed on its ✕ when the bar hid on its
  timer. Its ✕ hides it back to the button. The three answers: **Confirm source** follows the series on that
  source (`PUT /api/manga/:id/source`, linking by hand; each copy now carries
  its series' `title` there), and the chapter open becomes the series' own;
  **Check a different source** lists the other copies of the chapter in the
  question itself, leaving out the one open; **Go back to Y** reopens the
  followed source's chapter from the top, or, moved on since, only stops
  asking. It is asked until answered or the reader closes, so finishing the
  copy and reaching a chapter the followed source cannot load still has it on
  screen. Verified on Test B at 375×812: each of the three, Confirm leaving
  Test B on Test A's source (and named Test A, as linking renames to a
  source's English name).
- **Two ways to ask again by hand.** A slow slot has **Try again now**, a
  fresh request alongside the one still waiting, whichever answers first. And
  the gear has **Reload**: the pages not on screen yet, fresh and in reading
  order, or every page when all are here, for one that arrived but draws
  wrong. Pages already showing stay up until their new copy lands.

**And a reload reopens the chapter.** The URL already brings you back to the
Manga screen, but the reader is state inside it, so reloading mid-chapter landed
on the library. That was the obvious thing to try when pages would not draw.
`open-chapter.ts` keeps the open chapter in `sessionStorage`, written by the
chapter list and cleared when the reader or the list closes. It is read once, at
module load, so the list writing "nothing open" on its first render can't clear
it before it's used. The chapter reopens at the saved place, and every page is
asked for again. `sessionStorage` because this is about this tab: a chapter left
open last week should not spring open the next time the app starts. Only chapters
opened from a followed series' list come back this way. Once more than one page
has failed, every failed slot also offers **Try all N again**.

#### Saving to the device: one line, said in full, and reading while it fills

`offline-store.ts` saves one chapter at a time, three pages at a time, as it
always has. What changed is how much of that you can see and steer.

**The queue is `current` plus a line**, not one array whose head happened to be
running. With the head doubling as "the one saving now", reordering the line
meant special-casing index 0 everywhere; now moving something to the front is a
splice of the line, and the chapter saving now always finishes. Stopping it
halfway would throw away what it had fetched.

**`useOffline().jobs` is in the order they will be saved**: saving, then the
line, then failures. So "next" and "3rd in line" are a position, and a screen
does not work them out again. `useDownloadCount` is the same without the
manifest, for the tab bar's badge: it redraws on every page saved, and the
Manga screen around it holds sixty covers with no reason to redraw.

**A chapter that fails still counts in the run.** "Chapter 3 of 10" is
finished plus failed plus what is left, so a failure does not make the total
shrink under you, and the line says how many did not save.

**Remove all read** (2026-11-27, on Saved's heading, `removeRead` in
`offline-store.ts`): every saved chapter this device knows is read, across
every series, after a confirm that gives the count and size and says the Local
collection is not touched. It touches only this device's store; the PC's is
another thing on the same tab. Removals go **one at a time**: each
`removeChapter` writes the manifest it read, and the series row's *Remove the N
read* had started them together, so the last write restored the chapters the
others had removed, still listed with their pages deleted. That button goes
through `removeRead` too. In the pane, with three made-up series in Cache
Storage: 5 read chapters removed, the two unread kept, a series read through
gone, no request sent.

**Opening a chapter reorders what is already queued** (`prioritiseFrom`): Next
10 asked for from chapter 2 and then reading chapter 6 would otherwise spend the
next minutes on 3, 4 and 5. Only what is waiting moves, so this never saves
anything nobody asked for.

**A page is fetched once however many ask** (`fetchPage`). Reading a chapter
while it saves had the reader and the download each fetching every page, the
same picture over the same tunnel twice. It is a coalescer, not a cache: an
entry goes when its request settles. `fresh` (tap to try again) skips it, since
sharing the request that just failed would fail the same way.

**Read while you wait** is a mode of the chapter list, on until the reader
closes. **It is one of three states of the one button at the top of the
list**, not a button of its own: *Continue* (your place, or the next after the
furthest you finished), *Read first chapter* on a series not started, and
*Read while you wait* only while chapters of this series are saving or waiting
and the PC can be reached. It first shipped as a second button on the Save bar,
offered with nothing downloading, beside a Read that opened the same chapter.
All three open that chapter; the third only waits for it. A series read to its
newest chapter has no card, as before. While on, every way into a chapter goes through `openChapter`: it saves
that chapter and the `KEEP_READY` (3) after it, at the front of the line, and if
the chapter is not saved yet it shows `WaitForChapter` instead of the reader.
That screen is drawn into `body` with the reader's own class, so going from the
end of one chapter to it and on to the next never flashes the list in between.
It opens the chapter the moment the manifest has it.

Three is a chapter's saving time against a chapter's reading time, with room for
a slow source or a short chapter read quickly. Every one more is a chapter of
the phone's storage spent on a guess.

**"Next" had to agree with the list first.** `beside` takes the first entry with
the next number, and on a source listing two editions that is not always the
copy `pickOnePerNumber` shows. Saving ahead then saved one copy while the row's
✓ looked at the other: on the first real run the list read "2 saved" with every
row still showing ⬇, and Next 5 saved nothing at all, because the copy it picked
was the one already saved. `shownCopy` maps a number to the row's copy whenever
the list shows one per number, and Next, Previous, skip, the end of a chapter,
Next 5 and All all go through it. With every version showing, there is no one
row to agree with, so `beside`'s answer stands.

**Testing it in the browser pane marks chapters read.** The pane lays out no
pages while it isn't drawing, so the strip measures as already at its end, and
closing the reader counts as finishing the chapter. A write blocked with a fake
`ok` answer is then recorded in the reading log as *sent*, and the log re-sends
the last month on its own later. So block writes before opening the reader,
and remove any row it added to `manga-reading-log` afterwards.

#### What you read is written down on the device first

`reading-log.ts`. A read was one request, sent once: finish a chapter, PUT it,
and if the request never arrived — a tunnel, a sleeping PC, iOS killing the app
the moment it is swiped away — the read was gone with nothing anywhere to say
it happened. The order is reversed now. Every read goes into a log on the
device first, synchronously, and is sent from there: at once when the server
answers, and whenever it next does when not.

**The last month of it is sent again** each time the Manga screen opens, at
most twice an hour. That is what makes it work *regardless* rather than merely
eventually: a read the server had and then lost — the sweep that overwrote the
store, a restore from a backup, anything nobody has found yet — is put back by
the device that did the reading. A re-send that changes nothing writes nothing
and announces nothing, so this costs one small request.

**Repeating everything is only safe because of `read-marks.ts`**, which is the
part worth understanding before touching any of it. Every claim carries when it
happened, and the later one wins: re-sending a read is harmless, an older read
never moves a record backwards, and marking something unread leaves a
tombstone (`unreadAt`) so a phone re-sending last week's read cannot quietly
undo it. A read *newer* than the tombstone is a re-read and counts. Without the
tombstone the re-send would be a machine for resurrecting what you took back.
`PUT /api/manga/:id/read` goes through the same function, so the two routes
cannot disagree about what a read is.

`POST /api/manga/journal` takes a batch. Too old (45 days) is ignored rather
than stamped "now" the way `happenedAt` does for a single queued change: a
re-sent claim wearing its arrival time would beat every genuine claim made
since, which is exactly backwards.

**It is a CSV, because it was asked for as one** and because a record of what
you read should be readable. One row per claim — when, which series, which
chapter, read or unread, whether the PC has it, and the title — stored as that
text in `localStorage`, and handed over as a file by More → Reading log. Not a
real file on disk: a browser will not let a web app write one unprompted, and
this has to be written in the instant a chapter ends. The codec is `log-csv.ts`
with no imports, so `manga-check` round-trips a title with a comma and quotes
in it — the row a hand-rolled CSV gets wrong.

**Incognito is enforced in `logRead` itself**, the one place every reader
writes through. It had been checked by the chapter list and not by a series'
details page or the offline shelf, so two of the four ways into the reader
recorded what that switch said they would not.

The old queue (`sync-queue.ts`) still carries saved *places*, which are
last-writer-wins on their own and have no history worth keeping.

**Three smaller windows closed alongside**, the sweep's lesson applied where it
had not been: linking a source and following from a source each held the store
across a MangaUpdates or MangaDex request and wrote it afterwards, so a chapter
marked read during that round trip was overwritten. Both re-read the store
after the request now.

**`start.ps1` empties `logs/server.log` on every start**, after moving the
last run's to `server.prev.log` (and the agent's to `agent.prev.log`; an
`.err.log` only when it has something in it, so the last crash survives an
empty run). One run back is all that is kept, so still copy it before
restarting twice when investigating anything — the request timeline that proved the
cause above was lost to a restart minutes after it was read, and the missing
chapters had to be refilled from notes taken before it.

#### Getting down a long chapter

- **The scrollbar is back, and is a choice.** It was hidden outright on the
  reasoning that a 15px strip down one side is the last piece of browser left
  showing and the page counter already says where you are. The counter says
  where you are — **it is not something you can grab**, and a long chapter is
  exactly where you want to throw yourself two thirds of the way down. The
  default is now to show it, because a scrollbar is what a page normally has
  and its absence was the surprise; the gear hides it for anybody who wanted
  the clean edge.
- **The page can be dragged to scroll, with a mouse.** `pointerType === 'mouse'`
  only, deliberately: a finger already scrolls by dragging, and claiming that
  gesture would mean fighting the browser for it and losing momentum and
  rubber-banding, which touch does better than this could.
- **Four pixels of slop, and the click that ends a drag is swallowed.** A tap on
  the pages toggles the controls, so without both of those a drag would scroll
  *and* hide the chrome, and a click with a twitch in it would scroll a few
  pixels instead of toggling. The pointer is captured only once a drag is known
  — taken on `pointerdown` it would eat every ordinary click.
- **A drag that starts on the controls does nothing.** That is somebody missing
  a button, and scrolling the page out from under them is the wrong apology.
- **The pages refuse to be dragged out of the window**, and without that the
  feature worked everywhere except on a page. An `<img>` is draggable by
  default — to another tab, to the desktop — and that native drag begins on
  mousedown and takes every event after it. So pressing on the margin beside a
  page scrolled and pressing on the page itself dragged a ghost of it around,
  which is exactly how it was reported.

  `user-select: none` does not cover this: selecting text and dragging an image
  are two mechanisms and each refuses separately. **Both spellings are needed**
  — the `draggable` attribute is what Chrome and Firefox read, `-webkit-user-drag`
  is what WebKit reads, and this reader is used on an iPhone. Not gated on the
  drag-to-scroll setting, since nobody drags a manga page to their desktop on
  purpose mid-chapter and gating it would make one switch change two things.
- **The position is a ref, not state.** A `setState` per `pointermove` would
  re-render a strip of seventy images sixty times a second — the same reason
  `useEdgeDrawer` keeps its drag position in one.
- **Letting go slides, as a phone does** (`glide.ts`). The speed is the drag's
  over its last 80ms, so a drag that slowed before release is thrown at the slow
  speed; held still for 60ms first, it is put down rather than thrown. It slows
  at iOS's own rate (0.998 a millisecond: a 2px/ms flick goes about a thousand
  pixels in two seconds), capped at 6px/ms, and stops at the top or the bottom.
  **Pressing again stops it dead**, anywhere, and that press is not also a tap
  on the page, or catching a slide would flash the controls every time; a wheel
  or a key stops it too. Reduced motion gets no slide.

  The distance is integrated per frame rather than taken as speed × time, so it
  goes as far at twenty frames a second as at sixty. And each frame is asked for
  twice, by `requestAnimationFrame` and by a 34ms timeout, whichever comes first:
  rAF does not fire in a window that is not drawing, which is how this was
  tested, and a slide must not hang half-done there.

  **The slide keeps its own position, to the fraction, and never reads it back.**
  The first version added each frame's distance to `window.scrollY`, and on a
  screen without scaling the browser keeps that in whole pixels, so the fraction
  was thrown away every frame: a slow slide went 1px and 2px by turns, or, where
  the browser truncates, a third short and then stuck. Reported as a hitch at low
  speeds. Only a jump of more than 2px from somewhere else (a page loading above)
  resets it. The slide also ends at 0.05px/ms rather than 0.02, under a pixel a
  frame, because past that a whole-pixel page can only show a pixel, a pause, a
  pixel. `manga-check` simulates both kinds of snapping.

  **Dragging while pages load caught, for three reasons, all fixed together.**
  Pages are `decoding="async"`: a strip is up to 800×15000, 48MB decoded, and
  decoding one on the main thread as it scrolled in held the drag for that long.
  Thumbnails decode straight to their own size (`createImageBitmap` with
  `resizeWidth`, falling back to a whole decode where that is not supported)
  instead of decoding each full page only to shrink it. And the drag scrolls by
  the distance since the last move rather than to a place worked out at the
  press: a page loading above makes the browser scroll down to keep your place,
  and the absolute version put the page back on the next move, a lurch the
  height of a page. Not measured here: the browser pane was hidden, and a hidden
  pane lays out no pages at all, eager or not.

Measured by driving real pointer events in a reader with every write blocked: a
200px pull over 100ms slid 958px more after release, easing out over two seconds;
the same pull downwards slid 977px up; a quarter of the speed slid 236px; held
still before letting go slid 0; a press mid-slide stopped it in place with the
controls left alone; and a plain click with nothing sliding still toggled them.

Measured by driving real pointer events: a 300px drag scrolls exactly 300px and
leaves the controls alone; a plain click still toggles them; a 2px twitch
scrolls nothing and still toggles; a `pointerType: 'touch'` drag is ignored
entirely, so native scrolling keeps it; and a drag begun **on a page** scrolls
its full distance with **no** native image drag started.

The Library needed none of this — it scrolls with the window and has always had
the scrollbar, drawing sixty tiles at a time with a *Show more* button behind
the observer that adds the next sixty.

**And then the rest of the manga screens got it** (2026-11-26,
`drag-scroll.ts`, `useDragScroll` in `view.tsx`): the Library, Browse, a chapter
list, Source management and every screen over the tabs, mouse only, the window
scrolled, the same slop, swallowed click and `glide.ts` slide. **A press on
text is left alone** so it can still be selected and copied, as asked
(`overText`: a non-blank text node actually drawn under the pointer, asked of
`caretPositionFromPoint`, and not inside a button, whose words select nothing);
so is a press on anything typed into or with a drag of its own. The browser's
own drag of a cover picture or a link is refused while armed. Off with the
reader's *Drag the page to scroll*, one setting for both. Verified with real
drags in the pane: from a cover it scrolled and did not open the series; from
the count line it did not scroll. **Not verified**: the text then selecting,
since the pane's synthetic drag selects nothing even with this switched off.

#### Scroll or pages, and carrying on (2026-11-11)

Asked for as a choice in the reader between scrolling and pages, pages being
"specifically for Japanese manga made to be in a book where you can see two
pages at once", with infinite scroll for the strip and an automatic swap. All
of it is in the gear, first, and per device (`reader-prefs.ts`): `mode`,
`autoMode`, `infinite`, `rightToLeft`. Scroll stays the default; the other
three switches start off, right to left starts on.

**Pages** is a sheet per page or pair, the
screen pulled gently onto each once it stops (`magnet.ts`; it was CSS scroll
snapping until 2026-11-12, see the last bullet below), so the window still
does the scrolling and the resume, jump,
counter and position machinery is the strip's. Pages are found by
`data-page` rather than as the strip's children, since they now sit inside
sheets (`pageEls`), and a place resolves to its sheet's top (`placeY`). Two
pages share a sheet when the screen is as wide as two pages of its height,
less a tenth (`fitsTwo`): a desktop window and a phone held sideways, not a
phone held upright. Arrow keys, Page Up/Down and Space turn sheets (left is
next, right to left).

**Fixed the same day, from reading on the PC.** Three things:

- **Two never showed on the desktop.** `fitsTwo` asked for two pages at nine
  tenths of the screen's height, and a window on half of the 3440×1440 monitor
  (about 1720×1390) needs 1950px for that. It asks for seven tenths now, and
  *Side by side* in the gear (`sideBySide`: when there is room, one page, two
  pages) settles it by hand.
- **Pairs were one off.** The first image was put alone like a cover, and on
  *Tsuihousareru Tabi ni…* chapter 30.1 that split images 9 and 10, printed
  pages 7 and 8, which face each other. A chapter's first page is nearly always
  a right-hand page facing the second, so pairing now starts from the first;
  the edges still move it where a picture is drawn across the gutter. Those two
  pages have no picture across (their inner edges differ by 128 of 255), which
  is why the edges could not rescue it. Printed page numbers would have; they
  are not read.
- **Dragging turns the page.** With *Drag the page to scroll* on, the page
  follows a mouse drag, and letting go sideways turns on or back as a book's
  page turns (rightwards for on when reading right to left). An up-and-down
  drag turned a page too, until the pull replaced the snapping: it is now a
  scroll, sliding on after letting go and landing on a page (`settle.ts`,
  below). The turn slides and then lands by hand if the
  slide has not got there, since a smooth scroll does not run at all in a
  window that is not drawing.

Measured in the pane on that chapter: 1+2 … 9+10 at 1024×768; dragging up,
rightwards, leftwards, a 20px nudge and down went to sheets 2, 3, 2, 2 and 1.

**Then no dead space, as a strip has none.** Asked for as the page filling
nearly the whole screen with the pages before and after showing above and
below. A sheet is as tall as its pages, which fit the screen's height less 26px
above and below (`--fit`), sheets 4px apart, and the screen settles on the
**middle** of each (`centred`, for the keys, the jumps and the pull): at 768px tall a pair fills 26–742 with the pair before ending at 22 and
the next starting at 746. A page too wide for its half is made smaller, never
cut, and a page still coming keeps a page's shape (`aspect-ratio`).

**The page size is pages mode's own** (`pagesZoom`, 40–100% of what fits the
height), apart from the strip's width (`width`): the one slider sets whichever
mode is showing. And **two side by side is the window's decision alone**: it
asked of the width the strip setting left, so turning pages down to 60% turned
two into one. At 50% two stay, a pair in the middle and the pairs either side
filling the rest of the screen.

**And what the size is measured against is a choice** (2026-11-28, `sizeBy`
in `reader-prefs.ts`, asked for as "I'm tired of resizing the window or
changing the zoom to be able to read"): **Window** (the old way, a share of
the window), **Screen** (a share of the whole screen, `screen.availWidth` and
`availHeight`, so the pages stay one size whatever the window does) or
**Fixed** (pixels: `widthPx` for the strip, `pagesPx` for a page's height),
three buttons under the size slider. Never more than the window holds:
`sizeStyle` writes `min(100%, …px)` for `--page-width` and
`min(100dvh - 2 × peek, …)` for `--fit`. Screen and Fixed are counted in CSS
pixels, so the browser's zoom no longer shrinks a Screen-sized strip either.
**The strip's share of the screen is its own number** (`screenWidth`, 10–100%
in 1% steps): on this PC's 3440px screen the old 40% floor was a 1376px
column. **Window stays the default**, because iOS does not turn `screen` with
the phone, so a Screen-sized strip would be portrait-wide in landscape.
Verified in the pane: Screen at 25% was 860px at window widths 1024 and 1600,
and the window's width at 800; Fixed gave 600 and 900px, and 2000 capped to
the window; pages at a fixed 600px were 600 tall, at 2000 the window's 848.
(The pane at a phone's width emulates a phone's screen too, so it measures
nothing for Screen there.)

**The chapter you were finishing changed size as the next one joined on**
(2026-12-23), reported as losing your place, or being shifted a little, when
the next chapter loads, with a screenshot of chapter 45 at 670px above 46 at
540. The chapters kept above had their own `--page-width`, `prefs.width`, from
before *Screen* and *Fixed* existed: only Window's number. There is one
`stripSize` for every chapter on screen now. Measured in headless Edge with
three made-up chapters, as how far the picture in the middle of the screen went
beyond what was scrolled: 249 to 443px at Fixed 540 and 4,216px at Screen 30%
before, none after; Window was never affected. Three smaller ones went with it:

- **At the very bottom you were pulled up 68px**: the button row goes as the
  next chapter opens, which has no pages yet, so the page got shorter than
  where you were. A joined chapter is a screen tall from the start
  (`.manga-strip-joined`).
- **The top bar growing a line moved every page** (`--manga-bar` is the space
  above them all, written by a `ResizeObserver`, so no redraw put it back). It
  calls `holdStill` now, except at the very top, where the first page is meant
  to go with the bar.
- **Changing the size while reading a chapter kept above** went to the start of
  the one below, the nearest place `where()` knows. `anchorAbove` remembers the
  page itself.

**A long drag lands on the page nearest the middle.** Turning one page on or
back is right while a page fills the screen; with pages made small, a drag
passes several, and turning one from where it began threw most of it away. So
a drag that ended nearer another page than the one it began on settles on the
page nearest the middle of the screen, measured where a flick would have
carried it (`glideDistance`, the strip's own slide), and a short one still
turns one. Measured at 40% with three pages on screen: a slow 650px drag
settled on the page nearest the middle as it was let go, a quick 180px flick
went three past it, a 60px drag turned one, each landing dead centre.

**One page is the default** (`spread`: one, two, or *Fit*, two when there is
room). It is stored under a new key: the setting was `sideBySide` with *when
there is room* as its default for a day, and since every save writes the whole
set, every device that changed anything wrote that default as though chosen.

**The gear is pictures** (`ReaderSettings.tsx`), asked for "in the pursuit of
having it be as intuitive as possible": every choice a tile with a drawn
picture (`Icons.tsx`: a strip, an open book, one page, two, a screen fitting
them, arrows for the reading direction, a wand for *Auto*, a chain of two
pages for *Endless*) and a word or two, chosen ones filled in the accent like
the hide choices. What a choice does in full is its tooltip and its accessible
name, not a paragraph on the panel; the hide countdowns are an icon and a row
of numbers, *Never* drawn as ∞; the scrollbar and drag switches are tiles. Only
what applies shows: *Endless* in Scroll, the page choices in Pages, *Shift* only
while two pages are side by side.

**Which pages pair** (`page-layout.ts`, no imports, asserted by
`manga-check`): a wide page is a spread already and is alone, the page after
one starts a new pair (as the printed sheet does), and the first page is alone
from the first unless the pictures say otherwise. They are read by
`page-analysis.ts`, one page at a time at 96px tall: shape, colour, and the
brightness down each edge. Where a picture is drawn across the gutter, the two
inner edges match (`seamJoined`, which ignores a plain margin, white or black,
since nearly every page has one), so each way of pairing is scored by the
joined seams it keeps together against those it splits (`chooseFirstAlone`),
and a tie pairs from the first page. **Pages paired wrong? Move along one** in the
gear shifts them by a page for that chapter, for what the edges cannot see. A
layout that changes as pages are read (a wide page found, the pairs moving) puts
you back on your page in a layout effect, as a width change always did.

**A scanlation group's own pages are alone** (`apartPages`, 2026-11-12),
reported as two facing pages of *MMO! Jiyuu ni Game wo* chapter 1.2 on two
sheets. Its first image is Thunder Scans' "WARNING" notice, so pairing from it
put every page after it one out; the edges where the two pages meet differ by
60 of 255, so no seam rescued it. What gives such a page away is its size: a
chapter's own pages come from one scan at one size, and that chapter is 25
pages of 1360×1920 between a 1500×2100 notice and a 1419×1463 credits page.
*The Duke's Chef* (36 of 1127×1600, one odd page each end), *The Best Noble In
Another World* and *Skill Lender's Retrieving* look the same; *Noble
Reincarnation* is 49 pages of one size. So a page more than 3% off the size
most pages share (where at least three in five, and four pages, share one) is
alone like a spread, and pairing starts again after it, with "first alone" and
*Move along one* about the first page of the book. A chapter whose pages all
differ sets nothing apart. `analysePage` now keeps each page's pixel size. In
the pane at 375×812, two side by side: notice alone, then 2+3, 4+5, 6+7, and
the credits alone.

**Or stacked onto a page** (`stackedPages`, the same day): chapter 12.1 of the
same series puts the notice and the first page in one 1363×4872 image, and the
last page and the credits in one 1363×3326, against 1363×1920 pages. A first
image at the page width and over 15% taller keeps its bottom, a page tall, and
a last one its top: pages mode shows that part as the page (`object-fit:
cover` on the page's own box) and pairs it as the page it is (`asBookPages`,
which also cuts its edges to that part). **The rest is kept on a sheet of its
own** (`creditSheet`): the notice before the first page, the credits after
the last, because people want to know who translated a chapter (asked for the
same day, after the first version cut it off). Neither carries `data-page`,
so the counter, the jumps and the end of a chapter go by the pages, and a
chapter opened from its start (or by Next) opens on the notice, as it did
before (`placeY`). Scroll mode shows the whole image. In the pane, 12.1 read
notice, [1], [2,3] … [12,13], credits, and Next opened 12.2 at its notice.

**Cut with a box, not `object-fit`** (`cropped`). The first version set
`aspect-ratio` and `object-fit: cover` on the `<img>`, and on the iPhone page
13 was drawn whole at its own tall shape, credits and all, with page 12 shrunk
beside it to match; Chrome had drawn it right. Each part is now a `div` of the
part's shape that hides its overflow (`.manga-page-crop`), with the whole
picture inside at full width pinned to its top or bottom. Measured in the pane
at 375×812, two side by side: page 13 a 188×264 box the same size as page 12,
the credits sheet full width (375×387), the notice 351×760 showing exactly the
top 0.61 of its picture. And `analysePage` now reads the size first and keeps
it whatever else fails, colour unknown (NaN, not black and white) where it
could not be read, and pages mode reads the first and last pages before the
rest, so a stacked end is laid out at once rather than once every page is read.
**Not verified**: how Safari draws the box, which needs the phone.

**A tall notice is not always a page with a notice on it** (`typicalLook`,
`PAGE_LIKE`). Chapters 2.1, 2.2 and 13.1 of the same series, from a smaller
scan, open with an 800×1734 "WARNING" before pages of 800×1127: the page
width and taller, so its bottom was cut out as "page 1" and paired with the
title page. Each page's reading now keeps every row of its small copy
(`PageInfo.rows`, brightness and colour), and the part to be kept must look
like the chapter's pages: brightness apart over 255 plus twice the colour
apart, at most 0.45. Over every such image in the series a real page part was
0.07 to 0.32 away and a part of the notice 0.65. One not read is cut by size.

**And the edges are averaged, not sampled** (`sideEdge` in
`page-analysis.ts`, `SEAM_INK`, `inkShare`). The left and right were read by
handing the browser a column one pixel wide to resize to 48, which came back
as 48 single pixels: a white margin with a panel border crossing it read as a
picture, and two of those matched across a gutter by being white in the same
places. 13.1 was paired one page out on such a "seam" (6|7: 6% and 8% inked).
The sides are now read 4 pixels deep at full size and each of the 48 samples
is the average of its stretch. A seam counts only where a quarter of each edge
is darker than paper (200), and a margin is paper by being under a tenth
inked and light, art by being over 15% inked, not by its spread: 13.1's
margins are flecked by the scan and did not read as paper before. With both,
13.1 is decided by its margins (pages 4, 5 and 11), and the rest stand:
checked with the reader's own functions on MMO! 1.2, 5.1, 11.2, 12.1, 12.2 and
13.1 and *Tsuihousareru* 30.1, and in the pane at 375×812 on 12.1 and 13.1:
the notice, the title page, 3+4 … 11+12, the credits. The top and bottom are
still read by `line`, which `cutsCarryOn` was measured on.

**A page missing from the scan, and From here** (`ChapterPairing`,
`shiftHere`). Scanlations drop pages: lined up by picture against Thunder's,
Reset's chapters 7.2 and 8.1 of *MMO!* each lack a page and 10.1 its title
page. One missing page puts every pair after it one page out, and **Move along
one** fixes those by breaking the ones before. So the gear has **From here**,
past the first pair: the page showing goes on its own (a single in
`pairPages`, as a page set apart is) and the pairing after it moves along by
one; pressed on such a page, it goes back. Finding the gap by itself was
tried and left out: the margins tell the side of the book for two or three
pages a chapter, and in Reset's 8.1 the gap could have been anywhere in four
pages between the two that did. Both fixes, the whole-chapter one and these,
are kept per chapter on the device (`manga.reader.pairing`, the last 200), as
a choice rather than a toggle, so a change in what the reader decides by
itself does not turn a kept fix around; a whole-chapter move clears the pages
put on their own. In the pane at 375×812 on Reset's 8.1: Shift, then From here
on 9+10, gave 1 | 2 | 3+4 | 5+6 | 7+8 | 9 | 10+11 | 12+13 | 14+15 and the
credits, with page 9 left in the middle of the screen; it was still so after a
reload, and pressing again undid it.

**Pages shrunk by Automatic keep their real size** (`original-size.ts`,
`x-original-size`). Pairing tells a notice from a page by its size, and
Automatic picks each page's size as the connection allows: *Isekai Ni
Kitakedo* chapter 3 came to the phone as 44 pages as they were, 34
recompressed and 10 shrunk to 900 wide, and the ten were set apart, alone in
the middle of the chapter. The server now says the size it shrank a copy from
(`compress` returns it, both page routes send it), the reader keeps it with the
blob and its object URL, a saved copy keeps it as a header, and `analysePage`
reports that size while reading pixels at the size that came. Verified in the
pane with every third page asked for at "smallest": no page alone.

**Unknown, the fold is white** (`DEFAULT_MARGINS`, asked for as "look for the
white fold"). A series nobody had taught its side paired from the first page,
which is the outer side's answer, and *Isekai Ni Kitakedo* chapter 4 came out
one page off on that until **Shift** taught it; 21 of its 39 pages have paper
down one edge, every one agreeing with the inner pairing. The inner side is the
printed convention, the art kept out of the binding, and every picture drawn
across a gutter found in a survey of eight series agreed (*MMO!* 11.2, *The
Duke's Chef* 27 and 28). So unknown is now inner, still only where a chapter's
margins clearly say (`MARGIN_DECIDES`). *Tsuihousareru* keeps its margins
outside and is set so. Three rules came with it, from the same request:

- **A picture across the fold decides first, and teaches** (`seamsDecide`).
  The first chapter of a series with no side that has one teaches the series
  its side, as Shift does, once every page is read. Verified in the pane on
  *The Duke's Chef* 27 with the save blocked: 5+6 together, and "inner" sent.
- **Its halves cast no margin votes**: drawn at the fold by design, they
  would count against the very pairing the picture proves (`marginScores`).
- **A gradient or flat tone at an edge is neither paper nor drawing**
  (`TONE_DETAIL`, `leftDetail`/`rightDetail`): the reading keeps, per side
  edge, how much the pixels vary within each of its 48 stretches. Over 155
  inked side edges in six chapters, credit pages, black bleeds and flat colour
  backgrounds were 0 to 2.0, drawn edges 2.7 and up (median 21.7), including
  those that averaged as smoothly as a gradient; the line is 2.5. Such an edge
  says nothing about the fold and cannot make a spread with the page beside
  it. Screentone, being dots, counts as drawing.

Checked with the reader's own functions, side unknown: *Isekai* 3, 4 and 6
inner, 4 giving 24+25; *MMO!* 12.1, 13.1 and 1.2 as fixed by hand, 11.2 and
5.1 by their spreads; *The Duke's Chef* 27 and 28 by theirs.

**A banner on a page, after a notice** (`stackedPages`, the same day). *The
Duke's Chef* 28 opens with a 1500×2100 "WARNING", then page 2 with a slim "read
at en-thunderscans.com" banner on top: 1127×1835 against pages of 1127×1600,
14.7% taller. Only the very first image was looked at, and only one over 15%
taller, so page 2 was taken for a notice and 2 and 3 were left on their own.
The search now passes over up to two of the group's own pages of another size
at either end, stopping at the first page-sized image, and `STACKED_TALLER` is
5%: what keeps a merely tall page from being cut is `PAGE_LIKE`, not the
height. The banner gets a sheet of its own beside its page wherever that page
is (the render places each `creditSheet` by its page, no longer only before
the first image and after the last). In the pane at 375×812: 1 (the notice),
the banner, 2+3, 4+5.

**The pairing waits while a finger is on the page** (`moving`,
`stillAgain`). Reported as the pull going on while dragging. The pull itself
already stood down while a finger was down; what moved was a change of
pairing, as the pages are read one by one in the background, putting you back
on your page mid-drag. Now while a finger, a mouse drag or the slide after
one is moving the page, the pairing on screen is kept, and a new one is laid
out once nothing is (asked after letting go and every 120ms until then).
Touching also stops the slide outright, which only the pointer's handler did
before. In the pane, a synthetic finger held on the page while **Shift**
changed the pairing: no pixel moved and the old pairing stayed until it lifted,
then the new one was laid out.

**And which edge keeps its margin, per series** (`Series.pageMargins`,
`marginScores`). 12.1 pairs 2+3 and 12+13, reported, and nothing above says
so: no picture crosses a gutter, and a page alone first is not the default. A
page with plain paper down one edge and a picture off the other says which
side of the book it was on, once you know which edge a series keeps plain:
in MMO the inner one (3, 5, 7 and 11 plain on the right, 4 and 6 on the left,
read right to left), but in *Tsuihousareru Tabi ni* 30.1, also Thunder Scans,
the outer one, where its printed page numbers sit (7 at the outer edge of
image 9, 8 of image 10, which face each other). It depends on the raws, and
the margins are about 8% wide in both, so nothing in the pictures tells the
two apart. So the side is stored per series on the PC, comes with the page
list (and is kept on the device for saved chapters), and decides pairing when
no picture across a gutter does and it gives one pairing at least 3 more
pages that agree (`MARGIN_DECIDES`). **Move along one** teaches it
(`learnMargins`): pressed on a chapter whose margins say clearly which pairing
is which, it stores the side that makes them agree with the pairing asked for
(`PUT /api/manga/:id/page-margins`), so the series' other chapters follow.
MMO was set to inner and *Tsuihousareru* to outer by hand. Measured with the
side unknown, the evidence is strong where it exists: *Maken Tsukai* 19, *The
Duke's Chef* 27 and *Noble Reincarnation* 42 lean 15 to 21 one way. In the
pane at 375×812, two side by side: 12.1 paired [1], [2,3] … [12,13] with the
first image showing its bottom and the last its top, and 1.2 kept 4+5.

**Switching by itself** asks the series' **tags first** (`formatFromTags`,
added the same evening on Blake's word): Long Strip or Webtoon is a strip
whatever else is said, and Manhwa or Manhua a strip unless it says Manga too;
Full Color decides nothing. The chapter list passes the library's tags and a
series' page its source's genres, so on most series it is decided as the
chapter opens, before a page arrives. The offline shelf has none.

**Manga only leans** (`leanFromTags`, 2026-11-12): a series tagged Manga or
4-Koma opens as pages, and its first six pictures are still asked, and they
win. Manga settled it until *Houfuku no Ansatsu Ningyou* opened as pages:
MangaFire gives the type Manga to nearly every Japanese series, including ones
drawn as a webtoon, and that one is 106 page-shaped colour slices a chapter
whose cuts (where not blank paper) differ by 3.6 to 9.8 of 255, a strip by
`cutsCarryOn`. Where the pictures say nothing (colour pages), the lean stands.
Measured the same way on three real manga tagged Manga (*Noble Reincarnation*,
*Skill Lender's Retrieving*, *Maken Tsukai*, the closest call when the rule
was set): at most one cut in five under 13, so all three stay books. What was
remembered per series moved to `manga.reader.formats.2`: from the old list
only strips are believed, so a series it remembered as pages is asked again
once. In the pane at 375×812 with writes faked, *Houfuku* opened as pages and
turned to a strip within a second, and kept it.

Only with no telling tag are the pictures read: the first six pages of a series
it has not seen (`contentKind`). Mostly tall slices are a strip; so are cuts the
picture carries on across (`cutsCarryOn`, also asked for that evening: at three
cuts in four or more that are not white paper meeting white paper, the line of
pixels either side differs by under 13 of 255); page-shaped and mostly black
and white is a book; page-shaped and coloured says nothing, since a manga's
first pages are often colour, and the reader is left as it is.

**The edges are the page's own outermost lines at full size**
(`page-analysis.ts`, a crop of one row or column each), not the edge of the
96px copy the colour is read from. The cut check first ran on the small copy
and missed both webtoons it was tried on, because a "row" there is a band 15 to
150 pixels deep. Measured at full size across the first seven images: Eleceed
0, 0, 11 and Paladin Dad 2 to 5 at every cut; three manga 5 to 244, the closest
*Maken Tsukai*, one cut in four under 13. What it
found is kept per series (`rememberFormat`, the last 200), so the next chapter
opens right at once and is not looked at again; picking Scroll or Pages while
it is on is kept for that series the same way. Measured on the running app:
*Skill Lender's Retrieving*, black-and-white pages with a colour spread first,
went to Pages; Eleceed, slices at 0.04 wide to tall, stayed a strip.

**Carrying on** (scroll mode; since 2026-11-12 every chapter carried on from
stays, see **Chapters either side, tried and taken back** below): once a chapter is read to its end
(`reachedTheEnd`, what makes Next finish it), it is finished as Next would
finish it (`onFinished`, so the read is recorded and the host opens the next)
and the next chapter opens **below** it. The one just read stays above, its
pictures handed over rather than fetched again (`handedOff`, so the loader does
not revoke them), and the chapters behind and this one are one keyed list, so
the finished chapter's `<img>`s are the same elements before and after and are
not decoded again. One stays behind (`KEEP_BEHIND`, two until the crash
below); older ones go off the top. It stops, leaving the ordinary buttons, where Next would ask (a hole of
a whole chapter) and while any page is missing. The controls stay down, and the
"asking the source" line sits inside the new chapter, since anything above it
would push the page you are reading.

**It killed the page on an iPhone, by pixels, not bytes.** Reported as
"something weird" after a long Endless run of *Divine Beast Kindergarten*; the
server's log showed two fresh sessions 13 seconds apart at the moment chapter
65 carried on into 66, then the reload reopening 65. Its pages are 200KB JPEGs
of 800×3565: 8MB a chapter to fetch and **624MB a chapter once decoded**, and
with two finished chapters above the one being read Safari held close to 2GB
of pictures. Three changes:

- **Pages far from the screen let go of their pixels** (`far-pages.ts`, scroll
  mode only). Past three screens away a drawn page is given its own shape as an
  `aspect-ratio` and its picture swapped for a one-pixel blank; within two it
  gets it back, a decode from the blob still in memory rather than a fetch. The
  shape keeps it exactly as tall, so nothing moves. Done to the DOM beside
  React, which sets `src` only when a page's URL changes. Passes run on scroll
  (at most every 250ms), on a resize and as a page loads; no timer. Pictures
  held now follow the screen, not the number of chapters.
- **One finished chapter above, not two.**
- **The chapter to reopen after a reload is written as it opens**
  (`rememberOpen` in `openChapter`), not in the effect after, because the page
  is likeliest to die exactly then.

Verified in the browser pane, writes blocked: at the top of chapter 66 (42
pages, a 254,459px strip) 41 pages were released and the strip's height did not
change; jumped to the middle, the two pages on screen were drawn and the page in
view stayed at the same pixel; carrying on 66 → 67 → 68 left one chapter above
each time, 83 of 88 pages released, and the reload record named 68.
**Not verified**: memory on an iPhone itself.

**It died again, on the same series, at the same moment** (2026-11-11): 79
carrying on into 80, the page gone 2.5 seconds after 80's page list was asked
for. What happens in those seconds was in the log, and it was not pictures:
finishing 79 sent the read (`POST /api/manga/journal`), which announces `all`,
so every screen hidden under the reader refetched and drew again, the
library's megabyte of JSON and nine hundred tiles among them, on top of two
chapters of pictures and the next one starting. Two changes:

- **While a reader takes the screen, refetches wait** (`holdUpdates` in core's
  `live.ts`, taken by `useTakeScreen`). What was announced meanwhile is kept,
  and closing the reader refetches once with all of it. Nothing hidden needs
  to be current until it is shown, and the reader itself reads nothing from
  the change stream. Verified in the browser pane with writes faked: a
  settings change announced with a chapter open fetched nothing; closing it
  fetched the chapter list, the library and the rest, once.
- **Pages are let go of at two screens away and taken back at one and a
  half**, from three and two.
- **The new chapter no longer draws the old one's pages for a render**
  (`owner` in `Reader.tsx`). The page list is cleared by the loader's effect,
  which runs after the render in which the chapter changed, so in that render
  the new chapter's strip drew every page of the chapter just finished, as new
  `<img>`s, below the copy carried above it. Reported as the start of chapter
  82 looking squished tall, which is what the first page of the chapter before
  looks like for an instant in a slot being laid out. `urls` and `total` read
  as empty until the loader has started on the chapter being shown. Not seen
  here: the pane was hidden, which lays out no pages, so Endless never reaches
  an end to carry on from.

**Then: "when something loaded, it shot me forwards", the chapter number
changing before the chapter, and scrolling back up** (2026-11-12):

- **Nothing above you moves you** (`holdStill` in `Reader.tsx`). Safari has
  no scroll anchoring, so anything above the screen changing height moves
  the page being read: a placeholder giving way to a picture with no size yet,
  a picture arriving, a chapter taken off the top. The page under the read
  line is remembered by its place in the *document* (its top plus the scroll),
  which scrolling leaves alone and a change above it does not; after every
  render and every picture that loads, if it moved, the window moves by as
  much. `overflow-anchor: none` while the reader is open, so Chrome's own
  anchoring does not correct a second time. It replaced `keepInPlace`, which
  covered only a chapter taken off the top. Off in pages mode and while
  returning to a saved place. **Never held on a page still coming**
  (`.manga-page-waiting`, 2026-11-24): the line fell on page 2's placeholder
  as a chapter opened, page 1 arrived above it, the window followed the
  placeholder down, the next was taken, and chapter 54 of *Archmage
  Curriculum*, opened at its top, was at page 87 of 92 two seconds later.
  Reported as chapters on the desktop starting midway; reproduced in the pane
  at 1024×768 (a chapter kept in the Local collection, whose pages arrive
  fast), and after the fix one opened stayed at page 1 of 96 with every page
  in.
- **The number at the top follows the chapter you are in**: first by asking
  which block was under the read line, the same day replaced by what follows,
  where the chapter being read *is* that one.

**Chapters either side, tried and taken back** (2026-11-12). Asked for as the
number at the top being the chapter you are in, scrolling back up loading the
chapter before and dropping the one below, and nothing loading before halfway.
Built as a window of chapters loaded and dropped either side of the one under
the read line, and taken out the same day on two reports: pressing Next booted
you back to the chapter before (the new chapter had no pages yet, the one
before was loaded above it, and `holdStill` latched onto that), and scrolling
felt wrong. Every chapter added or taken away above you is a scroll put back by
hand, and on an iPhone a scroll put back also stops a flick dead. Asked
instead: the old Endless, keeping the space and letting go of the pictures.

- **The chapters above keep their space for the whole session** (`Carried`,
  no `KEEP_BEHIND`). Nothing above you is ever taken away, so nothing has to be
  put back.
- **One far from the screen rests** (`rest`, past `REST_SCREENS`, 4): each
  page becomes a `.manga-page-rest` blank of exactly the size it was drawn at,
  and its picture and bytes are let go. Within `WAKE_SCREENS` (2) it wakes: its
  pages (`paths`) are asked for again, from this device's saved copy or the
  PC's cache, and drawn into the same space. Pictures held follow the screen,
  not how far you have read; `far-pages.ts` still lets go of single pages
  nearer than that.
- **The number at the top is the chapter under the read line** (`viewing`,
  `behindInView`): scrolled back up into a chapter above, it and the counter
  say that one.
- **The next chapter is fetched onto the device from halfway** (`holdFromHalfway`),
  or from the start of a chapter under four screens: `holdNext` used to start
  the moment a chapter's pages were in. What the PC fetches and keeps is as it
  was. Carrying on itself still happens at the end of the chapter.
- **`holdStill` finds its page by halving** (`takeAnchor`), since a long session
  is thousands of pages and it runs as you scroll.
- **The opening screens no longer wait for the read to reach the server** before
  moving on (`logRead` is written down at once and sent in the background), or
  a slow connection holds up the next chapter.

- **The arrows go between the chapters on screen** (`goNext`, `goPrevious`),
  asked for as Next scrolling to the next chapter in Endless. Next from the
  chapter being read carries on into the next one (`carryOn`, as reaching the
  end does) and goes down to its start; from the end it finishes this one, from
  partway it only moves, as Next always has. From a chapter kept above, Next
  and Previous go to the start of the one after or before it, and Previous
  from the chapter being read goes up to the one kept above. The end-of-chapter
  button does what Next does. A chapter left by Next before all its pages came
  has the rest fetched into it, so scrolling back finds them. **Going down to
  it is a jump to its first page** (`returning`, as a saved place is), which
  waits for the page: scrolling at once, the first version, went nowhere,
  since a chapter with no pages yet has no height and the scroll stopped at the
  foot of the one before. Reported as Next booting you back on first load and
  working once both chapters were in.

- **The gear's Refresh lets go of the chapters above** (`clearAbove`, in
  Reset's place, asked for to get rid of the previous chapters): they go, and
  you stay where you are in this one, or go to its start from one of them.
  Reset put brightness and size back; the sliders do that by hand.

- **Next in pages mode starts the next chapter on its first sheet**
  (2026-11-12, reported twice as Next landing on about page 19 of 24). Not
  reproducible here (a hidden pane lays out no pages), so the three ways the
  last chapter's place could reach the new one are all closed in the chapter
  change: a page turn's landing still to come (`landing`, cancelled, and any
  smooth scroll stopped), the put-back after a re-layout using the place
  measured in the chapter before (`lastPlace` now carries its chapter), and a
  carry-on mark nothing came of (`seamless` is a time, `carrying()` good for
  ten seconds). And a chapter not being returned to is headed for its first
  sheet as a jump is (`returning`), whatever the snapping does as it fills in.
- **In pages mode the page you are on is the one in the middle of the screen**
  (`where`, from `sheetAt`), reported as the bottom bar not hopping pages. The
  read line near the top is a strip's question: a sheet is centred with the
  foot of the one before showing above it, so the line fell on that one, the
  counter and the place kept were a page behind, and a re-layout put you back
  on it. A hop from the bar also lifts the snapping for the jump and puts it
  back 120ms later (`landing`), as a drag does. At the very top it is the
  first page, as at the foot it is the last.
- **That was not it: in pages mode a page not drawn yet had no size**
  (`pageShape`). Reported again (Next to page 26 of 29, and every hop but
  page 1 going there) and then reproduced in the browser pane at 375×812,
  which lays pages mode out because a sheet is sized by the screen: sheets 17
  to 31 were 0px tall. Pages load as you come near them, so on a phone most of
  a chapter was flat, a hop was worked out over flat pages and moved as they
  filled, and anything past the last drawn page landed on the same spot. Each
  page is now the screen's height, at its own width once read (`aspects`)
  and the chapter's typical shape before, narrowed to fit as a drawn one is.
  After: no flat sheets, hops to 10, 30 and 15 landed on 10, 30 and 15, and
  hops in the chapter Next opened landed too.
- **And a hop is `scrollIntoView` on the sheet, with the snapping left on**
  (`jumpTo`). Next worked after the above and hops from the bar still went
  back to the page you were on, on the iPhone only: Safari keeps which sheet
  it is snapped to and puts you back on it after a change to the page, and
  lifting the snapping for 120ms around a `scrollTo` (the try before) can put
  it back before the jump has reached a phone's screen. The place is the
  target at once (`lastPlace`), and the sheet is looked at again at 500ms and
  1100ms and gone to once more if it moved, unless the screen was touched
  since (`lastTouch`). In the pane at 375×812 hops to 12, 40, 3 and 25 landed
  and stayed; Safari's own snapping cannot be checked here.
- **Pages mode finishes a chapter by the strip's rule too** (`endInSight`):
  the last sheet on screen, or under a tenth of the chapter left and under two
  and a half screens, which with a sheet to a screen is the last two or so.
  It had only the first, so a chapter left from its second-to-last page, or
  wherever the counter misjudged, was never recorded: chapters 58 and 61 of
  *The Best Noble In Another World* went that way, found in the server's log
  (no read sent as each was left) and marked read by hand. Every page has its
  size before it loads in pages mode, so it does not wait for them. At 375×812
  on a 47-page chapter, Next finished it from page 45 and not from 44.
- **No scroll snapping at all now: a slight pull instead** (`magnet.ts`,
  2026-11-12, asked for as "slight magnetism instead of being forceful about
  it"). The browser's mandatory snapping was behind most of the bugs above:
  Safari remembers which sheet it is snapped to and puts you back on it after
  any change, so every way of moving the screen (a hop, a page turn, a drag, a
  chapter change) had to lift the snapping and put it back around itself, and
  those timings were what broke. Now the screen scrolls freely, and once it
  has been still for 160ms (`MAGNET_WAIT_MS`) with no finger down and no drag,
  slide or jump under way, a sheet whose middle is within a fifth of a page of
  the screen's middle is slid the rest of the way (`magnetTarget`, asserted by
  `manga-check`). Further off, it leaves the screen alone. **It pulls forwards
  further than back**: a sheet behind the way you were scrolling pulls only
  from 30% of that, or a mouse wheel's 100px notch would be slid straight
  back. A slide that does not run (a pane not drawing) is finished by hand at
  700ms unless the screen was touched since. The keys, hops and Next go
  exactly to a sheet's middle, so the pull has nothing to do after them. In
  the pane at 375×812 on a 56-page chapter: stopped 80px short going down,
  slid on; 60px past, stayed; 20px past, slid back; halfway, stayed; hops to
  20, 40, 5 and 30 landed dead centre and stayed; the arrow keys turned one
  sheet each; Next opened the next chapter at its first page. **Not verified**:
  how the pull feels under a finger on an iPhone.
- **And a finger's scroll lands on a page by itself** (`settle.ts`, the same
  day, asked for as changing "the friction of the scroll to get the page near
  the center of the screen": more when a slow scroll would carry past, less
  when a short flick would fall short). The pull above was not seen on the
  phone, and could not do this anyway: the browser's momentum cannot be told
  where to stop. So in pages mode the reader takes the finger over (a
  non-passive `touchmove` on the window, cancelled from the first move, as
  iOS needs), the page follows it, and letting go hands its speed to
  `settleFrom`. The target is the page nearest where the same flick would
  have stopped at iOS's own deceleration, of the pages ahead it can reach.
  **The slide is friction and only friction** (`settlePlan`): it starts at
  the release speed and slows at an even rate, x = d(1 − (1 − t/T)²) with
  T = 2d/v, so only the rate is chosen, raised to stop short or lowered to
  reach. It never goes faster than it was thrown, which `manga-check`
  samples. That is the second version: the first was a cubic that, for a
  flick too weak to reach the page, sped up on the way, reported as jittery
  on short flicks with "change friction and not speed things up". Lowered
  friction is bounded by time: a page needing longer than `MAX_MS` (2s) is
  out of reach, and a flick reaching nothing ahead (under about 0.5px/ms for
  a whole page), or a release under 0.3px/ms, settles on whichever page is
  nearest, eased from rest. The finger's speed is read from the events' own
  timestamps, not the handler's clock. A
  sideways swipe turns a page; two fingers, a zoomed-in page and the
  controls are left to the browser. A mouse drag in pages mode lands the
  same way, and the pull is left for the wheel and the scrollbar. In the
  pane at 375×812 with synthetic touches, sheets 537px apart: a 60px flick
  at 1px/ms and a slow 150px scroll each came to rest on the next page's
  middle, a 4px/ms flick crossed three, a flick up went back one, a slow
  300px drag went on and a 200px one went back, a sideways swipe turned one
  each way. After the friction rework, flicks at 0.75, 1.25 and 2.5px/ms
  each began at or under the finger's speed, only slowed, and came to rest on
  a page's middle; one at 0.3px/ms eased back onto the page it left.
  **Not verified**: how it feels on an iPhone.
- **Nothing moves the page by itself any more** (2026-11-24), asked for as
  turning the magnetism off while a finger is on the page, "so I can make
  micro adjustments", and as the scroll changing friction "not doing
  adjustments itself". Three changes. A release too slow to be a flick
  (under 0.3px/ms), or one with no page in reach, is no longer settled on the
  nearest page from rest: it slides on with the strip's own momentum and stops
  where it stops (`settleTarget` returns null, `startGlide`). Friction may be
  raised only threefold (`MORE_FRICTION`), so a gentle flick is not stopped
  dead on a page just ahead. The pull (`magnet.ts`) acts only after a wheel or
  the window's scrollbar, never after a finger or a mouse drag (`handAt`
  against the last wheel), and from a tenth of the page, not a fifth. And
  touching stops a page turn's smooth scroll and its landing timer
  (`stopTurning`), which went on under the finger before.
- **The finger is followed from where it began, never by reading the page
  back** (2026-11-24). Reported from the iPhone straight after the above: with
  the thumb kept down, the page moved less than the thumb and stuttered. Each
  move had scrolled by the step since the last, from `window.scrollY` read
  back; an iPhone can report the position set a moment ago a frame late, and
  touches come faster than frames, so a step written over a stale reading
  undid the one before. Now the page is put at where it was when the scroll
  began plus how far the finger has gone (`base`, `origin`), moved along at the
  top and bottom so turning back answers at once. The slide after letting go
  (`startGlide`) had the same weakness: it took a reading a frame late as
  something else having moved the page and threw that frame's distance away,
  so a reading equal to the frame before's is believed now (`prev`). Verified
  in the pane with `scrollY` made to report 16ms late: a 300px drag moved the
  page 294px (the 6px before a scroll is decided) and slides never stepped
  backwards. **Not verified**: the iPhone itself.
- **And the slide after letting go is drawn to the fraction** (2026-11-24),
  reported next as many stutters on a slow flick and one short one on a fast
  flick. WebKit keeps scroll positions in whole CSS pixels (three device
  pixels on an iPhone), so a slide slowing down went a pixel, a pause, a
  pixel, and a slow flick is mostly slowing down. In pages mode `placeAt`
  scrolls to the whole pixel and moves the strip by the rest with a
  transform, cleared when the slide ends or is stopped; the strip carries
  `will-change: transform` so the layer is not made at each flick. And the
  page counter is not measured while a finger, a drag or a slide moves the
  page, since a new page number redraws the reader mid-slide (the one short
  stutter); it is measured once the page is at rest. Verified in the pane: the
  position seen went up by fractions, never back, and ended on the page with
  no transform left. **Not verified**: the iPhone.
- **Reading pages waits for the page to be at rest** (2026-11-24), for
  hitches reported as "not very reproducible": `usePageInfo` decodes each
  page, reads its pixels and redraws the reader as pages arrive, on the main
  thread, so a hitch fell wherever a page happened to land. It now starts
  nothing and hands nothing over while a finger, a drag or a slide is moving
  the page (`busy`), asking again every 150ms.

Verified in the browser pane, writes faked: Refresh after carrying on left
only the chapter being read, and greyed itself; Next from 79 kept 79 above and
opened 80 below it; Next and Previous then moved between the two without
reopening anything. **Not verified**: scrolling through a session, which a
hidden pane cannot do (it lays out no pages), and anything on a phone.

**Not verified**: memory on an iPhone, again; the server's log is the only
witness to a crash there.

**Taking a chapter off the top moved Chrome a chapter up.** The first version
scrolled back by the removed chapter's height, which is right in Safari and
double in Chrome, whose scroll anchoring already keeps what you are looking at
in place when something above it goes. Now the chapter just finished is
measured before and after (`keepInPlace`) and the page moves by whatever it
actually moved. Measured: before, the divider under the chapter being read went
from 561px to 28,581px down the screen; after, 561 to 561, three times running.
(History: `keepInPlace` is gone. `holdStill` replaced it on 2026-11-12, and
since "Chapters either side, tried and taken back" nothing is taken off the top
at all.)

Verified in the browser pane with every write answered by a fake ok and this
browser's storage put back after, so nothing real changed: two pages at
1024×768 (a colour spread alone, then 2–3, right to left), one at 375×812 and
two at 812×375, on the same page each time; the arrow keys; switching by
itself both ways; and carrying on through four chapters with the counter, the
chapter number and the read following. **Not verified**: snapping by touch on a
phone, and how the pairing does across many real books (only the scoring rules
are asserted).

#### Smaller pictures (2026-11-11)

Asked for as compression with "options for downloads on device, local
collection, and normal reading", to save space and to read better on weak
WiFi. **The PC makes the smaller copies** (`server/compress.ts`), because the
connection is most of the point and a picture shrunk on the phone has already
crossed it. A page route asked for `q=smaller` or `q=smallest` sends one; the
archive keeps one when its setting says so.

**sharp** (libvips) is the one dependency added for it, 0.35.5, about 29MB on
disk. It is prebuilt for Windows, macOS and Linux on x64 and arm64, musl and
Docker included, so it keeps the every-platform rule, and the lockfile carries
every platform's build. It is imported on first use; one that will not load
leaves every page as it came, and the collection card says so.

| level | | a 600KB WebP strip | a 200KB JPEG |
| --- | --- | --- | --- |
| Smaller | up to 1200px wide, WebP 80 | about 290KB | about the same |
| Smallest | up to 900px wide, WebP 60 | about 200KB | about 140KB |

Measured on this PC's cache, about 250ms a page. Four rules:

- **A copy that is not smaller is not sent**: an already-small JPEG re-encoded
  can come out bigger, and goes as it came.
- **WebP stops at 16383px a side**, so a taller strip is JPEG (mozjpeg); a GIF
  is left alone, since it may move.
- **Two at a time, two threads each, no libvips cache**, so a chapter asked for
  at once on a gaming PC is a small thing. Copies made are remembered, up to
  48MB in memory (`compressCached`), so a revisit or a second device does not
  pay again; the page cache and archive keep what they had.
- **Made from whatever copy the route found**, archive, cache or source, and
  never written in its place.

**Three settings, in three places:**

- **Reading**, per device, in the gear's More (`quality.ts`, `QualityChoice`):
  **Auto** (the default), Full, Smaller, Smallest. Auto measures how fast pages
  arrive: each page over 60KB, its size over the time it spent travelling (the
  server sends `x-made-in`, how long it spent first, a slow site included, which
  is taken off) times how many were going at once, smoothed. Full at 1.5MB/s or
  more, Smaller from 400KB/s, Smallest below. Its last reading is kept for half
  an hour, so a reload on weak WiFi starts small. Every page fetch counts,
  downloads included, through `fetchPage`.
- **Saving to the device**, per device, on Downloads: Full, Smaller or Smallest
  for chapters saved from then on. Saved under the page's own address whatever
  size it came at, so the reader finds it.
- **The Local collection**, the host's (`Store.archiveQuality`), on the
  collection's card: applied to each page as it is kept, read per page so a
  change takes effect at the next one. Lossy for good for those pages, and the
  card says so; chapters kept already stay as they are. Hidden on a friend's
  copy, whose collection is the host's.

Verified: `manga-check` asserts the speed arithmetic and the compressor (a
noisy 5.8MB PNG to a 1.3MB WebP, smallest smaller again, a wide page brought
to 900px, a 20000px strip as JPEG, a PNG WebP cannot beat sent as it was, a GIF
and a non-picture untouched).

#### The gear, and what a web app cannot do from it

`ReaderSettings.tsx`, shaped like the panel in the old app: sliders, then Reset
and More, with the two countdowns behind More.

- **Pages fit the screen's width**, with no cap. The 900px column they had was a
  reading measure, and around a webtoon it is the app showing through. The page
  width slider (40–100%) narrows it for a monitor where full width is a metre
  tall, and the place is kept across the change: taken before, put back in a
  layout effect after, so the jump is never painted. Verified: page 4 held at
  the read line from 375px wide to 225px.
- **Brightness dims the pages; it does not touch the screen.** A web app cannot
  set an iPhone's brightness, so the slider is a black veil over the pages and
  under the controls, and says what it is rather than posing as Control
  Centre. The old app's rotation lock is left out for the same reason:
  `screen.orientation.lock` does not exist on iOS.
- **Two countdowns, each with Never**: one for when a chapter opens, one for
  after a tap brings the controls back. They are different moments — arriving,
  when a glance at the number is all you want, and reaching for a control, when
  you may want it to stay — so one number would make one of them wrong. Which
  one is running is a ref (`phase`); touching the controls restarts that one.
  The panel holds everything up while open, and a tap on the page closes it
  rather than hiding everything, which is what a tap outside a popover means.
- **All of it is per device** (`reader-prefs.ts`, `localStorage`), unlike the
  theme. Every value is a fact about the screen in your hand: a width for a
  3440px monitor is a stamp on a phone, and dimming for bed is wrong at a desk.
  Read back defensively, and a stored countdown is only taken if it is one on
  offer, so a stray number cannot leave the controls up for an hour.
- **The counter needed a pixel of tolerance.** A zoom or a jump puts a page's
  top on the read line and scaling lands it a fraction off, so the page above,
  with a sliver still showing, was counted: page 4 at the top and "3 / 10".
- **The gear's teeth need square ends.** Every other icon uses round caps, and
  on a dashed ring those grow each dash by half its width at both ends until the
  gaps close and the cog is a ring.

### Test A and Test B: a test platform on this PC

`server/test-source.ts` (2026-11-17), asked for as test series "only visible
or usable by me or Claude on my machine", to try the screens without leaning
on a real site. **Manga → More → Test series (this PC only)** adds two series
to the Library, each on a made-up source of its own: **Test A** always works,
12 chapters of 8 pages drawn on the PC (sharp renders an SVG naming the series,
chapter and page; a plain one-colour PNG if sharp will not load), and **Test
B** fails the way the card's choice says: its pages refused after 0.6s
(`pages`), its source not answering (`down`), or the series gone ("No chapters
found", `gone`). Each lists the other's name as one of its own (`altTitles`),
as a real series with an English and a romanised name does, so **every way
round a failing source leads from B to A**: the reader's "read this chapter
from another source", Other sources, Switch sources and the switch after two
days.

**Answered inside the source adapter, not beside it**: `SuwayomiAdapter`'s
listing, searching, details, chapters and pages ask `test-source.ts` first,
and `sharedPage` draws or refuses a test page before fetching, so every route,
the sweep and the Local collection meet them as they would a real source, and
none of that code knows. Suwayomi is never asked about them and need not be
running (`reader()` skips starting it). Ids no real source hands out (sources
`9100000000000000001` and `…02`, series `990000001` and `…02`, a chapter its
series' id and three digits), and nothing about them reaches MangaDex
(`namesFor` skips their titles).

**This PC only**: the routes are local-only, the switch is off on a friend's
copy, and the Library list, Browse's sources and its search leave them out for
a request from any other device. Off takes both out of the Library, with
anything kept of them in the Local collection. Changing how B fails clears the
last mode's error, which would otherwise stand until its next check.

Verified on the running app: Test B's chapter 3 in the reader at 375×812,
all 8 pages failed, *Read this chapter from another source* listed "Test A
source" and opened its chapter 3, drawn; Other sources on B listed Test A
first; `down` and `gone` each gave their own error.

### Finding sources, and a chapter from somewhere else

**No source yet → Find sources** (`find-sources.ts`): each series without a
source is searched for by its title and old names, in your languages, and
linked only where a result's title is the same once `titleKey` has folded it;
of several, the source the library already uses most. One at a time with a
pause, Suwayomi's idle timer pushed out, in the background with progress on
the card. It replaces the retired import's matcher for any unlinked series.

**A kept chapter the source will not give whole is fetched elsewhere**
(`tryElsewhere` in `archive.ts`, `chapterElsewhere` in `index.ts`, which the
reader's "read from another source" also uses). After `MAX_TRIES` it is looked
for on other sources, ranked by how many of the chapters around it each also
has, and one must agree with at least one neighbour; the series' own partial
pages go, so a chapter is never half one scan and half another. Found on
Eleceed 3.1: two MangaFire pages are PNGs over 10MB and arrive cut off at 10MB
every time. No other source has a 3.1 (MangaFire alone splits chapter 3), so a
**part** may be kept as the whole chapter it is in: Atsumaru's chapter 3, 113
pages, matching five neighbours. The Archive row says so.

**A page already in the reading cache is copied, not fetched**
(`cachedPageAnywhere` in `page-cache.ts`): keeping a series you were just
reading takes those chapters off this disk. By chapter and path, since a path
names its chapter's place in the list, which moves (see **A page's address
names a place in the list**), and only a whole picture. The host's own cache
only: a friend's copy's cache is its own folder, which the host does not read.

**The archive's writes retry a refused rename** for up to ~3s: the same run hit
`EPERM` renaming `series.json` mid-chapter, with the app in a OneDrive folder.

### Chapters on other sources: the catalogue (2026-11-21)

`server/catalogue.ts`, rules in `web/catalogue-rules.ts` (no imports,
asserted by `manga-check`), a card on Manga → More (`Catalogue.tsx`). Asked
for to make opening a series and looking for other sources faster, and for a
nudge when another source has more chapters. Asked first what Suwayomi gives,
measured on this PC: **38,326 series stored, every search and listing result
it ever answered, with title, cover and link but no count; chapter lists for
3,330 of them** (437,582 chapters: number, name, upload date, scanlator), a
median 17 days old. Of 909 linked series, 861 had their own source's list
stored, 675 had the same title seen on another source (1,747 copies), and only
172 had another source's list. No other service fills that: MangaUpdates says
the newest chapter any group released, not where; MangaDex is a source of its
own and of names. So the gap was coverage, not a data source, and Suwayomi's
database is binary and readable only while its JVM runs.

**What it keeps**, in text: every series each source has listed, by
Suwayomi's id and title, a file per source (`data/manga-catalogue/source-<id>.json`),
and each copy's chapter profile (the comparison's own `profileChapters`, less
what only makes sense on the day) with when it was counted (`index.json`).
About 100 files and 1.8MB here after seeding. Written whole a few seconds
after the last change, and on close.

**Filled for free first.** Every listing a source answers and every chapter
list fetched from a site passes through the adapter, which notes it
(`catalogue-notes.ts`, a listener slot so the adapter does not import the
catalogue). And once a day, from the sweep while Suwayomi is up, it seeds
from Suwayomi's own stored series and chapter lists (`storedSeries`,
`storedChapterLists`), each counted as of when Suwayomi fetched it. Seeding
alone, with no site asked: 3,164 copies counted, 174 series with another
source counted, 11 with more chapters elsewhere.

**The library check** (*Check my library on every source*): every name each
series goes by (`namesFor`, MangaDex's English among them, cached a month, so
about seven minutes only the first time), then **every installed source in
your languages** searched for every series not searched there in a month,
title first and the other names only when it finds nothing; then every copy
found, and the series' own, counted where the count is missing or a week old.
A copy is the same series only by an exact name (`titleKey`), as Switch
sources holds. Each source is asked one thing at a time with three seconds
after every answer (`PAUSE_MS`, from 1.2s: at most about fifteen requests a
minute to a site, which is a person clicking through it), six sources at once,
Suwayomi's idle timer pushed out. Resumable: what was searched and counted is
kept, so Stop and start again carries on. The first pass here is 26,564
searches (916 series × 29 sources, up to three names each), most of a day.

**A site that says stop is left alone** (`bySource`, `isRefusal`,
`afterRefusal`), asked about before the first run: the check went on at the
same pace through errors, which would have kept asking a site that had just
answered 429 for the rest of its queue, from the connection you read on. Now a
refusal (403, 429, a 5xx, a Cloudflare check, no answer in time) rests that
source 10, then 20, then 40 minutes while the others carry on, and the series
it refused is asked again first. Refusing once more after that leaves it out of
the rest of the run, and the card names it. "No chapters found", a 404 and
Suwayomi itself being down are not refusals. Mapping already stopped a source
at its first error; a mapped source's daily look now stops at a refusal too.
Not seen against a real refusal: no site refused while it was built.

**It runs by itself** (`startAutomatic`, *Check my library by itself*, on),
asked for in place of a button somebody has to press and watch for a day. The
sweep starts a check when nothing else is running, Suwayomi is already up, and
something is due (`planSearches`, `planCounts`, the same plans the run uses).
So the first pass goes on until done across restarts, each picking up what is
left, and after that the runs are small: new series, a search a month, a
recount a week. A source left out for refusing rests a day across runs
(`restUntil`), and a search or count that failed for any other reason is tried
again a day later (`tried`, pruned each run), or the same few would be asked
every half hour for ever. Stop pauses it until tomorrow (in memory, so a
restart lets it go again). An automatic run refetches no screens when it ends.
**Not on a friend's copy**: they share this connection, and every copy
searching every site for its own library would multiply what the sites see.

**A source whose whole list is mapped is not searched** (as asked): its
series are looked up in the map, and it is looked at once a day for what is
new (its latest list, page by page until a page has nothing new, three at
most, counting again any library series on it), or mapped again monthly when
it has no latest list. Mapping is reading its popular list to the end, a few
pages a sweep in the background while Suwayomi is up (*Map whole sources in
the background*, on), or all at once from *Map whole sources now*. **A list
read to the end is trusted only if it holds nearly every series a search found
there** (`mapVerdict`: 90%, or with fewer than five to test, at least 20
pages), since some sites' popular lists stop at fifty pages; one that repeats
the same page is stopped. A source that cannot be mapped says why on the card
and goes on being searched; *Try mapping again* clears that.

**Find sources to install** (2026-11-26), on the comparison: Manage
extensions with the extensions *not installed* that might have the series at
the top, each with its reasons (`server/likely-sources.ts` gathers,
`suggestExtensions` in `web/likely-sources.ts` matches). The evidence is the
scanlation groups on its own source's chapter list (Atsumaru names six for
Prismatic Mage), linked servers' catalogues and Local collections, and
MangaUpdates' groups for a series with a MangaUpdates id (`groupsOf`, cached a
day). Matched by name with the generic words taken off (`siteKey`: "Asura" is
"Asura Scans (EN)", "TopManhua.net" is "topmanhua"), equal keys only. A name an
installed extension answers is explained by it and not suggested again under
another: Atsumaru's "Webtoon" is Webtoons.com, not the "Webtoon Scan"
aggregator, which the first version offered. Installed matches and names with
no extension at all (Delta, Alpha) are said, not dropped. Back returns to the
comparison, which asks every source again. Verified in the pane at 375×812:
for Prismatic Mage every name pointed at something installed already, and it
said so.

**Telling you** (`aheadOf`, `worthTelling`): another copy counted within two
weeks and at least one whole chapter further than yours (point chapters are
split differently everywhere), never for a series on a hidden shelf. Said once
per lead and again only when it grows (`told`). **At most one nudge in 20
hours** (2026-11-28, `nudgedAt`): it was up to three by name each pass, with
a pass every half hour, and made 21 of the 22 notifications in its first full
week. Now one series is named, more are counted, and any not told about yet
wait for the next. The card lists them with Compare, collapsed until opened
(Blake's choice, 2026-11-28).

**The comparison opens on what is known** (`GET /api/manga/:id/source/known`,
no site and no Suwayomi): copies and counts in about 110ms, with "counted
<date>" beside each, while the sites are asked, and the search's results are
merged in as they arrive. **Then every copy is counted again** (2026-11-23),
known ones too, each with a turning ring beside its count ("checking for new
chapters") and a line at the top while any is asked; a count that went further
says what it was ("new: was up to 14"), and a line above the summary names the
sources further than yours. It had trusted a count under a week old, and
chapter 15 of *Got a Gallery in the Wild* had reached three more sources in the
two days since they were counted. Check pages on a known count asks for the
count first, since the catalogue keeps no chapter ids.

**A count still being checked is never shown as the answer** (2026-11-26).
Reported as the screen saying 103 and, opened again a second later, 104: the
old count sat in bold beside the ring and was read as the answer. Now a copy
being asked reads "checking for new chapters… last counted up to 103 on
11/24", from the moment the screen opens (`pending`, set on catalogue copies
before the search has even answered, which is when they had no ring at all);
a dashed line at the top says how many are still being checked and to wait;
and the summary and "further than yours" are worked out from answers only
(`toSourceRow(…, confirmedOnly)`, `isProvisional`), with "So far:" in front
while any is asked. The order still uses the old numbers, so rows do not jump
about meanwhile. Verified on Archmage Curriculum: Atsumaru and Manga Demon read
"last counted up to 55" while asked, then "up to 56, new: was up to 55".

**The novel is not the comic** (`isNovel`). The first seeding put Thunder
Scans' "Sovereign of the Infinite Clones [Novel]" at 450 beside the comic's
106: `titleKey` sets bracketed asides aside, which is right for a year or an
author. A title marked novel, light novel, web novel, (LN) or (WN) is left
out unless the series is one. Found before it nudged anything by name, but
it was among the count in the first summary nudge.

Verified on the running app: seeding from the sweep, the eleven leads
genuine once novels were out (two are series MangaFox took down, so yours has
none), a check run into its search step and stopped (63 searches kept and
carried on from), the card at 1024 wide, and the comparison showing known
counts at once and merging the live search without duplicates. **Not
verified**: a full first pass, mapping a whole source to its end, the daily
latest check, and how the card looks on the phone.

### Bringing a library in from Manga Reader: retired

The importer for Manga Reader's iMazing backup was removed on 2026-10-23,
having done its one job: Blake's own library, brought in once. Its reader
(`mangareader.ts`, `bplist.ts`), the background search that linked what came
in (`matching.ts`), its card on More, its routes and its tests went with it.

What it brought in stays, because it is the library: every series, the read
marks, the old app's names in `altTitles`, and each series' `origin` (the site
and title it came from). A series still without a source is under the
Library's **No source yet** filter, and a cover there opens the search for one,
which is how any series is linked by hand.

**The rest of the old history is searchable** (`old-history.ts`). The import
took the 898 favourites and left 1,295 series opened and never starred. On
retiring it, the old reader was recovered from git once, outside the app, and
run on the backup still on the Desktop, writing
`data/manga-old-history.json` (2,183 titles: sites, chapters read, the
furthest, when last opened). History's search box looks through this app's
history and then this, marking what you follow now; one you do not follow
searches your sources for it. Read-only; a copy without the file has none.


### Suwayomi: setting it up, starting it, keeping it current

(Moved from "Nothing to install first" in the launch notes, `scripts/CLAUDE.md`.)

- **Set up manga is one button** (`server/setup.ts`): Temurin's Java 21 JDK from
  Adoptium and Suwayomi's plain `.jar`, both into
  `packages/server/data/suwayomi-runtime/`, then management on, Suwayomi
  started, and the extension repository added — a fresh Suwayomi lists nothing
  until one is. The launcher prefers that Java whenever it exists. About 210MB.
  **Both are checked against their publisher's SHA-256** (2026-11-11): Java is
  found through Adoptium's asset list, which carries each build's checksum,
  rather than its download redirect, and the jar against the `digest` GitHub
  records for each release asset. A mismatch, or no checksum given, is
  refused before anything is unpacked or started. The jar this PC had matched.
- **Java's folder must not be called `jre`.** Named that, Suwayomi started,
  migrated and then died setting up GraphQL ("The configured packages do not
  contain any valid classes: [suwayomi.tachidesk.graphql]") under Temurin's JRE
  *and* JDK, while the same jar ran under a Java installed anywhere else. The
  library that finds those classes, ClassGraph, reads a `java.home` ending in
  `jre` the Java 8 way — as the inside of a JDK — and skips everything under the
  folder above it as part of Java itself, which is where the jar sits. It is
  `suwayomi-runtime/java/`. Found by running the jar by hand on throwaway data
  folders, varying one thing at a time, after the JDK "fixed" it in one test
  and not in the next.
- **Suwayomi stopping took the server down, until it didn't.** Its two outputs
were piped into one log file, and a pipe closes its destination when its source
ends; the exit handler then wrote "exited" into the closed file, an `error`
event with no listener, and Node ended the process. It stops by itself after
fifteen idle minutes in on-demand mode, so the app went offline while nobody
was using it. The pipes now leave the file open (`end: false`), it is closed on
`close` once both have finished, and a failed write to it is ignored. Found in
`server.err.log`, which `start.ps1` now keeps a run back as `server.err.prev.log`.

**Suwayomi listens on 127.0.0.1 only** (`server.ip`, passed at launch). Its
default is every interface with `authMode = NONE`, and the firewall rule Windows
made for the app's Java allows Private networks, which home Wi-Fi and Tailscale
both are: anything on either that reached port 4567 had all of Suwayomi,
extension installs included, which is code running on this PC. Found in an
audit, verified by a refused connection to the PC's Wi-Fi address afterwards.
Nothing here talks to it from anywhere else, and the phone's way to its web
interface is `/manga/ui`, which checks the session cookie. A property rather
than an edit to `server.conf`, so a fresh data folder or a hand-edited one gets
it too.

**And one start, however many ask at once.** `ensureRunning` set `starting` only
once the launch began, after awaiting the check for one already answering, so
every request in that moment spawned its own JVM: six in a second after a
restart with Browse open, all but one quitting for the port. The check is now
inside the shared start. Verified: six simultaneous requests, one start.

**Extensions update themselves once a day** unless switched off on Manage
extensions (`autoUpdateExtensions`, on by default) (`updateExtensionsIfDue`), from
the release sweep rather than a timer of their own, and only while Suwayomi is
already running: it is never woken for this. When it last ran and what it did is
in `data/manga-extensions.json`, so a restart does not check again at once, and
the card shows it. An out-of-date extension is the commonest reason a source
stops working, which is why this one is automatic and Suwayomi itself is not:
a Suwayomi version jump migrates its database and is worth choosing.

**Updating is setup run again** (the card's *Update Suwayomi and extensions*).
Every run asks GitHub for the newest release, so on a working install it is the
update: a newer jar is downloaded beside the runtime, the running Suwayomi is
stopped (forced, since an update was asked for and it holds the port and the
database), `database.mv.db` is copied to `data/suwayomi/backups/` because the
version jump migrates it and migrations only go forward (two copies kept), and
the new jar is started. **The old jar is removed only after the new one
answers**: removed straight after the download, it was still the running
Suwayomi's jar, which Windows may refuse to delete (failing the whole update),
and a new version that would not start left nothing to go back to. The two
newest backups are kept by when they were made, not by name, since `v2.10`
sorts before `v2.4`. Then every installed extension with `hasUpdate` gets
`updateExtension(patch: { update })`. `result` says what was done, so "already
up to date" is an answer rather than a button that seemed to do nothing. First
run here: v2.3.2243 to v2.4.2366 and 7 extensions, with Browse, search and
chapter lists checked against it afterwards.

**Its temp folder is cleared of what only grows**, each time the app launches its
own Suwayomi: `Tachidesk/manga-cache` (its copy of every page it served, 6.2GB
in 25,283 files here) and a `tachidesk_network_cache…`, `jna-…` and `zstd-kmp…`
per launch. `thumbnails` stays, since clearing it would fetch every cover again.
Each entry is removed on its own: one `rmSync` of the whole folder stopped at the
first locked file and removed nothing. 6.5GB to 260MB.

**The start timeout counts silence, not time.** A fresh Suwayomi downloads its
  web interface and a 260MB browser component before it answers, which on an
  ordinary connection is past 90 seconds, and the launcher killed it mid-download.
  Now it fails only after 90 seconds with no output. Its temp files go to
  `data/suwayomi/tmp` (`-Djava.io.tmpdir`) rather than the system's.
- **Only the app's folders are searched for a jar.** `findJars` looked in
  Downloads and the home folder, and that is how an `.msi` was offered; a path
  that is not a `.jar` is refused with the reason.
- **Failures are put in words** (`explainFailure`): an old Java (with its
  version worked out from the class-file number), an installer as the jar, a
  port in use, out of memory. Anything else ends "the log below says why", and
  the card shows the log's end — from the phone too — with Open in Notepad on
  the PC. `/api/logs/:name` does the same for the app's own logs, so the update
  banner's log is a button rather than a path.
- **Every Manga tab has a banner** while it is not set up or not starting, and
  its button opens the More tab's setup card and scrolls to it; the card also
  opens itself while anything needs doing.

### iOS's frosted band over the top (2026-11-30)

After an iOS update a grey frosted band sat across the top of the Home Screen
app, over the pages, blurring the reader's chapter number. It is the
system's, drawn above the web layer (WebKit bug 301994, "REGRESSION (iOS
26.1)", reopened, rdar://184081721, reported on 27.2.1 reaching about 67px
down): no meta tag, `theme-color` or style removes it, and Reduce
Transparency, the one user-side setting reported, cuts off the top of the
app. Moving the reader's bar 18px lower in the iOS Home Screen app only
(`display-mode: standalone` with `@supports (-webkit-touch-callout: none)`)
was built and then **put back at Blake's request**; do not do it again unasked.

**What was asked for instead: the chapter starts where the bar ends.** In
scroll mode the reader is padded at the top by the top bar's own height
(`--manga-bar`, measured from the bar by a `ResizeObserver` in `Reader.tsx`
and written to the reader's style, not to state), so with the bar up as a
chapter opens the first page begins under its bottom edge, below the band
too. The bar is 54px at 375×812, 55 with "3 of 40 loaded" and 67 with a
third line, which is why it is measured; the CSS fallback is its usual
height. Scroll mode only (`.pages-mode` on the reader, a class rather than
`:has()`). Only the top of the reader moves: a chapter gone down to by Next
or Endless still puts its first page at the read line, under the bar, since
moving that line would move what the counter, `viewing` and `holdStill` read.
Checked with a stand-in reader in the pane: the strip starts at the bar's
bottom. **Not verified**: the real reader (opening one in the pane marks
chapters read) and the iPhone.

**Pages mode: tried, and taken back the same evening.** Asked "But what
about on pages?", every page was made to fit below the bar and centred
there (`--clear` off `--fit`, the centre line moved down, sheets at least a
page tall so a short one could centre). It left blank bands between pages,
and "I don't want the bars between pages, I just wanted a small bit before
the first page so it actually goes to the middle". All of it is gone: pages
are full size and centred on the screen as before.

**What stayed: a lead-in before the first page** (`leadIn`, an effect in
`Reader.tsx`). A short first page (a two-page spread on a phone held
upright, chapter 27 of the report) could not be centred: the strip's padding
is the peek, enough for a page as tall as the screen, so there was nothing
above it to scroll up into and it sat at the top. In pages mode the strip's
`padding-top` is set on the element to half of what the first sheet leaves
of the screen, never less than the peek, and kept up by a `ResizeObserver`
on that sheet. Its middle is then the same place in the document whatever
its height, so a page arriving there does not move anything. Stand-in at
375×812: a full-height first page 26 to 786 as before; a 1.4-wide one
centred at 406, the next page 4px under it. **Not verified**: the real
reader and the iPhone.

## The server stopped answering for seconds every half hour (2026-12-26)

Found by reading the logs: the agent said *server unreachable* now and then,
always within a minute of the same two times an hour, 45 seconds after boot
and every thirty minutes since. That is the release sweep. Its long polls
answered up to 5.9 seconds late, so a popup, a hotkey or a page waited too.

Timed on a copy of the data, step by step: `promoteFullyKept` was 7.1 seconds
of about 7.2. It asked `isFullyKept` of all 923 linked series to find the 20
kept, and each ask went through `archiveRoot()`, which parsed the whole
library (2.5MB by now, "one small JSON read" when it was written) for one
setting. Now `keptLookup` rules out what is not kept from one read of the
index, and the folder is remembered as the library last said
(`archiveFolderNow`), never from a read that failed, so a locked file cannot
send the collection to the default folder.

**`read()` costs about 8ms here and grows with the library: never inside a
loop over series, and never behind a small helper that hides it.**

In the same pass: a cover its site does not have is asked for once a day, not
every sweep, and the test series' never; Suwayomi's log is put aside past 10MB
at its next start (it was 68MB, nothing had ever trimmed it), and the card
reads only its end. Left alone: Suwayomi's own errors for sites that are down
or behind Cloudflare, and `Could not delete file` when it updates an
extension, which is its loader holding the old jar.
