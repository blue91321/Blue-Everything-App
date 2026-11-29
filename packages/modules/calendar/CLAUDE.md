# Calendar (packages/modules/calendar)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

### Calendar: your own events, links, files, and a reminder before each

`packages/modules/calendar/` (2026-11-13), asked for as "a calendar section
and a way to import ICS files, maybe also connect with Google Calendar". Three
choices were put and taken as recommended: Google by **pasting the calendar's
secret iCal address** rather than an OAuth connection (a link needs no Google
Cloud project, works the same for Outlook and Apple, and a read-only link is
all a reminder needs); **your own events are made and edited here**, linked
calendars read-only beside them; and reminders asked about **in onboarding, or
the first time the calendar is opened** for somebody who updated into it,
yes by default, with when set per event. `npm run calendar-check -w
@everything/server` proves the rules with no network.

**An event is a wall clock in a zone, not an instant** (`time.ts`): a weekly
3pm meeting is at 3pm on both sides of a clock change, which an instant plus
seven days is not. Instants are worked out when needed, with the trips
package's `zonedToUtc` copied as `instantOf` (a package may not import
another). The screen shows every event in the device's zone; an all-day event
is a date, and the same date everywhere. A new event is made in the device's
zone, which is what "3pm" meant when it was typed.

**Repeats are RFC 5545's RRULE as calendars use it** (`recur.ts`): daily,
weekly, monthly, yearly, every N, a count or an end date, weekdays with an
ordinal ("second Tuesday", "last Friday"), days of the month (negative from
the end) and months. BYSETPOS and the hourly and finer ones are left out, and a
file that used them says so on the import's preview. Days are worked out as
dates and the event's own time put on each. The editor offers the usual
shapes (every day, weekday, week, month on a date or a weekday, year) and
keeps a file's rule it cannot show as one of them, as "As it is".

**Changing one of a series** asks *only this one*, *this and later ones* or
*all of them*. One is taken out of the series (`skip`) and becomes an event of
its own; later ones end the series the day before and start a new one; all
moves the series' own first day by as much as this one moved. **Taken-out days
move with a series whose time moved** (`shiftSkips`): they are walls, so a
weekly 3pm with the 16th taken out, moved to 10am, takes out 10am on the 16th,
or the 16th would come back beside the copy moved off it. Found by doing
exactly that in the pane.

#### Files and links

**`.ics` is read by hand** (`ics.ts`), the call `zip.ts` and the PNG writer
make: lines unfolded, parameters with quotes, text unescaped, and only
`VEVENT`s (alarms in a file are its own app's; reminders here are this app's).
Zones are taken by name: an IANA name, Mozilla's prefixed form, or a **Windows
name**, which Outlook writes ("Eastern Standard Time"), mapped from a table of
the common ones. A file's own `VTIMEZONE` blocks are not followed; a zone
nobody knows is read in this PC's and the preview says so. A moved occurrence
(`RECURRENCE-ID`) is taken out of its series and kept as its own event; a
cancelled one is only taken out. **An import is previewed first and writes
nothing**, like the vault's and the notes', and is merged by UID, so importing
the same file twice changes nothing the second time (`merge.ts`).

**A link is an address somebody pastes that the server fetches by itself**, so
`link.ts` holds it to what a calendar link is: https only (webcal rewritten;
plain http refused, since the address is the secret), no password in it,
three redirects each checked again, 20 seconds, 10MB, and the answer must be a
calendar. **It never reaches inside**: the name is looked up as the connection
is made (a `lookup` hook on the request, not a check before it, so a name
cannot answer one address to the check and another to the fetch), and this
PC, the home network, the tailnet and link-local are refused, by core's
`isPrivateAddress`, which the manga package's FlareSolverr door uses too. Verified: `127.0.0.1` refused by
address, `localtest.me` (a public name pointing at 127.0.0.1) refused at the
lookup. A link is shown with its secret part hidden, never sent back whole.

**A link's events are kept on disk as fetched**, with when, so the calendar
shows with the link unreachable and says how old it is; a failed fetch is
written on the calendar beside the events it could not replace. **A refresh
keeps each event's id** by UID, and with it the reminders already raised and
any reminder times you set on it here (a linked event is read-only except
those). Refreshed when the screen reads a link not asked for in an hour, and
by the reminder timer when one is six hours old. `triedAt` is what that counts
from, not `fetchedAt`, or a link that keeps failing would be asked every
second.

#### Reminders, and the one timer

A reminder is an ordinary nudge (`reminders.ts`): it waits for a good moment
and holds back during a game. What it carries is a **deadline a few minutes
before the start** (five, or the start itself for a reminder at the start), so
a meeting is not missed for a match that ran long, in the calendar's colour.
**An all-day event's has none**: a birthday is not worth breaking into a game
for. Each expires when its event ends.

When: the event's own offsets, else its calendar's, else the usual (15 minutes
before an event at a time; 9:00 on the day for an all-day one, stored as
minutes before midnight, negative for after). A calendar can be set to remind
about nothing (a holiday calendar), and a hidden one never reminds.

**One timeout to the next reminder**, Trips' arrangement: re-armed after every
change and at least every six hours, `unref`ed, cleared on close; the same wake
refreshes old links. What was raised is recorded by occurrence and offset
(`raised`), so a restart or the PC waking raises nothing twice; a reminder may
still be raised until its event starts, or ten minutes past its own time.
**Changing or deleting an event takes back its reminders still waiting** and
forgets them, so the event as it is now is reminded of afresh; one already
shown stays recorded, so fixing a typo does not remind you twice.

Verified with a throwaway database and data folder (so nothing appeared on
screen): an event ten minutes away raised `📅 Probe meeting`, "Today at 12:03
PM to 12:33 PM · Room 4", deadline five minutes before, expiring at the end, in
the calendar's blue; moving it expired that one and raised the moved one.

#### Asking about reminders, from a package

**Core's onboarding asks packages' questions without naming them**
(`onboardingSteps` in `features/index.ts`): a package's `web/onboarding.tsx`
is found by glob like its view, and asked before core's last step, only for a
screen the person chose to show. The calendar's is `ask.tsx`, which the screen
also shows as a card until answered, for an install whose onboarding was done
before the calendar existed.

#### Smaller things

- **The calendar a screen saw before anything was saved has a fixed id**
  (`mine`). It was a random id made on every read of a missing file, so an
  event added to it was refused as "no such calendar". Found on the first add.
- **One `Intl.DateTimeFormat` per zone, kept.** Making one costs far more than
  using one: a 3,000-event import went from 1.8s to 0.27s, and reading a month
  of it from 1.4s to 0.2s.
- **The month is a dot per event on a phone** (a container query on the
  screen's own width), the chosen day's list under it saying what they are; the
  week starts on the locale's first day (`Intl.Locale` week info).
- **"This week" on the Dashboard** (`calendar:upcoming`, the old "Coming up"
  card's id, so a Dashboard that had it has this): see below.
- **Routes announce under the package's own scope** (`calendar`,
  `announce: false` on each), so a change reloads the calendar's readers and
  not every screen.

Verified in the pane at 375×812 and 1280×800 against the running app with
throwaway events and calendars, then deleted: Google's public US holidays
calendar added by link (317 events), a weekly event moved for one occurrence
and then all of them, a `.ics` with a Tokyo-time series imported and shown at
16:00 here, the Dashboard card, and no sideways scroll at phone width.
**Not verified**: a real secret link (only a public one), and the onboarding
step on a new copy.

#### Tasks on the calendar, and the week on the Dashboard (2026-11-20)

Asked for as "use the calendar but just one week of it to show what's
upcoming" and "the Canvas connection should actually put stuff on the
calendar". Three looks were offered as mockups; Week was picked, with Grid and
Today wanted as well, and the grid's text had to be readable.

**Canvas reaches the calendar by being a task** (`server/tasks.ts`). The
coursework sync already turns assignments into ordinary tasks (`source:
'canvas'`), so the calendar reads core's `tasks` table, which a package may,
rather than writing a second copy into `calendar.json`. An extension moves the
deadline here because it moves the task; handing it in ticks it here; there is
nothing to keep in step and no import of the integrations package. Every task
with a due date is shown by default; Calendars → *Tasks on the calendar*
narrows it to those from a service (`synced`, any `source`) or none
(`taskLayer` in the store). Dropped tasks are left out, done ones struck
through. They remind as tasks, never as events, or an assignment would be
said twice. Readers watch the `tasks` scope beside `calendar`.

**A task's box ticks the task** (`task-bits.tsx`, `PATCH /api/tasks/:id`), so
the Dashboard's list and Canvas's "handed in" agree with the calendar; its name
is a link to the assignment (`sourceUrl`), else the Tasks screen. Drawn in one
colour, amber (`TASK_COLOR`), whatever the calendars' colours, so they read as
one layer.

**The card has three looks, chosen on it and kept per device**
(`calendar.card-layout`), since a phone and a monitor want different ones:

- **Week**: seven columns; under 560px of card, a row per day. Names run to
  four lines, because assignment names differ at their ends ("M9 Quiz -
  Lymphatic System – Dysfunction"); at two, four quizzes read the same.
- **Grid**: by the hour. **A block is never shorter or narrower than its
  text** (`grid-layout.ts`, no imports, asserted by `calendar-check`): at
  least 56px tall (the time and two lines of name; 42 was measured cutting the
  second line), at most as many side by side as leave 60px each, the rest a
  "+N more" column that opens the day. **Tasks are not blocks**: they have a
  *due* row above the hours, as a calendar app puts them. Drawn as blocks, six
  assignments at 11:59 pm were six 20px slivers under an empty evening. The
  hours run from the week's first event to past its last (8 to 8 with none);
  with no timed events the grid is one line saying so. A narrow card shows
  three or four days with arrows (measured, three ways, for the reason the
  weather graph gives), and there folds a day with more than three things due
  to two and "+N more due".
- **Today**: today in full with "in 40m", a line per day after; more than two
  tasks due on a later day fold into "6 due by 11:59 PM", names on hover.

`/api/calendar/upcoming` takes `from` (the start of the card's first day on the
screen's clock, up to eight days back) and up to 42 days, so the days are whole
and what already happened stays on them.

**How many weeks, and which day starts them** (the card's ⚙, per device:
`calendar.card-weeks`, `calendar.card-start`). Week and Grid show 1 to 4 weeks
from the chosen first day: today, yesterday, or the last Saturday, Sunday
(the default) or Monday. Each week is its own strip or its own hour grid with a
date label over it; a narrow Grid pages through all the days instead, opening
on the page with today. Days already gone are dimmed. Today ignores both: it is
always today and the six days after. One request covers both views, so
switching asks nothing. The order of the views on the card is Today, Week,
Grid; Week is still what a device opens on until one is picked. Verified in
the pane: each start lands right on a Friday (Saturday is the 14th), three
weeks from Sunday labelled Nov 15 – 21 to Nov 29 – Dec 5 with last week's
handed-in M8 items struck through, two stacked grids, and at 375px the pager
opening on Wed 18 – Fri 20.

Verified on the running app with the real Canvas sync (eight M9 items due
Sunday to Wednesday) and, in the grid, made-up events injected into the page's
own responses so nothing was written: every block's name inside its block at
1024 and 375 wide, four overlapping events as one and "+3 more", no sideways
scroll, the tick sending `status: done` for the right task (intercepted, so
the real one stayed open), and the month showing six due on Sunday with their
course. **Not verified**: how it looks on the iPhone itself.

