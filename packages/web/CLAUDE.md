# The PWA (packages/web)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

Screens, navigation, the Dashboard, offline, theme and icons.

## The PWA

React + Vite, no router and no state library — the current view is `useState`,
data loading is a 30-line `useAsync`. React and ReactDOM are the only runtime
dependencies of the app itself, which is 66KB gzipped and nearly all of it
framework. The one other is Leaflet, inside the Trips screen's own chunk: see
**Trips**.

### Screens

- **Dashboard** — capture, the nudge queue, then tasks bucketed as *Due today*,
  *Anytime* (no date) and *Coming up*, habits left, and *Finished today*.
  Every task has a home here; one with no date used to vanish from view.
- **Tasks** — the full list with editing, open above, done below.
- **Habits** — *management*: reorder, edit, pause, delete, and a −/+ stepper to
  correct the tally. Ticking one off day to day belongs on the Dashboard.
- **Notes** — a linked notebook: folders, `[[wiki-links]]`, backlinks, tags, a
  graph, and a way in from fourteen other apps. See **Notes** below.
- **Settings**.
- **Home** — every other screen as a tile. See below.

### The phone opens on a home screen

`Home.tsx`: every part of the app as a tile, four across, and the first screen
on anything under 768px wide. On a phone the drawer is off-screen, so opening
the app went straight to the Dashboard and everything else was a slide and a tap
away; a launcher is one tap to anywhere, and it is how the phone around it
already works.

**The tiles are the drawer's own list**, the same items in the same order with
whatever is switched off already gone and any package's tab included, so the
two cannot disagree about what the app has. The PC still opens on the
Dashboard, and Home is in the drawer on both.

**It draws its own heading, so the page's is hidden** while it shows, through
`.app:has(> .home-screen)` for the reason the Dashboard's second column uses
`:has()`. With the heading gone a banner would be the first thing on the page,
under the fixed ☰, so it keeps the row the heading held.

**Hover is only applied where there is one** (`@media (hover: hover)`). A phone
applies `:hover` to whatever was last tapped and leaves it there, so the tile
you just came back from would stay lit.

### Sections: a screen's parts in the menu and on Home

A feature's `meta.ts` can declare `sections`: parts of its screen worth
reaching directly. Connections declares its five tabs. Each is listed under its
screen in the menu (indented, `button.sub`) and offered as a Home tile.
Opening one opens the screen with the section id as `focus`, which the screen
reads as "show this", the same opaque `focus` the right-click menu uses. App
also keeps which section was opened, so the menu can mark it.

**On Home "once it is set up".** A section's `onHome` can be `'ready'`, with a
`ready()` App asks on load and on every change announcement. Music is ready
when Spotify is connected and allowed to play. Before that its tile would only
open a setup screen, which is not worth a place on the first screen.

**Your choices are overrides, per device** (`menu-prefs.ts`, `localStorage`):
the menu is mostly the PC's, and which tiles fit on a phone's first screen is a
fact about that phone. Only overrides are stored, so a section added later
follows its default instead of being invisible for not being in a saved list.
A screen is always in the menu: one reachable only by a tile you might hide
would be lost. App publishes its entries to `menu-prefs`, which is how Settings
lists them without knowing anything about navigation.

**A screen with tabs says which is showing** (`showingSection` in `nav.ts`),
so the menu's mark follows the tab: picking Friends on Connections left Music
marked, because the menu only knew what it had itself opened. App marks the
section when the menu lists it and the screen's own entry when it does not, and
clicking the screen's entry while already on it leaves the tab's mark alone,
since the tab stays where it was.

**Home can be your own list** (`homeList`). Until arranged it shows the defaults;
once arranged in Settings → Home screen, which is the Dashboard's
`OrderedPicker`, it shows exactly that list in that order. So hiding everything
but a few is what an arranged Home is, and *Remove everything* starts from
nothing. The cost is the Dashboard order's: a section added later is not on an
arranged Home until you add it, and Settings offers it underneath and says so.
The menu's section switches are in the folders card (below).

**The Music tab is its own setup.** Until Spotify is connected and has the
playback permission, it shows three steps and the Spotify card from Services,
exported as `ProviderCard` and opened (`startOpen`). It is the same card, not a
copy. "Go to the Services tab and find Spotify" was a second errand before the
first.

### Groups: screens under one heading in the menu

**World** holds Weather and Trips (`menu-groups.ts`). A group is a heading
that folds, not a screen: each member is still its own screen and its own
package, and either can be switched off or deleted. That is why it was chosen
over one screen with two tabs, which would have tied two deletable packages
together.

**Each member names the group in its own `meta.ts`** (`group: { id, label,
glyph }`), because there is nowhere shared to write it once: a package may not
import another, and core does not know which packages exist. The menu gathers
every screen naming the same id at the place of the first of them, whatever
their `order`, and the first member's label wins if they disagree. A group with
one member left keeps its heading; one with none is not drawn.

**Only the menu is grouped.** Home keeps a tile per screen, since it is a
launcher of screens, and Settings lists screens as before. **A group starts
folded** unless you choose otherwise (see the folders card below), so World is
one line until opened, and a group added later is folded too. A folded group
still shows the screen you are on, so the mark saying where you are is never
folded away.
Verified in the browser: folded, the menu lost Weather and Trips and kept the
heading; opened on Trips and folded, Trips stayed, marked as current.

**Command** holds Voice, Blueprints and Code (2026-11-03), declared the same
way, with a drawn glyph: `icon:command`, a command block, from core's
`Glyph.tsx`, which draws any `icon:<name>` it knows and shows every other glyph
as text. A package names a drawn glyph as it names an emoji.

**And you can arrange them like folders** (`menu-folders.ts`, per device like
the rest of the menu's choices). What the packages declare is the default;
what is stored is what you changed: where you put a screen (a folder, or the
top of the menu), the folders you made, and the package folders you removed.
A screen you never moved follows its package. In ✎ Edit screens each screen
has a grip, dragged onto a folder (its heading or anything in it) to put it
there, or anywhere else in the menu to take it out; a folder has a ✕, which
moves what was in it to the top rather than taking it away; **＋ New folder**
makes an empty one, drawn while editing so there is somewhere to drop; and a
folder is renamed by its heading, as any heading is (`group:<id>`, shared by
every device). Settings → General → Folders and sections in the menu does the
same from a list, for a keyboard. A section goes with its screen, and Settings,
pinned to the foot, has no grip. Verified with real pointer drags in the browser
pane: Blueprints out of Command and back, a folder made and removed.

**One card for folders and sections, and what shows while folded**
(2026-11-20). Settings had a card for folders and another for which sections
are listed under their screen, two views of one list; they are one card now,
laid out as the menu is: each folder with its screens and their sections, then
what is in no folder. Two things were added with it:

- **How a folder starts**: *Starts open* or *Starts folded*, per folder
  (`open` in `menu-folders.ts`), each time the app opens. Folding or opening
  one by its heading lasts for the visit (`sessionStorage`, `readToggled` in
  `menu-groups.ts`), so a reload keeps it; changing the setting applies at
  once over that. Folders used to stay as you last left them, for good
  (`menu-groups-open`); those you had opened are read once as starting open,
  so nothing moved the day it changed.
- **Show when folded**: any screen or section in a folder can be listed under
  the heading while the folder is folded (`shown`), so a folder can be one
  line and the one thing used daily. A section needs to be in the menu to be
  shown folded.

Verified in the browser pane, with its menu settings put back after:
Connections moved into World and its Music section shown folded left World's
heading with only Music under it; *Starts open* opened it at once; folding by
hand survived a reload; choosing the setting again opened it; an old
"opened" record for Command started it open; no sideways scroll at 375px.

### Both columns are chosen side by side

The two pickers sit as two columns of equal width on the Settings screen,
because they configure the two columns of the Dashboard. Stacked — which is how
they first shipped — they read as two unrelated settings, and the second was
below the fold on a laptop.

**A container query, not a media one.** What decides whether two columns fit is
the width this screen actually has, and docking the menu takes 260px of it
without the window changing at all. Measured at a 1440px window with the menu
docked: the pair has **1141px**, not 1440, and splits into two 564.5px columns.
At 820px it has 521 and stacks. A viewport query would have been asking about a
number that is not the one that matters — the same mistake the notes screen made
and the same fix.

**The container is a wrapper, not the grid**, and that is not tidiness. A
`@container` rule styles *descendants* of the container and never the container
itself, so declaring both on one element is a rule that silently never applies —
the layout stays stacked at every width with nothing anywhere saying why. Caught
by writing it the wrong way first.

`align-items: start`, so the shorter card keeps its height rather than
stretching to its neighbour's and leaving a long run of empty card under
whichever list is shorter.

**The refresh rate moved above both.** It used to sit inside the side-column
section, on the reasoning that the panels are the part of the Dashboard whose
content moves without anybody touching it. That was true when the main column
held only your own tasks; it is not now that a shelf card can sit there and go
stale exactly as a panel does. It governs both columns, so it sits above both.

### The Dashboard itself is a list too

`settings.dashboard_blocks`, the same shape as the panel list below: a JSON
array of opaque ids. The main column used to be a fixed run of JSX, so "put
habits at the top" was an edit to `Dashboard.tsx` rather than a setting — and a
package could contribute a card to the narrow column *beside* the content but
never to the content itself.

**Core's seven sections are ids like any other.** `blocks.ts` lists them with
`core:` ids and `Dashboard.tsx` looks each up in a map it builds from its own
state. They are closures, not components, deliberately: every one reads the same
`tasks`, `habits`, `settling` and `reloadAll`, so making them components would
mean threading all of that through each to gain nothing. The ordering is a list
of strings; what the strings name is that map.

**A panel put in this column is resolved exactly as the side column resolves
it**, through `resolvePanel`. So the main column holds two kinds of thing and
the loop that draws it does not know which is which — which is the whole point,
and is what lets a package's card sit between your tasks and your habits with
nothing in core learning it exists. Verified by putting the weather card
between habits and capture.

**Empty means the default order, not an empty Dashboard**, and that is the one
place this differs from the panel list, where empty is a real choice. An empty
side column is something somebody picks; an empty Dashboard is not, and it is
what every install in existence would have had on the morning this shipped. So
`[]` means "whatever the app ships with", `CORE_BLOCKS` is both the registry and
that default, and removing everything gives you the default back rather than a
blank page.

The cost is stated on the screen rather than hidden: once you have chosen an
order, a section added in a later version does not appear until you add it — so
the picker lists everything available rather than only what is unused, and says
which of the two states you are in.

**A core section whose feature is switched off is dropped**, which today means
`core:habits`. The section is core's but the feature is not always on, and a
heading with nothing under it is worse than its absence — the same respect
`notes:recent` pays its own switch.

**The picker is one component used twice.** It was written for the side column
and the main column needed exactly it, so `OrderedPicker` took the ↑/↓, the
add/remove and the "not in this build, kept for when it is back" note, and both
sections render it. The same call `useButtonMenu` made when the New menu wanted
the right-click menu's measuring and clamping.

Cost: **101.4KB → 102.3KB** gzipped on the main bundle for the whole thing.

### The Dashboard's side column

A second column on a wide screen, holding **as many panels as you like, one
under the other, in an order you choose** — who is online, who is live, recent
notes; by default nothing. `settings.dashboard_panels` is a JSON array of opaque
ids, server-side like the theme so the PC and the phone agree.

**`dashboard_panel` is still written, as the first entry.** It is not dead
weight: the PWA and the server update independently, so a browser holding an
older bundle reads that field and draws one panel rather than an empty column.
Migration `0039` backfills the list from it, so nobody loses what they had.

Reordering is **↑/↓ *and* a drag**, both writing the whole list, the same idiom
the Habits screen uses. A panel is appended when added rather than inserted,
because the bottom is predictable and anywhere else is a guess about intent.

**The drag reverses what this said**, which was that "drag and drop is the one
interaction that has to be built twice — once for the mouse and once for touch".
That is true of HTML5 drag-and-drop, which does not exist on iOS at all and is
why the notes tree's drag is desktop-only and documented as a gap. **Pointer
events are not that**: one set of handlers, and a finger is a pointer. The
objection was to a particular way of building one, not to the thing. Reported as
the arrows being fiddly once the list grew past three or four, which they are.

**The grip is a handle, not the whole row**, and that is what makes it work on a
phone. A drag can only begin on touch once the browser is told to stop scrolling
— `touch-action: none` — and on the whole row that would mean the list could not
be scrolled past at all. On a grip it costs nothing: everywhere else in the row
still scrolls.

**The arrows stay, and not out of politeness.** They are the keyboard's way: the
grip is `aria-hidden` and deliberately not focusable, since a third control that
does what the two beside it do and cannot be operated by keyboard is noise to
anybody using one.

**The list on screen is a draft until the save comes back.** Dropping writes the
whole list, and clearing the draft at that moment would snap the row to its old
place for the length of the round trip and then jump it forward again — which
reads as the drag having failed and then un-failed. The draft is held until the
saved value arrives and matches. A drag that ends where it started writes
nothing at all.

Verified by driving real pointer events both ways: a mouse drag of the last row
to the top, and a `pointerType: 'touch'` drag of the first row to the fourth,
each reordering live during the drag and persisting after it.

Each panel gets **its own Suspense boundary**, not one around the column: they
are separate chunks that arrive independently, and a shared boundary would hold
every panel back until the slowest had landed.

A chosen panel whose feature is switched off **keeps its place in the list** and
says so on the settings screen, rather than being dropped — the stored order is
left alone so turning the feature back on restores it, and the Dashboard simply
draws one fewer meanwhile.

**Core cannot import the panel it most wants.** The Dashboard is core and the
friends list lives in `features/integrations`, which is deletable. That is the
same bind the drawer was in, solved the same way: a feature declares `panels` in
its `meta.ts` and exports a lazy `panel.tsx`, and `features/index.ts` finds them
with `import.meta.glob`. A build with the folder deleted offers one fewer
option and nothing in core changes — verified by building the PWA with
`features/integrations` moved aside.

The stored id is **opaque**, like `settings.hidden_providers` and `tasks.source`.
Nothing validates it, and an id nothing answers to draws no panel — which is
what should happen while a feature is switched off, and means switching it back
on restores the panel you had rather than finding the setting silently rewritten
to empty. The Settings screen says so rather than leaving a column mysteriously
absent.

Three details:

- **The container widens through `.app:has(.dash.has-panel)`**, not through a
  class `App` passes down. `App` does not read settings, and threading one
  boolean through it to set a `max-width` would touch three components for a
  layout question the child already knows the answer to. Where `:has()` is
  unsupported the page stays at its reading width with the panel stacked
  underneath — which is the narrow-screen layout, so the fallback is a real one.
- **The breakpoint is 1100px, not the drawer's**, and they are deliberately
  different questions: the drawer's is "is there room for a drawer beside the
  content", this is "is there room for a second column without squeezing the
  first". At 900 — which is what the drawer's default used to be, and is now the
  lowest it offers — with the drawer showing, the task list would be left about
  320px, narrower than the phone layout it was designed for. That mismatch is
  part of why the drawer's default moved to 1200.
- **Panels are lazy, and one import nearly cost 9.5KB.** `panel.tsx` imported
  `STATE_LABEL` from `Friends.tsx`, so choosing the panel pulled in the whole
  Connections screen — searching, filtering, account linking — to render six
  words. Rollup cannot tree-shake that: importing any part of a module pulls the
  module in. `presence.ts` now holds the table, and the panel costs 1.0KB
  gzipped against the 9.5KB it was dragging.

**Each person is a button, and the panel has one of its own.** Clicking a row
lands on Connections → Friends with that name in the search box; "Change what's
here" goes to the setting that decides what the column holds. The whole row is
the button rather than a magnifying glass beside the name — in a 320px column an
icon per row is width taken from the thing the column is for, and a row-sized hit
target is easier to hit than a 20px square. The settings button lives on the
Dashboard's `aside` rather than inside each panel, so every panel gets it and no
feature has to know that the setting exists.

The friends panel shows only `in-game`, `online`, `away` and `dnd`. `unknown` is
excluded, which matters more than it sounds: Discord's REST API carries no
presence, so every Discord-only friend is `unknown` — 87 of them here against a
couple of dozen of everything else — and including them would bury the handful
of people who are genuinely there.

**Settings is pinned to the foot of the drawer**, not merely last in the list.
The list grows — every feature adds a tab above it — and a Settings entry
drifting down the middle of things you use daily is how it becomes hard to find.
One `margin-top: auto`, since the nav is already a flex column.

**The list scrolls when it does not fit** (2026-12-23). It had no scroll of its
own, so on a short window or a phone held sideways Settings ran off the bottom
with no way to reach it. The heading, *Edit screens* and the foot stay put, and
there is no scrollbar, as asked (`.drawer nav` in `shell.css`).

**Settings has tabs**: *General*, *Notifications*, *Devices*, *Packages*. One
long scroll was fine when the screen was a theme picker and a quiet-hours
switch; it is now appearance, reminders, push, sound, four kinds of device and
the switches that decide which parts of the app exist — and whatever you came to
change was always in the middle of it. Which tab is open is `useState`, like
every other bit of navigation here.

### A button that starts a request says so

`press-feedback.ts` (2026-11-26), asked for as buttons giving immediate
feedback when they take a few seconds, "like the favourite button on a
series". A click on a button is remembered for 60ms, and any request started
in that moment (`attachToPress`, which `api.ts` calls for every request,
packages' included) sets `aria-busy` on that button until it settles; the
stylesheet pulses a busy button from a quarter of a second, so one answered at
once never flickers (`controls.css`; reduced motion dims it instead). A menu
item's request marks the button that opened the menu (`pressedOn`, from
`ContextMenu.tsx`), since the menu is gone the moment it is chosen. A request
started after an `await` marks nothing; that is the safe side. iOS draws
`:active` only on a page listening for touches, so it listens. Where a screen
can draw the change at once it does better and does not wait: the manga star,
rating and shelves now do (`shown` in `Chapters.tsx`), as does Source
management. Measured: the star flipped in under 30ms and was busy 52ms.

### Finishing something takes a moment to move

`useSettling.ts` pins a just-ticked row in place for 1.8s before it drops to the
*Finished today* section. Having it vanish under your finger loses the
confirmation you hit the right one and makes the list jump. The delay is purely
visual — the server is updated immediately.

Finished work stays on screen, dimmed and below a divider, rather than being
hidden behind a toggle.

### The queue never lies about being empty

A task due later today has no nudge yet — the sweep only queues within an hour
of the due time. Showing "Nothing queued" while a task is due in two hours is
false, so the Dashboard also lists what *will* queue, marked `later` with the
time it'll fire.

### Edit mode: renaming and moving things on the screen itself

**✎ Edit screens**, at the foot of the menu, on the PC and the phone. While it
is on, a bar sits at the top right (on a phone just **✎ Done**), outlined text
can be renamed, and sections that can move have a ⠿. Asked for as part of
working on the app without seeing a line of code; the **Code** screen and
**Blueprints** (both below) came next.

**Saved as data, not as source.** That was the choice offered and taken: a
change works from the phone, shows at once on every device, and survives an
update, at the cost of not being in git. Rewriting the `.tsx` would have meant
the PC only and a rebuild per word.

**Text** (`ui-text.tsx`, the server's `ui-text.ts`, `data/ui-text.json`): each
piece of text the app lets you rename is drawn through `UiText` or `Editable` with a stable
id and the app's own wording as the fallback, and only what you changed is
stored, so a default reworded later still reaches what you never touched. The
ids are `screen:<id>` (the menu, Home and the page title share it),
`screen:<id>#<section>`, `group:<id>`, `block:<block id>` (a Dashboard heading,
which the Settings picker also shows) and `<screen>:<thing>` for the rest.
`PUT /api/ui-text` takes `{ id, text }`, `null` or blank for the original; any
paired device, since it is your data like a habit's name, announced as
`ui-text`. `smoke` covers it with a probe id it removes again.

**Every piece of wording in the source, found by the build** (2026-10-28).
The first version was opt-in per piece of text, wrapped by hand, and reached
the menu, Home, page titles and the Dashboard's headings; reported as "very
limited", which it was. `packages/web/ui-text-plugin.mjs` is a Babel plugin
Vite runs on every `.tsx`, the app's and the shipped packages', and it draws
text written inside an ordinary element (`<p className="meta">Last
checked</p>`, `{busy ? 'Saving…' : 'Save'}`) through `UiText`, with the id
`t:<file>:<hash of the words>`. 1,579 pieces of text, for **5.9KB** gzipped on
the main bundle (124.1 → 130.0).

**What kept it safe is "written in the source".** The objection to a
page-wide "click any text" was that it cannot tell the heading "Due today" from
a task called that. The build can: a task's title arrives in a variable
(`{task.title}`), and nothing in a variable is touched. The cost is the same
rule from the other side: wording kept in a list (`{ id: 'general', label:
'General' }`, rendered as `{entry.label}`) is not reached either, so the tab
bars on Settings, Notes, Voice, Manga, Browse and Connections are wrapped in
`Editable` by hand (`tab:<screen>:<id>`, and Connections' tabs use the menu's
section ids, so one rename does both).

Left alone on purpose: text inside a component (`<Section>Text</Section>`),
which may need a string; `<option>`, `<textarea>`, SVG text, `<code>` and
`<pre>`, where an element in place of the text breaks it; anything inside
`data-ui-fixed`, which is how ✎ Edit screens cannot be hidden; and edit mode's
own files. Outside edit mode `UiText` is the bare text, no element, so the DOM
is what it always was. **The id is the words, not the line**, so moving a line
keeps your change and rewording it in the source starts it afresh; the same
words twice in one file share a change, which is what renaming "due" on every
task row should do.

**Hiding hides the line it sits in.** Asked for the grey help text. A hidden
`UiText` leaves an empty `<span data-ui-hidden hidden>`, and
`body:not(.editing) :has(> [data-ui-hidden])` hides its parent, so a hint
built as `Last checked {when}` goes whole rather than leaving `{when}`
standing. In edit mode the line is drawn faded and struck through, which is the
way back: click it, **Show it again**. Stored beside the wording
(`hidden` in `ui-text.json`; `PUT /api/ui-text` takes `{ id, hidden }`).
Only build-found text offers Hide: an `Editable` is a screen's or a tab's name,
and a screen leaves the menu or Home in their own ways.

**A click on text inside a button renames it, so the editor offers Press it**,
which does what the click would have done outside edit mode. Without it, edit
mode could not change tab, since a tab is nearly all label.

**The editor is a small card beside the text, not typing in place**, because
much of what can be renamed is inside a button: an input there cannot take
focus reliably, and Space or Enter press the button. Text inside a button gets
no tab stop of its own; the keyboard's way to a screen's name is its page
title, which is the same id. A click on the outlined text renames, and the rest
of the button (a menu entry's icon) still opens the screen, so you can move
between screens while editing.

**Moving** goes through `reorder.ts`, lifted out of `OrderedPicker` so Settings,
the Dashboard and Home share one drag: pointer events on a grip, the order held
as a draft until the save comes back, nothing written for a drag that ends
where it began. Held near the top or bottom
of the screen it scrolls the page (2026-12-22). It finds the drop place from the items' boxes, nearest when the
pointer is between them, which is what makes a grid (Home) work as well as a
list. The Dashboard writes the same `dashboardBlocks` and `dashboardPanels` the
Settings pickers do, and Home the same per-device `homeList`, so the two ways
cannot disagree. In edit mode an empty section still shows, since one you
cannot see is one you cannot move, and what is not on the screen is offered
underneath to add back.

**Being in edit mode is not saved**, per device and per visit: a reload coming
back in it would leave every label a click from a rename.

Verified in the browser pane against the running server with the new route
simulated and the Dashboard's writes intercepted, so nothing real changed:
a heading renamed and put back, ↓ and a mouse drag writing the right order, and
at phone width a touch drag on Home, ✕ and its offer back, a tile's name
opening the editor rather than the screen, and no sideways scroll.

### Right-click to get to the thing that edits it

A task or habit on the Dashboard opens its own editor from a context menu, on
the screen that owns it. One item today — the menu is a list because it is going
to grow, and one item is the honest amount to ship.

**It replaces the browser's menu, so it makes two concessions.** A non-empty text
selection passes straight through, so copying a task title never stops working —
that is the one thing the native menu is genuinely used for here. And only rows
that offer something intercept the event; the rest of the page behaves exactly as
it did.

**There is no long-press.** Touch has no right-click, so this is a desktop
affordance and is stated as one rather than half-built. Nothing lives *only*
here: the phone reaches the same editors through the tab and the `edit` button.

**Navigation goes through a port, not a prop.** `nav.ts` holds one listener that
`App` registers, because the thing asking is a row three components below the
only component that knows what a view is, and none of the components in between
have any business carrying a navigate function. It is deliberately not a router:
the whole navigation model here is one `useState` holding a string, and adding a
router to satisfy one menu item would be a dependency and a concept for something
a callback already does.

A request carries `focus` — **opaque, read differently by each screen**: a row id
on Tasks and Habits, a section id on Settings — and `search`, which is separate
rather than encoded into it because "open this one thing" and "show me everything
matching" are different requests and a screen may want both.

### Tapping the number on the Habits screen edits it

That screen describes its stepper as a way to *correct* the tally, and
correcting "nine, not two" by pressing + seven times is not correcting. So the
value between − and + is a button, and pressing it turns it into a box.
`PUT /api/habits/:id/value` puts the tally at a number rather than nudging it.

**A button, not a `<span onClick>`.** That is the whole reason it works without a
mouse: a span is not focusable, receives no Enter or Space, and is announced as
plain text with nothing to suggest it does anything. One element, and it buys the
non-mouse half of "click or tap".

**The two modes mean different things by "the value".** For a gauge it is the
level, written straight to `gauge_level` and its anchor — and **no entry is
recorded**, because pressing + means "I did one" and typing 80 means "it is
actually 80% now". Filing a correction as a completion would put a tick in the
history for something you never did. For `target` and `interval` the value is a
count of entries, so entries move: newest removed until the sum fits, remainder
re-inserted. Newest-first is what keeps `interval` honest, since its next-due
time comes from the last entry.

That remainder is not a nicety — an entry may carry a count above one, since "I
drank three waters" is a single row. `smoke` builds exactly that shape (one entry
of five, then two of one) and drops it to two.

**Enter commits directly, and the blur that follows is the fallback.** The first
version only blurred and let the blur handler commit, which makes the primary
path depend on a focus event — the one class of event that does not always
arrive. Measured: a document that is not focused dispatches **no `blur` and no
`focusout` at all**, even from a direct `.blur()` on a focused input. Phone
keyboards also vary in what their Go key does. A `pending` ref makes the second
call a no-op, and the route is a `PUT` so a double-send would be harmless anyway.

Worth adding to the list: **focus events join `ResizeObserver` and
`requestAnimationFrame` as things that do not happen in a pane nobody is looking
at.** All three have now cost a debugging session here.

**And so do CSS transitions**, which is the newest member and the most
misleading, because it does not look like a missing callback — it looks like a
broken feature. Opening the drawer in a non-compositing pane left
`getComputedStyle(...).transform` and `getBoundingClientRect()` reporting the
*start* of the 0.22s slide indefinitely, so the drawer measured as off-canvas
while its inline style said `translateX(0px)` and the backdrop sat at full
opacity. Every piece of React state was correct and every measurement said the
feature was broken.

The tell is that the inline style and the computed style disagree. Setting
`transition: none` and forcing a reflow snaps the value to its target, which is
how to tell "the transition has not run" from "the value is wrong" — and worth
doing before believing any geometry taken from a transitioning element here.

**A failed save says so, and that was reported as the feature not working.**
`commit()` first shipped with a `try/finally` and no `catch`. The route was new,
the running server had not been restarted, every save answered 404, and the
number simply snapped back — indistinguishable from Enter not registering. The
message names the number you typed (`Could not set to 17 — …`) rather than
reopening the editor, which would steal focus back from wherever the tap went.
It renders on the row rather than in the stepper, which is 120px wide.

**And the control has to be declared at the top level.** It was first written
inside `ManagedHabit`, which is legal JavaScript and quietly wrong in React: a
component defined during render is a *new type* every render, so the parent
re-rendering unmounts the input and takes what you were typing with it. It
survived testing only because the parent does not re-render on a keystroke —
the draft lives inside the control — which is precisely the kind of luck that
stops holding the moment anything else on the row becomes stateful.

Three smaller things:

- **An emptied box does not commit as zero.** Tapping the number, changing your
  mind and tapping away is exactly how somebody backs out, and wiping the tally
  for it would be the worst available reading of an empty field.
- **`inputMode="numeric"`, not `type="number"`.** The phone keypad is the point;
  a number input adds spinner arrows beside the two stepper buttons that already
  do that job, and eats a scroll wheel passing over it on desktop.
- **The button and the box are one fixed width.** `min-width: 22px` fitted a
  single digit and nothing else: a gauge reading 100% shoved both buttons
  sideways, and the box was ten pixels wider than the button it replaced, so the
  stepper jumped the instant you typed. Measured at 117 → 108 before, 120 → 120
  after.

### Feedback: a GitHub issue or an email, sent by the person

`views/Feedback.tsx`, in the menu above Settings (pinned at the foot like it,
and on Home only if put there; only the first pinned row takes the free
space and the line above it, or the two split the space and Feedback sat
halfway down an empty menu). Pick **Bug**, **Feature request** or
**Feedback**, write it, and send it one of two ways (2026-11-18):

- **GitHub issue**: opens `issues/new` with the title, the text and a
  template (`.github/ISSUE_TEMPLATE/bug.md`, `feature.md`, `feedback.md`),
  whose labels GitHub applies whoever files it, where a `labels=` in the link
  is ignored for anybody without triage rights. The screen says issues are
  public.
- **Email** to `blueeverythingapp@gmail.com`, an address made for this since
  it ships in every release (`publish-check` exempts it by name): **Open in
  email app** (`mailto:`), **Copy message** and **Copy address**. Sending from
  the app itself waits for an email connector.

**The app sends nothing.** Each copy is somebody's own server, so there is no
shared place for a report to land, and posting to one would need a key in
every release. The person reads the report where it opens and sends it there.

**Diagnostics, never a log.** A server log records every request, so it is a
record of what somebody read, and today's was 2MB. A bug report includes
instead, ticked by default (unticked for the other two): the version, which
kind of server, the device and screen size, the browser, the screen opened
from (`noteScreen`, set as `App` draws), online or not, the packages on,
**the versions the server has run and the day each started** (`Updates:`,
from `session.versions`, `server/src/version-history.ts`; added 2026-12-05
after a report said only "since I updated"), and
**the last errors this device saw** (`recent-errors.ts`): requests answered
with an error or timing out (from `send` in `api.ts`, so packages' requests
too) and anything thrown or rejected that nobody caught. Twenty at most, three
days, per device in `localStorage`, sent nowhere. Each is scrubbed as it is
recorded (`scrub` in `feedback-text.ts`): queries (a page's names the
chapter), ids, long numbers, hosts, IP and tailnet addresses, email
addresses, user folders and tokens go. *See exactly what's included* shows
the very text, with *Clear recent errors*. `smoke` asserts the scrub; a
browser version (`Chrome/120.0.6099.230`) read as an IP address until the IP
rule learned to skip one after a slash.

**It fits the link or goes on the clipboard** (`fitted`): GitHub refuses an
issue address past about 8KB and some mail apps cut a `mailto:` near 2,000
characters. Too long, the description goes in the link and the diagnostics on
the clipboard, in the same press (the clipboard wants one); too long again, a
note in the link and the whole report on the clipboard. The links are real
anchors, for the reason the `discord:` link is. The draft is kept per device
until **Start again**, so going to the mail app and back loses nothing.

Verified in the pane at 375×812 and 1280×800: opened from Tasks it said "Was
on: tasks", both links carried the report, the two ways stack on a phone and
sit side by side with the menu docked, and no sideways scroll at either.
**Not verified**: GitHub's page or a mail app opening from it, since neither
was clicked, and the `feedback` label, which the repository does not have yet.

### Getting to a particular setting

`settings.dashboard_panel` is chosen on a Settings tab, which the friends panel
links straight to. Tabs made Settings navigable and made linking *into* it
impossible without help: the section you are pointed at may be behind a tab you
are not on, and landing on General while the answer is under Packages is worse
than not linking at all. `SECTION_TAB` maps a section id to the tab that holds
it, and a moment of highlight says "we brought you here" — otherwise arriving is
indistinguishable from the tab you opened happening to look like that.

**Three goes at the scroll, and the first two silently did nothing.** All three
switched the tab correctly, because that part is synchronous — the half that
worked hiding the half that did not, every time:

1. One `requestAnimationFrame`. The section is behind its tab *and* behind a
   `useAsync`, so at the next frame it is usually not in the document.
2. Retrying across frames — and cancelling on cleanup, while announcing
   "handled" up front. Clearing the request changes `focus`, which re-runs the
   effect, whose cleanup cancelled the loop it had just started. `onFocused` is
   now called at the *end*.
3. Still on `requestAnimationFrame`, which **does not fire at all when the page
   is not compositing** — a hidden tab, a window nobody is showing. `setTimeout`
   runs regardless, throttled at worst, for identical complexity.

Worth knowing beyond this one button: a probe built on `requestAnimationFrame`
measures nothing in a browser pane that is not on screen, so it will happily
report a working feature as broken and a broken one as working.

Three things there are worth knowing:

- **The hooks sit above `App`'s early returns**, and that is not style. React
  counts hooks per render, so a `useEffect` written after `if (checking) return
  …` is called on some renders and not others — it took the whole app down with
  error #310 on the pairing screen, which is exactly the render where those
  returns fire. The values the listener needs are fed to a ref further down,
  where they exist.
- **The focus request survives a render or two.** `App` holds the id and the
  target screen clears it once honoured, because that screen mounts and fetches
  at the same moment — firing once on mount would find an empty list and open
  nothing. Clearing it on use is what stops closing the editor reopening it.
- **The menu is measured, then clamped.** Its width depends on its longest label,
  which will change as items are added, so a hard-coded estimate is a thing that
  silently stops being true. `useLayoutEffect`, so the correction lands before
  paint rather than as a visible jump.

### Navigation

One left drawer, two behaviours, decided by a width you choose:

- **Docked** — always visible, content offset by its width.
- **Overlaid** — slides over the content. Opens by dragging from the left edge
  or with the ☰; closes by dragging back, tapping the backdrop, picking an item,
  or Escape.

**It can be put away at every width, which it could not.** The toggle used to
appear only below the breakpoint, so on a wide screen the menu was permanent
furniture: 260px of navigation you could not reclaim while reading something
that wanted the room.

#### The ☰ is fixed to the top-left of the screen and never moves

That is the whole feature, and it took three goes to get right — worth writing
down because the first two were both reasonable and both wrong.

1. **In the page header.** It moved with the content: docked, the header starts
   260px in and its column is centred in what is left, so toggling the menu slid
   the button up to 260px sideways. A control that is somewhere else every time
   you look for it is one you stop trusting.
2. **Inside the drawer**, with a handle on the screen edge once it collapsed.
   Worse: the control went away with the thing it opens, and the handle that
   replaced it was somewhere else again — vertically centred, which is not where
   anyone looks for a menu.
3. **`position: fixed`, top-left, above the drawer's z-index, rendered once
   outside both.** Verified at (10, 10) through docked → collapsed → docked, and
   again on a phone through closed → open → closed.

It is the behaviour every browser and YouTube have, and the reason is that a
menu button is hit without looking. A fixed hit target costs a little layout
work; a moving one costs a search every single time.

**It has a background of its own** (`--surface`, with a border). It had none,
so once a page scrolled under it the three lines sat on a chapter's number or a
cover and read as part of it.

**And a Back can sit beside it** (`FloatingBack.tsx`): a screen with a ‹ Back at
its top passes that button's ref, and once it has scrolled above the ☰'s line a
second Back appears next to the ☰, in the same pill on the same line, and goes
when the real one is back. A chapter list four hundred chapters long was a
scroll to the top to leave. Measured on scroll and resize rather than by an
`IntersectionObserver`, and drawn into `#root` rather than `body`, so the
reader, which hides `#root`, hides it too. Used by the chapter list, a series'
page, other sources, extensions and the offline shelf. A pane that is not
drawing delivers no scroll events, so testing it there needs one dispatched.

**Two things have to clear it**, and three custom properties are what keep them
honest: `--menu-clear`, `--menu-top` and `--menu-size`.

**The wordmark sits on the button's line**, and the alignment is derived rather
than eyeballed. The drawer's head takes the button's own top offset as padding
and reserves exactly the button's height, so `align-items: center` lands the
logo's centre on the button's centre whatever those two numbers become. A
hand-tuned `padding-top` would be right once and quietly wrong the first time
the button changed size. Measured: button, logo and wordmark all centre on
**y=26**.

**The title steps aside whenever the menu is not docked, and that is the second
time this rule has been written.** The first version did exactly this and was
replaced by a rule per column width: while the page was a centred 720px column,
a wide screen put the button hundreds of pixels from the title, and the indent
only pushed the heading out of line with the cards beneath it.

Uncapping the page ended that. Every screen now starts at the left edge of the
window, as Notes always did, so no width is wide enough to centre clear of the
button — and the per-width media queries went on answering the old question.
They took the indent away above 820px, which left the title sitting *under* the
button on every screen except the Dashboard-with-panel and Notes they named.
Found on the manga screen, where "Manga" was drawn through by the ☰.

A rule keyed to a layout fact is a claim about that fact, and it goes on
compiling after the fact changes. The cap was removed in one place and the
consequence surfaced in another.

Measured after the fix, title / end of the button / first card:

| width | menu | screens | title |
| --- | --- | --- | --- |
| 1440 | docked | Dashboard, Tasks, Manga, Settings | 272, aligned with the cards at 272 |
| 1440 | collapsed | the same, and Notes | 52, clear of the button at 46 |
| 1024 | overlaid | Dashboard, Tasks, Notes, Manga, Settings | 52 |
| 375 | overlaid | Dashboard, Tasks, Notes, Manga | 52, no sideways scroll |

The collapsed row needed the drawer's transition snapped first: in a pane that
is not compositing, its computed transform stayed at the *start* of the slide,
so `elementFromPoint` on the title hit the drawer and reported it covered.

The button sits **above** the drawer rather than below it, so an open drawer
does not cover the control that closes it. Asserted with `elementFromPoint`
rather than by reading the z-indexes, since that is the thing that actually
decides which one you hit.

**The breakpoint is `settings.drawer_breakpoint`, and the default moved from 900
to 1200.** 900 answered "is there room for a drawer beside a *task list*" — one
column of short lines — and a screen with columns of its own is squeezed a long
way above that: at 900 with the drawer showing, the content is left about 640px.
Offered as four named widths rather than a slider or a box, the same call the
refresh rate makes: these are a handful of real answers and "1200" is not a
decision anybody can make while "from a large laptop up" is. The top of the
range means *never dock*, which is a legitimate choice rather than a broken one.

**`settings.drawer_docked` is the default, not a live record of the toggle.**
Collapsing the menu to read something is a thing you do for a minute, and
persisting it would turn a temporary choice permanent by accident. The setting
says how the app opens; the button says what you have done since.

That distinction needed a guard. The shell reloads its settings on **every**
change announced over the SSE stream — a habit ticked off on the phone comes
down the same pipe — so an effect that simply applied `docked` would have
snapped the menu back open under your hands on any unrelated save. A ref holds
the last value actually applied, so only a change to *this* preference re-applies
it. Verified: collapsed by hand, then an unrelated setting written, and it stayed
collapsed.

`drawerDocked` is a **`number` in `api.ts`**, like every other boolean on that
type, because the row returns 0 or 1 — `voiceRetryMatchesFollowUp` is the
cautionary tale and it is quoted at the top of that file.

`useEdgeDrawer.ts` makes the drawer follow the finger rather than snapping at a
threshold, because a menu that moves with you reads as a drawer and one that
jumps reads as a bug. Two things there are load-bearing:

**Pinched in, nothing moves the page but the fingers on it** (`zoom.ts`,
2026-12-25). Reported from the phone as zooming in pulling to the left "as if
the page is refreshing". Two causes: this swipe took a finger moving about a
zoomed page, or the second finger of a pinch, for one opening the menu; and
`window.scrollTo(0, y)` names 0 for side to side, which on an iPhone moves the
zoomed view to its left edge. The manga reader's pages mode called that on
every touch (`stopTurning`, through `dragStart`). Use `scrollToY` in anything
that can run while somebody is looking at a page, and ask `isZoomed` before
moving it unasked. With the swipe out of the way, Chrome and Edge took the same
drag for a swipe back and left the screen, so that is off while zoomed
(`watchZoom`). Checked in headless Edge with two touch points, counting the
calls, since Chrome's `scrollTo` does not move the zoomed view: **the iPhone
itself was not tested**.

- **Axis locking.** Nothing is `preventDefault`ed until the drag is known to be
  horizontal. A vertical drag that happens to start near the left edge is
  someone scrolling the list, and stealing it would make the app feel broken.
- **The drag position lives in a ref, not in state.** Deciding open-or-closed
  from rendered state is a bug: React batches updates, so when the last
  `touchmove` and the `touchend` fall in the same frame the rendered value is
  stale and the gesture is silently dropped.

**The PWA does not import `@everything/shared`.** Its entry point pulls in zod,
which is 14KB gzipped in a bundle whose whole point is being almost entirely
framework — measured, when one helper was imported for a warning string. That is
why `api.ts` redeclares its row types by hand, and why the odd piece of display
copy is duplicated rather than shared. Anything with consequences stays in
`shared`, where it is under test, and the server enforces it.

**Sent compressed** (2026-12-05): `scripts/precompress.mjs` runs after
`vite build` and writes a `.br` and a `.gz` beside every script, stylesheet
and page over 1KB, with Node's own zlib, and `@fastify/static` sends the one
the browser accepts (`preCompressed: true` in `server/src/app.ts`). Until then
everything went as it was: 488KB for the main script (127KB as brotli), about
2MB in all (517KB). A friend's Android phone took about 95 seconds to open
after updating to 0.6.5 and froze on changing tabs meanwhile, while the PC was
fast: an update renames every file, so the phone fetched them all again over
Tailscale, and a screen opened then waited behind them. Measured here with
curl: each file decodes byte for byte, a missing one is still a 404, and the
source maps are left uncompressed, since only devtools asks for them. Not yet
confirmed on his phone.

Served by Fastify from the same origin as the API, so there's no CORS, no
configured API host, and one URL for both the app and its data. Auth is the same
bearer token the agent uses, held in `localStorage`; any 401 drops the whole app
back to the pairing screen.

Only `/api/*` requires a token — the shell has to load before there's anywhere
to type one, and it carries no data of its own.

### Theme and accent

Two independent axes, both stored server-side so the phone and the PC agree:
`theme` is `dark` (default) / `light` / `system`, and `accentColor` is one of
eight names. Blue on dark is what a fresh install gets.

Server-side rather than in `localStorage` because picking a colour on the phone
and finding the PC still amber reads as the change not having saved. The browser
still keeps a copy, but only as a *cache* — written from server responses,
never from a click.

Applied as attributes on `<html>`:

```
<html data-theme="dark" data-accent="blue">
```

Kept as two attributes rather than one combined class because they are chosen
separately, and folding them together would mean eight accents × two themes =
sixteen blocks to keep in step. Each accent instead declares two lines per
theme, and nothing else has to know it exists.

**Each accent is defined twice, once per theme, and that is not duplication to
factor out.** The dark values are light enough to read against `#14161c`; the
light ones are darkened until they carry white text. No single hex satisfies
both, and the one that "mostly works" is the one that makes a button label
unreadable on exactly one screen. `--accent-text` is stored alongside each so
legibility is a decision someone made rather than a runtime luminance guess.

**`system` is resolved in JS, not by a media query.** The setting has three
values and CSS understands two, so leaving it to `prefers-color-scheme` would
make `dark` and `system` indistinguishable in the stylesheet — and an explicit
`dark` would flip to white the moment Windows decided it was morning.
`resolveTheme()` in `theme.ts` is the one place that decides.

**An inline script in `index.html` stamps the cached look before first paint.**
The real setting is a round trip away, which is long enough to paint the default
first — on a dark app that is a white flash on every cold load, the most
noticeable thing a theme can get wrong. It is blocking and inline on purpose; a
deferred module would run after first paint and defeat the point.

The swatches on the Settings screen carry their own `data-accent` and inherit
the real `--accent` from the same rules the app uses, so the button shows
literally what applying it will do. A second copy of the palette there would be
one more thing to keep in step, and the first colour to drift would be the one
nobody looks at twice.

Changes apply optimistically on click, before the save returns — a colour picker
that waits for a round trip to show you the colour is the one interaction where
latency is unacceptable, since you are choosing by looking.

### The mark

Five choices: the pause glyph (default), a circle, a triangle, a square, or an
uploaded picture. It takes the accent colour, so the icon and the app always
agree.

**Rendered per request, not at build time.** `src/icon.ts` draws the PNG and
`routes/icon.ts` serves `/icon/<size>.png` and a generated
`/manifest.webmanifest`. A static file could not follow a setting — the home
screen and the tab would keep showing whatever was current when the app was
built.

Both are **outside `/api/`**, and that is load-bearing: `auth.ts` protects
exactly that prefix, and the manifest and icons are fetched by the browser
itself — the iOS installer, the taskbar, the tab strip — none of which will
ever send a bearer token. Under `/api/` the app would have been uninstallable
on the phone, and only on the phone. The *writes* are `/api/logo` and local-only
like every other write that touches this machine.

**Icon URLs carry `?v=accent-shape-version`.** Browsers, the iOS home screen and
the Windows shell all cache icons hard; without a changing URL a new mark would
never appear. The server ignores the query — it only exists to change the URL.

In the page the mark is **inline SVG** (`Logo.tsx`) rather than an `<img>`, so it
repaints from `var(--accent)` in the same frame as everything else. Fetching a
PNG would make the logo the one thing that lagged a round trip behind the colour
that was just picked. That means the four shapes exist twice — as SVG here and
as arithmetic in `icon.ts` — which is real duplication, accepted because the
alternative was an SVG rasteriser on the server or a visibly laggy logo.

**The accent hex table is also duplicated**, in `ACCENT_HEX` (shared, for the
renderer) and in `styles.css` (for the app), because the PWA does not import
shared and CSS cannot import TypeScript. Neither copy can go, so
`make-icons.mjs` compares them and **fails the build** if they drift.

**It also refuses a `var(--x)` that nothing declares**, and that check exists
because of a real one. `--card` was used by nine rules and defined by none: the
context menu, the gauge track, code blocks, the live thumbnail and four hover
states. CSS has no error for this — an undefined custom property makes the
*whole declaration* invalid, so `background: var(--card)` is not a wrong colour,
it is **no background at all**. The right-click menu had been transparent for as
long as it had existed, with the page showing through it, and nothing anywhere
said so.

It is the same class of mistake as the palette drift and is refused in the same
place. `var(--x, fallback)` is exempt, since a fallback is a deliberate default
rather than a typo. All nine became `--surface-raised`, which is what the name
was reaching for — a surface lifted slightly off the one behind it.

`logo_shape` is `image` when a picture is uploaded rather than there being a
separate flag — the two are exclusive, and a `useCustomLogo` boolean alongside
a shape would allow "custom picture *and* triangle". Setting it to `image` with
nothing uploaded is refused by the route, since the schema cannot see the disk
and a silent fallback to the pause glyph looks exactly like a failed upload.

### Icons on disk

Three things still cannot be served: the Windows shortcut's `.ico`, the
extension's toolbar icons, and the `dist/` fallbacks referenced before any
JavaScript runs. `npm run icons -w @everything/web` builds those from the
defaults, and takes `--accent` / `--shape` to match a changed setting. It
imports `drawIcon` straight from the server, running under `node --import tsx`,
so there is one definition of what a triangle looks like rather than two that
disagree.

`packages/web/scripts/make-icons.mjs` generates them at build time with a small
hand-rolled PNG encoder — no image library, no checked-in binaries. The mark is
a pause glyph, since the app's whole idea is holding something back until the
moment is right.

### Offline: the app keeps working without the server

`web/src/offline-sync.ts` and `offline-effects.ts`. Every screen opens with what
this device last saw, under a banner saying it is offline and since when; what
you do meanwhile is queued and sent when the server answers again.

**Reads are kept by `send()`, not by the service worker.** Every successful
read under `/api/` goes into the `everything-data-v1` cache, keyed by path, and
answers when the server cannot — at once when already known to be offline,
after a timeout when the PC is asleep (a request over Tailscale to a sleeping
machine hangs rather than failing), and when `tailscale serve` answers with its
own non-JSON gateway page. The service worker still never caches `/api/`; it
keeps the shell, as before.

**Never kept**: the vault, whose decrypted secrets have no place in a browser
cache; the event stream; who is online and the voice agent's state, which are
lies when stale; and browsing manga sources. The list is `NEVER_KEPT`.

**The banner is not optional.** A list from this morning shown as the current
one is the stale-data-as-fact this app is built against, so every screen says
when its data is from and how many changes are waiting.

**What it says depends on the device.** Downloads and kept reads live in *this*
browser, so what can happen to them is a fact about the device: iOS clears a
web app's storage when the phone runs short of space (and, in a Safari tab
rather than from the Home Screen, after about a week unvisited), a computer's
browser only when its disk is nearly full, and on the PC that runs the server
"offline" can only mean the app has stopped — so "needs the PC" is nonsense
said to the PC. `web/src/device.ts` answers which device this is, once; it had
been three copies, in the banner, the offline screen and push. The manga
package's sentences are gathered in `device-text.ts` so its four screens word
each fact one way. None of it is a security decision: what a device may *do*
is still the server's call.

**Writes queue only when they have a local effect.** `registerOfflineEffect`
says how a change edits the kept reads — a tick bumps the saved habit's count —
and answers as the route would, so it shows at once. A change with no effect
registered is refused with "needs the PC" instead: an action queued invisibly
reads as the app ignoring you. Registered: tasks (add, change, delete), habits
(tick, untick, set, edit, reorder), notes (write, edit, delete), dismissing and
snoozing reminders, and settings. Note folders and anything about devices or
packages are deliberately not.

- **Replayed in order, with the time it happened.** `x-happened-at` rides on
  each replayed change, and `server/src/happened-at.ts` honours it for habit
  ticks, finishing a task and time entries — within a month back, and never the
  future. `smoke` asserts a tick from a day and a half ago lands on that day.
- **Things created offline get a temporary id** (`offline-…`), swapped for the
  real one on replay — in the queue and in any later request, since a screen may
  still hold the temporary one. Changes wait behind anything already queued, or
  a note created offline could be edited on the server before it exists.
- **Consecutive edits to one thing merge.** A note typed offline saves every
  second; forty replays of one paragraph would be forty requests to reach the
  last of them.
- **A change the PC refuses on replay is listed on the banner**, not dropped
  quietly — it did not happen, and you should know.

**A request that times out is not yet "offline".** `send` asks `/health`
first, which needs no token and answers in milliseconds from a server that is
merely busy. If it answers, the request was slow, not lost: nothing is marked
offline, and a change is **not** queued, because one that timed out may well
have happened and replaying it would do it twice. A read with a saved copy shows
that copy; anything else says the PC is taking too long. The session is the
exception and still goes to the offline screen, since an ordinary error there
would mean the pairing screen. This was a slow Play being reported as the PC
being gone.

**Coming back is noticed twice**: the live stream reconnecting, and a probe
every twenty seconds while offline *and on screen*. Either flushes the queue and
refetches every screen. The probe does nothing in a hidden pane, which is why a
test in the browser pane sees the stream find it first.

Packages with their own clients (manga, weather) go through `apiRequest`, core's
request exported, so they are kept and refused the same way rather than each
writing a copy of the rules.

**The service worker must never delete caches it does not own.** It deleted
every cache but its own on update, which was harmless until anything else
stored data — and would then have emptied downloads and kept reads on the first
update. It deletes only `everything-shell-*` now.

**Testing it** needs no stopped server: a small proxy on another port forwards
to the app and, when switched, drops every `/api/` request mid-connection, as
losing signal does. The in-app browser refuses service workers, so the shell's
own offline behaviour is proven on the phone, not there.

**What it costs**: about 4KB gzipped on the main bundle (94.8 → 98.8), for the
cache, the outbox, the effects and the banner.

### A window older than the build reloads itself

`stale-build.ts`. Screens and Dashboard cards are separate files fetched the
first time they are shown, named by a hash that changes every build, so a window
open across a rebuild asks for names the server no longer has. The failed import
took the whole page down: a blank window, which is also exactly what an app that
has broken looks like. Found by opening the Dashboard in a window left open
through a restart.

Vite raises `vite:preloadError` for a failed import, and cancelling it stops the
error, so the page cancels it and reloads, which picks up the new build because
the service worker fetches the page network-first. Three guards:

- **Cancelled only when reloading.** Cancelled and not reloaded, the import
  resolves to nothing and React fails on that instead, worse than the error.
- **Once a minute at most** (`sessionStorage`), so a build that is genuinely
  missing a file shows its error rather than reloading forever. If storage
  refuses the record, it does not reload at all, for the same reason.
- **Not while offline**, where a reload would trade what is on screen for the
  cached shell and still could not fetch the part being opened.

Verified by renaming the shelf card's file in `dist/` under an open window:
opening the Dashboard reloaded once, and with the file still missing it stopped
there.

**The window still went white, because the server said yes.** A missing file
under `/assets/` fell through to the single-page fallback, which answers every
unknown path with `index.html` and a 200. So the old build's main script came
back as HTML: the browser refuses to run it, no `vite:preloadError` fires
because it is not a lazy chunk, and `stale-build.ts` lives inside the very
script that never ran. The service worker then saved the HTML under the
script's name. Found in `server.log` on 0.5.7's first morning: at 07:09, as a
game ended, the window asked for `index-C2EHJ3IR.js` and `index-H441vTLu.css`,
names from builds earlier that day, without asking for the page first, and got
the page back for both. A reload at 10:34 fetched the page and was fine.

Three changes, one per layer that got it wrong:

- **The server 404s a missing file** (`app.ts`): anything under `/assets/` or
  with an extension. Only extensionless paths are client-side routes, which is
  all this app has, since its views are in the hash.
- **The page reloads itself when its own script or stylesheet fails** — an
  inline listener in `index.html`, before the module script, because it has to
  run without it. Same once-a-minute record as `stale-build.ts`, and not
  offline. Verified by adding a script for a missing file to an open page: it
  reloaded and drew; a second within the minute did nothing.
- **The service worker hands back the shell only for a page** (`sw.js`). Offline
  it answered a missing script with `index.html` too, the same white window by
  another road. Its cache is `v2`, so the v1 copy holding HTML under a script's
  name is deleted on activation.

**Coming back to an app left open across an update reloads it first**
(`reloadOnResumeAfterUpdate`, 2026-12-05). A friend's Android phone after
0.6.5: long loading and freezing on every tab change, gone once the app was
closed fully. An installed app in the background is kept in memory as it was,
so returning to it is the old build, and each screen not yet opened is a file
the server no longer has; the preload reload above happens once a minute, so
tabs were a reload or a failure each. Whether that was the cause is not
proven (the files being sent uncompressed is the likelier one, see **Sent
compressed**), but the gap was real. On becoming visible the page fetches `/` (`no-store`) and
compares the main script it names with its own; a different one reloads,
under the same once-a-minute record. One small request per return, nothing
while hidden or offline. Verified in the pane with `visibilityState` faked:
the same build did nothing, a page naming another script reloaded once.

### When the server is not running, the window is still there

The service worker caches the shell, so stopping the server leaves the app
window open and looking fine while every request fails. That failure used to be
indistinguishable from a 401 — it dropped you on the **pairing screen**, asking
for a device token, which is the one thing that was not broken. `api.ts` now
throws `ServerUnreachable` for a network failure specifically, and `App.tsx`
renders `Offline.tsx` instead.

**That screen is now the first-run case only.** A device that has used the app
opens it offline with what it last saw — see **Offline** below — so this screen
appears only when there is no saved session at all. On the PC itself, where
"offline" means the server is stopped, the offline banner carries the same
**Start it** link, so nothing that screen offered is lost.

That screen offers to start it, through an `everything:` URL registered in HKCU
by `scripts/register-protocol.ps1` (run by `Create Desktop Icon.cmd`, alongside
the shortcut — both answer "set this machine up to run the app"). A web page has
no other way to launch a process.

**The command takes no `%1`.** Nothing from the link reaches PowerShell, so the
whole of what any page on the internet achieves by invoking `everything://` is
starting your own app — the same thing the desktop shortcut does. Verified:
`Start-Process "everything://start"` with the server down brought it back up.

**The click itself is a real `<a href>`, not `location.href` in a handler.**
Chromium gates handing a URL to an external program on a user gesture and treats
an anchor navigation as one far more readily than a scripted assignment, which
it drops silently. Expect a one-time "Open Blue Everything?" prompt; that is the
browser asking the right question in the right place.

**This is the one part not verified end to end here.** The automation browser
refuses external-protocol launches outright, so a real click produced no launch
and no console error — which is what that policy looks like, and also what a
broken button looks like. The handler and the screen are each verified
independently; the handoff between them needs one press in a real window.

The fallback is therefore always on screen rather than behind the failure — the
file to double-click, named — because a protocol that was never registered does
nothing visible at all. The button is hidden entirely off loopback: from the
phone over Tailscale it could only ever appear to do nothing.

### Time passing is something changing

"Only when something changes" was the default and was not quite true: *time* was
changing and the screen was not showing it. A friend read "away 25m" for an hour,
a gauge said "empty in 4 hours" all evening, and the weather said "1 hour ago"
long after it was three. Every one of those is arithmetic on data already in
hand, so the fix is not a refetch — the screen only needs telling that the clock
moved.

`clock.ts` is **one interval with a subscriber list**, started when the first
component asks and stopped when the last goes, so a screen with no durations
pays nothing. Ten seconds, which is finer than anything displayed: nothing shows
seconds, so a number is never more than ten seconds late, and a minute-long tick
would leave "away 4m" standing for up to a minute after it became five — the
sort of small wrongness that is hard to notice and impossible to trust.

**It makes no requests, and that is the distinction the two settings draw.** The
refresh interval decides how often to ask the *server* anything; this decides how
often what is already on screen is redrawn. Leaving refresh off and still having
the timers tick is what "only when something changes" should have meant.

#### Ageing a value the server resolved

A gauge is the harder half, because its level and both countdowns are computed
server-side and are correct only as of the response. `useAsync` therefore reports
`receivedAt`, and the row ages the numbers forward by `Date.now() - receivedAt`.

**That is a duration, not a comparison, and the difference is what keeps it
compatible with the rule that the level is resolved on the server.** The
objection there was that a phone a few minutes out would draw a different gauge
from the PC — true, because comparing a server timestamp against a local clock
inherits the offset. A stopwatch started when the bytes arrived is the same
length on both devices however wrong either clock is, and it re-syncs to the
server's answer on the next fetch.

Verified with the refresh setting **off**: a gauge went 38% → 37%, away timers
went 23m → 28m and 4h 4m → 4h 9m, and the only requests in that window were the
handful the server announced.

**One thing still needs a fetch**, and is worth knowing rather than discovering:
the weather's *temperature* is picked from the stored hours server-side, so
crossing an hour boundary changes it only on the next read. The age beside it
ticks; the number waits. Doing that in the browser would mean a second copy of
the timezone matching `sliceHours` documents at length.

### Refreshing the Dashboard on a clock, if you ask

**Nothing here polls, and that is worth stating before the exception.** A change
made anywhere announces itself over `/api/events` and every reader refetches
when one lands — which is why a habit ticked off on the phone appears on the PC
with no timer involved. There is no interval anywhere in the PWA.

What that cannot cover is data moving at *somebody else's* server with nobody to
tell us: a friend going idle on Steam, an hour passing inside a stored forecast,
a duration on screen counting up. Those advance only when something happens to
trigger a read, so a Dashboard left open sits still — which is what prompted
this.

`settings.dashboard_refresh_seconds`, **0 and off by default**, offered as five
named options rather than a slider: a slider is right for a number on a
continuum and wrong for a handful of alternatives where every position between
them is a worse version of a neighbour.

**It reuses `notify('all')`, which is the whole design.** That is exactly what
`visibilitychange` already does when the app returns from being backgrounded —
the same claim, "anything could have changed", through the same path. Nothing
new subscribes, and no reader learns a timer exists.

**Only while the tab is visible.** A background tab that kept refetching would
spend requests on a screen nobody is looking at, and coming back to the app
refetches anyway through the visibility handler.

**One tick is one request per endpoint, not per reader**, because `api.ts`
coalesces concurrent GETs of the same path. Measured in the browser at a 30s
setting: two ticks exactly thirty seconds apart, seven requests each, against a
Dashboard whose readers number rather more than seven.

Bounded 0–3600 and integer-only. Below ten seconds this stops being a refresh
and becomes the polling the attention loop was tuned to avoid; above an hour it
is off with extra steps.

Verifying the visible branch needed the pane's `visibilityState` overridden,
because a browser pane that is not compositing reports `hidden` forever — the
same limitation that makes `requestAnimationFrame` and `ResizeObserver` measure
nothing there.

### The PWA can outrun the server, and must not explode when it does

The three packages restart independently, and `start.ps1` rebuilds the PWA when
the sources are newer — so the ordinary case right after an edit is a browser
holding the new bundle while the old server process is still running. The voice
fields are therefore **optional in `AppSettings`**, with a `serverSupportsVoice`
guard, and the screen says "the server is running an older version" instead of
rendering.

That is not hypothetical: reading `wakeWord` off a response that predated it
threw, and took the entire Settings screen down with it. A stale server should
look stale, not broken.

**Off by default.** It is the only feature that holds a microphone open, so it
is something you switched on, not something you find already running. Turning
it off in Settings releases the device immediately.

### A row never squeezes its words (2026-11-29)

Reported from an iPhone as a trip's places reading "N o b H i l l F o o d s"
down the card. The row was name, kind, ↗, ✕; the kind `<select>` took the
`width: 100%` every field gets, a flex item with a 100% basis wins the row,
the name's button (`.grow`, `min-width: 0`) went to 0px, and buttons break
words anywhere (`overflow-wrap: anywhere`), so it wrapped a letter a line.
The same thing a checkbox did earlier (`controls.css` tells it). One Settings
dropdown already carried an inline `width: auto` from somebody meeting it
before, a fix that protected one screen.

Fixed where it starts, twice over:

- **`.row > select`** is `width: auto; flex: 0 1 auto` (`controls.css`): as
  wide as its choices, shrinking before the text does. `select.grow` fills.
- **`.row > .grow`** has `min-width: min(6rem, 100%)` (`content.css`): a
  growing column keeps a few words whatever sits beside it, so the next field
  nobody thought of cannot take it to nothing. Long names still truncate.

**The sweep that finds it**, run in the pane at 375×812 after any change to a
row (define it, then call it on each screen): it lists text boxes narrower
than 48px and taller than two and a half lines.

```js
window.squeezed = () => [...document.querySelectorAll('body *')].filter(e => {
  const r = e.getBoundingClientRect();
  if (r.height === 0 || e.closest('[hidden],.leaflet-container')) return false;
  if (e.textContent.trim().length < 4 || e.children.length > 3) return false;
  return r.width < 48 && r.height > (parseFloat(getComputedStyle(e).lineHeight) || 22) * 2.5;
}).map(e => `${e.tagName}.${e.className} "${e.textContent.trim().slice(0, 24)}"`);
```

Run after the fix over every screen and the four Settings tabs, with
`location.hash = '#/<screen>'`: nothing squeezed and no sideways scroll on
any; the place row went from name 0px / dropdown 239px to 159px / 80px.

