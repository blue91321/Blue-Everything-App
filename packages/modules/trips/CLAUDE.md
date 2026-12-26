# Trips (packages/modules/trips)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

### Trips: flights, a map, and the to-do list

`packages/modules/trips/`. A trip is a name, optional dates, and four lists:
flights, journeys (below, 2026-11-29), places and a checklist. Each feeds the to-do list, which is the reason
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

### Getting around: journeys by car, on foot and by public transport (2026-11-29)

Asked for as an interactive map that plans driving as well as flying, with gas
stations, chargers and parking near a destination that is not residential;
then public transport and walking, mixed, compared for time or cost, with
Google Maps as the model. A trip now has **journeys** beside its flights:
from somewhere to somewhere, leaving at or arriving by a time, by the ways
ticked. `driving.ts` and `journeys.ts` are the rules (no network, all of it in
`trips-check`); `roads.ts` asks; `plan.ts` asks every way and turns the
answers into options; `Journeys.tsx` is the screen.

**Three volunteer services, asked once and kept.** A journey is looked up when
it is added and when **Look again**, the car, the time or the ways change:
never on a timer, never on read, and the card says how long ago.

| Asks | Service | Its manners |
| --- | --- | --- |
| road and walking routes | OSRM on `routing.openstreetmap.de` (FOSSGIS; openstreetmap.org's own directions) | a request a second at most, low traffic, a User-Agent |
| gas stations, chargers, parking, is it a home | the Overpass API, `overpass-api.de` | few requests, answers kept |
| public transport | Transitous (`api.transitous.org`, MOTIS 2, `/api/v6/plan`) | open-source, light, non-commercial; a User-Agent with app, version and website; a visible link to its sources; talk to them past 720 plans a day |

At most six requests a journey, each through its service's own queue. The
User-Agent names the project's public GitHub page, never a person.
`module.json`'s notes say what is sent where: the two ends and the time.

**Overpass is often overloaded**, measured the day this was built: 30 to 36
seconds a question when it answered, and 502s twice. So an overloaded answer
is tried once more four seconds later, then asked of Private.coffee's public
Overpass. That one's data was four months behind when measured, so every
answer carries its data's date (`osm3s.timestamp_osm_base`) and a journey
built on data over a week old says so. Each way fails on its own: no stations
is a line under the options, not a lost drive.

**The ways, as options to compare** (`Option`: a time, a cost, legs):

- **Drive**: the car route; its cost is the fuel, from Trips → What driving
  costs (a gallon or a litre, mpg or km a litre, a kWh, miles or km a kWh,
  the currency, the units), marked "about", and "plus parking" when the
  destination is not a home, since what a lot charges is rarely on the map.
- **Walk**: free; not offered past three hours, where it would only ever be
  "cheapest" in a way nobody means.
- **Public transport**: walk, ride, walk, from Transitous, the best four by
  arrival. The fare from `fareTransfers` where the operator publishes one
  (`fareTotal`: each rule's products, the default rider's choice), else
  **"fare not known"**, sorted after every known cost rather than taken as
  free. Denver's RTD, tried here, publishes none.
- **Park and ride**: `preTransitModes=CAR_PARKING`, the best two, the fuel for
  the drive added to the fare. One whose drive is under 2 km is dropped: it
  is a walk with a car in it, and Transitous offered "drive 1 minute" for a
  1.5-mile trip.

**Fastest or Cheapest** (`rank`) is per journey, and the server sends the
options in that order. Picking one draws it on the map (walking dotted grey,
driving in the accent, a bus or train in its timetable colour) and, with
**Remind me when to leave**, makes a "Leave for the museum (public transport,
15)" task at its first leg's departure: the walk to the stop, not the bus.
The task follows the rules above; switching the reminder off deletes its open
task, so switching it on again makes a fresh one.

**Along a drive** (`stationsAlong`): one Overpass question for the corridor,
the route cut to 250 points and sent as the line `around` takes, gas stations
within 1 km or chargers within 2 km; each is then placed on the full route by
projecting it onto the nearest segment, which gives how far into the drive it
is and how far off the road, and one the cut line wrongly took in is dropped.
A charger says its plugs, how many and how fast; a station its brand, 24
hours, diesel. **The longest stretch without one** is said when it is over 120
km for gas or 150 for electricity: the one number that says whether a road
needs planning.

**Parking, unless it is somebody's home** (`isResidential`): one question at
the destination counts a residential area it is in, homes within 40 m, and
anywhere people go within 80 m (a shop, office, restaurant, hotel, museum,
stadium, airport). **Somewhere people go wins**, so a café below flats is a
destination; then homes or a residential area make it a home; open country is
not, so parking is looked for there and mostly not found. A home shows **Look
anyway**. Parking is anything not private within 1 km, nearest first, twelve
kept, each saying garage or lot, paid or free, spaces.

**Flights tie in**: superseded the same day by flights as a way to travel
(below); a flight no journey takes offers **Plan a journey with this flight**.

**The map is interactive** (`TripMap.tsx`):

- **Tap anywhere** to pick a spot: Nominatim's reverse lookup names it
  (`reversePlace`, the same one-a-second queue), and it can be added as a
  place or start or end a journey. Markers and stops do not pass a tap
  through (`bubblingMouseEvents: false`), so tapping one opens it instead.
- **Gas stations, chargers and parking are layers** in Leaflet's switcher,
  collapsed on a phone, with fixed colours (orange, green, blue) so a gas
  station looks the same on every trip. Shown only while the drive is the
  way picked. A stop opens a card built as elements, never HTML: what it has,
  how far along, a link to it on OpenStreetMap, **Add to places**.
- **Bigger map** makes it most of the window; Leaflet is told its box changed.

Verified against the running app with a throwaway trip, deleted after, its
reminder off: Union Station to the Denver Art Museum came back as a 4-minute
drive at about $0.19 plus parking, four buses (RTD's 83L, 15, 0, 15L), two
park and rides and a 31-minute walk; twelve parking lots near the museum and
two gas stations along the way; Cheapest put the walk first; picking the 83L
drew it in RTD's blue with its stops; tapping the map named the Auraria
Campus lot and Start a journey here opened the form with it; no sideways
scroll at 375px. `trips-check` covers the rules (109 checks in all). **Not
verified**: a long drive's corridor (the question is the same, the answer
larger), a charger's card on a real EV route, fares from an operator that
publishes them, and how it looks, since the pane was hidden.

### Stops, a way back, flights as a way to travel, and no time needed (2026-11-29)

Asked for straight after: "the trips doesn't have stops, also make an option
for return trips. Make flights only show up if I check a flights checkbox next
to drive, public transport, and walk. Don't require me to set any dates or
times."

**A journey is now stretches** (`stops.ts`). It keeps `via` as asked (stops
and flights between the two ends, in order) and makes `stops` and `sections`
from it: a section is the stretch between two stops, with its own options,
pick, stations and parking, so each stretch can go its own way (drive to
Gran's, walk to the museum) and "mixing" is picking per stretch. **A flight is
a section of its own**, between its two airports, with nothing looked up for
it; two stops within 150 m are one, so starting at DEN airport and then
taking a flight from DEN makes no empty stretch, and a connection joins at the
airport between. A journey saved before this reads as one stretch
(`upgradeJourney`, on read).

**Times run along the journey** (`chainOrder`, `planJourney`): forward from a
leave-at time, backward from an arrive-by time, and around a flight both
ways: the ground before it arrives by the airport lead time (the settings'
domestic or international minutes, so the lead time now means "be there by",
as Getting to DEN already did), the ground after it leaves half an hour after
landing (live arrival when known). **A new pick moves the stretches after it
in its chain**: a drive or a walk is shifted without asking (`shiftOption`),
and only the timetable is asked again. For an arrive-by stretch, Fastest is
the one you can leave latest for (`rank`'s `arriveBy`), as Google does.

**No time is needed.** `at` is null for "Any time": looked up as leaving now,
shown without clock times ("No time set: looked up as leaving now"), and no
reminder, since there is nothing to remind about. A journey with a flight is
timed by it whatever `at` says. Trip dates were already optional.

**Flights are a way to travel**, ticked beside Drive, Public transport and
Walk. Ticking it lists the trip's flights to take (and **Add a flight**, the
old form, moved with the card into `Flights.tsx`); the trip page no longer has
a Flights section, so a road trip shows none. A journey that takes a flight
shows the flight's own card as that stretch (live status, check-in, seat),
and a flight no journey takes is listed under **Flights not in a journey**
rather than hidden. **One reminder, not two**: while a journey reminds you to
leave for a flight's airport, the flight's own "leave for the airport" task is
not made (`coveredByJourney` in `tasks.ts`); one already made stays. Ground
stretches beside a flight are shown in that airport's zone, like the flight
("Times are local to DEN"); others in the device's, having nothing better.

**The ground goes to the terminal, not the airfield.** An airport's listed
position is the middle of the airfield, a mile from DEN's terminal: Transitous
found no train from there at all, and found the A Line from the terminal.
`pickTerminal` asks Overpass once an airport for `aeroway=terminal` and takes
the largest that is not named a concourse, pier or gate (DEN's Concourse B is
bigger than the Jeppesen Terminal); kept in the store's `terminals` for good.

**A way back** is a checkbox on the form: a second journey from the end to the
start, `returnOf` the first, with its own time, the same stops reversed if
asked, and for a journey that flies, the flight back (suggested: the next
flight from where the last one lands to where the first one left). A journey
without one offers **Plan the way back**.

**Looked up in the background.** The first journey with a stop and a way back
took three and a half minutes, nearly all of it Overpass at half a minute a
question, past the browser's three-minute wait. So adding, changing and Look
again answer at once, the card says **Looking up…**, and `commit` announces
the answer when it is written. Lookups for one journey run one after another
(`looking` in `index.ts`); one for a journey reshaped or removed meanwhile is
dropped, and a failure is written on the journey's stretches with ↻.

Verified against the running app with a throwaway trip, deleted after with its
tasks: Union Station → Coors Field → Denver Art Museum with a way back, no
time (two stretches, each with drive, walk and four buses, then the way back
as its own journey); given a time, picking the walk for the first stretch
moved the second to 9:08 and asked the buses again; Union Station → UA 123
DEN→SFO → the Ferry Building came back as the drive or the A Line to the
Jeppesen Terminal arriving by 8:00 Denver time, the flight's card, and BART,
Muni or a drive on from SFO from 12:15; the form at 375px lists From, the
stop, the flight and To in order, with no sideways scroll. **Not verified**:
how it looks (the pane was hidden), and a flight-back suggestion with a real
return flight.

### Stations and parking from Nominatim, not Overpass (2026-11-29)

Reported as "No way found, try another time" on a grocery run. Two things:

- **It had not failed; it had not finished.** The card showed "No way found"
  under "Looking up…" for a stretch with no options yet. It now waits.
- **Why it took so long.** The journey and its way back took four and a half
  minutes for a mile, and the way back's parking still failed. Timed the
  same evening with a public landmark: the road router 0.6 s, Transitous a
  second or two, and the Overpass API **37 seconds** for one car park search,
  while kumi.systems and Private.coffee timed out at 60 s and maps.mail.ru
  refused the connection. Each drive was two Overpass questions.

Asked whether "Open Maps" would work: it already was OpenStreetMap, and still
is; the slow part was one door into its data. **Nominatim**, OpenStreetMap's
own search, answers the same questions from the same data in under a second:
special phrases (`[amenity=fuel]`, `[amenity=charging_station]`,
`[amenity=parking]`, `[aeroway=terminal]`) inside a `viewbox`, `bounded=1`,
`extratags=1` for a charger's plugs and a car park's fee and access, forty
results at most. So:

- **Parking**: one search in a box a kilometre around the destination
  (`aroundBox`), kept to the circle and to car parks that are not private
  (`parkingNear`).
- **Stations along a drive**: the route in 20 km boxes (`corridorBoxes`; for
  a long drive longer boxes, never more than 25 searches), then placed on the
  route and kept within the corridor by `stationsAlong`, as before.
- **Is it a home**: Nominatim's reverse lookup at the point (`whatIsAt`,
  `reverseCounts`): a shop, office, restaurant, hotel or museum is somewhere
  people go; a house, flats, a bare street address or a residential street is
  a home, and then parking is not searched for at all. Coarser than the
  Overpass question (which also counted what was within 80 m), and the price
  of answering at all.
- **Terminals**: a search 5 km around the airport, chosen by `pickTerminal`.

All of it goes through `places.ts`'s one-a-second queue with the place
search, under Nominatim's usage policy, with the same User-Agent as the
other services (`AGENT`, now exported from `roads.ts`). Overpass is not used
at all now; its query builders and the old-data note went with it, since
Nominatim's data is minutes old.

Measured after, against the running app with a throwaway trip, deleted after:
Union Station to the Denver Art Museum with the way back, and a 100 km
electric drive to the Garden of the Gods, all three done in **17 seconds**:
twelve car parks at each end, the gas stations along the short drives, and 42
chargers along the long one, with no problems on any.

### Every trip on one map, and dates that can be emptied (2026-11-30)

Asked for with an iPhone screenshot of the date wheel: "Give me a way to pick
no day specified. iOS doesn't give me the option. Also remove the boxes from
the add trip screen and put an interactive map there to show all the trips."

- **iOS's date wheel has no "none".** Its Reset returns to the value the
  field already holds (React keeps the `value` attribute in step), so a day
  once picked could never be taken away again. `OptionalDate` in core's
  `controls.tsx` is the field with a **✕ No date** button beside it while it
  holds a day; the trip's first and last day use it, and a manual flight's
  landing day says **Same day**. Tasks already had its own *clear*. A
  required date (a flight's day, the calendar's) has no button, on purpose.
- **"The boxes" were the two date fields** on the new-trip form (confirmed:
  "the pick a day boxes"); the days are optional and on the trip's page. Adding a trip asks for a name only. The trip rows
  stay: a trip with nothing on it yet is not on the map, and the line under
  the map names those.
- **`AllTripsMap`** (`TripMap.tsx`, same chunk, same Leaflet setup) draws
  every trip in a colour of its own by list order (`tripColour`), the colour
  on its row's dot: flights dashed on the great circle, journeys' chosen ways
  solid (walking dotted), places and stops as dots, a past trip at under half
  the opacity. Every mark opens a card built as elements (the trip, what was
  tapped, its days) with **Open trip**. Redrawn only when its signature
  changes; nothing on it is looked up.

Verified in the pane at 375×812 with writes blocked: the Grocery trip's
journey drawn in its colour, its card naming "70 (See)" and Mon, Nov 30,
Open trip opening the trip; ✕ No date sending `{"start":null}` (blocked, so
the real trip kept its days); no sideways scroll. **Not verified**: the wheel
itself on an iPhone, and how it looks, since the pane was hidden.

**Three tabs on the list screen** (asked for the same day, "so the main tab
is clear of clutter"): **Trips** is the map, the name box and the list;
**Notifications** is the flight reminders card (check-in, leave for the
airport and its lead times, delay alerts), with a line saying a journey's
reminder is switched on the journey; **Settings** is the flight status key
and budget, What driving costs, and what is sent where. `SettingsCard` became
`RemindersCard` and `FlightStatusCard`. The tab is `useState`, as Voice's
is, and the labels are `Editable` (`tab:trips:<id>`). The list's `Trips`
heading went: the screen title and the first tab already say it. A trip's
own page has no tabs. Checked at 375×812: no sideways scroll, no squeezed
text on any tab.

**Audited before 0.6.6 (2026-12-22).** A journey ending at the airport takes
over from the flight's own "Leave" reminder only once it has a way there
(`firstWay`, `tasks.ts`): a journey still looking, or that found nothing, had
silenced it and raised nothing itself. `stationsAlong` (`driving.ts`) tests a
route in pieces of 200 points by their boxes first, because every station
against every point of a long route held the server for seconds. `atFrom`
refuses a time outside what a `Date` can hold.
