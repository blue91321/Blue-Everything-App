# App integrations (packages/modules/integrations)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

## App integrations

Canvas for coursework; Spotify and YouTube for what you listen to and watch;
Steam, Discord and Riot for who is around; Twitch for who is on air. `npm run integrations-check -w
@everything/server` proves the parts with no network in them — run it before
trusting a change to the categoriser, the Takeout reader, or the rules that
decide what happens to a synced task.

**Off by default**, unlike everything else that is switchable. Every other
feature works the moment it is switched on; this one does nothing at all until
you have registered an app with a third party and put an id in the environment,
so defaulting it on would add a tab that can only apologise.

### The capability matrix is the feature

Four of these services **cannot do the obvious thing**, for four different
reasons, and finding that out one provider at a time — after building a screen
that shows an empty list — is the expensive way to learn it. So a capability in
`shared/src/integrations.ts` is not a boolean. It carries a `status` and a
`why`, and the screen renders the `why` next to the thing it explains.

| | playlists | following | who's online | coursework | who's live |
| --- | --- | --- | --- | --- | --- |
| **Spotify** | yes* | artists you follow | — | — | — |
| **YouTube** | yes | subscriptions | — | — | **quota says no** |
| **Steam** | — | — | **yes, properly** | — | — |
| **Discord** | — | — | needs their approval | — | — |
| **Riot** | — | — | local client only | — | — |
| **Canvas** | — | — | — | **yes, properly** | — |
| **Twitch** | — | channels you follow | — | — | **yes, properly** |

\* **Spotify needs Premium.** Since February 2026 a Development Mode app stops
working the moment the owner's subscription lapses — it answers
`403 Active premium subscription required for the owner of the app`. The same
change stopped returning *contents* for playlists you merely follow: you get the
name and nothing else unless you own or collaborate on it. Both are in the
capability text, because a 403 on a playlist read otherwise looks like a broken
token.

**Play history was here and has been removed.** Spotify would only ever return
the last fifty plays, so a local history had to be accumulated by polling; a
Google Takeout import covered YouTube, whose API has served an empty watch
history since 2016. Both worked. Neither is here, because the thing they fed —
a taste profile inferred from counts — was never going to be worth the machinery
once `audio-features` was withdrawn. `media_plays` is dropped in migration 0023,
which cost nothing: it held zero rows.

**Battle.net and Epic were here and have been removed.** Blizzard publishes no
social namespace at any access level, and Epic's Friends interface needs a
registered EOS product *and* per-friend consent, so it can never return the
launcher list. Both were rows whose entire content was an explanation of why
they could do nothing, plus launcher-process detection reporting "the launcher
is open" — true, and not worth a row on a screen about who is around.

The research was worth doing and the answer is recorded here; the *rows* were
not worth keeping. `integrations-check` now asserts no shipped capability is
`unavailable` and no provider exists purely to apologise. The status itself
stays in the type, because a future provider may have a dead end worth stating
next to things that work — as YouTube's history did before the Takeout importer
made it real.

**`follows` and `friends` are separate capabilities, and collapsing them was the
first mistake here.** A Steam friend is a mutual relationship with somebody who
is either around or not; a subscribed channel or a followed artist is a one-way
interest in an account that has no presence and never will. Filing the second
under the first put *"Spotify — friends: not possible"* on a screen about who is
online, which answers a question nobody asked and pushes down the one they did.
`integrations-check` asserts the split in both directions, because the tempting
fix is to add the key back "for completeness".

Followed accounts get **their own table** rather than a collection of channels,
which is what they were first. That shape stored a channel as a `media_item` of
kind `video`, so every subscription arrived in the music library with no
duration and no plays, and was counted in the category breakdown as though it
were a track.

### Nothing here needs a text editor

Every credential is a text box on the Services tab. They were environment
variables and nothing else, which made setting a provider up read "open a
terminal, edit a file, restart the app" — the exact friction the three
double-clickable files in the repo root exist to remove.

`ProviderSpec.credentials` declares the fields; the form, the "is this
configured" check and the env-var fallback all read that one list, because three
places listing which fields exist is how they stop agreeing. The value typed in
**wins over the environment variable**, or pasting one would appear to work and
change nothing — the same shape of bug as `features.json` being read from a
directory nobody was writing to.

Three things there are easy to get wrong:

- **A stored value is never sent back to the browser.** The box for a field that
  is set renders empty with a placeholder saying so. Round-tripping a secret
  would put it in the DOM, the response cache and any devtools left open, to
  save one paste.
- **Blank therefore means "leave it", not "clear it".** Following directly from
  the above: a blank box is the normal state for a field that is already set, so
  clearing is an explicit button that sends `''`. Omitting the key means leave.
- **`connected` is decided by having a token, not by the row existing.** The row
  is created the moment you save a client id, which is *configured but not
  connected* — a state that did not exist while these were env vars. Reading
  `account !== null` showed Spotify as connected the instant its id was pasted,
  hid the Connect button, and left no way to finish.

The redirect URI is **sent by the server with a copy button**, not written into
the setup text: it depends on the port and on `OAUTH_REDIRECT_BASE`, so a
hard-coded one would be wrong for anybody who changed either — and wrong in a
way whose only symptom is a rejected login.

Steam went first, for a reason worth keeping: its Web API key is issued to *your
account*, so it is personal data of the same kind as the Steam ID beside it. A
Spotify or Discord client id identifies the *application*. Both now live in the
app, but only the second has any business being an env var at all.

### Every site you have to visit is a link

`setup` is a list of `SetupStep`, not of strings: each step carries an optional
`{ url, label }`, and the screen renders a real anchor. A domain in prose is a
step you retype into the address bar by hand, and linkifying prose with a regex
gets the boundaries wrong exactly where these strings are worst — the Steam one
is `steamcommunity.com/dev/apikey — it asks for a domain`, where the em dash
lands against the path. `integrations-check` asserts every link is an absolute
`https:` URL; a relative one would resolve against the app's own origin and open
a 404 inside the PWA, which reads as a broken app rather than a bad link.

`sourceUrl` is separate from `source` for the same reason it is optional: half
the citations name endpoints rather than pages — `ISteamUser/GetFriendList +
GetPlayerSummaries` — and linking those would invent a URL.

**The setup list stays visible after connecting**, collapsed, retitled *Setup
and troubleshooting*. Hiding it on success removed the links at exactly the
moment they became useful: "Steam returned no friends" is nearly always the
privacy setting, and the link that fixes it is in that list.

**Spotify's 2026 changes broke the sync three ways, all as a bare 403
"Forbidden"** with no hint of which request. Probed one at a time with the
stored token:

- `/playlists/{id}/tracks` refuses even your own playlists. It is
  `/playlists/{id}/items` now, each entry's song is under `item` rather than
  `track`, and the playlist's count is `items.total`.
- **A playlist you follow but don't own refuses both.** A Development Mode app
  reads only playlists you own or collaborate on, so those are skipped and
  counted on the sync's note.
- `/artists?ids=` and `/tracks?ids=` are gone. `/artists/{id}` still answers,
  but with no `genres` field at all. So `ArtistGenres` makes no requests: every
  track's genres are empty, and the categoriser says `unknown`. Paying a request
  per artist for the same nothing would be worse.

The four that hurt, and why they are stated rather than worked around:

- **Spotify no longer tells you how a song sounds.** `audio-features`,
  `audio-analysis` and `recommendations` were withdrawn on 27 November 2024 and
  return 403 to any app registered since. There is no replacement. Categories
  therefore come from the genre strings attached to *artists*, which is why
  syncing costs an extra `/artists` fetch per batch, and why the Music tab says
  what it is doing rather than presenting a genre count as taste modelling.
- **YouTube's watch history has been an empty placeholder since 12 September
  2016**, and the `activities` endpoint that partly replaced it is deprecated.
  Takeout is not a workaround for a missing endpoint — it is the only complete
  record, and it goes back further than an API ever would. The capability is
  therefore `partial` rather than `unavailable`: it read "not possible" directly
  above the button that imports it, which is a row contradicting the control
  beneath it.
- **An optional scope must never make an account unconnectable.** Discord
  answers `invalid_scope` at the *authorize page* for an application without the
  Social SDK enabled — before any token exists — so asking for the friends scope
  unconditionally did not cost the friends list, it cost the whole connection.
  `oauth.optionalScopes` is asked for once, and a refusal is recorded on the
  account so the next attempt drops them and succeeds. The card says which part
  is missing and carries the button that starts asking again, for once the
  feature has been enabled at the provider's end.

  The failure mode this replaces is the worst kind: pressing Connect, being
  refused, and having no route out from inside the app.

- **A gated capability has to say how to ungate it.** `CapabilitySpec.unlock`
  carries the steps, attached to the capability rather than to the provider's
  `setup`, because it is not part of connecting — you can have a working
  connection and still not have this. They render under the capability, and
  again inside the refusal banner, which is the moment you actually want them;
  only one copy shows at a time. `needs-approval` without steps is the same dead
  end `unavailable` was, so `integrations-check` refuses it.

  **Name the menu path, and deep-link to the account's own application.** The
  first version said "look for Social SDK in the left menu", and it is not there
  — it is under *Games*. A step naming a menu entry that does not exist is worse
  than no step. The portal's application id and the OAuth client id are the same
  value, so a `{appId}` placeholder in a link is substituted server-side once one
  has been pasted: the link opens your application rather than a list you then
  search. `resolveSetupLinks` falls back to the generic page when nothing is
  stored, and the check covers both directions plus "no placeholder survives".

- **Discord's friends list comes through `sdk.social_layer_presence`.**
  `grantedScopes` is checked rather than assumed, and that stays whatever the
  approval position is: a token can come back with a scope silently dropped, and
  the difference between "no friends online" and "we were not given permission
  to look" has to be visible. The other route people use is a user token lifted
  out of the desktop client, which is against Discord's terms and is not
  implemented.
### Who is live, and why that is one service and not two

`GET /helix/streams/followed` takes your Twitch user id and returns every
followed channel currently broadcasting, sorted by viewers — **one request, no
per-channel fan-out**. That is the whole reason a Live tab is possible.

**YouTube cannot be asked, and the number is why.** There is no "which of my
subscriptions are live" endpoint. The only route is `search.list` per channel at
**100 quota units** against a **10,000/day** default, so at the 408
subscriptions on this install a single sweep costs 40,800 units — four times the
day's allowance, for one refresh, and it would take the playlist and Following
syncs down with it. So YouTube does not declare the capability, and
`integrations-check` asserts `LIVE_PROVIDERS` has exactly one member: "add it for
completeness" is precisely the change somebody would make.

That arithmetic was on the Live tab for a while, under a heading naming YouTube,
on the reasoning that a service absent from a screen you expected it on reads as
an oversight. It has been taken off: a permanent block of explanation about a
service that will never appear is a tax on every future visit to a tab that is
about Twitch. **The research is recorded here and the row is gone** — the same
call the Battle.net and Epic providers got, and for the same reason.

`integrations-check` still asserts YouTube does not declare the capability, since
that is the part a future change could get wrong. It asserts YouTube's absence
rather than a count of one: a second service that genuinely can answer this is a
change to welcome, not to block.

**`live` is not a flavour of `follows`.** Following somebody is a standing fact
about you; being live is a fact about them that is true for three hours on a
Tuesday. One list you curate, the other empties itself — which is also why
`replaceLive` deletes and re-inserts where `replaceFriends` upserts and prunes.
Nothing points at a live row, so churning its primary key costs nothing, whereas
doing that to a friend destroyed the `person_id` links that join their accounts.

**Starring a channel is a flag on `follows`, not its own table.** A favourite is
a property of a channel you follow, and unfollowing should take it with you —
which the prune-by-`seen_at` in `replaceFollows` does for free. The star survives
an ordinary sync because that upsert names the columns it overwrites explicitly,
the same protection `group_id` already relies on.

That home cost one thing, and it showed up immediately on real data: **the star
needs a `follows` row to exist, and the live list is what people open while the
followed list is only fetched by a "Sync now" nobody has a reason to press.** The
symptom was 21 live channels and a star that refused every one of them with a
message telling you to go and press a button. `syncLive` now syncs the followed
list once when it has never synced — same permission, same account, one extra
request the first time, which is a far better answer than a feature that depends
on somebody reading an error.

**The panel narrows, the tab does not.** `/api/integrations/live` always returns
everything and carries the scope alongside; the panel filters. Filtering
server-side would have meant a second endpoint or a query parameter to tell the
two callers apart, when the tab is precisely where you go to see everybody and
press the stars.

The panel subscribes to `settings` as well as `integrations`, because the scope
it filters by is a setting. Subscribed to only `integrations`, changing "Starred
only" left an open Dashboard showing the old filter until something unrelated
changed — which reads as the setting not having saved.

Two empty states, because a narrowed panel showing nothing while four people are
live is not the same as a quiet evening, and "Nobody is live" would be a lie in
the first case. It says *"None of your starred channels are live — 21 others
are"*, and the count in the header reads "2 of 21" while the filter is hiding
something.

**Two buttons, not a slider.** A slider is right for a number on a continuum —
the gauge drain and fill both earn one. This is a pair of named alternatives,
where a slider would have two positions, no labels at the stops and no way to
show which is live except by where the handle sat.

**The redirect URI default had to become per-provider.** `OAUTH_REDIRECT_BASE`
was one global string defaulting to the loopback IP, because Spotify and Google
stopped accepting `http://localhost` and require `http://127.0.0.1`. Twitch is
the other way round: it documents `http://localhost:PORT`, and the numeric form
is what its console refused. No single value serves both, so
`oauth.loopbackHost` says which spelling a provider wants and `redirectUri`
applies it — while a base somebody actually set is used exactly as typed, since
rewriting a deliberate value would work everywhere except the place it was chosen
for. `integrations-check` asserts both providers' opposite rules.

**And the error message that sent us here may not have meant what it said.**
"Redirect URIs must use HTTPS protocol" is also what the Twitch console shows for
a *blank row* left in the redirect list, where the fix is to delete the empty
field and press Save rather than only Add. So it is genuinely unproven whether
the IP literal would have been accepted; what is settled is that `localhost`
works and is what Twitch documents. The setup steps say both, because somebody
hitting that message needs to check the boring cause before believing the
interesting one.

**`scope` is a string in RFC 6749 and an array at Twitch.** Spotify, Google and
Discord all answer `"a b c"`; Twitch answers `["user:read:follows"]`, so
`token.scope.split(' ')` threw `token.scope.split is not a function` — **after
the token had been issued**, which is the worst place for it: the handshake had
succeeded, the connection failed at the last step, and the message named a string
method rather than the provider that broke the assumption. `TokenResponse.scope`
is now the union and `grantedFrom` normalises it, so the next provider with an
opinion is a compile error rather than a runtime one three lines later.

An absent or empty `scope` falls back to what was *asked* for, deliberately:
several providers omit it on a refresh, and reading that as "nothing granted"
would report a working connection as having lost its permissions. An empty
*array* is taken at its word, since that is a provider saying something.

**Twitch is the first provider here that genuinely needs a client secret.** PKCE
has never shipped for their authorization code flow — the request has sat open on
their forums for years — so `pkce: false` is a declaration rather than an
omission, and there is a second box on the card. `integrations-check` asserts
both halves, since a `pkce: true` here would send a verifier and no secret and
the token endpoint would refuse every login with nothing on screen but a 400.

Refresh-on-read like the friends list, at a **30-second** staleness window rather
than 60: a friend who came online a minute ago is the same news either way, while
a stream that ended three minutes ago is a link to a channel that is not on.
Still nothing at all while the tab is closed.

### Canvas: the one capability that writes into core

Everything else in this module ends up on a screen the module owns. A Canvas
deadline ends up as an ordinary **task**, which the nudge engine then holds and
releases exactly like one you typed. That is the whole reason to want it — the
engine is the app, and a deadline it cannot see is a deadline it cannot hold for
you.

**Read from `/api/v1/planner/items`, not from each course's assignment list.**
Both exist, and the obvious one is worse in three ways: `/courses` then
`/courses/:id/assignments` is a request per course, it returns last year's
courses unless every one of them is filtered by term, and it says nothing about
whether you handed anything in. The planner is what the Canvas dashboard itself
draws, so it has already answered "which of these are current" the way a student
expects — and it carries the submission state, which is what lets handing
something in on Canvas tick it off here.

Three things about it are unlike every other provider here, and all three are
worth knowing before rather than after:

- **It has no fixed address.** Every school runs its own Canvas, so the host is
  half the credential. That is a `base_url` column on `integration_accounts`
  rather than being folded into `external_id`, which means "who you are to
  them" — a hostname is not that, and storing it there would have worked and
  read as a mistake forever after. Generic on purpose: anything self-hosted
  joins by filling it in.

  It is also why the setup steps name a menu path in words rather than linking
  it, which nothing else in this file does. The page you get the token from is
  on the server you have not named yet.

- **The token is not read-only, and cannot be made so.** Every other provider is
  connected with a scoped read-only grant. A Canvas personal access token is the
  whole account — grades, submissions, messages — because Canvas issues no
  narrower kind to a personal app. This module stores tokens in the clear, for
  the reason set out above, so the setup text and the connect form both say so
  where you will read it. `https` is therefore **refused rather than assumed**:
  `canvasHostInput` rejects an `http://` host outright instead of upgrading it,
  because a scheme typed by mistake would put that token on the wire in the
  clear, and a next-page link on a different origin is not followed for the same
  reason.

- **Assignments become tasks, and the rules for that are the interesting part.**
  They live in `syncTasksFromService` in `store.ts`, not in the provider, so a
  second school platform inherits them rather than forming a second opinion.

#### A deleted task must stay deleted

`integration_task_links` remembers that an item was turned into a task **even
after that task is gone**. That table is the whole design, and the obvious
alternative is the bug: deduplicating against `tasks` itself — which a
`(source, source_id)` unique index would give you — recreates a task you
deliberately threw away, on the very next sync, within the minute, with nothing
on screen to explain it. Whichever way that argument is had, you lose it.

So `task_id` goes null when the task goes, and a null one means "made once, and
gone" — a decision, not a gap, never acted on again. The same null records an
assignment that was **already handed in when we first looked**, which is what
stops a term's worth of finished work arriving as a hundred tasks the first time
you connect.

#### Afterwards, only the deadline is carried across

Extensions happen weekly and a stale `dueAt` makes the nudge engine wrong, which
is the one thing this feature exists to get right. A title that changed at Canvas
is rare and a stale one is merely untidy — whereas overwriting a title *you*
renamed is an edit nobody asked for, and there is no signal here that could tell
the two apart. `notes` is never touched for the same reason: it holds the course
name to begin with and is yours after that.

The comparison is against **what Canvas last said**, not against the task's own
`dueAt`, so moving a deadline yourself is not undone by a service that has not
changed its mind.

**Ticking off only ever goes one way.** Canvas saying "handed in" closes the
task; Canvas saying nothing never reopens one you closed. Submissions get
retracted and windows reopened, and a task coming back to life would be the app
arguing with you about something you had finished.

#### What the id has to carry

`plannable_id` is unique only within a kind, so `assignment:91` and `quiz:91` are
two things. Without the prefix the second would silently never become a task.

`planner_note` and `calendar_event` are deliberately not coursework:
the first is a to-do you wrote *in Canvas*, and importing those would have two
apps quietly competing over one list; the second is a fact about your timetable
rather than something with an outcome. Something Canvas reports as `dismissed` is
left alone, since that is the same request made of a different screen.

`submissions` arrives as `false` when there is nothing to hand in, rather than as
an object with everything unset — reading it as truthy would mark everything
done.

#### Two columns on `tasks`, and they are core

`source` and `source_url` are on the core `tasks` table, holding **opaque
slugs** that are deliberately *not* validated against `PROVIDER_IDS` — those
live in a deletable folder, and core checking against them would be core
depending on a feature. Exactly the arrangement `settings.hidden_providers`
uses. All core does is render the string, so a slug that no longer means anything
shows a label nobody clicks.

They exist because a task appearing on your Dashboard that you did not write is
confusing in a specific way — "did I write this, can I delete it, will it come
back" — and the chip is what answers it.

#### The one thing in this module on a timer

Everything else here is refresh-on-read, and a 60-second friends poller was
refused at 1,440 requests a day. Coursework is the opposite case, and the
difference is what the data is *for*: a friends list is something you go and
look at, so reading it is the moment it has to be true, whereas a deadline's
whole job is to reach the nudge queue while you are thinking about something
else. A "Sync now" button as the only route in would mean the one feature that
exists to remember things for you had to be remembered.

**48 requests a day while connected, none at all otherwise** — half an hour,
chosen against the sweep, which queues a task within an hour of its due time. It
lives inside `integrationRoutes` with an `onClose` hook and both handles
`unref`ed, so it goes away with the folder, core never learns it exists, and
`smoke` and `features-check` can still close an app without hanging on it.

#### Two smaller things this turned up

- **The api-key connect form was Steam's alone**, gated on `provider.auth ===
  'api-key'`. Correct exactly until a second api-key provider existed, at which
  point Canvas would have been shown a box asking for a Steam profile. Both are
  now gated on the provider id, since the two credential pairs have nothing in
  common.
- **"Services to leave out" listed every provider**, and that panel governs only
  the Friends and Following lists. Canvas feeds neither, so its box would have
  done precisely nothing — with a line underneath admitting as much. The list is
  now filtered to providers that actually contribute to one of the two.

### Who is online, and which process asks

Steam and Discord are web APIs the server calls. Riot is not reachable that way,
so the **agent** gathers it and POSTs to
`/api/integrations/presence` — the same division the voice feature draws.
Anything about *data* happens on the server, which owns the database; anything
about *this machine* happens in the agent, because the server is meant to be
movable and has no business assuming League is installed on the same box.

- **Riot** is the League client's own loopback API. It writes a `lockfile` next
  to itself containing a port and a password while it runs, and deletes it on
  exit — so the file's presence *is* the liveness check. TLS verification is off
  because the certificate is Riot's own self-signed one; the connection is to
  `127.0.0.1` on a port named by a file only this user could have written, so
  there is no network path to sit in the middle of.

  **What it plays is asked of the client, not looked up in a table here.** The
  friends payload names the mode as an internal enum — `RANKED_SOLO_5x5`,
  `CHERRY`, `KIWI` — which reached the screen verbatim. A hand-written table
  fixed the obvious ones and got two of seven live friends wrong:
  `/lol-game-queues/v1/queues` calls `KIWI` **ARAM: Mayhem** and queue 1740
  **Bravery Arena**, not simply Arena. So the queue list is fetched once per
  client session — keyed on the lockfile port, since a new port is the only way
  it can have changed — and the table survives only as the fallback for a client
  that will not answer. It is ~150KB, which is nothing once and absurd every 30
  seconds.

  Both `gameQueueType` and `gameMode` arrive as **empty strings rather than
  absent** when the client has no answer, so `??` kept the empty one and put
  friends on screen playing nothing at all.

  **`availability` says far more than it knows, so `online` has to be earned.**
  It answers "is this account signed in to Riot somewhere" — true of a launcher
  left open on the desktop and of the phone companion app, and reported as
  `chat`, the same value somebody in champion select gets. Measured against a
  live list: six friends were `chat` with `productName: "Riot Client"` and no
  League data at all, and were on screen as online.

  The `lol` block is the honest signal. The client fills it in for anybody it
  can see a League session for and leaves it empty otherwise, so an empty one
  means "signed in, but not here" — which covers the launcher and the phone with
  one rule rather than a list of product names to keep up with. The demotion
  only ever *weakens* a claim: `offline` and `away` are taken as given, and only
  `online` needs the evidence.

  They become `away` rather than being dropped — "reachable, but not about to
  join a game" is what `away` already meant for the companion app.

  **`hosting_` is a prefix, not a value.** `IN_GAME_STATUSES` listed a literal
  `hosting_GAME` that never appears — the real ones name the queue, so
  `hosting_JADE_RANKED_SOLO_5x5` and `hosting_PVE_PUZZLE_TFT` both fell through
  to merely `online`. A lobby counts as in-game here: a queue has been picked
  and they are waiting on players. Fourteen people read as in-game where seven
  did.

### A friend row that does not squash, and a way to message them

The chip and the buttons were holding their width while the name and status
column shrank around them, so at 375px the text broke into ragged lines beside a
full-width "steam + discord". Measured on the real list before and after:

| | before | after |
| --- | --- | --- |
| narrowest text column | **32px** | 214px |
| names broken over more than one line | **13 of 40** | 0 |
| worst status line | **8 lines** | 2 |

Two rules, and neither hides anything. `flex-basis` plus `min-width: 0` on the
text column is what actually lets it ellipsis — a flex child defaults to
`min-width: auto` and refuses to shrink below its content — and `flex-wrap` lets
the trailing controls drop underneath instead of squeezing what is worth
reading. Hiding the chip below a breakpoint was the alternative and costs the one
place that says which services a merged row came from. At 1280 nothing wraps, so
the wide layout is exactly as it was.

**Message opens Discord**, via `discord://-/users/<id>`. One link covers both
ends: the desktop client claims the scheme on this PC and the Discord app claims
it on a phone, so there is no platform sniffing. A real `<a href>` rather than a
click handler, for the reason `everything://` needs one — Chromium gates handing
a URL to an external program on a user gesture and treats an anchor navigation as
one far more readily than a scripted assignment.

That needed `providerUserId` on each account in the friends payload: the `id`
beside it is this app's row key and means nothing to Discord. It is carried for
every provider rather than only the one using it today, since it is already in
hand.

**Like the `everything://` button, the handoff itself is not verified here.** The
automation browser refuses external-protocol launches outright, so a click
produces no launch and no error — which is what that policy looks like and also
what a broken link looks like. The href is asserted to be a well-formed
`discord://-/users/<snowflake>` on 104 of 113 rows; whether Discord opens needs
one press in a real window.

Steam has an equivalent — `steam://friends/message/<id>` — and is deliberately
not there yet: Discord is where the messaging happens, and a second button per
row costs width on the screen this change was about.

### Switching whole statuses off

A second row of chips under the services one, one per status with its count and
its own coloured dot. The two things it is for pull in opposite directions and
are the same control: everything but *in-game* off answers "who could I join",
and *offline* off answers "stop showing me the other hundred and thirty".
Toggles rather than a one-of-these picker, since both are several clicks of the
same kind and a picker could only do the first.

**The state is a list of what is hidden, not of what to show.** That makes
"everything" the empty case, so a new presence state appears on screen the day
it is added rather than being invisible until somebody remembers to add it to an
include list.

Two things there are easy to get wrong and were checked on the real list:

- **The counts are taken before this filter applies.** Counting what survives it
  would send every count to zero the moment you switched that status off.
- **A status that is switched off keeps its button**, even with nobody in it.
  Hiding `offline` on a list that is mostly offline is exactly when you want to
  undo it, and the button is the only way back. There is a **Show all** too,
  because undoing four toggles one at a time is how a filter gets left on.

Switched-off chips are dimmed *and* struck through — opacity alone did not read
as off across a row of six — while the count stays legible, since "offline 136"
is the number that says what switching it back on would cost.

An empty list names **which** filter emptied it. Three stack here — service,
search, status — and "nobody matches" while a status toggle is off sends
somebody looking for a problem that is a button they pressed.

### Presence has a colour, and it is not the accent

A dot on the corner of each avatar: **blue in-game, green online, yellow away,
red busy, grey offline**, with "I cannot tell" drawn as a hollow ring.

**`in-game-away` exists because a friend was mistaken for available.** Steam and
Riot each report "in a game" and "idle" as *separate* facts, and both providers
were collapsing them: `gameextrainfo ? 'in-game' : …` and
`playing ? 'in-game' : state` each checked the game first and threw the
availability away. So somebody AFK mid-match showed the same blue dot as
somebody actually at the keyboard. That is worse than missing information — it
is a confident claim in the wrong direction, which is the failure this whole
screen exists to avoid. On the live list the moment it was fixed: **two of four
people who looked available were not**.

A game still beats `online`, which is the weaker half of what the provider said,
and no longer beats `away`. `dnd` is deliberately untouched: busy while playing
is a choice somebody made rather than idle time accruing.

**The dot is the away yellow carrying a ring of the in-game blue**, and the fill
is the load-bearing half — the mistake was reading blue as "available", so it has
to belong to the away family at a glance. The ring adds the second fact rather
than replacing the first, composing two colours already learned instead of
inventing a seventh. It sits in the away group, whose heading was *"signed in,
but not in a game"* and is now *"not answering"*, because the old wording became
false for exactly these rows.

`STATUS_ORDER` on the Friends screen is a hand-written list, so a new state has
no filter chip until it is added there — `in-game-away` had none for one build,
which is a filter you cannot switch off. `integrations-check` now walks every
state.

**`dnd` had to become a real state to draw it.** Riot and Steam both publish it
and both were folded into `away`, which loses the only thing it says — the
person is *there* and has asked not to be disturbed, where away is the opposite
claim. It ranks above `away` and sits in the top group, because busy is a choice
somebody made and idle is what happens when they walk off.

**The colours deliberately do not follow the accent.** Everything else on screen
does, and these must not: green means online in every chat client on this
machine, and re-teaching that per accent would make the one row of colour
carrying meaning the one you cannot read at a glance — with the accent applied,
choosing red would have made every online friend look busy. They are declared
twice, once per theme, for the same reason the accents are: the pale dark-theme
green and yellow vanish against white.

`unknown` is a hollow ring rather than a sixth colour, because any filled dot
would be a claim about somebody nobody can vouch for, and grey would say offline
— the specific thing that state exists to avoid saying. Each dot carries a
`title` and an `aria-label`, since a colour is nothing to a screen reader and
nothing to anybody who cannot tell the green from the red.

**The friends list counted `away` as online, which was the same lie one level
up.** "N online" meant "not offline", so a Riot list — which is mostly launchers
and phones — reported 39 people online when 9 were. `away` is now its own count
and its own section, headed *"Away — signed in, but not in a game"*, sitting
between online and offline. Being signed in somewhere is worth showing; it is
not the same claim as being here.

  Avatars come from Community Dragon, the public mirror of the client's own
  assets: Riot reports an icon id and no URL. Same arrangement as the Steam and
  Discord avatars — a URL the browser fetches, nothing this app stores.

**A local report names its provider once, on the envelope.** `localPresenceSchema`
used `friendSchema`, which requires `provider` on every row; the agent sent it
at the top level, correctly, since a snapshot cannot span two providers. So
**every report carrying actual friends was rejected 400 and only the empty ones
landed** — and both paths that send an empty list are failure paths, so the
screen showed a stale "connection refused" from whenever the client last
restarted while 164 live friends never arrived. The only evidence was a wall of
identical zod issues in `logs\agent.log` that nothing surfaced.

The schema now `omit`s the field, so sending it is impossible rather than
merely redundant, and `replaceFriends` takes the narrower `ReportedFriend[]` —
it always took the provider as its own argument and never read it off the row.
Unknown keys are still *stripped rather than refused*, because rejecting them
would recreate the same failure with the sides swapped: a newer agent sending
one extra field would have its whole report thrown out. `integrations-check`
asserts both halves.

Epic and Battle.net were also gathered here, by launcher process name, off a
`processes` event `attention.ts` emitted so the scan it already takes could be
reused. Both the providers and that event have been removed — an event in core
existing for one deleted feature is exactly the sort of thing that survives by
being cheap.

Three things there are easy to get wrong:

- **`clientRunning` is stored separately from an empty friends list.** "League
  is closed" and "everybody is offline" both draw zero rows and mean completely
  different things. A closed client therefore does **not** write through: the
  last real snapshot is kept and marked stale, so quitting League leaves the
  names on screen rather than emptying the list.
- **A silent agent is a third state again.** Five minutes with no report is
  reported as stale, distinct from a closed client, because the fixes differ —
  start the agent, versus start the game.
- **The presence POST is excluded from the change announcer.** It arrives on a
  timer and nearly always says the same thing, so `recordLocalPresence`
  fingerprints the snapshot and announces only a genuine difference. Left to the
  generic hook it would reload every open browser every thirty seconds, which is
  the polling the SSE stream exists to replace.

### Discord knows who your friends are; Steam knows whether they are about

**Discord's REST API carries no presence.** `GET /users/@me/relationships`
returns the friends list with no `presence` key on any entry — presence reaches
Discord's own client over the gateway, not over REST. Everything was therefore
defaulting to `offline`, which reported a hundred people as away from their
computers on no evidence at all.

So `unknown` is a presence state distinct from `offline`, and sorts **last** —
below offline. It was between the two at first, on the reasoning that "I cannot
tell" might be hiding somebody who is around; with a hundred unknowns against
eighteen of everything else, that buried the part of the list which answers the
question under the part that cannot.

**"No presence over REST" is not the same as "no presence".** Presence reaches
Discord's own client, and the Social SDK, over the **gateway** — a WebSocket —
and there are two ways to reach it:

- **A bot with the `GUILD_PRESENCES` intent.** Fully documented and stable. A
  bot in a server sees `PRESENCE_UPDATE` for that server's members, so it covers
  people who share a guild with it rather than your whole friends list. It needs
  `GUILD_MEMBERS` as well, and both are ticked on in the portal without review
  while the bot is unverified and in under a hundred servers. The cost is a
  persistent WebSocket in the server process and a bot token to keep.
  **Decided against 2026-08-11** — it buys presence for the subset of friends who
  share a server with a bot, where linking already buys it for the subset who
  have Steam, and only one of those needs a socket held open forever.
- **The Social SDK's own gateway session**, which is what the SDK does with the
  OAuth token. It is a native library and the wire protocol is not documented
  for third-party clients, so this route is reverse-engineering.

Neither is built. Discord rows read `discord` where a status would go — naming
the service rather than the absence, since they are the only rows that can have
one and it says where the entry came from.

**Linking is what makes it useful, and a linked person is one row.** They were
returned per account, so somebody you had just matched up appeared twice — the
opposite of what linking them was for. `friends.person_id` marks two accounts as
one human and the read merges them, answering two questions from two rows:

- *who is this* follows `IDENTITY_PREFERENCE`, **Discord first**, because that is
  where somebody chose a name and a picture for themselves rather than whatever
  their Steam persona happens to be. `imacowboyybaybaayy` on Steam is
  `THEREALCTHULHU` on Discord, and only one of those is any use to you;
- *what are they doing* comes from whichever account actually knows, which is
  never Discord — labelled `via steam` so a borrowed status is never mistaken
  for a reported one.

Merged on read rather than stored: the underlying rows refresh on their own
schedules, and a merged copy in the database would be a third thing to keep in
step. Unlinking works by `personId` and dissolves the group, because the row *is*
the person — taking one account out of a pair would leave the other looking
unchanged.

A shared id rather than a links table, because the relation is a grouping and
not a pair — a third service joins by taking the same id, and unlinking is
setting one back to null. `replaceFriends` never touches the column, so a sync
cannot undo your work.

**Auto-linking from Discord is not possible, and the suggestions are guesses.**
A friend's connections live on `GET /users/{id}/profile`, which is a client-only
endpoint and answers 401 to an OAuth app; even `/users/@me/connections` needs a
scope that would only ever describe you. There is nothing authoritative to
import. So names are compared — exact after normalising, or one containing the
other when it is long enough to mean something — and *proposed*. A wrong link
silently attributes one person's status to another, which is worth a click to
avoid.

### The Following list sorts by what you actually listen to

Four hundred names in alphabetical order is a phone book. The default sort is
how many of that account's tracks or videos are in your collections, which puts
the artists you play at the top and the ones you followed once in 2019 at the
bottom.

**That count is why `media_items` carries `creator_ids`.** Matching a followed
artist to their tracks by *name* gets both halves wrong: a collaboration's
`creator` is "A, B" and equals neither artist's name, and a short name is a
substring of longer ones — "Air" would collect everything by Airbourne. The ids
are the same ones `follows.provider_account_id` holds, so the join is exact.
Rows synced before the column existed fall back to an exact whole-name match,
which is right for a solo track and declines to guess at a collaboration.

Counted only where the item is in a collection: a track can be in the library
because it turned up somewhere and since been removed from every playlist, and
"in my playlists" has to mean what it says. One statement for the whole list,
because 408 follows is otherwise 408 round trips for a screen that opens once.

### A box per playlist, on the Music tab

`media_collections.ignored` leaves one playlist out of syncs *and* out of the
"in my playlists" counts the Following tab sorts by. The boxes live in the
collapsible playlist list on the Music tab, next to the playlists they are
about.

This replaced a provider-wide "skip Liked Videos" switch on the Services tab,
and the move is the point: the reason to skip a playlist is that it is enormous
and drowns out everything else, which is a property of the *playlist* and not of
the service it came from. The `ProviderOption` mechanism that switch needed went
with it — `integration_accounts.options` is left behind and unused, because
migrations are a linear journal.

**Liked Videos is ticked by default**, set on insert only so unticking it is not
undone by the next sync. The numbers say why: on this install it is 1,803 items
against 1–16 for every other playlist, and excluding it took the Following
counts from 195 accounts to 12 — which is the difference between "everyone I
ever liked a video from" and "people whose music I actually keep".

**Ticked means ticked everywhere**: out of syncs, out of the Following tab's
counts, and out of the Music tab's own breakdown. That last one was missed at
first, so the library header read 1,879 tracks while ninety-five per cent of
them came from the one playlist that had been excluded — a tick that only half
applies is worse than no tick, because the number looks authoritative either
way. One `exists` condition now serves both counts.

Items in *no* collection are excluded by the same condition. There are none
today, but a playlist deleted at the provider would leave some, and "my library"
means what is in my playlists rather than everything ever seen.

Nothing already synced is deleted when you tick a box; it simply stops being
refreshed and stops counting.

**Every provider card is a `<details>`, collapsed.** Five providers with their
capability lists, citations, credential forms and setup steps is several screens
to scroll past on the way to the one you came to change, on a screen visited
twice a year. The summary carries the name, the state, and a `problem` chip when
the last attempt failed — its own chip rather than the `unavailable` capability
status, which renders "not possible" and is a claim about the *service* rather
than about one failed attempt that will retry.

### Linking accounts that are the same person, or the same creator

`friends.person_id` groups accounts that are one person; `follows.group_id` does
the same for one creator. `linkFriends` and `linkFollows` both **absorb whole
groups**, so a third account joins a pair and two pairs merge into a four.

**Friends could only ever be a pair, and only the screen said so.** "Link" was
replaced by "Unlink" the moment two accounts joined, so the only way to add a
third was to take the pair apart and start again — the server had supported it
all along.

**One button per row, `Link` / `Manage links` / `Done`, on both tabs.** Adding
and removing are the same job, and splitting them across two controls put the
two halves in different places while spending a second slot on every row of a
270-row list for something done a handful of times. The panel lists what is
joined *before* the box that joins more, because you cannot decide what to add
without seeing what is there — a list that previously existed nowhere.

Unlinking is per account inside that panel. The row's old button dissolved the
whole group, which is the same thing for a pair and wrong for three: there was
no way to correct one bad link without losing the good one. A pair still comes
apart in one click, because the server dissolves a group left with one member.

Two things had to be fixed to make that real:

- **The picker filtered on the identity's service, not the group's.** It
  compared against whichever account supplied the name, which is Discord nearly
  always, so a second Steam account was offered to a person who already had one
  and the server rejected it after the click.
- **The server's same-service guard compared only the two named rows.** Right
  while a group was always a pair; wrong once a third could be added, since the
  screen passes the group's *first* account. It now checks the whole merged set
  — and must **deduplicate by row id first**, because `a` and `b` are already
  inside the members query whenever they carry a person id. Without that, every
  legitimate third was refused with "that would give one person two steam
  accounts", naming a service that had exactly one.

**Follows differ deliberately, in two ways.**

*Two accounts on the same service are allowed.* A main channel and a clips
channel is the commonest reason to want this, and "one person, one Discord" is
simply not true of channels. The link route therefore does **not** reuse
`linkFriendsSchema` — sharing the schema would have invited sharing the rule.

*The main one is chosen by hand*, not by a preference order like
`IDENTITY_PREFERENCE`. No rule can say which of two YouTube channels is the main
one; it is a fact about the creator, and picking the bigger or older one would be
wrong often enough to be irritating. `ensurePrimary` runs after every membership
change so a group never renders headless, and unlinking the main promotes
another rather than leaving nobody.

`inPlaylists` is **summed across the group**, not taken from the main account.
It is what the list sorts by, so counting only the main channel's share would
rank a creator below people you listen to far less.

Unlinking is per account on both tabs, and a group of one is dissolved rather
than kept — left alone it renders identically to an unlinked row while still
quietly absorbing whatever was linked to that id next. `unlinkPerson` remains
on the server for dissolving a whole group in one call; nothing on screen needs
it now that the panel lists the accounts.

### How long they have been away

"Away" and "away for three hours" are different answers to whether it is worth
messaging somebody, and only the second is useful. `friends.state_since` records
when an account was first seen in the state it is in now, and the row says
`· away 25m`.

**The whole difficulty is one line of the upsert.** `replaceFriends` runs on
every read of the friends list, so writing `now` unconditionally would peg every
timer to zero several times a minute and the screen would report everyone as
having just stepped away. The column takes `now` only when the state actually
differs — a `CASE` in `onConflictDoUpdate`, so a rename or a changed game leaves
it alone.

**A row with no clock gets one on the next sync**, rather than waiting for a
state change that may never come. Everything predating the column starts null,
and on the real install 120 rows sat that way — visible as friends in the away
section with nothing beside them while their neighbours had numbers, which reads
as broken rather than as restraint. The `CASE` therefore fires on a differing
state *or* a null one, which makes the rule one sentence for every row: this is
when we first saw them in the state they are in now.

**That means a backfilled value understates**, and the row says so on hover
rather than presenting itself as a fact about the person — `AWAY_TITLE` lives
beside the formatter so the tab and the panel cannot word it differently. It
becomes exact at their next transition.

**Only the first minute is silent, and it was five.** Five was reasoning about
the wrong thing — that a fresh "away 1m" is noise — but on a real list it left
rows blank for five minutes among neighbours that had numbers. A small fact beats
a puzzle.

**Null still draws nothing**, which is now only ever the case for a provider that
has never reported presence at all. Every value is a lower
bound anyway: it is measured from when this app noticed, not from when the person
walked away. Guessing a duration for a row we have never watched change would be
the confident kind of wrong this screen exists to avoid.

**Only the two away states get one.** `online` for twenty minutes is a fact about
nothing, `offline` already has the better line in "last on Tuesday", and
`unknown` is specifically the state meaning nobody can vouch for anything.
Anything under five minutes shows nothing either — that is "they just stepped
away", and a number there would tick distractingly on a list that reloads every
minute.

**`presence.ts` now has no imports at all, and that is load-bearing twice.** It
was already split out of `Friends.tsx` so the Dashboard panel would not drag in
the 9.5KB Connections chunk to render six words. Having nothing to resolve is
what additionally lets `smoke` import it and check the formatting — `@app/api` is
a Vite alias, so one type import from it put the file beyond the server's
typechecker the moment the suite reached for it.

**It is on the Dashboard panel too**, where it matters more rather than less:
that column is the glance that decides whether to bother somebody, and "away"
alone does not answer it.

**And it survives being two accounts.** A merged row wears one account's name
and another's status — Discord leads for identity because that is where somebody
chose a name for themselves, and Discord's REST API carries no presence at all,
so the status always comes from elsewhere. The clock follows the *status*, not
the name, or every linked person would silently lose their timer. Asserted end to
end: a Steam↔Discord pair renders the Discord name, the Steam state, and the
Steam clock.

Two things only real data showed:

- **"away · away 2h 15m".** The duration was appended after the status word. It
  joins the word when there is nothing else on the line, and follows a game when
  there is — which is what `in-game-away` is for: "Warframe · away 2h 15m".
- **A row ending in a bare `·`.** The merged-handles list renders after a
  separator, and the filter that drops the name already shown can empty it —
  which it does whenever somebody uses the same handle on both services.

#### The test that deleted a friends list

Written down because it cost real data. The first attempt at verifying this drove
`POST /api/integrations/presence` against the **running app** with one fabricated
friend — and `replaceFriends` prunes anything absent from a snapshot, so that one
row replaced a 163-strong Riot list and every Riot↔Discord link went with it.
The same failure this document already describes one section below, reproduced by
hand.

It was invisible for a second reason worth knowing: `riot` was in
`hidden_providers`, so the probe never appeared in the response either, and
"nothing showed up" read as the write having failed rather than having worked.

The suite drives `replaceFriends` directly against smoke's own throwaway
database now, and the section ends by asserting that an empty snapshot prunes —
the very behaviour that makes the endpoint dangerous, stated where somebody
reaching for it will read it.

### A name keeps; a status goes off

Reported from real use: the Riot client had been shut for hours and somebody was
still on screen playing a match, long after they had gone to bed.

The rows are kept deliberately when a client closes — that is what stops
quitting League emptying your friends list, and the section below is about how
much it cost to get that right. But **keeping the names and keeping the claim
about what those people are doing were one decision, and they are two.** A name
a few hours old is a list. A status a few hours old is a lie with a coloured dot
next to it, which is the failure this whole screen exists to avoid.

So `trustedPresence()` decays a state to `unknown` once nothing has confirmed it
for `PRESENCE_TRUSTED_MS`. `unknown` is exactly right and already existed: a
hollow ring rather than a filled dot, sorted last, left out of the Dashboard
panel, and specifically the value that means *nobody can vouch for this*.

**It is applied on read, after the refresh**, which is what lets one rule cover
every provider. A web service that answered has a fresh `seenAt`; one that
failed does not; a local client that is shut never had the chance. Three causes,
one observable fact — when did anybody last confirm this — and the merge already
excludes `unknown` when choosing which account speaks, so a decayed Riot row
silently defers to a live Steam one for the same person.

**Every state decays, `offline` included.** The tempting version spares it as
"the quiet answer", and it is wrong twice: `unknown` exists in the first place
because *"grey would say offline — the specific thing that state exists to avoid
saying"*, and a rule that decays only some states needs a list of which, which is
what silently goes wrong the day a state is added to it. `STATUS_ORDER` missing
`in-game-away` is the same failure one level up.

**Three minutes, and the number has to clear every legitimate gap.** The longest
is a web provider's 60s `PRESENCE_STALE_MS` refresh window plus the fetch; the
agent's Riot poll is 30s, so this is six missed tries. Much tighter and it flaps
on one slow request, which is worse than the bug — a dot that keeps changing
teaches you to ignore it. It is deliberately *shorter* than
`LOCAL_PRESENCE_STALE_MS`, so "the agent has stopped" is still reported as its
own thing rather than being swallowed.

**The count is reported per service, not merely applied**, for the reason
`hiddenCount` is: 163 hollow rings with nothing saying why reads as the app
having broken rather than as a client that is shut.

#### The fourth state of a local provider, which was missing

Finding this turned up the thing that made it confusing. The status card had
three rungs — agent quiet, client running, client closed — and Riot has a
fourth: **the launcher runs while the game does not.** `riotclientservices.exe`
holds the lockfile open, so `clientRunning` is true and every request for the
friends list answers `404 /lol-chat/v1/friends`.

`recordLocalPresence` handled that correctly and had since the `error` guard
went in — it declines to write an errored report through. The *card* did not:
it read the boolean, skipped the error beside it, and said **"Client running,
last checked just now"**, which is the most reassuring of the four messages
printed over the one state that was quietly serving hours-old statuses.
Measured on this machine at the moment of the report: `clientRunning: true`,
`error: "League client returned 404"`, 163 rows unconfirmed.

### An errored report must not be written through as an empty list

`recordLocalPresence` refused to write when `clientRunning` was false, and that
was only half of it. The agent's *other* empty-list path is "the client is up
but would not answer" — starting, patching, mid-restart — which reports
`clientRunning: true` with an error and no friends. `replaceFriends` prunes
anything absent from the snapshot, so **every Riot friend was deleted and
re-inserted with fresh ids on the next good poll, taking every link to a Discord
account with it**.

Nothing about that was visible. The names came straight back; they were just no
longer joined to anybody, and the Discord side kept a `person_id` nothing else
shared — a group of one, which renders exactly like an unlinked row while
offering "Unlink" for a link that no longer existed. Five pairs were found
unpicked this way. Migration `0031` nulls those, and the guard is now
`clientRunning && !error`: both cases were always the same claim — "I cannot see
the list right now" — and only one of them said so.

### Searching, and the handle you actually know them by

Both long lists lead with a search box, on its own full-width row above the
filters. On Following it had been the last item of a row containing two groups
of buttons, which at any real width put it on a wrapped third line — present,
and the last thing anybody would find.

**Friends matches every handle a person has, not just the name on the row.** A
merged person is displayed under whichever account `IDENTITY_PREFERENCE` picked,
which is Discord almost always — so searching the Steam persona you know them by
found nothing while the row sat there in plain sight. That failure is something
the merge introduced and the search box has to undo. Verified: typing a Steam
handle finds the person shown under their Discord name.

The game is matched too, so "who is in Arena" is a search rather than a scroll.

While a search is running the counts lead with **how many matched**. "1 online"
above a filtered list is true of the list and alarming as a statement about your
friends. The link suggestions are hidden as well — proposals about two other
people are noise when you are looking for a third.

### Two filters, and they are not the same filter

**A selector** across the top — All, then one chip per service with a count.
Transient, `useState` like every other bit of navigation here. It is built from
the `sources` the server already returns rather than a list written in the
component, so adding a presence provider gives it a chip with a count attached
and nothing to edit in a second place. A service contributing nobody is left
out: a chip reading "Discord 0" invites a click that leads to an empty screen,
and the sources panel explains that case properly.

**A collapsible panel at the top of the Services tab** — services to leave out
for good. Stored server-side in `settings.hidden_providers`, like the theme,
because a filter set on the PC that left the phone showing everybody would read
as not having saved.

It began on Friends and does not belong there. Being left out is a fact about a
*service*, the same kind of thing as whether it is connected — and it governs
Following too, so a home on Friends made it both hard to find and wrong about
its own scope.

**One switch, two effects, because no service contributes both kinds of thing.**
Steam, Discord and Riot bring people; YouTube brings channels and Spotify brings
artists. Separate friend and follow settings would have been two lists with no
provider ever appearing in both. Each row says which it costs you — read off the
provider's own capabilities, so a new service says the right thing without that
file being edited.

A follow belongs to exactly one service, so `isHiddenByProviders` covers it
unchanged: with a single account, the every-account test *is* the
single-provider test.

Both lists report what they are leaving out and **name the tab that did it** —
"159 hidden by Services". The panel opens itself whenever anything is ticked.
A count you cannot trace, or a filter you cannot see, is the failure this whole
screen is against; Following's empty state distinguishes the two causes rather
than telling somebody who has hidden both services to go and connect them.

**The two tests are deliberately opposite, and that is the whole design.** The
selector shows a person if *any* account matches; the hidden list drops them
only when *every* account matches. Picking Steam should include the friend you
also know from Discord, and hiding Riot must not remove them — someone you know
from two places is someone you wanted to see, and a filter that quietly takes
them away is one you stop trusting. `isHiddenByProviders()` in `shared` is the
one place that rule lives, and `integrations-check` asserts both directions
along with the empty-accounts case, since `every` on an empty array is true and
would have made a stray row vanish for a reason nothing on screen could explain.

The hiding happens **server-side**, not in the PWA, because the PWA cannot
import `shared` — filtering there would mean a second copy of the condition,
and the phone would need its own. The response carries `hiddenProviders` and
`hiddenCount`, and the header shows "· 159 hidden" beside the online count: this
screen's principle is that a short list explains itself, and "nobody is online"
reads as a broken integration when the real answer is a filter set weeks ago.

The **link picker is not filtered**. Hiding Riot and then being unable to find a
Riot account to link a Discord friend to would make the visible-because-linked
case unreachable — the one thing that rescues a person from a hidden service.

`hidden_providers` is a core `settings` column holding **opaque slugs**,
not validated against `PROVIDER_IDS`: those live in the deletable integrations
feature, and core validating against them would be core depending on a feature.
An id that no longer exists matches nobody, which is also the right behaviour
when a provider is dropped — the setting goes quiet rather than failing to save.
Riot is why it could not live on `integration_accounts` instead: it has no
account row at all, so a `hidden` flag there could not express the one service
most worth hiding.

### Refresh-on-read, not a poller

`GET /api/integrations/friends` refreshes anything staler than 60s and returns.
There is no background poll, and that is a number-backed decision: a 60-second
poller is 1,440 requests a day forever, against a project that tuned its
attention loop down to ~1,500 database rows a day and requires anything on a
timer to justify itself against those figures. Nobody watches a friends list at
four in the morning, and a list nobody is looking at does not need to be right.
The cost is that the first render may be a minute old; after that it is live for
as long as the screen is open.

`friends` is upserted in place and pruned by `seenAt`, never delete-then-insert.
Forty friends stay forty rows however long the app runs, and nobody is handed a
new primary key every minute.

### Tokens are not in the vault, deliberately

`integration_accounts` holds live bearer tokens to your Spotify and Google
accounts in the clear. The vault is unlocked by typing a master password, and a
library sync that runs while you are out cannot type one — so putting them
behind it would mean the feature only worked while you were sitting there having
just unlocked the vault, which is not a feature. Every scope requested is
read-only, and the mitigation is the one the rest of the app already relies on:
`npm run publish-check` refuses to pass on a tracked database.

Connecting and disconnecting are **local-only**, like minting a device token.
The OAuth redirect comes back to a browser on this PC, so a phone over Tailscale
could not finish a handshake it started. Reading is not restricted — seeing who
is online from the sofa is the point of the phone.

**The callback lives at `/oauth/callback/:provider`, outside `/api/`** — the same
move the icons and the manifest had to make, for the same reason: `auth.ts`
protects exactly that prefix, and these are requests the browser's own machinery
makes, which will never carry a bearer token.

It was under `/api/` first, and this document confidently explained why that was
safe: the redirect arrives on a loopback socket with a loopback Host, so
`isTrustedLocal` allows it. **That was wrong**, and it failed on the first real
connection with `{"error":"missing bearer token"}`. `isTrustedLocal` also refuses
a cross-site `Sec-Fetch-Site` — and a redirect from `accounts.google.com` is
precisely a cross-site navigation. That check is correct and stays; it is what
stops a page you are reading from POSTing to 127.0.0.1 in the background. The
route is what had to move.

Nothing is lost by being unauthenticated, because the `state` parameter is what
protected this endpoint all along: 32 random bytes, single-use, ten-minute
window, issued only by the authorize route — which *is* local-only.

**Neither `app.inject()` nor curl sends `Sec-Fetch-Site`**, which is exactly why
this survived being tested. `npm run smoke` now drives the callback with the
header a browser would actually send, and asserts both halves: that the check
still refuses a cross-site request, and that the callback no longer depends on
it.

The redirect URI is **shown on the Services tab with a copy button, read live
from the server**, and is deliberately not written into the setup text. It
depends on the port and on `OAUTH_REDIRECT_BASE`, so a hard-coded copy goes
stale silently — and when it moved out of `/api/`, four hard-coded copies in the
instructions were each one rejected login waiting to happen.

`OAUTH_REDIRECT_BASE` defaults to the **loopback IP literal**, not `localhost`:
Spotify and Google both stopped accepting `http://localhost` while continuing to
accept `http://127.0.0.1`. They are the same machine and not the same string,
and the error message says neither.

### Shuffle properly

`providers/spotify-shuffle.ts`, and a card at the top of the Music tab.
Spotify's shuffle is weighted, so on a playlist of a thousand songs it keeps
returning to the same fifty or so. It also carries its order across devices,
so switching from the phone to the PC picks the same sequence back up. Both go
away if the shuffling is done **here, once, uniformly** (Fisher–Yates over
`crypto.randomInt`), and Spotify is told to play the result **in order**.
Measured over 20,000 deals of 1,000 songs: every song landed in the first 50
between 886 and 1,115 times, against an expected 1,000.

**No playlist is made.** The first version wrote one called "Shuffled", which
was the thing not wanted: a new playlist in the library to avoid making one.
Now it is one of two:

- **Play**: `PUT /me/player/play` with the first song, then the rest through
  the queue (`POST /me/player/queue`, one track per request). Spotify's own
  shuffle is switched off, or it would reshuffle the queue its own way.
- **There is no "Add to queue".** It did nearly the same: songs in Spotify's
  queue play before the album underneath, so both began the shuffle after the
  song on, and the one difference (the album resuming after Stop) was not worth a
  second button. Voice commands saved as `queue` play.

**Two orders, from `shuffle-rules.ts`** (no imports, so they are checked
directly):

- **Shuffle**: every song once, evenly.
- **Random**: drawn afresh for every slot, so a song can come back, but not
  within `repeatAfter` songs of its last play. That gap is capped at one less
  than the number of songs, or a short list runs out. Boosts apply here only:
  a song's own weight times its artists' strongest boost up and strongest
  boost down, not every artist's multiplied, or a collaboration between two
  boosted artists would outrank both of their solo songs. Boosts go down as
  well as up (×0.5, ×0.25, ×0.1), and 0 is "never". An artist set to never
  keeps out every song they are on, duets included. The card lists only the
  songs in the ticked lists and counts artists from those, so `songsIn`
  returns each song's `lists`. Measured: an artist at ×5 played 4.8 times as often
  as an unboosted one over 20,000 draws, and no song returned inside a gap of
  10 in 2,000.

**Random can also weigh when a song last played** (`Recency` in
`shuffle-rules.ts`). A song heard within the last X songs is multiplied down,
and one not heard within the last Y, or not at all, is multiplied up. Both are
nudges, not rules, unlike the gap. What played before Play is pressed is
included: the last 50 from `GET /me/player/recently-played`, seeded at slots
−1, −2, … so the gap and recency see them exactly as they will see what plays
next. **The song playing when Play is pressed is added at the head**:
recently-played lists only finished songs, so without it Random dealt the song
still on as the second one, inside a gap of five. Measured on 40 songs: repeats within 15 fell from 32% to 5.5% at ×0.1,
and with 20 heard and ×5 for unheard, an unheard song came first 85% of the
time against an expected 83%.

**One song, however Spotify lists it.** The same track id in two playlists is
the easy case. The other is a song released twice, on the single and the album
or as "Remastered 2011", which Spotify gives two ids. `songKey` is the title
with anything in brackets or after " - " removed, plus the first artist. Your
library: 93 listings, 80 songs.

Boosts are in `data/spotify-weights.json` (a package cannot add a table), keyed
by track URI and artist id. **Every other setting is in `spotify-shuffle.json`
and shared too**: which lists, the order, the gap, recency and the queue size.
They were per device, like the Library's sort, and that was wrong here: there is
one queue and one session, so the phone's card described choices the PC was not
using. The card saves each change (number boxes after half a second of no
typing) and takes the server's copy on every `integrations` announcement, except
while a save of its own is pending, or the reload would type over you. `saved`
is false until the first save, and the first device to open the card after this
landed hands over what its browser had, so nobody's choices went to the defaults.

**It keeps the queue topped up, and that is the one timer in this module
besides coursework.** Play starts the first song and queues the next N behind
it, where N is the setting (`spotify-shuffle.json`, default 20, no upper limit,
server-side because the session that reads it is). In Random it is never
fewer than the repeat gap, and it is never more than the songs in the chosen
lists (one each), since past that it can only queue repeats. The gap is held
one below that count, or nothing would be allowed to play. The card keeps the
number you typed and applies the limit, and the server clamps again. Spotify never says when a song ends, so a session asks
`GET /me/player` every 45s and tops up when fewer than N of its songs are
ahead. `dealer` in `shuffle-rules.ts` hands out the next song on demand, so the
gap and the deck carry across top-ups: a reshuffled deck never starts with the
song just played. It follows the music across devices: each check reads the device from
`GET /me/player` and adopts it when it changes. Spotify carries the queue over
when you switch from the PC to the phone, but top-ups addressed to the old
device would fail once it is idle, or pull playback back to it. The session is
held in memory and ends itself when something
not from it plays (after its first song has), or on Stop. A restart does **not** end it: the session is saved to
`spotify-shuffle-session.json` whenever it changes (a song finished, a top-up,
a device switch), and `resumeSession` picks it up five seconds after boot,
rebuilding the dealer with what was sent as its history so the gap and the
deck carry on, however old the file is, since a paused session is only written
when something changes. Stop deletes the file; the server closing only pauses
it. `stopped` on the session stops a top-up already under way, so Stop does not
keep adding songs.

**Paused, it slows down rather than ending.** It used to end once nothing had
played for half an hour, so after a long pause the songs already queued played
out and nothing followed them. Now, after ten minutes with nothing playing
(`SLOW_AFTER_MS`), the 45-second timer still ticks but asks Spotify only every
fifteen minutes (`IDLE_CHECK_MS`): about four requests an hour to an empty room,
against eighty while music plays. A late noticing costs nothing you would hear,
because the queue already holds a full `queueAhead` of songs for when the music
comes back. Failing checks slow down the same way, and only a full day of them
(`FAILING_MS`: a lost permission, a deleted device) ends the session.

**"Something else started" is decided by the queue, not by the song.** A song
you added by hand mid-shuffle plays, and is not one of the session's, but
Spotify still plays the session's queued songs after it. So an unknown song
ends the session only once none of the session's songs are still waiting in
`GET /me/player/queue`; until then it is an interlude. Checks never overlap
(`checking`), or a slow top-up and the next check would both add songs.

**It reads the queue, because Spotify keeps app-queued songs like hand-queued
ones.** A second Play while the first's songs still waited put the same songs
in again, a few places apart: two shuffles that knew nothing of each other.
`GET /me/player/queue` is read on Play and before every top-up. On Play, waiting
songs from the chosen lists are **adopted** into the session: counted as
queued, not dealt again, and followed as they play. Anything else waiting is
`foreign`, and meeting it is waiting, not "something else started". The dealer
takes an `avoid` set: Random skips those songs, and Shuffle takes the next card
not in it, keeping the skipped one for later. Spotify shows only the next 20 or
so, so adoption beyond that is not possible.

**Where playback is, is searched forward from where it was.** In Random with a
gap shorter than the queue, one song can be queued twice; searching back from
the end found the later copy, read the session as further on than it was, and
over-filled the queue. `lastIndexOf` is only the fallback, for a skip back.

**The menu's dot asks `/spotify/status`**, three booleans, and only on
`integrations` changes (`SectionMeta.watch`). It had asked the card's full
route, every song and artist, on every change anywhere in the app.

**Play lets the song on finish, always. There was a setting to cut it off,
and it was removed:** nothing here can empty a queue, so it is all adding to
one, and interrupting the song bought only a skip. **With music on, Play only
adds to the queue** (2026-12-03, asked for): the song playing is not touched,
and the shuffle starts when it ends, since Spotify plays queued songs before
the rest of an album or playlist. Until then it restarted the song on its own
at the point it had reached (`position_ms`), to drop what the album had lined
up after it, and that restart was audible. The album now waits underneath the
shuffle and comes back after Stop; its upcoming songs are `foreign`, never
adopted, because they play after the shuffle's, not before. The exception is
a Play sent to a different device than the one playing (a Web Player while
the desktop app's bug stands), which starts there as before. Songs queued by
hand in Spotify cannot be removed by any app, and stay.

**Waiting for Spotify to fix the desktop app** (`spotify-desktop-bug.ts`,
rules in `desktop-bug-rules.ts`, a card under Shuffle on the Music tab). The
desktop app's refusal below is Spotify's bug, on Windows and Mac since its
autumn updates, with a forum thread and no answer from Spotify
(`THREAD_URL`); the Web Player, the phone and the Linux app are not affected.
While it stands (Play has met it, or the thread is being watched, and no fix
seen), `pickDevice` sends a Play from the PC to a Web Player if one is open,
even over music on the desktop app. Three ways to learn it is fixed: the
thread is read once a day while watching, through the forum's public JSON API
(two requests; an hourly tick asks whether a day has passed), and a reminder
goes through the nudge queue for a reply from staff (`🎵 Staff.`), a volunteer
Star saying it is known or passed on (Stars are a third of all replies, mostly
general advice), a reply that reads as a fix, or the thread answered or closed;
**Test the desktop app** sends one song on its own (refused while anything
plays: a pass moves the music, a fail clears what was paused); and a Play the
desktop app takes after the refusal was seen marks it fixed and says so. The
first read takes a baseline, and "fixed" in a sentence that hopes, asks,
negates or mentions a workaround does not count: run over the thread's 17
replies, none counted.

**Which device: where you pressed Play, not Spotify's "active" one.**
Spotify's active device is the last one that played, paused or not, so Play on
the phone with the PC paused from earlier started the music on the PC.
`pickDevice` keeps a device that is **playing**, so music on is never moved.
Otherwise it uses the kind of device Play came from (the card sends `phone` or
`computer` from `isMobile()`; voice and older cards count as the PC), and only
then falls back to active, then first.

It needs a device. The active one if there is one, else the first Spotify
lists, so a phone with the app open but idle works. **A cold device is woken by an album**
(`startOn`). With the desktop app just opened and nothing played (its own play
button greyed out), Spotify answered every play and queue request OK and did
nothing: the card read "21 queued" over silence. Probed one at a time: `uris`
did nothing, with or without handing playback over first (`PUT /me/player`,
`play` true or false), and so did a bare play. A `context_uri` woke it. So if
`/me/player` never shows the song, it is started inside its own album
(`offset` by uri), then played again on its own at that point so the album
doesn't follow the shuffle. Play fails rather than leave a session claiming
songs Spotify never took. **And the desktop app 1.3.6.1921 refuses the shuffle
outright** (2026-10-21, the evening it updated itself): awake and playing, a
`uris` play or a queue add answers OK and stops it, with or without a song
started by hand first; only a context plays. The phone's app took the same
requests that evening. Play says so in words and points at the phone. With none, it says to open
Spotify, because the API cannot start the app. It needs
`user-modify-playback-state` and `user-read-playback-state`, which older
connections lack, and it says "press Connect once" rather than surfacing a
bare 403. Not local-only: pressing it on the phone before music is the point.

A sync runs first (at most every ten minutes, and waited on for five seconds
at most; past that it finishes in the background), and a song in several lists
appears once. **Play answers once the music has started**: the
song playing and the first of the shuffle in place. The rest of the queue is
added afterwards (`fill`), marked as a check in progress so the 45-second check
does not top up alongside it. It used to queue everything first, one request a
song under the rate limit, and after a while away that passed the 15s the app
gives a change: the app said "offline" while the server was starting the music.
It is given 90s anyway, since a 429 can hold every Spotify request for 30. Lists with nothing
stored are not offered: a playlist you follow but don't own never has any.

**That turned up a sync bug.** `upsertCollection` wrote the incoming
`snapshot_id` on insert, so a brand-new playlist compared equal to itself and
its songs were never fetched. Three playlists here had a count and no songs,
which is what "those playlists have no songs" was. It inserts null now, and the
sync skips only when `syncedAt` is set too, so rows already stuck fill
themselves on the next sync.

`apiSend` sits beside `apiGet` in `oauth.ts`, so writes get the same refresh on
a 401 and `Retry-After` handling. An empty body is sent as `''`, not
`"null"`: a PUT without a length is refused with a 411.

### The Music tab counts artists, not genres

Spotify's 2026 changes left every Spotify song "uncategorized", so the genre
breakdown was one bar saying nothing. `artistBreakdown` replaced it on screen,
folded away by default: how many tracks each artist is on, in the playlists you
haven't left out. A song counts toward every artist credited on it, the
Shuffle card's rule, and a video counts under its channel. Within a service the
id decides; across services, the same name is one row, because CG5 on Spotify
and CG5's channel on YouTube are one artist to anybody reading the list. **Songs are counted, not rows.** A song saved on Spotify and its video on
YouTube were two rows, and CG5 read 10 for five songs. `songName` reduces a
title to the song: the first part of a Spotify title ("GOT IT MAID - CG5
VERSION"), the last real part of a video's ("CG5 - Inspector Royale (Official
Music Video)"), with brackets, quotes, "w/ @…", "Lyric Video" and the credited
names taken out. Each artist counts a set of those. Titles that still differ
after that are counted twice, which is the safer mistake than folding two songs
into one. The
categoriser below still runs and still files YouTube; it simply isn't shown.

### Categorising, and what it honestly is

`categoriseGenres` folds several thousand provider genre strings into eighteen
families. Coarse on purpose — `escape room` and `deep filthstep` are wonderful
and useless for finding anything, because almost every such tag has a handful of
artists in it and no two people agree what it means.

**The keyword table is an array, not a record, and the order is load-bearing.**
`melodic death metal` contains "metal" and "death"; `pop punk` contains "pop"
and "punk"; `jazz rap` contains both. Narrow families are checked first and
`pop` — a substring of dozens of unrelated names — goes very nearly last. That
property is a test rather than a comment, and it caught a real one: `jazz rap`
landed in jazz until hip-hop was moved above it.

`unknown` is a real member, not a failure. Self-released artists routinely have
no genres at all, and filing those under whatever came closest is how a library
ends up confidently wrong. `categoryBecause` records *which* string decided it,
because a category nobody can explain is a category nobody trusts.

### The Takeout import is two-phase

Same shape as the vault's CSV import, for the same reason: a Takeout archive
contains several files that look alike — search history, comment history,
YouTube Music — and picking the wrong one produces a plausible number of
plausible-looking rows. The first call reports what it found and the window it
covers and writes nothing; you confirm against dates you recognise.

Re-importing is safe. A unique index on `(item, played_at, source)` makes both
feeding mechanisms idempotent, which they have to be: Spotify hands back its
last fifty every single time, and a Takeout file is the whole history every time.

Videos already known from a playlist sync keep the details they have, so an
import can never downgrade a categorised track to a bare title.

