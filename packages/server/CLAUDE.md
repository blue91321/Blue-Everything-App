# The server (packages/server)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

The server, auth and its audits, the nudge engine and habits, packages and how they load, guest copies and linked servers.

### Packages, from the app rather than a terminal

(Written when voice was a feature. Voice and the other packages are switched in
`modules.json` now; `features.json` holds only habits, notes and time.)

`npm run features -- --set voice=off` had always written `features.json`. Having
that as the *only* way meant the answer to "how do I turn the microphone off"
was "open a terminal", which is the friction the three double-clickable files in
the repo root exist to remove. `GET/PATCH /api/features` does the same write,
local-only like every other change that touches this machine.

**It takes a restart and says so.** `features.ts` resolves the set once at
module load, because half the app's structure depends on it — routes registered
or not, the agent importing a folder or not. Re-resolving live would mean
unregistering Fastify routes at runtime, which is a large fragile thing to build
for a switch flipped twice a year. So the screen reports `pendingRestart` when
the file no longer matches what is running, and the tray's **Restart** is one
click away. Verified end to end: switching `time` off wrote the file, and after
a restart `/api/time/current` returned 404 and the feature left
`/api/session`.

**The path to `features.json` is exported from `features.ts`, never re-derived.**
The route sits one directory deeper and counted `..` by hand, so it read *and
wrote* `packages/features.json` — self-consistent, and therefore convincing: the
screen reported the change, asked for a restart, and the restart would have
changed nothing at all.

`EVERYTHING_FEATURES` overrides the file, so when it is set the switches are
disabled with that as the reason. A toggle that silently fails to apply is worse
than one that explains why it cannot.

**Each package shows a version, and today they are all the app's.** That is the
honest answer rather than a limitation: everything in the list ships out of this
repo in one commit, and the five workspace packages deliberately share one
number. A `FeatureSpec` may carry its own `version`, and when it does the row
says **(separate)** — that field exists for the case being built toward, a
package downloaded rather than bundled, which genuinely can differ from the app
around it. Verified by giving one a version and watching the row diverge.

**Check for updates is present and disabled**, with the reason on screen:
`UPDATE_URL` is unset and there is nowhere to ask yet. Nothing is fetched from
it even when set, because the format does not exist — declaring the setting now
is what makes turning it on a small change rather than a new concept. A button
that fails when pressed would be worse than one that says why it cannot.

### Installing a package, the way you would a texture pack

`modules/` at the repo root, one folder per package, gitignored. **Settings →
Packages → Installed** lists them, takes a `.zip` dropped on the page, opens the
folder in Explorer, and deletes one from disk.
`npm run modules-check -w @everything/server` proves the zip reader, the
manifest rules and a real install/remove round trip.

**A built-in feature could never work this way, and that is what forced a second
concept.** `FeatureSpec.owns` shows a feature is up to *three* folders across
three workspaces — the vault owns a server folder, a web folder and the whole
extension — so there is no single directory to open, drag into, or delete. A
module is *defined* as exactly one folder. That constraint is the feature; the
rest follows from it.

So the screen has two headings. **Built in** is the seven that ship in the repo:
switchable, deletable by hand, never installed from here. **Installed** is what
you added. Collapsing them would put "Remove" against the vault, which is a lie
about what the button can do.

**The comparison to a texture pack breaks in exactly one place, and it is the
important one.** A resource pack is *data*; a package here may be *code* — one
with a `server` entry is imported into the server process and handed the Fastify
instance, with the database, the filesystem and the network. There is no sandbox
and none is pretended. The warning sits **above the drop zone**, not in the
README, because the person about to drag a file in is the person who needs it.
It is nearer to installing a mod than a texture pack, and it says so.

That is also why a package arrives **switched off**. A built-in's default is a
decision this repo made about code it ships; a module is code from somewhere
else, and running it should be a thing you chose rather than a consequence of
dropping a file in a folder.

#### The zip reader is hand-rolled, and reads the central directory

`zip.ts` — no dependency, the same call the PNG encoder and the WAV writer make:
the format we need is two structs and one `zlib.inflateRawSync`. A zip library
would be third-party code sitting directly in the path of untrusted input.

It reads the **central directory**, never the local headers. Both describe every
entry and the local one is tempting because it sits against the bytes — but with
the streaming bit set (anything that zipped to a pipe) its sizes and CRC are
zero and the real values trail the data. The central directory is always
complete.

Guards, all of which `modules-check` fires at it:

- **Zip slip.** An entry named `../x`, or the backslash spelling — treated as a
  separator *because this is Windows*, where a name containing one is a single
  segment to the spec and two to the filesystem, and the filesystem creates the
  file. Checked in the reader **and** again as each file is written: the first is
  about the archive, the second about the disk, and they are the same check only
  while both are right.
- **Declared size before inflating**, so a decompression bomb is refused rather
  than expanded and then measured.
- **The CRC**, which is in the archive already — so a half-downloaded zip is a
  clear message instead of a package that installs and then will not parse.
- ZIP64 and encryption are refused **by name**, since half-extracting one leaves
  a broken package behind.

**A wrapping folder is stripped when every entry shares it.** Archives are made
both ways depending on whether the author zipped the folder or its contents, and
requiring one spelling would reject half of all correct packages for a reason
invisible from outside.

#### Two Windows details that cost a debugging session each

- **A BOM is stripped before every hand-edited JSON parse.** `Out-File -Encoding
  utf8` in Windows PowerShell writes one, Notepad wrote one for years, and
  `JSON.parse` refuses it — the error prints as `Unexpected token '﻿'`, an
  invisible character. Found building a test package with `Out-File`. `json.ts`
  now serves `module.json`, `modules.json` **and `features.json`**, which is the
  one that mattered most: it is documented as hand-editable and a BOM in it
  stopped the server booting.
- **A `.js` file under `modules/` is CommonJS.** Node resolves module-ness from
  the nearest `package.json` going *up*, and the nearest above `modules/` is the
  repo root, which has no `type`. So a package written the obvious way died on
  its own first `export`, with `Cannot require() ES Module … in a cycle` —
  naming neither the package nor the problem. `installFromZip` writes
  `{"type":"module"}` when the package ships no `package.json` of its own, and
  never overwrites one that does, since an author who included it has said what
  they meant.

#### Everything deletable is a package now

`vault`, `voice`, `integrations` and `push` all live in `packages/modules/<id>/`
with a `server/`, `web/` and `agent/` half as they need one. `FEATURE_IDS` is
down to `habits`, `notes` and `time` — the three that are woven into the
Dashboard and have no folder to delete. All four packages appear on the Packages
tab with a size, a version and a **Remove** button.

**Shipped packages are deletable, and that reversed an earlier decision.** The
first version refused on the grounds that the folder is part of your checkout.
But "deleted: the folder is gone, and the app boots and says not installed" has
been one of this project's three levels from the start, and `features-check`
proves each survives it. Refusing would have made this screen the one place that
could not do what the rest of the app promises. The row says which cost applies.

**A shipped package keeps its compiled UI.** Vite globs
`packages/modules/*/web/` from outside its own root — it will, which is the fact
that made this affordable — so the vault and Connections screens bundle exactly
as before. Only *downloaded* packages are fetched and imported at runtime. Two
kinds of browser half for two genuinely different situations: one is compiled
with the app, the other arrived afterwards.

**`session.features` carries running package ids alongside real features.** Every
reader — the drawer, the panel picker, `featureEnabled('voice')` three components
deep inside the habit editor — is asking the same question either way, and
teaching each of them about a second list would have been a wide change to
answer a question they already ask correctly.

`@app/…` is a Vite alias for `packages/web/src`, so a module's web half does not
count `../` out to the app. The agent's halves use plain relative paths instead:
that resolution happens at runtime through tsx, where a path alias is one more
thing that can silently fail and stop the agent booting.

#### Five things this migration got wrong

Worth keeping, because three of them are failures this document already warned
about happening in some *other* place.

- **`modules/` in `.gitignore` matched `packages/modules/` too.** A pattern with
  no leading slash matches at any depth, so the instant the three features moved,
  git stopped seeing them — on a public repo. `/modules/` now. An ignore rule
  that matches too much fails exactly like one that matches too little.
- **The smoke suite deleted the vault.** It sent `DELETE /api/modules/vault`
  expecting a refusal, which was true while `vault` was a reserved *feature* id
  and false the moment it became a package. It now names only ids that can never
  be real, and asserts at the end that it removed no shipped package — because
  the failure presented as a wall of module-not-found errors in *other* suites,
  with nothing pointing at the check that caused it.
- **The repo root was counted by hand a third time.** `routes/restart.ts` looked
  for `packages/scripts/restart.ps1` and disabled the very button that is meant
  to always work. `paths.ts` owns every path now, including the module roots,
  which are overridable so a destructive suite can point at a temp directory.
- **The voice models' ignore rule named the old folder.** Exactly the failure the
  comment above it described.
- **A bulk import rewrite was too greedy.** It turned every `../x.js` in the
  agent halves into a path out to the agent package, including the ones that were
  always siblings inside the module — so `mic.js` and `vosk.js`, which live in
  the voice module itself, pointed at files that do not exist. Invisible to
  `npm run typecheck`, because the tsconfigs did not include the module folders.
  They do now, in all three workspaces; that is what makes the move safe to
  repeat.

#### Restarting from inside the app

A **Restart** button in the banner that appears whenever a package is added,
removed or switched. It exists because deleting something used to end with "now
go and find the tray icon".

It is built to survive the case it is for — a package having broken something —
so it is registered in core **before any package loads**, reads no database, no
settings and no manifest, and answers *before* restarting rather than trying to
report on a process that is being killed. It asks the server whether it can
restart before offering, so the button is disabled with a reason rather than
failing when pressed.

**It is always there now, and works from the phone (2026-12-24).** At the foot
of Settings → General (`RestartCard` in `views/settings/Restart.tsx`), asked for
after a restart done over AnyDesk through the tray icon that never happened.

- **Any device signed in to the host's copy may** (`mayRestart` in
  `routes/restart.ts`), the rule managing people already had. It was this PC
  only, which is no use to somebody away from it. The request carries nothing:
  no path, no parameter. Copies, copies' keys, linked servers and the browser
  extension may not, and updating and switching packages are still this PC's.
- **`startedAt` is how a restart is known to have happened.** The card says
  *Running since…*, and after a press asks every two seconds until it changes:
  *Restarted*, or *It did not restart* when the server never went away for a
  minute, or that nothing has answered for four. The path is in `NEVER_KEPT`,
  since a kept answer would be read as the app being back.
- **A failed rebuild no longer leaves the app stopped.** `start.ps1` builds
  after the stop, and threw when it failed, with nobody at the PC to see. It
  starts with the last build's screens when they are whole (`Test-LastBuild`),
  and builds again next time.
- **Never let a test POST to `/api/restart`**: it runs `restart.ps1` on the real
  app, whichever data folder the test uses. `smoke` asks `mayRestart` instead.

`start.ps1` watches `packages/modules` as well as `packages/web/src`, or a
deleted package's tab would stay on screen until something unrelated changed —
and it records the module **count** beside the build, because a deleted folder
leaves nothing behind that could be "newer" than anything.

**Its first version shipped with `stdio: 'ignore'` and no logging**, so when the
first restart failed the app was left stopped with not one line written anywhere.
Output now goes to `logs\restart.log` through PowerShell's own `*>>` — not a
`>>` on the cmd line, because `start /b` hands the child cmd's handles and cmd's
were `ignore`. That is written down two sections above, about the tray, and was
reproduced here anyway.

#### Two roots: shipped, and installed

`modules/` is gitignored on purpose — it holds code downloaded from elsewhere,
which is not ours to commit. So moving a first-party feature into it would
**delete that feature from the repository**, silently, on a repo that is public.

Shipped packages therefore live in `packages/modules/`, which is committed and
typechecked with everything else, and both roots are scanned by the same loader.
The difference a person sees is one line: a shipped package says **ships with
the app**. It has a Remove button too (it first had none; see "Everything
deletable is a package now" above), and the row says that removing it deletes
part of your checkout, a `git checkout` away from coming back.

**Shipped is scanned first, and that ordering is a guard.** Without it, dropping
a folder named `push` into `modules/` would replace the real one with somebody
else's code. It is the same protection `RESERVED_MODULE_IDS` gives feature names,
one level down.

**A shipped package defaults on; an installed one defaults off.** Shipping
something is this repo deciding it should run; dropping a zip in a folder is not
yet a decision to run it.

**Except one that says `startsOff`**, which is the vault (2026-10-23). A
password manager nobody set up is a tab asking for a master password, and on
a friend's first visit that read as the app being confusing. It is still
shipped and one switch away on Packages; only the default moved, so an install
that had it on in `modules.json` keeps it on.

#### `@everything/server/module-api`

A package in its own folder cannot write `import { db } from '../../db/client.js'`
— that path is a fact about where the *server's* source sits. So there is a
stable surface it imports instead, resolved from `node_modules` whether the
package shipped or was unzipped.

The surface is **the ten things the four removable features actually use**,
arrived at by counting rather than guessing: `db`, `schema`, `config`, `changes`,
`getSettings`, `providePush`, `recordHabitDone`, `undoHabitDone`. That is a real
commitment — the difference between an internal that can be renamed and one that
cannot — and it is not a sandbox: a package could reach past it with a relative
path or `node:fs` whenever it liked. It exists so honest code has something
stable to build against.

The browser side already had its equivalent in `register(host)`, and the two
surfaces were measured the same way: the web features import exactly five things
from core (`api`, `controls`, `format`, `nav`, `useAsync`).

#### `push` has moved, and what it cost

The first feature to become a package, chosen because it is 175 lines with no UI
and no agent half. It is `packages/modules/push/`, out of the feature manifest
entirely, and `POST /api/devices/me/push` now asks `moduleIsRunning` rather than
`isEnabled`.

Three things went wrong doing it, all of which the next migration will hit:

- **`RESERVED_MODULE_IDS` was a hand-written copy of the feature list**, so the
  moment `push` left that list the reserved copy still held it — and the loader
  rejected the package's own folder name as invalid. The symptom was a row
  labelled `push` with no manifest and nothing running. It is derived from
  `FEATURE_IDS` now, so the next feature to move takes itself off the list.
- **A folder outside a `"type": "module"` scope is CommonJS to TypeScript too**,
  not just to Node: it resolved drizzle's CJS types and produced a wall of
  "separate declarations of a private property". The same `package.json` the
  installer writes for a downloaded package, committed for a shipped one.
- **A switch has to survive the move.** A shipped package defaults *on*, so a
  `push: false` in `features.json` would have turned phone notifications back on
  for somebody who had deliberately silenced them. `carryOverFromFeatures` reads
  the old key once at boot and writes it into `modules.json` — verified in both
  directions. `MOVED_TO_PACKAGES` also stops `npm run features` calling the
  leftover key a typo when it is a setting being honoured elsewhere.

**The other three are not moved, and the reason is the browser half.** `vault`,
`voice` and `integrations` are ~16,000 lines, and their web halves are compiled
into the PWA bundle by Vite today. A package's browser half must be **one
self-contained file**, so each would need its own build step — and every core
helper it uses either gets inlined into that bundle (the 9.5KB duplication
problem, once per package) or added to `PackageHost`, which turns five internal
modules into a public API. `voice` additionally needs an agent-side loader that
does not exist. Those are decisions to take deliberately, not consequences to
discover.

#### A package can draw, not just serve

`import.meta.glob` resolves at **build time** — that is what makes deleting a
feature folder a supported operation, and it is exactly why it can never see a
package installed afterwards. So a package's browser half is loaded the only way
a browser can load code it did not know about: **fetched with the token, then
imported as a blob URL.**

`<script src>` and a bare `import('/api/…')` send no Authorization header — the
constraint that put the icons and the tones *outside* `/api/`. That escape is not
available here: those are a colour and a sine wave, this is code from a package
you installed, on a server reachable from the tailnet. So it is fetched like any other
API call and turned into a blob, the same move the habit pictures make with their
bytes.

**The cost is that a blob has no base URL**, so a relative `import './x.js'`
inside a package cannot resolve. A browser half must be **one self-contained
file** — which is also why React is *handed to it* rather than imported.

**One React, passed in.** A package importing its own would ship a second copy
and, far worse, hooks from one React inside a tree rendered by another throw in
ways that read as the package being broken. `register(host)` receives the app's
React, its API client, `useAsync` and `goTo`, so a package bundles nothing at
all. Verified: a package's button held state across clicks and left no React
global behind.

**The manifest declares, the code draws.** `tab` and `panels` are static in
`module.json` so the drawer and the panel picker can be built without loading
every package's code — the same split `meta.ts` and the lazy `panel.tsx` already
make for features. A `tab` or `panels` without a `web` entry is **refused rather
than ignored**, because the alternative is a drawer entry that opens an empty
screen with nothing anywhere saying why.

**Panel ids are prefixed by the server, not by the author.** A package declares
`now` and the app stores `weather:now`, so two packages cannot collide however
carelessly they are named and nobody can get the convention wrong. An author who
prefixes it themselves is refused.

**Tab ids are namespaced as `package:<id>`** in the drawer, so a package cannot
take over a core screen by calling itself `settings`.

**A glyph is one grapheme, not one code point.** `[...glyph][0]` was the first
version and silently truncated 👨‍💻 to 👨 — three code points joined by a
zero-width joiner. `Intl.Segmenter`, guarded, since this file is also read while
deciding how much of the app exists.

**A broken package must not take the app down, and this is the case that
matters most:** if it did, a bad package would be one you could not reach the
screen to uninstall. `lazy` rejects into the nearest error boundary and this app
has none, so a load failure is turned into a component that renders it — naming
the package, quoting the error, and pointing at Settings → Packages. Verified by
installing a package whose entry throws on purpose: the drawer stayed intact and
the banner appeared where the screen would be.

**Only *running* packages reach `/api/session`.** The browser half alone would
need no restart — it is fetched at runtime — but a tab that appeared instantly
while its endpoints waited for a restart is worse than one rule applied evenly.

#### Loading is deliberately unlike `registerFeature`

The import is a genuine dynamic `import()` of a file URL rather than a static
`() => import(...)`, which works only because the server runs through `tsx`
rather than a bundle.

And a failure is **caught rather than rethrown**, which is the opposite call.
`registerFeature` rethrows anything that is not a missing module, because a
broken feature is a bug in this repo and should stop the app. A broken *module*
is somebody else's bug, and taking the app down over it would mean a bad package
could stop you reaching the screen that uninstalls it. The reason is kept and
shown on that package's row.

Packages load **after every built-in route**, so one registering a conflicting
path loses to the app rather than shadowing it.

#### What the screen refuses to hide

A folder whose manifest will not parse is **listed, with its problems named by
field**. Dropping a bad zip and seeing nothing happen is indistinguishable from
the drag not having worked, which is the most confusing outcome available here.
Its toggle is disabled and the API refuses to enable it — a switch reading "on"
against something that cannot load is the same lie the `EVERYTHING_FEATURES`
lock is disabled to avoid.

#### Everything that changes anything is local-only

Installing runs someone else's code on this machine and removing deletes a
folder from it, so both sit with minting a device token and writing
`features.json`. **Proved over a real socket**, not with `app.inject()`: the
smoke suite sets `AUTH_REQUIRED=false`, which short-circuits `isLocal` to true
before `isTrustedLocal` is consulted, so an injected cross-site request is
allowed there — which looks exactly like a broken gate and is a disabled one.
Smoke says so rather than asserting either way.

The gate was instead driven with **hand-written HTTP over `node:net`**, because
`Host` is a forbidden header name for `fetch`, which drops it silently — a probe
built on fetch reports the most important vector here as passing when it was
never sent. All five module routes refuse a tailnet `Host`, a cross-site
`Sec-Fetch-Site`, an `X-Forwarded-For` and a foreign `Origin`, and `localhost`
by name is still allowed.

**Opening the folder is the server's job, not the agent's**, which is the one
place this departs from the division voice draws. A hotkey or a browser acts on
whatever machine you are sitting at; this opens a folder on the *server's own*
filesystem, so routing it through the agent would open the wrong machine's
folder the day the server moves.

**The upload has its own `bodyLimit`.** Fastify defaults to 1MB globally, and
raising *that* to accept a package would widen how much memory any request can
ask the process to buffer, for one endpoint that is already local-only.

### iOS needs HTTPS — plain Tailscale HTTP will not do

Service workers and web push require a *secure context*. `localhost` is exempt,
which is why it works on the PC, but `http://100.x.y.z:8787` over Tailscale is
not — on the phone the app would load and then silently fail to install or
receive push.

The fix is free and built into Tailscale:

```bash
tailscale serve --bg 8787
```

That publishes it at `https://<machine>.<tailnet>.ts.net` with a real
Let's Encrypt certificate, which iOS accepts. Use that URL on the phone, not the
raw tailnet IP. (`tailscale serve` keeps it inside the tailnet; `funnel` would
expose it to the public internet, which this app should never use.)

This machine's actual name is deliberately not written down here — the repo is
public, and **Settings → Add a device** reads it live from `tailscale status`
and shows the URL to use. A hostname in a document is one more thing to keep
true. Note that the Windows installer does **not** put `tailscale.exe` on PATH,
so anything shelling out to it must try `%ProgramFiles%\Tailscale\tailscale.exe`
too — looking it up by name alone reports "not installed" on a machine where it
is running fine.

### Guest copies: friends on this PC

Plan A of "Blue Everything for friends" (the doc of that name): a friend gets
their own copy of the server on this PC rather than an account in yours.
Phase 1 is built, managed from **Settings → People** on your copy: add a
person, send them their sign-in link, start, stop and remove their copy, from
the PC or your phone. Several copies run side by side and share nothing but
Suwayomi. `npm run instance-check -w @everything/server` proves the rules
against a throwaway copy.

**From any of your devices, not only this PC.** Every device paired to the
host is yours, since friends pair to their own copies, so the People routes
(`/api/people`) take any of them (`isOwner` in `instances.ts`). That is what
lets it be run from a phone, which was asked for outright. A copy's key is
kept out by `INSTANCE_PREFIX` before it gets there.

**The host runs the copies.** Each is a detached child process of the host,
started with the host's own Node, `--import tsx` and `--instance=<name>`, the
way the manga package starts Suwayomi; started again when the host starts
unless it was stopped by hand (`autostart` in `instance.json`). Its environment is the host's less
everything that names the host's copy (`copyEnvironment`): a guest started
with the host's `DATABASE_URL` would be the host. A copy writes its own pid,
which is how one started by `start.ps1` or an earlier run of the host is
stopped. Measured: a copy answers 1.6s after it is made.

**Each copy is published on Tailscale**, at `https://<machine>.ts.net:<port>`
(`tailscale serve --bg --https=<port>`, tailnet only, kept across reboots by
`--bg`). A phone needs `https`, and `serve` was publishing only the host's
port. It needs no admin rights, which was checked before relying on it, and
removing a copy takes its port back off. The Tailscale helpers moved from
`routes/connect.ts` to `tailscale.ts`.

**Signed in by link, not by token.** A sign-in link is
`https://<machine>.ts.net:<port>/#invite=<code>`: single use, a day long. The
host writes only the code's hash, into the copy's own `invites.json`; the copy
swaps a matching code for a device token at `/api/invite/redeem`, the one
route a copy answers without one, and spends the code before minting so two
devices opening it at once cannot both get in. The host never opens a copy's
database. The PWA spends the link before it asks for its session
(`redeemInviteInUrl`) and takes it out of the address bar.

**Removing a copy moves it, it does not delete it**: stopped, unpublished, its
key revoked, and its folder moved to `instances/_removed/`, because it is
somebody's data. The name is typed to confirm.

Verified for real once, with a throwaway copy on the running PC: made in
1.6s, a link redeemed and the session answering as that copy, `/health` over
Tailscale `https`, stopped, started, removed, and `serve status` back to the
host's port alone.

```
.\scripts\start.ps1 -Instance sam        # the same from a terminal: make "sam" (first time) and start it
.\scripts\stop.ps1 -Instance sam         # stop it; -Instance '*' stops every copy
```

**A copy is a folder**, `instances/<name>/` (gitignored), holding its
database, `data/`, `logs/`, `features.json` and `modules.json`, and an
`instance.json` with the port it keeps (the first free one from 8788). Set
by `EVERYTHING_INSTANCE`; empty is the host, your copy, which runs exactly as
before. `paths.ts` moves everything under the folder, so nothing a copy
writes lands in another's.

That turned up three paths counted by hand rather than taken from `dataDir`:
the habit pictures, the logo, and the voice avatar. The avatar's had been
wrong since voice became a package: `../../data` from
`packages/modules/voice/server` is `packages/modules/data`, where it has been
saved since. The host still reads one left there until a new one is uploaded.

**A guest trusts nobody by where they are** (`isTrustedLocal` is false on a
guest), so your own browser on this PC needs a token for a friend's copy, and
every local-only route is closed. Those are the routes that act on this PC
(restart, update, launch a game, open a folder) and the ones that change the
install (pair a device, switch features, connect a service). A friend adds a
device with another sign-in link from you; connecting their own services is
phase 5.

**No agent, and no closing without one.** A guest's agent will run on the
guest's PC (phase 4), so a copy is started as a server only, without
`EXIT_WITHOUT_AGENT`. Each copy's command line carries `--instance=<name>`,
which is how `stop.ps1 -Instance <name>` stops one copy and leaves yours, and
how `Test-AgentRunning` never takes a copy for the agent. Without `-Instance`,
`stop.ps1` stops every copy too, so the tray's Restart moves them all onto new
code; your copy then starts again the ones that were running. Leaving them up
across a restart was the first version, and left friends on the old code.

#### Ratings, and what keeps itself

**A series can be rated 1 to 10** (`Series.rating`, only stored when set,
like the star), from a chip beside Favourite on the chapter list. 1 to 10
because MyAnimeList and AniList use it, so ratings can be compared and one
day exported.

**The Local collection can fill itself** (Manga → Downloads → Local collection and
ratings): every favourite, and anything rated at or above a chosen number.
`autoKeep` in `index.ts` runs from the release sweep and right after a star,
a rating or a rule changes, three series a run, since each is a whole series
to download; a guest's are kept by the host like everything else. Off unless
chosen.

**Sharing ratings is off unless chosen**, as asked, per copy. On, a copy hands
the host its whole set (`shared-ratings.ts`, `data/manga-shared-ratings.json`
on the host, the only writer), and a series' page shows "Rated by sam 8/10".
Off takes the set back out, so off means nobody sees them. **Series on a
hidden shelf are left out** unless `shareHiddenRatings` (2026-12-26): one
switch for copies and linked servers alike, decided in one place
(`ratedToShare`, manga's `shelves.ts`). It is not part of a link's `share`,
because that is sent to the other side, and would tell them hidden shelves
exist. A shelf, a star, a rating and every sweep hand the set over again
(`republishRatings`), so hiding a shelf takes back what was already told; a
linked server holds what it fetched for up to an hour. **The Local collection
and the chapter catalogue leave them out too**, for linked servers, unless
`shareHiddenCollection` (manga's `hidden.ts`): the list, the chapters, the
pages and the cover each ask it, since a page is asked for by number. Each
switch shows under the thing it qualifies, only while that is shared. Copies
on this PC still see all of the host's Local collection, which is the one
they read and add to. Sharing with other
servers and exporting to MyAnimeList or AniList are on the card, disabled and
marked as coming: the first waits on linking servers, the second on
registering an app with MyAnimeList.

#### Names: who asked, who rated, who kept

**Onboarding asks for a display name first** (`names.ts`), and Settings →
General has it after. **It can be skipped**: until one is chosen a friend's
copy is called what the host named it (`sam`), and the host "user"
(`defaultName`, on the session too, so the box shows it). It is shown wherever something of one person reaches
another: who asked for a source, who rated a series, who a kept series was
kept for, and on People. **A label, not an identity**: everything is still
recorded by the copy's own name (`sam`), and the display name is looked up
when shown (`nameFor`, which also turns your own entry into "you" and the
host's into the host's name), so renaming is one write.

Each copy keeps its own in `data/profile.json`. A guest also tells the host,
`PUT /api/host/name` with its key, which the host writes into that copy's
`instance.json`; `/api/host/` is the second prefix an instance key may reach
(`INSTANCE_PREFIXES`). The host reads its own files, not a copy's, which is
the plan A rule and the Docker shape.

#### Onboarding, and a friend with only a phone

**After an update, a hand-picked list is asked about what is new**
(`NewScreens.tsx`). Onboarding records which of the three was picked
(`preset`) and every screen on offer (`known`). "Everything" takes a new screen
in by itself, being the empty list meaning all; "just the manga" means only
manga; so only `custom` is asked, once per screen: both **Show** and **Not
now** record today's screens as known. A list chosen before this has no
`known`, and is taken as today's without asking. A list sent without its
choice is read as one (`presetOf`), or saving "just the manga" by list alone
left the old choice standing, which `instance-check` caught. Checked in the
browser on `test`: a list of Manga and Notes was asked about six screens, and
keeping Tasks added only Tasks.

**A new copy opens on onboarding** (`Onboarding.tsx`, state in `onboarding.ts`):
install to the Home Screen, what's on, then notifications and quiet hours,
last, in the order asked for. **A brand-new host does too** (2026-12-26,
`beginSetup`): it started done, right for the one PC set up before onboarding
existed, so everybody who downloaded the app was noticed without being asked.
`main.ts` asks whether the database has any table before migrating
(`isNewDatabase`); if not, `onboarding.json` is written as not done and
`notice_activity` starts at 0, since the agent is running before anyone could
answer. A host with no file and an old database is still done. A Just Manga
download is not asked what it is for (`justManga` on the session). **Settings → General → Go through setup again** starts it over.
Kept per copy on the server, so every device of one person agrees.

**The notifications step asks first whether they want any** (2026-11-09),
for a friend here for the reader who wants nothing popping up. *No
notifications* switches `remindersEnabled` off, the master switch every nudge
obeys (going quiet outranks everything), so it covers manga's chapters too
without core naming the package; *Yes* puts it back if *No* was pressed first,
then offers Allow and quiet hours as before, and points at Manga → More for
narrowing which series. Done waits for one of the two.

**Then it asks everyone whether the PC app may notice what they are doing**
(2026-11-28, `settings.notice_activity`, migration `0056`; the wording is
`NoticeActivity.tsx`, shared with Settings → Notifications → What it notices).
Every download runs the same agent, Just Manga's included, and the agent read
the window in front, its title and the process list for everybody: window
titles were kept in `attention_samples` for 90 days on an install that only
wanted the reader. Asked whichever way the first question went, and Done waits
for both. Off:

- **The agent stops looking** (`setWatching` in `attention.ts`, from the
  heartbeat's answer): no `getForegroundWindow`, no process scan, and an app
  holding exclusive fullscreen is not taken for a game. What it still reads is
  idle time, sound and Windows' notification state, so the state is `free`,
  `focused` (Windows says so) or `away`, and the phone still gets a reminder
  when you are away.
- **The server keeps no names whatever it is sent** (`withoutNames` in
  `routes/attention.ts`), since the agent learns the switch from the answer to
  its first report, and an older agent never learns it: exe, title, games,
  paths and any reason that names one go, `in-game` becomes `free`, and
  nothing reaches the games list. `smoke` sends a report full of names and
  checks the row kept none.
- **Game detection is off with it**, whatever its own switch says, and the
  Games tab says why.

**Still reads the window in front while off**: a blueprint you set to press
keys only into one game, or to count a hotkey only in one, asks at that moment
(`blueprints/agent`). It is something the person built to act on a window, and
nothing of it is stored. Rows recorded before switching off are not erased;
they go after 90 days with the rest.

**What's on is what shows, not what loads.** "Just the manga" (first, as
asked) keeps Manga and Settings in the menu and on Home and opens on Manga;
Everything, or a hand-picked list. It is `shown` in `onboarding.json`, applied
where the menu's list is built, at once and from a phone. Switching a part off
for real is Settings → Packages, which takes a restart and is the PC's to do:
the wrong price for somebody's first minute. A hidden part still runs, which
on a new copy is nothing.

**The installed app opens signed out, so the install step shows a code.** An
iPhone keeps a Home Screen app's storage apart from Safari's, so a phone
signed in by its link in Safari opens the installed app with no token. The
install step makes a hand-off code (`POST /api/devices/handoff`, from any
signed-in device of the copy: eight letters, no look-alikes, ten minutes,
once), and the sign-in screen takes it where a token goes, typed loosely
(`ab cd 2345` works). It is redeemed at the same no-token route as a link's
code, now on every copy, held to twenty tries a minute. It is also a friend's
only way to add a device to their own copy, since pairing from Settings is
local-only and a guest has no local.

**A copy with no agent delivers to the phone itself** (`phoneOnlyDelivery` in
`routes/attention.ts`). Everything used to be delivered from the agent's
heartbeat, so a friend with only a phone would never have had a notification,
and onboarding's last step would have switched on something that never fired.
On a guest, once a minute, unless an agent reported in the last five minutes,
it sweeps and delivers as though the person were away from a PC: `free` with a
long idle, not `away`, because the engine never delivers a passed deadline to
`away` and the phone is where one should go. Quiet hours still hold.

Verified: `test` read as not onboarded and the host as done, after a restart
of both; on a computer the first step was "What do you want it for?", the
install step skipped. `instance-check` covers the rest, the code typed with a
space and in lower case included.

#### One Suwayomi, run by the host

A JVM per friend would be several hundred MB each, and sources are worth
managing once. So the host's copy runs the one Suwayomi as it always has, and
a guest:

- **wakes it through the host**: `HostSuwayomi` in `process.ts` stands where
  `SuwayomiProcess` does on a guest, with the same five members, so the
  nineteen routes that call `ensureRunning` work unchanged. It asks
  `POST /api/manga/host/wake` and counts as somebody using it, so the host's
  idle timer does not stop it under a guest's reading. A guest's store reads
  as managed with `HOST_SUWAYOMI` in place of a jar (`library.ts`).
- **asks for a source instead of installing one.** Install, update, remove,
  update-all, auto-update, the repositories and Suwayomi's own interface are
  refused on a guest. Manage extensions offers **Ask for it**, which sends
  `POST /api/manga/host/requests`; the host's Manage extensions lists it
  under *Asked for*, naming who asked, with Install and Unflag. Flags gained
  `askedBy` to say who.
- **asks with a key**: a device of kind `instance`, minted by the host for
  each copy it finds (at its start, or when `start.ps1` makes one) and written
  to `instances/<name>/host-key`. An `instance` key opens only
  `/api/manga/host/` (`INSTANCE_PREFIX` in `auth.ts`), and nobody can pair one
  (`pairableDeviceKinds`).

**On one PC that key is a courtesy, not a wall**, and it is worth knowing
why. Every copy runs as the same Windows user, so a guest's process could read
the host's database file directly, and the host trusts loopback anyway. The
key is the shape for Docker, where each copy is a container with no shared
disk and no loopback trust, and the key is then all a guest can do to the
host. Real isolation between friends on this PC is the code not crossing, not
the operating system stopping it.

#### One store of kept manga, for everyone on the PC

**One edition of each chapter.** A source can list a number twice (MangaFire
does for 408 of Eleceed's 464), and keeping both was the series twice, into
one folder: the folder is named by number, so the edition fetched second wrote
`001.jpg` and on over the first's, and the first's manifest then pointed at
another edition's pictures. `pickEdition` keeps the newer upload, as the
chapter list shows it, and records the others as `sameAs`, so opening any of
them reads the kept one. `mendEditions` repaired what was kept, once at
startup: the edition whose pages are all still the size it recorded stays (an
overwritten page is a different picture), the other's own leftover files go,
and one left with neither whole is fetched again. The queue takes turns
between series (`nextInQueue`), so a series kept today does not wait behind
every chapter of a long one.

"Keep every chapter in the Local collection" (`archive.ts`, once "on the PC") is one store on the host's disk,
read by every copy and added to by every copy, which is what was asked for.
Only the host writes it: a guest's **Keep** asks `POST /api/manga/host/archive`,
and the host lists the chapters from the shared Suwayomi and downloads them
itself. So there is one copy of each series and one thing downloading, and a
friend cannot fill your disk without the host's worker doing it at its usual
pace.

**Keyed by Suwayomi's id, not a series id.** A series id belongs to one copy's
library; your copy and a friend's call the same series by different ids, and
only the Suwayomi they share agrees with itself. Index entries carry
`mangaId` (read from the manifest for an entry written before), and every
lookup takes it beside the series id (`entryFor`), so your copy finds a series
a friend asked for and the other way round. A series kept for a copy and in no
library here is entered as `kept-<mangaId>`; **Catch up** on one reads what it
is from its manifest (`keptEntry`). `keptFor` says who asked.

**A guest reads it through the host**: `/api/manga/host/archive/pages` and
`/page`, with its key, checked against a list of what is kept that the guest
asks for at most once a minute (`hostKept`), so a series nobody kept costs no
request. A guest may not stop keeping one or delete it, since it may be what
somebody else is reading; the Archive screen there shows the store without
those buttons.

**Two ways to find it.** Browse opens on **Local collection** until a source is
chosen, and goes back to it when the chosen one is gone (it opened on the
first source alphabetically, which nobody picked). It is `kept`, remembered
like any source, and lists everything kept, by anyone,
opened and read like any other source's results, from the kept copy, so a
series whose site has gone is still here. And the Library has a **Local collection** filter (was "On this
PC** filter (`kept` on each series).

**Looked after on Downloads**, not More: "Kept for good" and "Local collection
and ratings" sit under the device's own downloads, with **Read it in Browse**
opening Browse on the Local collection. Keeping a series is a download, to the
PC rather than the device, so the two are found in one place.

Verified on the running PC: the `test` copy listed the one series the host
keeps, opened a chapter, and its first page came back in 40ms through
`/api/manga/host/archive/page`, with no source asked.

The rest of the library is the guest's own: series, read marks, places,
shelves, the page cache, the downloads. Suwayomi's ids are shared because
the Suwayomi is.

### Linked servers: a friend's own server, over Tailscale (2026-11-21)

`packages/server/src/peers.ts` holds the link; the manga package's
`routes/peers.ts` holds what is shared. Asked for as "linking servers for
sharing databases and local collections between servers with tailscale", the
cross-server plan agreed on 2026-10-23: for a friend who runs their **own**
Blue Everything on their own PC, not a guest copy on this one. No central
site: server to server. `npm run peer-check -w @everything/server` boots two
real servers on throwaway data and proves the rules below (it is in `npm run
checks`).

**How a link is made, both sides on purpose.** Settings → People → Linked
servers. One side makes a **link code** (`POST /api/peers/code`): its own
`tailscale serve` address and a secret, `https://<machine>.ts.net/#link=<code>`,
single use, a day, stored only as a hash. The other side pastes it into the
same card on their own server, which mints a key for the first one and sends it
with the code to `POST /api/peer/link`, the one route a linked server reaches
without a key (held to 20 tries a minute, like the sign-in codes). That answers
with a key for the second. A key each way, each a device of kind `peer`.
Linking needs this server's own address, read from `tailscale serve status
--json` (the entry proxying to this port, `ownPeerUrl`); without one the card
says to turn `serve` on.

**Tailscale only, and the address is held to it.** A linked server must be
`https://<machine>.<tailnet>.ts.net[:port]` (`cleanPeerUrl`): no path, no
query, no user, nothing else, checked again on every call. Reaching one is
Tailscale node sharing (each shares their machine with the other's tailnet in
the admin console); one-way sharing gives one-way reading, and the card says
which side cannot reach the other. Redirects are refused and answers capped
(`peerFetch`: 4MB by default, 40MB for a page, 16MB for a catalogue).
`PEERS_ALLOW_LOOPBACK` lets `http://127.0.0.1:<port>` through for `peer-check`
alone.

**A `peer` key opens `/api/peer/` and nothing else** (`authenticate`, beside
the `instance` wall), at most 300 requests a minute each, and is never local
even when both run on one PC. Every route under it then checks what this side
shares with *that* server (`sharesWith(request, 'collection' | 'copy' |
'catalogue' | 'ratings')`), each switch this side's own, set per link: the
Local collection to read (on), copying (on, needs reading), the catalogue (on),
ratings (off, as the 2026-10-23 decision said). A change is told to the other
side (`/api/peer/changed`) so it asks again. The devices list leaves `peer`
keys out: revoked there, the other side would never be told.

**Unlinking** (`DELETE /api/peers/:id`) revokes their key here and tells them
(`DELETE /api/peer/link`), so their key for this one goes too; a side that
cannot be told keeps a key that no longer matters, since its own link is gone
and the other refuses it. Both sides' screens show no key.

**What manga shares** (`/api/peer/manga/…`):

- **The Local collection**: `keptSeries()` (who each was kept for stays here),
  each series' *whole* chapters (`keptChapters`), page lists and pages, and a
  cover only while Suwayomi is already up (a linked server's grid never wakes
  it). A copy of someone else's series is not offered on.
- **The catalogue's counts** (`catalogueForPeer`): by source id and the
  series' name on that source, with no Suwayomi id, which means nothing to
  another install. Source ids do agree between installs (an extension's id is
  worked out from its name, language and version), so the receiving side
  (`peer-catalogue.ts`, every six hours from the sweep, kept in
  `data/manga-peer-catalogue.json`) lays a newer count of theirs over its own
  copy by the same source and name (`overlay` in `catalogue.ts`), said to be
  theirs ("counted by Ann's server" on More and in the comparison), which also
  spares this server recounting it. A copy only they know of joins the
  "more chapters elsewhere" list and its nudge.
- **Ratings**, by MangaUpdates id and every name a series goes by, shown on a
  series' page beside friends' copies' ("Ann (linked)").

**Reading theirs.** Each linked server sharing a collection is one more choice
in Browse's "Browse from" (`Linked.tsx`, chosen on the screen only). A series
opens to its chapters and the ordinary reader as a preview (`preview:
'peer:<link>:<their id>'`, which `manga.browse.pages` sends to
`/api/manga/peers/…`), so nothing is marked read. Every page goes through this
server, which refuses one that is not a whole picture (`isWholeImage`).

**Copying** (`POST /api/manga/peers/:peer/series/:id/copy`, only when they
share copying) queues the series with the archive worker as
`peer-<link>-<their id>`, a manifest with `peer` and **no `source`**, on
purpose: nothing that looks a kept series up by Suwayomi id (Browse's Local
collection, the release sweep, a friend's copy) can then mistake their id for
one of this Suwayomi's. The worker asks their server for pages
(`ArchiveTools.peer`, `peerCopyTools`), a page every quarter second, never this
disk's caches, and never another source. Copies are listed under Browse's own
Local collection and read from this disk (`/api/manga/copies/…`), linked or
not. A server that shares reading but not copying refuses a request marked
`purpose=copy`; that is a courtesy its server keeps, not a wall, since pages
read can be kept by a server that wanted to, and the card's wording does not
claim otherwise.

**A guide, on Manga → More → Sharing** (2026-11-29, asked for as "something to
guide through the process of linking"). `LinkedServers.tsx` moved from
`views/settings/` to the PWA's root so the manga package can import it
(`@app/LinkedServers`, as `NotifyKinds` is): Settings → People draws it
compact, More → Sharing `guided`, as four numbered steps, the same links and
switches either way. The steps are mostly Tailscale, which is the hard part
and which the app cannot do: (1) this server published by `tailscale serve`
(ticked from `own`), (2) each side shares its PC with the other's tailnet in
the admin console (Machines, ⋯, Share; a shared machine is reachable by the
other tailnet but cannot reach into it, which is why both ways are needed),
(3) *I'll make the code* or *They sent me a code*, (4) the checks and
switches. Once a server is linked the steps fold under **Link another
server**.

Each link shows **two checks that tick themselves**: *your server can reach
theirs* (`theirs` set and no `problem`) and *their server can reach yours*,
from **`seenAt`**, the `lastSeenAt` of the key they hold (`seenTimes`), which
`/api/peers` now returns. A failing check names the side that has still to
share its PC. The first `/api/peer/hello` from a link each boot announces
`all`, so the second check ticks without a reload. `peer-check` asserts both
sides see `seenAt`.

**"Browse from" remembers a linked server**: `PUT /api/manga/browse/source`
takes `peer:<link>` while that link stands (404 otherwise), and the GET falls
back to the Local collection once it is gone; the screen does the same for one
that stopped sharing its collection, after `useLinkedPeers` says `loaded`.
**Read their Local collection** on a link opens Browse on it. Ratings with
each linked server are also a checkbox on Downloads → Local collection and
ratings, the same `share.ratings`. A link code opened in a browser lands on
the maker's sign-in screen, which now says what it is (`#link=` in
`Pairing`), and that the page loading means Tailscale reaches their PC.

**Not built yet**: a friend's copy on this PC reading linked servers (the links
are the host's; More → Sharing says so on a copy), and sharing *more* of the
catalogue than counts (a mapped source's whole list).
**Not verified**: two real PCs on two tailnets (`peer-check` runs both on this
one), and the receiving side laying a linked server's counts over its own,
which runs from the sweep; `peer-check` proves only the sending route.

## Server

Fastify + libsql (SQLite), migrations applied at boot. Built to be moved: it
reads everything from env and ships a Dockerfile. Relocating it to a VPS is a
`DATABASE_URL` / `HOST` change plus a deploy — libsql speaks to a local file
and a remote server through the same client.

**It listens on this PC only** (`HOST` defaults to `127.0.0.1`, 2026-11-11). It
listened on every interface, on the reasoning that the phone reaches it over
the network; but the phone, friends' copies and desktop clients all come in
through `tailscale serve`, which proxies to `127.0.0.1`, and `serve status`
says so. Every interface added only the home network, where any device on the
Wi-Fi reached the server directly, with no Tailscale, which is the road the
`/%61pi` sign-in bypass was open on. A second layer, not the fix: that was
`routePath`. The Dockerfile sets `0.0.0.0`, since a container is reached from
outside it, and Settings → Add a device offers home-network and plain tailnet
addresses only when the server listens somewhere other than loopback, or it
would be offering links that never load.

**The agent is an HTTP client like any other.** It never imports the database or
shares a process with the server. If that boundary is ever crossed, the server
stops being movable — so don't cross it.

`src/config.ts` is the only file allowed to read `process.env`.

**It remembers which versions it has run** (`version-history.ts`,
`data/version-history.json`, 2026-12-05): at each start, the version is
added with the time when it differs from the last one, the last twenty kept,
and `/api/session` carries the last five as `versions` for a bug report's
diagnostics. Asked for after a report said only "since I updated", with no
way to tell from what. History begins on the first start of a server that has
this; what ran before was never written down and is not guessed.

### Live updates between devices

`GET /api/events` is a server-sent-event stream. Every open client — the
desktop window, the phone, a stray browser tab — reloads the moment anything
changes, so two sessions can't drift apart.

Server-sent events rather than polling because an idle connection costs nothing
while a 15-second poll would wake the database forever whether or not anything
happened. Rather than WebSockets because updates only ever flow one way and this
needs no extra dependency.

**The scope is carried through to the client, and readers subscribe to theirs.**
The server has always sent `{ scope, at }`; `live.ts` used to drop it and wake
every reader, so one settings toggle refetched the notes list, the task list and
the device list. `useAsync(fn, deps, ['settings'])` names what a reader is
actually showing. An unknown scope, or `all`, still wakes everything — the
server saying "I don't know what changed" must not be silently narrowed.

**Concurrent GETs for the same path are coalesced** in `api.ts`. One
announcement reaches every reader at once, and the Settings screen alone holds
three readers of `/api/settings` plus the one in `App` — measured at **six
identical requests for one click on a toggle**. They ask the same question at
the same instant and cannot get different answers. The entry is dropped as soon
as the response settles, so it is a coalescer and not a cache: a stale read is
the one thing this cannot afford, since the whole point is that two devices
never disagree. With both changes that click is 3 requests, and the device list
no longer reloads at all.

**`checkSession` must not blank the app.** `checking` renders "Connecting…"
*instead of* the shell, so setting it on a re-check unmounted every screen and
rebuilt it — losing the scroll position and flashing. It was reported as the app
"refreshing to the top of the page", and looked exactly like one. Only the first
check blocks now; a later one refreshes in place.

**`loading` means "nothing to show yet", never "refreshing".** The same bug one
level down, and the more common one: screens are written
`if (x.loading) return <spinner/>`, so a `loading` that went true on every
reload replaced the whole screen with one line of text — the page collapsed and
the browser took the scroll position with it. `Voice.tsx` did exactly this, so
changing where the popup appears sent you back to the top.

That is not a mistake to fix per file. It is the only sensible reading of the
word, so `useAsync` now means it: `loading` is true only before the first result
ever arrives, and `refreshing` is there for anything that genuinely wants to
show a reload happening over data already on screen.

Two things here are load-bearing and easy to get wrong:

- **The `onResponse` announcer must attach to the root instance**, not inside a
  `register`. Fastify encapsulates plugins, so a hook added alongside the SSE
  route fires only for that route — it silently announced nothing else.
- **`/api/attention` is excluded** from the generic announcer and emits only
  when it actually changed something. It fires every few seconds; broadcasting
  it would make every client reload on a timer, which is the polling this
  avoids.
- **So is every route an agent calls on a timer.** The blueprints agent's long
  poll (`/api/blueprints/agent`) ends every twenty seconds and was missed: each
  ending announced `all`, so every open screen refetched everything on that
  timer, the reader's hidden chapter list included (about 4s a time, against
  Suwayomi). Found in the log while looking at something else on 2026-11-11.
  It, `/hotkey` (a request per click on a watched mouse button) and `/answer`
  now pass `config: { announce: false }` and announce under their own scope when
  something changed. A new agent route needs the same.

The browser reads the stream with `fetch`, not `EventSource`, because
`EventSource` can't send an Authorization header and the alternative is putting
the bearer token in a query string where it lands in history and proxy logs.
`live.ts` holds one shared connection for the whole page, reconnects with
backoff, and refetches on `visibilitychange` — iOS suspends a backgrounded PWA
and kills the stream with it.

### The one endpoint that matters

`POST /api/attention` is the agent's heartbeat and does everything in one round
trip: records the sample, sweeps tasks coming due into the queue, and returns
whatever earned the right to interrupt. Clients stay dumb; all judgement is
server-side so the phone and the PC can never disagree about what a good moment
is.

### Holes found by auditing, and what they teach

Every one was in code this project wrote by hand, and every one was confirmed
by actually firing it at the running server rather than by reading.

**The whole API, with no token, by spelling `/api` differently** (2026-11-11,
the worst found so far). `authenticate` decided whether a request was an API
request with `request.url.startsWith('/api/')`. The router decodes a path before
matching it, so `GET /%61pi/tasks` *is* `/api/tasks` to the router and was not
an API request to the check: it answered with every task, to a request carrying
no token from a non-local Host. Writes too. The vault's extension-only hook and
the Code screen's owner-only hook made the same check on the same string, so an
unlocked vault was readable the same way. Reachable from the tailnet through
`tailscale serve`, and from the home network directly, since the server listens
on every interface and the firewall rule Windows made for the app's Node allows
Private networks, which this PC's Ethernet is. The last run's logs showed no
such request but the probe's; older logs were gone.

`routePath(request)` in `auth.ts` is the fix and the rule: **a decision about
which routes something covers is made on the route the router matched**
(`request.routeOptions.url`, a pattern that cannot be spelled two ways), or for
no route on the path decoded as the router decodes it, never on `request.url`.
`authenticate`, a copy's key prefix, the change announcer, the not-found
handler, the vault and the Code screen all use it, and `module-api` exports it
for any package with a hook of its own. `instance-check` sends four spellings
with no token and one with a copy's key; a 401 there also proves the route
matched, since the old code answered them with data.

**A blueprint's website could run commands on this PC** (2026-11-11). *Open a
website* went through `cmd /c start "" <address>`, after a check that it was
http or https. cmd reads `&`, `|`, `<`, `>` and `^` as its own outside quotes,
and Node quotes an argument only when it has a space in it, which an address
never does: `https://example.com/?a=1&<command>` passed the check and ran the
command. Shown harmlessly with `type nul` in place of `start`. A blueprint can be
somebody else's picture, whose import card calls this "opens websites", and a
voice phrase can run one. The agent now opens addresses and starts games with
`ShellExecuteW` (what `start` calls underneath, no command line to parse); the
server's game launcher, local-only, quotes its target verbatim through
`startQuoted` and refuses one with a `"` or `%` in it.

The next two were found in the first audit.

**Reflected XSS on the OAuth callback.** `/oauth/callback/:provider` builds HTML
by hand — it has to, being a real navigation rather than a fetch — and dropped
the provider's `error` and `error_description` straight in. Those come off the
query string of an *unauthenticated* route, so
`?error=<script>…` came back at HTTP 200 as `text/html` with the tag intact, on
the same origin that holds the device bearer token in `localStorage`. `esc()`
now escapes `&`, `<`, `>`, `"` and `'` — the quotes matter as much as the angle
brackets, since a value landing inside an attribute escapes it without needing a
tag at all.

The general lesson is narrow and worth keeping: **this is the only place the app
builds HTML by hand.** Everywhere else React escapes by construction, which is
exactly why the one exception went unexamined.

**Path traversal on the habit picture.** The id goes into a filename as
`habit-${id}.png`, and `habit-` is *its own path segment* — so a `..` after it
pops that segment and every further `..` climbs out. `..%2F..%2Favatar` returned
`data/avatar.png` byte-for-byte, and four levels up read a file outside `data/`
altogether. The read route was the one that leaked because it had no `habits`
lookup at all; the upload route happened to be safe only because it looked the
habit up first.

Two things bounded it and neither excuses it: the extension is fixed by the
caller, so only `.png/.jpg/.gif/.webp` were ever reachable and the database never
was, and `/api/` requires a token. The guard is a `^[A-Za-z0-9-]{1,64}$` test
inside `imagePath` and `storedImage` rather than in the route, so a second caller
cannot reintroduce it.

`smoke` now fires both, plus backslash and mixed forms, and asserts an ordinary
id still reads its own picture — a guard that merely says no to everything is
not a fixed feature.

### GitHub's code scanning, the first pass (2026-11-18)

CodeQL on the repository raised 75 alerts. What was real:

- **Notes text that was slow on purpose-built input.** Trimming with
  `/[…]+$/`, a wiki-link that let `[` inside a target, and code spans,
  links, bold and strikethrough each scanning to the end of the line from every
  opening mark: 200,000 characters of `[[` took eleven seconds to read, on the
  server, over a note that may have come from an import. Now `trimEdges` and
  `trimTrailing` trim by hand, a target cannot contain `[`, a code span is
  found by scanning for a run of the same length (`closingRun`, remembering a
  length that has no closer), and a long run of text is read in pieces of
  4,000 characters broken at a space (`INLINE_PIECE`). `notes-check` times
  each shape at 200,000 characters.
- **A copy's name was checked by some routes and not others**: People's start
  and stop reached `readInfo` with the name from the address. `folderOf` checks
  it now, for every path to a copy.
- **The hand-off code took a byte modulo 31**, so eight letters were a little
  likelier than the rest. `randomInt` now.

Hardened though nothing could reach them: HTML stripping repeated until it
settles (`untilSettled`; the result is Markdown drawn as text), a table cell's
backslashes escaped before its pipes, `&amp;` decoded last in the forum
reader, and the offline temporary id using `getRandomValues` where
`randomUUID` is missing.

**Then done the scanner's way, where its way was also better** (the same day,
asked for as "not fake fixes"):

- **A path from a request stays in its folder** (`inside-of.ts`): each route
  that makes a file from part of an address checked it against a pattern of
  its own, and still does; `insideOf(root, …)` then refuses any result outside
  the folder, so a pattern loosened later cannot reach out. A copy's folder, a
  habit's picture and a log by name go through it; `smoke` asserts it.
  `writeFileAtomic` deliberately does not: the archive may be in any folder you
  choose, and every flagged write traced back to one of those three inputs.
- **No path is in a shell's command text** (`launch-script.ts`): Restart,
  Update, the configuration switch and Start the agent were four copies of
  `cmd /c start … powershell -Command "& '<path>' …"`, with quotes doubled for
  PowerShell but read by cmd first, which expands `%name%` inside quotes. Now
  one function with a fixed command, the script, its parameters (named, as a
  hashtable splat: an array splat passed `-Configuration` as a string) and the
  log in environment variables. Run for real from a folder named
  `launch test %x%` with an apostrophe in the script's name.
- **A secret has no way to the device's storage** (`apiSecretRequest` in
  `api.ts`): the vault's client and the calls saving a service's key, token or
  client secret use it. It goes straight to the server and fails offline, with
  none of `send`'s read cache or outbox, which before kept secrets out only by
  a list.
- **Riot's certificate is checked** (`riot-ca.ts`): Riot publishes the
  authority that signs the League client's local certificate, which names
  `127.0.0.1`. Verification was off; with the authority it passes in full,
  measured against a running client (169 friends read), while Node's own trust
  refuses the same certificate.

Left, and why: **rate limiting** (27 routes): every one is behind a device
token or local-only, the icons are cached, and behind `tailscale serve` every
request arrives from 127.0.0.1, so a limit per address would be one limit for
everybody; a limit per device is worth having one day as protection from a
runaway client, not as security. **URL substring** in `vault-api-check.ts`: a
test asserting a word is absent.

### Auth: this machine is trusted, everything else needs a token

Requests arriving from loopback are allowed without a token. Making you paste
a token into a browser on the same PC that runs the server protects nothing and
was the single biggest piece of friction in the app.

Loopback trust is guarded four ways. **The Host check is not optional** — see
below for why leaving it out handed the entire tailnet unauthenticated access:

- the **Host header must name loopback**. `tailscale serve` terminates TLS and
  proxies to `127.0.0.1`, so every tailnet caller arrives on a loopback socket.
  What a proxied request cannot fake is the name it asked for: it still carries
  `desktop-xxx.ts.net`, not `127.0.0.1`;
- any **forwarding header** (`X-Forwarded-*`, `Forwarded`) disqualifies it,
  since a direct call has none;
- the **raw socket address** is checked, never `request.ip`, which honours
  `X-Forwarded-For` when trustProxy is on;
- a cross-site **`Origin` or `Sec-Fetch-Site`** is refused, blocking a malicious
  page POSTing to 127.0.0.1 in the background, and DNS rebinding with it.

Local trust is also disabled outright when `TRUST_PROXY` is set, and CORS
defaults to same-origin only.

Testing this needs the *proxied* path specifically. Hitting the raw tailnet IP
(`http://100.x.y.z:8787`) arrives on a non-loopback socket and is correctly
refused whether or not the bug is present, so it proves nothing. The smoke suite
covers the proxy shapes directly.

Everything else — the phone over Tailscale — needs a bearer token, stored as a
SHA-256 hash. Tokens are minted in the app under **settings → Add a device**,
and that route rejects anything that isn't local, so a token stolen from the
phone still can't mint more. `npm run pair` remains as a CLI equivalent.
`/health` is the only fully public path.

**Revoking and removing are two steps, and `DELETE /api/devices/:id` refuses to
be the first one.** Revoking is the part that matters and is instant; the row
left behind is the *record* of it, and it is worth reading before it goes —
"phone, revoked, last seen three weeks ago" is how you notice you revoked the
wrong one. So the route 409s on a device that is still live. But a list that only
grows becomes a wall of struck-through names where four revoked "iPhone" entries
are indistinguishable, so the record can be closed once it has been read. Local
only, like minting, and the button asks first: it is the only irreversible thing
on that screen and it sits next to one that isn't.

### More than one agent (2026-11-29)

`attention-devices.ts`, for a Steam Frame beside the PC. The attention state
was one value and whichever agent reported last set it, which is right for one
agent and a coin toss for two: the PC says `in-game`, the headset says `free`
ten seconds later, every flip writes a sample and tells blueprints the game
ended, and a nudge goes to whichever asked while the other was quiet. The
desktop client on a second PC of yours had the same flaw, unnoticed.

The route keeps each device's latest report (keyed by `deviceId`, `this-pc`
for the local agent) and judges **the combination of the fresh ones** (heard
from in 90 seconds; a sleeping device drops out by itself):

- **A game on any device holds nudges**, including a game streamed from the PC
  to the headset, which is in-game on the PC while the headset looks idle.
- Otherwise **the device you are at describes the moment**: of the devices
  you are present at, the one touched last. One that cannot measure idle time
  (`idleUnknown`) is present while awake, since a headset sleeps when it comes
  off, and ranks after any that can. The same moment reads the same from
  either device's report, so the combined state does not flip with who spoke.
- **Away only when every fresh device says so**, so the phone is not buzzed
  while you sit in the headset.
- **A device's stopping point counts when its new state is the combined one**,
  and never while a game runs anywhere.
- **What was running is recorded per device** (`own`), so each device's games
  and paths reach the Games screen as it saw them.

**With one device fresh, its report comes back untouched** (the same object),
so one agent behaves exactly as before; `smoke` runs on that path.

**A delivered nudge is echoed to the other devices you are at** (`echoTo`,
`takeEchoes`): handed back on each one's next report, within two minutes, once,
and only while it is still delivered or acknowledged, so a nudge snoozed on the
Dashboard in between is not put back up nor acknowledged over the snooze.
That is what puts it on whichever screen is in front of you, the PC's popup and
the headset's notification both.

**A device that cannot show a popup is handed nothing** (`cannotShow`: a
headset in SteamOS's game mode, a Windows session with no desktop).
`collectDeliverable` takes `{ toast: false }` for it and returns before marking
anything delivered; it is left out of the echoes; and when every device you are
at is like that (`reachable: false`) and no game is running, the moment is
judged as away, so a due nudge goes to the phone rather than waiting or being
swallowed. A game still holds everything. One Windows agent whose popup failed
to start used to have its nudges marked delivered and lost; it now reaches the
phone the same way.

`npm run attention-devices-check -w @everything/server` drives the rules with
made-up devices and clocks (in `npm run checks`). **Not verified with two real
agents**: no second agent ran against a server here.

### A held nudge is re-checked before it lands

The queue exists to wait for a good moment, so a nudge routinely sits for an
hour — and in that hour the thing it is about can be done. `"3 of 8 so far
today"` is baked in when a habit reminder is raised, and a match is plenty of
time to drink five more glasses. Delivering that afterwards is worse than
delivering nothing: it is *confidently wrong*, and the whole value of waiting
was spent saying something untrue.

`freshenForDelivery()` runs in the instant before a nudge goes out. It
recomputes the habit count, and drops anything whose reason has gone — a habit
finished while it waited, a habit paused, a task completed or dropped. Nothing
clears a queued nudge when the underlying row changes, deliberately, since the
queue is the record of what was asked for; so the check belongs at the one point
where it matters. Dropped ones are marked `expired`, which is exactly what
happened: unfired, not `acknowledged` (you never saw it) and not `dismissed`
(you never chose).

**The interval runs from `deliveredAt`, not `createdAt`**, and that is the
difference between a reminder and a queue. A nudge raised at ten and held
through a match until eleven has only just been *said*; spacing from when it was
written down made the next one due immediately, so a long session was rewarded
with two reminders in a minute. A nudge you never saw did not remind you, so an
undelivered one still counts from when it was raised — the fallback is doing
real work, not defending a null.

### Nudge policy

Defined once, in `shouldDeliver()` in `src/nudge-engine.ts`:

- `in-game` and `focused` never yield to quality alone; only a passed deadline breaks through.
- `away` yields to nothing at all — a toast fired at an empty chair is spent for nothing.
- A passed deadline escalates and is recorded as such, so ignored deadlines are visible later.
- Ignoring a nudge means "not now", so a delivered task backs off for
  `RENUDGE_COOLDOWN_MS` (45 min) instead of re-queueing. Without that the sweep
  re-nudges on every 2-second poll.
- **Going quiet outranks everything, including a passed deadline.** "Don't wake
  me up" has to mean it or it isn't a setting worth having.

### Every kind of notification, counted and switched in one place (2026-11-28)

Asked for as "I have no idea how many there are and how to turn them off".
Every reminder already went through the one queue, but no row said where it
came from, and the switches were wherever a package put them (two cards on
Manga → More, ⚙ Calendars, Trips) or nowhere (tasks, habits, the Spotify fix).
`nudge-kinds.ts` and **Settings → Notifications → What notifies you**:

- **A nudge carries a `kind`** (migration `0057`): `task`, `habit`, `other`
  (POST `/api/nudges`, and old untagged rows), or a package's own
  (`manga-release`, `manga-elsewhere`, `calendar`, `trips`,
  `spotify-desktop-fix`). The migration tags old habit and task rows; manga
  tags its own old rows by their wording as it loads.
- **A package registers its kinds as it loads** (`provideNudgeKind` on
  `module-api`), so a package switched off or deleted is not listed, and core
  never names one. **One that already had a switch hands it over** (`isOn`,
  `setOn`), so the Settings row *is* that switch, not a second one. The rest
  are kept in `settings.nudge_kinds_off`.
- **Raise through `raiseNudge(kind, values)`**, which refuses while the kind
  is off. **Off is checked again in `freshenForDelivery`**, so a row inserted
  without asking is still held. Switching a kind off expires what of it waits.
  The engine's habit and task sweeps return early while theirs is off.
- **The screen counts the last seven days** (raised, reached you, waiting)
  per kind, from the `kind` column. One card, a heading per `group`
  ("Reminders", a package's name, "Other" last), a row per kind with a
  one-line `about` and the count as a chip. The first version was a card per
  kind with three grey lines each, and Blake found it ugly and hard to read.

The first count, on the real database: 21 of the week's 22 notifications
were manga's "more chapters elsewhere", raised up to three a pass by name
with a pass every half hour. It is **one nudge per 20 hours** now (`nudgedAt`
in the catalogue's index), naming the series if there is one and counting
them if more; one not yet told about waits for the next. Blueprint
Notification boxes are not nudges (they show the moment the blueprint runs)
and are not listed; the screen says so. `smoke` proves the refusal, the
expiry, the delivery check and switching back on.

### Phone push, and how "away" is decided

When you are genuinely away from the PC, nudges go to your phone instead of the
screen. Never both: a toast you're sitting in front of beats a buzz in your pocket.

`isAwayFromPc()` in `packages/shared` needs **both**:

1. no keyboard or mouse for 15 minutes, and
2. no sound played in the last 2 minutes.

The second condition is the whole point. Idle time cannot tell an empty chair
apart from a film — both look identical to the keyboard and need opposite
behaviour. `packages/agent/src/audio.ts` reads the WASAPI peak meter through COM
(vtables by hand via koffi; `powercfg /requests` needs admin and the audio
interfaces aren't automation-friendly, so nothing simpler exists). It costs
0.08ms a poll.

Sound is remembered for 2 minutes rather than sampled instantaneously, because
speech dips to near silence between words and a single sample can land in a gap.

Deliberately conservative: a missed phone nudge is a small loss, a phone buzzing
mid-film is exactly the badly-timed interruption this app exists to prevent.

### Not everything deserves a pocket

Each task and habit carries `push_to_phone`, and it has **three** states: yes,
no, and null — which follows `settings.push_default`. The Settings screen sets
the default; each editor overrides it.

**The null is the whole design, not laziness about a boolean.** Stamping every
new task with the default would look identical on the day it was made and
diverge silently forever after: change your mind about the default and
everything already on the list keeps answering the old question, with nothing on
screen to say why. `resolvePush()` in `shared` is the one place three states
become two, so the sweep, the API and the settings screen cannot disagree.

`pushDefault` is separate from `pushEnabled` because they answer different
questions — "does this install push at all" versus "of the things that could,
which do by default". Folding them together would make switching push off
indistinguishable from setting the default to no, and only one of those leaves
your per-item choices intact when you switch back.

**The answer is resolved when a nudge is raised, not when it is delivered.** The
nudge row carries its own copy: by then "undecided" has been decided, re-reading
the source row on every delivery pass would be work for nothing, and a nudge
whose task has since been deleted would have nothing left to inherit from.

A nudge that opted out is **skipped on the phone leg, never consumed** — nothing
marks it delivered, so it keeps waiting and toasts the moment you sit back down.
"Not worth a phone" and "not worth telling me" are different claims and only the
first is being made. The filter runs *before* the send, so a queue of desk-only
nudges cannot spend the ten-minute cooldown on a notification that was never
going out.

Other guards:

- **A 10-minute cooldown** between pushes, and several waiting nudges become one
  notification. Stepping out for an afternoon shouldn't mean a pocketful of
  buzzes on the way back.
- **Nothing is marked delivered until a push actually succeeds**, so with no
  phone subscribed the queue simply waits and toasts when you sit down.
- **Quiet hours and DND still apply** — away doesn't override asleep.
- Subscriptions the push service reports as dead (404/410) are cleared
  automatically.

VAPID keys are generated once into the `settings` row; only the public half is
ever sent to a browser. iOS only exposes push to a Home-Screen install over
HTTPS, which `checkPushSupport()` explains rather than failing silently.

**The VAPID `sub` claim must name a real-looking domain.** It is only a contact
for the push service, so `mailto:everything-app@localhost` looks harmless — but
Apple rejects it with `403 BadJwtToken` on every single send. Because it fails
identically every time, it presents as "push doesn't work" rather than "one
claim is malformed". `VAPID_SUBJECT` is validated in `config.ts` and refuses
localhost outright.

Two things made that bug expensive to find, both now fixed:

- **Push failures were swallowed.** A failed send must not fail the agent's
  heartbeat, but it must still be logged, or `pushed: 0` is undiagnosable.
- **`audioPlaying` wasn't recorded.** With only idle time in the sample log,
  "you were idle 52 minutes and nothing pushed" could not be answered after the
  fact. Samples now carry `audioPlaying` and `awayFromPc`, and a change in
  either forces a row.

`npm run push-test -w @everything/server` sends to every subscribed device and
prints the push service's response verbatim. `--subject <uri>` tries an
alternative `sub` without changing config.

### Three ways to go quiet, because one schedule doesn't fit

`quietReason()` in `packages/shared` is the single decision, so the server, the
phone and the settings screen can't disagree about *why* it's silent:

| Method | For |
| --- | --- |
| **Follow Windows Do Not Disturb** (default on) | An irregular sleep pattern. It's a switch flipped when you actually turn in, not at a predicted hour. Costs nothing — the agent already reads `SHQueryUserNotificationState`. |
| **Manual pause** (`dndUntil`) | One-offs: an early night, a nap. |
| **Quiet hours** (off by default) | A settled routine. Minutes since local midnight; start > end wraps past midnight. |

`quietHoursEnabled` is a real flag, **not** `start == end`. Using the times as
their own off-switch meant turning quiet hours off destroyed them and left
nothing to turn back on.

Windows' DND is live state, so the server keeps the agent's last report in
memory (`currentWindowsDnd`) rather than deriving it from the sample log —
samples are coalesced and couldn't answer "is it on right now" anyway.

### Three kinds of habit, differing in one question

`habits.mode` is `target`, `interval` or `gauge`, and they differ in **when does
this want doing** and nothing else. Entries, reminders, voice phrases, push
choices and the nudge queue are identical across all three, which is why this is
a column rather than three tables — and why adding a fourth mode means answering
that one question again and nothing more.

| mode | wants doing when | nag spacing |
| --- | --- | --- |
| `target` | done this period < target | `reminderEveryMinutes`, null to never interrupt |
| `interval` | `intervalMinutes` since the last tick | `reminderEveryMinutes` ?? `intervalMinutes` |
| `gauge` | the level is at or below `gaugeRemindAt` | `reminderEveryMinutes`, null to never interrupt |

`habitWantsDoing()` in `shared` is the one place that table lives, so the sweep,
the API and the screens cannot disagree — the same role `resolvePush` and
`quietReason` play for their own decisions. `freshenForDelivery` calls it too,
which is what stops a nudge raised an hour ago being delivered about a gauge you
topped up during the match.

**`interval` falls back to its own interval for nag spacing**, so "water the
plants every four days" is one number rather than two. Setting both is for the
case that genuinely wants them: due every four days, and once it *is* due, say so
every couple of hours. That fallback is also why the sweep now selects every
active habit rather than filtering on `reminder_every_minutes IS NOT NULL` — that
filter would have made the one mode it exists for permanently silent.

**`met` and `wantsDoing` are two questions, and collapsing them was a mistake.**
`met` was widened to mean "nothing wanted right now" on the reasoning that one
word could serve the screens and the engine alike. It cannot. The two are the
same question for a counted habit — hitting the target answers both — and they
come apart for the other two modes. The symptom was reported from the Dashboard:
a water gauge at 20% sitting under **Finished today**, a heading claiming you
were done with something visibly draining.

So `habitIsFinished()` sits beside `habitWantsDoing()` in `shared`:

| mode | finished when | wants doing when |
| --- | --- | --- |
| `target` | the target is met | the target is not met |
| `interval` | done *today* **and** not due again | the interval has elapsed |
| `gauge` | **never** | the level is at or below `gaugeRemindAt` |

A gauge is draining the moment it is full, so there is no instant at which it is
finished — which is why a full one still belongs in the list rather than under a
heading saying otherwise. The engine asks `habitWantsDoing`; every screen asks
`met`. Both halves of the `interval` rule are load-bearing: without "done today"
one ticked off last Tuesday reads as finished all week, and without "not due
again" a four-hour habit done at nine still reads as finished at two.

A gauge is also excluded from the **settling** animation, which exists to pin a
row in place before it drops to *Finished today*. A gauge never drops, so there
is no movement to cushion.

### The gauge stores a level, and that is the whole design

Two columns: `gauge_level` and `gauge_level_at` — a level, and the moment that
level was true. Everything in between is computed by `gaugeLevelAt()` in
`shared`. **Nothing runs on a timer**, which this project demands of anything
that would otherwise tick, and the database is written once per action rather
than once per minute.

The obvious alternative is deriving the level from the last tick — full minus
the time since you last did it — and it cannot express the two things a gauge is
*for*: one topped up twice in a morning, and one neglected for a fortnight and
then filled halfway. Both have the same last tick and different levels.

- **Filling tops up from the current level rather than jumping to full**, which
  is what makes a partial fill mean anything: at 25% a tick, four glasses of
  water refill it from empty.
- **Undo is not a true inverse and cannot be.** Filling clamps at 100, so a tick
  that would have taken it to 130 loses the overflow and there is nothing left
  to give back. Storing the overflow would mean a level that reads 100 and
  secretly holds 130, which is a worse lie than an imperfect undo.
- **A backwards clock must not refill it.** A resumed laptop or a corrected
  timezone gives a negative elapsed time, and draining by a negative amount
  fills. Clamped at the stored level.
- **The level is resolved on the server**, not in the browser, though it is one
  subtraction. In the browser it would depend on the *device's* clock, and a
  phone a few minutes out would draw a different gauge from the PC — which is
  the same reason the theme is stored server-side.
- **Switching a habit into gauge mode re-anchors it.** A habit that has been
  `target` for a year has never had an anchor written, so its `gauge_level_at`
  is the migration's 0 — the epoch — and it would compute as bone empty the
  instant you changed modes. Only on the transition, so editing the drain rate
  of a half-empty gauge does not secretly refill it.

**Undo on a gauge is not gated on there being an entry in this period**, and
that was a real bug rather than a hypothetical. For a counted habit "nothing to
undo" is a true statement about today; for a gauge the level *is* the state and
it was very likely last filled yesterday. The early return left the − button
working exactly once and then silently doing nothing — found by pressing it
three times and watching the level stop at 75%. The Habits screen's stepper had
the matching bug: it disabled − on `doneThisPeriod` and showed the number of
top-ups today where the level belonged.

### Recording a completion is one function, and briefly was two

`recordHabitDone()` in `routes/habits.ts` is the only thing that writes a habit
entry, and `undoHabitDone()` the only thing that removes one. The voice feature
had its own copy — it inserted the entry and counted the period up by hand —
which was *identical* to the HTTP route right until gauge mode arrived. The fill
went into the route, so saying "I drank water" logged an entry and left the
gauge exactly where it was. Reported as the voice command not working, and it
had not: it had done half the write, silently.

The spoken reply came back from the same place for the same reason. It was
hard-coded to `${name} — ${done} of ${target}`, which for a gauge is a sentence
about a target it does not have; it now says "Drink water — 56% full".

A spoken count fills that many times, so "I drank two waters" is two ticks.

### "To max" fills it, without you knowing the number

`spokenAmount()` reads `max`, `maximum` or `full` out of a transcript, the way
`spokenCount` reads "two". It exists because **for a gauge you rarely know the
number**: six glasses refills a 16%-a-glass gauge from empty and four does it
from a third, and working that out in your head is exactly the arithmetic saying
it aloud is meant to avoid.

`ticksFor()` turns it into a count, and it is a different one per mode — which
is why the *habit* resolves it and not the caller:

| mode | "to max" is |
| --- | --- |
| `gauge` | however many top-ups reach full from where it is now |
| `target` | whatever is left of the target |
| `interval` | one — there is no more done than done |

Never zero. A full gauge asked to max still records a tick, because a command
that answers "done" having written nothing is indistinguishable from one that
failed.

The three words go in `ALWAYS_IN_VOCABULARY`, on the same bargain the counting
words struck: a closed grammar can only emit what it contains, so without them
"drink water to max" comes back with the "max" replaced by whatever sounded
nearest — reading for a word the recogniser was never allowed to say. They are
kept to three for the opposite reason: each one is another thing an unrelated
noise can become. **"all the way" was the obvious fourth and is not here**, since
it would put "all" and "way" permanently into the vocabulary to save two
characters over "max".

In a chain, the amount is read from the *segment* rather than the sentence, so
"water to max and one coffee" maxes only the first.

### It asks before it is empty, and says when it will

`gauge_remind_at` is the level at which it starts asking. **0 is the default and
is exactly the old behaviour** — ask when there is nothing left — which is right
for a glass of water and wrong for anything you need warning about: a plant set
that way reminds you once it is already dead. Capped at 90, because a threshold
of 100 is not a reminder, it is the absence of one.

The Dashboard row therefore carries **two countdowns**, and they answer different
questions: *reminds in 3 hours · empty in 7 hours*. At a threshold of 0 they are
the same instant, so only one is shown — two identical times side by side read as
a bug rather than as thoroughness. Below the line it says *needs doing* in place
of the first.

`gaugeReachesInMs()` computes both, and `gaugeEmptyInMs()` is now just the
`level: 0` case of it. Neither schedules anything: they are arithmetic done when
somebody is looking, which is what keeps a gauge free of timers. A gauge with no
drain returns `null` rather than 0 — a countdown to a moment that is not coming
would be worse than no countdown.

The raised nudge says *"down to 20% — it drains 200% a day"* rather than
"empty", since with a threshold it very often is not.

### Drawn, not a progress bar

`Gauge.tsx` renders four shapes as SVG with the fill clipped to the path, so a
triangle empties to a point and a circle to a lens. A bar would have been three
lines of CSS; the reason for a shape is that it is read *without* being looked
at, which is the same argument the whole app runs on.

**Any emoji works too**, which covers "a picture that empties" for most habits
at no cost at all — the same decision the overlay avatar made, and the same
reasoning that has the app icons generated rather than committed. An emoji cannot
be clipped by an SVG path, so it is drawn twice: once greyed as the empty part,
once inside a wrapper with a height and `overflow: hidden` on top. `gauge_shape`
is therefore **opaque** — validated for length, not against the list of four —
and anything unrecognised is drawn as text.

**And a picture of your own**, uploaded per habit. `gauge_shape` is set to
`image`, a sentinel rather than a separate boolean, because the two are exclusive
and a flag beside a shape would allow "custom picture *and* triangle" — the app
logo settled the same question the same way. The file lives in `data/` beside the
database rather than in it, since a habits list is fetched on every page load and
has no business carrying a JPEG.

Three things there are worth knowing:

- **It is under `/api/`, unlike the icons and the tones**, and the difference is
  what it carries. Those are a colour and a sine wave, fetched by machinery that
  will never send a bearer token. This is a picture you uploaded, personal in the
  way the rest of the database is — so it stays behind auth, and since `<img
  src>` sends no token either, the PWA fetches the bytes and wraps them in an
  object URL. Cached by `id:updatedAt`, which the upload route bumps.
- **Not local-only**, unlike the app logo. That restriction exists because a logo
  is a property of *this machine's* installation; a habit is your data, editable
  from the phone like everything else about it.
- **Deleting a habit deletes its file.** Nothing cascades to a file, so without
  that every removed gauge would leave a JPEG in `data/` for good.

**The editor says what the numbers mean, in the unit that fits.** Two
percentages are two abstractions: "empties by 200% a day" and "each tick adds
40%" are both true and neither is the thing you want to know, which is that it
means about five glasses a day. So the drain reports how long a full gauge lasts
— `spanLabel` switching between minutes, hours and days rather than reporting
"0.3 days" or "20.0 days" — and the fill reports the rhythm the two imply,
flipping from "about 5 a day to keep up" to "one every 4 days" at the crossover.
That is the number you can hold against your actual life and decide the settings
are wrong.

The gauge follows `var(--accent)`, unlike the presence dots which deliberately
do not. Nothing is learned about a gauge's colour, whereas green meaning online
is learned from every other chat client on the machine.

**The gauge is the button.** A tick box beside it would raise the question of
what the tick did that the shape did not, and the answer would be "nothing" —
topping it up is the only thing you can do to a gauge. It is never struck
through either: struck means finished, and a full gauge is already draining
again.

### Recurring habit reminders expire — they never stack

A habit can carry `reminderEveryMinutes` ("drink water, every 2 hours"). The
sweep raises at most one live nudge per habit and stamps it with
`expiresAt = now + interval`.

That expiry is what makes "hold everything while gaming" survivable. Holding
alone would mean a three-hour session ends in six identical water reminders —
technically a correct queue and practically worse than silence. A missed
periodic reminder is simply missed.

Verified by simulating a two-hour session with a 30-minute reminder: four
raised, none delivered mid-game, **exactly one** delivered at the stopping
point, and an empty queue afterwards.

Habit reminders are `minQuality: 'any'` and never carry a deadline, so they can
never break into a match.

Note for tests: quiet hours default to 23:00–07:30, so anything asserting
delivery must switch them off first or it passes or fails by time of day.

