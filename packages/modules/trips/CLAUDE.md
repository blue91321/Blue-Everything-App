# Trips (packages/modules/trips)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

### Trips: flights, a map, and the to-do list

`packages/modules/trips/`. A trip is a name, optional dates, and three lists:
flights, places and a checklist. Each feeds the to-do list, which is the reason
it is in this app rather than in an airline's: "leave for the airport" is the
reminder that must not land mid-match and must not be missed either, and as an
ordinary task with a due time the nudge engine already does both. `npm run
trips-check -w @everything/server` proves the rules with no network.

**A flight is a number and a date.** With a flight service key, one lookup
fills in the airports and times. Without one, or when the service does not know
the flight, the screen asks for the two airports and two times, and those are
**times at those airports**: 8:30 at DEN is 8:30 in Denver whatever zone the PC
is in. `zonedToUtc` places them with each airport's zone, asked of `Intl`; near
a clock change the first guess can be an hour out, so the offset at the guess is
tried and kept if it holds, and 2:30 on the morning clocks go forward lands an
hour later, as a wall clock does. Every time on screen is shown in its airport's
zone too, the way a boarding pass shows it.

**The airport table is fetched, not shipped.** Typed times need a zone and the
map needs a position, so `airports.ts` fetches the MIT-licensed `mwgg/Airports`
list once, cuts it to the ~7,000 airports with an IATA code and keeps it as
`data/trips-airports.json`. The voice models' reasoning: data from elsewhere,
fetched when needed. With a key the service sends each airport's position and
zone, so the table is only the fallback.

**Live status is AeroDataBox through RapidAPI**, with your own key, chosen
because it has a free plan you sign up for, needs no card, and reports gates.
`GET /flights/number/{number}/{date}`, the date being the departure date at the
departure airport, the date on a booking. Its free allowance is counted in
units, and the unit price of a lookup is theirs to set, so this counts
*requests* against a monthly budget you choose (250 by default) and the screen
says to check their pricing. Every request goes through the one function that
counts. The key is local-only to set and never sent back to a browser, like
every credential in the integrations package.

#### Watching a flight is the one timer here, and it is a single timeout

Delay alerts cannot be refresh-on-read: a gate change is only worth something if
it reaches you while you are doing something else, the argument the coursework
sync makes for its half-hourly check. But it is one `setTimeout` to the next
moment any flight is due a look (`nextCheckAt`), re-armed after every change and
at least every six hours, `unref`ed and cleared on close. With no key it never
runs; with no flight inside a day of leaving it sleeps until one is.

The spacing: nothing until a day before, every four hours until four hours out,
every twenty minutes until it leaves, hourly in the air, and once just after
landing for the baggage belt. About twenty requests a flight, all on its day,
which `trips-check` counts (22 for a three-hour flight). The windows run from
the **best known** times, so a flight three hours late is watched until it
actually goes. Reading the trips list also starts a look at anything due, in
the background, so a phone opened after the PC slept is not shown an old gate.

Lookups hold the store across somebody else's server, so the store is read
again afterwards and only the lookup's fields are copied, onto flights that
still exist. The manga sweep's lesson, applied from the start.

**What is worth a nudge** (`changesWorthSaying`): a departure moving by fifteen
minutes or more, a gate being announced or changed, a terminal change, a
cancellation or diversion. Not the first reading, which has nothing to compare
with. Within three hours of leaving the nudge carries a passed deadline, so the
engine delivers it at once, into a game if need be; further out it waits for a
stopping point like any reminder.

#### The tasks follow the coursework sync's rules

Check in (24 hours before by default), leave for the airport (2 hours domestic,
3 international, by whether the two airports are in different countries), and
each checklist item on its day relative to the trip's first day, which is typed
or taken from the flights. `tasks.ts` holds the rules, and they are the ones
Canvas already settled:

- **A deleted task stays deleted.** Each link keeps `made: true` after its task
  is gone, and a made link is never made again. Verified by deleting a check-in
  task and re-syncing.
- **A due date you moved is yours.** A task is moved to follow the trip only
  while its due date is still the one this package last set.
- **Removing a flight or a trip removes only its open tasks.** `done` and
  `dropped` are records.
- **Delays do not move "leave for the airport".** Bag drop closes by the
  timetable however late the plane is, and a reminder that slid later with
  every delay would talk you into missing it. The airline *retiming* the
  flight moves the timetable, and that moves the task.

#### The map is the one runtime dependency besides React

Leaflet 1.9.4, over OpenStreetMap's own tiles. It is 42KB gzipped and arrives
only with the Trips screen's chunk, which is 50KB gzipped in all; the main
bundle gained only the menu entry, under a kilobyte. A pannable, zoomable map is the one thing here that cannot be drawn
by hand the way the weather graph is, and it was chosen when the screen was
asked for.

- **No marker images.** Leaflet's default pin is a PNG found by a path its CSS
  guesses, which a bundler breaks. Markers are SVG circles in the accent.
- **Names go into tooltips as text nodes.** A tooltip given a string sets
  `innerHTML`, and a place's name came from a stranger's map edit or from you.
  The notes renderer's reasoning.
- **Flights are drawn along the great circle**, computed on the server
  (`greatCircle`), with the longitude carried past 180 rather than jumping the
  map. New York to Tokyo goes over Alaska, as it does.
- **Dark theme inverts the tiles** with a CSS filter. OpenStreetMap draws only
  a light map.
- **The map is redrawn only when its contents change**, keyed on a signature
  of ids and positions. The screen redraws as its clock ticks, and refitting on
  every render threw away wherever you had panned to.

Places are found through OpenStreetMap's Nominatim, from the server, because it
asks for a User-Agent naming the app (a browser cannot set one) and no more than
a request a second, which a queue in `places.ts` keeps to.

**The store refuses to read a damaged file**, unlike the weather's. The weather
is a cache and treats a bad file as empty; trips are typed, and treating a stray
comma as no trips and then saving would replace all of it. So an unreadable
`trips.json` is an error on screen and nothing is written over it. Writes go to
a temporary file and are renamed into place.

**A flight route answers two outcomes as replies, not errors**: `legs` when a
number flies several legs that day, and `needsTimes` when the service cannot
say. `apiRequest` keeps only an error's message, so anything the screen has to
act on has to arrive as a reply.

Verified against the running app with throwaway trips, then deleted: typed
times placed correctly in Denver, San Francisco, London and New York; the five
tasks made with the right due times; a deleted task not made again; the
checklist task moving a day when the trip's first day did; deleting the trip
leaving no task behind; and the map loading OpenStreetMap tiles with both routes
and four markers drawn, with no sideways scroll at 375px. **Not verified here**:
live status, which needs a key, and how the screen looks, since the browser pane
was hidden and would not take a screenshot.

