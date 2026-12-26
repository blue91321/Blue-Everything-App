# Blue Everything

A personal, single-user app for one person on one Windows PC and one phone.
Not a product. No multi-tenancy, no accounts, no sign-up flow — ever.

## What this actually is

The things one person uses every day, in one place: tasks and habits, notes, a
manga reader, a password vault, a calendar, trips, weather, blueprints, voice
commands, and connections to Spotify, Steam, Discord and the rest.

The core, and the one part that can't be switched off, is an
*interruption-aware nudge engine*: it knows what you are doing on Windows,
holds a reminder while you're mid-game, and delivers it at the next natural
break. Everything else is a package that can be switched off or deleted.

It started as only the engine, with tasks, habits, time and notes there to give
it something to say (2026-08-05). It has grown past that: the manga reader is
the largest part, and it, the vault, blueprints and the Code screen stand on
their own (rewritten 2026-11-28). **When a decision about reminders, tasks,
habits or the attention sensor is ambiguous, favour the one that makes nudges
land at better moments.** Elsewhere that rule says nothing.

**Being watched is the person's choice** (`noticeActivity`, 2026-11-28).
Onboarding asks everyone whether the PC app may notice which window is in front
and which games run, since every download runs the same agent, Just Manga's
included. Off, it reads only idle time, sound and Windows' Do Not Disturb, and
the server keeps no window names (server: Onboarding).

## Architecture

```
Windows agent (Node)  ────┐
  · tray + global hotkeys │
  · attention sensor      ├──►  Fastify + SQLite  ◄── Tailscale ── phone PWA
  · popup above games     │      (runs on the PC)          · web push
  · voice                ─┘      · tasks/habits/time/notes  · quick capture
                                 · nudge queue
```

- `packages/agent` — headless Node service, on Windows and (since 2026-11-29) Linux. Owns all introspection of the machine (Win32, or `/proc` and D-Bus), the tray and the popup.
- `packages/server` — Fastify + SQLite (Drizzle). The only writer of the database.
- `packages/web` — React PWA. Served by the server on the same origin; also the Windows UI in a browser.
- `packages/shared` — types and Zod schemas shared by all three.
- `packages/modules/<id>` — the shipped packages (manga, voice, vault, integrations, weather, trips, calendar, push, code, blueprints).

**For a map rather than a history, read [ARCHITECTURE.md](ARCHITECTURE.md)**,
and the README in each package. This file is the record of why; those say
where.

### Where a package's code lives (2026-10-27)

Everything a package needs is in its folder, so deleting the folder takes all of
it. That was not quite true until this date, and was fixed in one pass:

- **Its API client** is `web/<id>-api.ts` (`integrationsApi`, `voiceApi`,
  `vaultApi`, `manga`, `weather`, `trips`), going through core's `apiRequest`.
  Core's `api.ts` had carried about sixty routes for integrations, voice and the
  vault, which core never called.
- **Its styles** are `web/<id>.css`, imported by its `view.tsx`, `panel.tsx` and
  `offline.tsx`, so they load with those chunks and after core's. 326 rules
  moved out of core's stylesheet, chosen by a script that took a rule when its
  selector named a class only that package's source uses. Verified by computing
  every element's style on every screen and tab against the old stylesheet:
  identical, apart from a manga rating badge whose rule was newer than the
  comparison. A package's `:root` property (`--manga-new`) goes with it.
- **Core's stylesheet** is `styles.css` importing `styles/*.css` in cascade
  order; `make-icons.mjs` reads it with the imports inlined, and its
  undeclared-property check covers the packages' sheets too.

The large files were split in the same pass, line for line (a script compared
every non-import line before and after): manga's server routes into
`server/routes/<group>.ts` with `routes/shared.ts` for the closures several
groups used, which now log through `useLogger`; `Settings.tsx` into
`views/settings/`, one file per tab; `shared/src/index.ts` into topic files it
re-exports; and `api.ts`'s row shapes into `api-types.ts`, re-exported.

**`shared` could only be split because `make-icons.mjs` now runs under
`node --import tsx`.** Plain `node` strips types but does not resolve `./x.js`
to the `.ts` beside it, so while the icon script ran under plain node,
`shared/src/index.ts` had to stay one file with no imports of its own. It said
so in a comment at its foot.

**`npm run checks`** (`scripts/run-checks.mjs`) is the one list of suites with
no hardware or network in them. `.github/workflows/checks.yml` runs it on every
push and pull request, and `release.yml` before a release. Nothing ran on push
before this, which is how the vault's API check sat failing unnoticed.

## Where the rest of these notes are (2026-11-27)

This file used to be all of it, 737KB loaded into every session. It is now the
part that applies everywhere, and each part's history sits in a `CLAUDE.md`
beside its code, moved there word for word (a script checked every line landed
in exactly one file). Claude Code loads one of those when a file in its folder
is read, so it arrives with the work it is about.

| File | Holds |
| --- | --- |
| [packages/web/CLAUDE.md](packages/web/CLAUDE.md) | Screens, Home, the menu and its folders, the Dashboard and its columns, edit mode, habits on screen, feedback, navigation, theme, the mark and icons, offline, stale builds, the clock |
| [packages/web/src/notes/CLAUDE.md](packages/web/src/notes/CLAUDE.md) | Notes: links, the editor, the graph, attachments, import and export, its layout |
| [packages/server/CLAUDE.md](packages/server/CLAUDE.md) | The server, live updates, the security audits, auth, the nudge engine, push, quiet hours, habits and gauges, packages and how they install and load, Tailscale HTTPS, guest copies, linked servers |
| [packages/agent/CLAUDE.md](packages/agent/CLAUDE.md) | The popup and sounds, the tray icon, closing the window, the games list, running on Linux |
| [scripts/CLAUDE.md](scripts/CLAUDE.md) | The app window and process names, the bundled Node, the desktop client, releases and updating |
| [packages/modules/manga/CLAUDE.md](packages/modules/manga/CLAUDE.md) | Manga: library, reader, sources, Local collection, catalogue, Suwayomi setup |
| [packages/modules/voice/CLAUDE.md](packages/modules/voice/CLAUDE.md) | Voice: sherpa-onnx, the listener, hotkeys, matching, chains |
| [packages/modules/integrations/CLAUDE.md](packages/modules/integrations/CLAUDE.md) | Connections: Spotify, YouTube, Steam, Discord, Riot, Twitch, Canvas, shuffle |
| [packages/modules/blueprints/CLAUDE.md](packages/modules/blueprints/CLAUDE.md) | Blueprints: the board, the engine, macros, maths, sounds, sharing |
| [packages/modules/code/CLAUDE.md](packages/modules/code/CLAUDE.md) | The Code screen and the blocks view |
| [packages/modules/calendar/CLAUDE.md](packages/modules/calendar/CLAUDE.md), [trips](packages/modules/trips/CLAUDE.md), [weather](packages/modules/weather/CLAUDE.md), [vault](packages/modules/vault/CLAUDE.md) | Each package's own |

**Read the file for what you are about to change, before changing it**, even
when no file in that folder has been opened yet: work on habits starts in the
server's, on Notes' server routes in the notes file. Comments in the code that
say "see CLAUDE.md" mean whichever of these covers that code.

**Where to write things down.** A lesson goes in the file beside the code it is
about. If it would bite somebody working in another package, it goes in
**Lessons that apply everywhere** below as well, as one rule with a pointer to
where the story is. When unsure, it applies everywhere.

## Where this is heading: every platform, and the server in Docker

Stated as a goal on 2026-10-14, and it outranks convenience in any decision
made from here on: **the app is meant to work on every platform eventually, and
the server is meant to run in Docker**, since nearly every computer and server
can run Docker. Today it runs on one Windows PC; nothing new should make that
harder to change.

**Docker carries the server, not the agent, and that split is already the
architecture.** A container is Linux (on Windows and macOS, inside a Linux VM),
and it is cut off from the machine it runs on: it cannot ask which window is in
front or whether a game fills the screen, read how long since the keyboard was
touched, open the microphone, or put an icon in the tray. (None of that is
recording: the agent asks the operating system a handful of questions about
windows and processes, and audio never leaves it as anything but text. One
exception, 2026-12-16: a blueprint's *Take a picture* takes one of a single
window, kept in the agent's memory and never saved or sent, and its *Read
text* sends the server the words in one, kept in memory only; blueprints:
Pictures of windows, Reading text.) So everything that senses or acts on the machine stays native, in an
agent per platform: the attention sensor, the tray icon, the popup over games,
hotkeys, sounds and voice capture. The server is the part that moves. The two
already speak only HTTP ("the agent is an HTTP client like any other"), which
is the boundary that makes this possible; keep it.

**Rules that follow, for anything written from now on:**

- **The server must not shell out to the operating system.** No PowerShell, no
  `cmd /c start`, no `explorer.exe`, no Windows paths. If something needs the
  machine (launching a game, opening a folder, restarting the native install),
  it is the agent's job, asked for over HTTP.
- **Prefer dependencies that ship for Windows, macOS and Linux, x64 and arm64.**
  The voice engine is the live example: it was Vosk, bound through koffi to a
  bundled Windows `libvosk.dll`, and is now sherpa-onnx, which publishes
  prebuilt packages for all six (switched 2026-10-14; see **Voice**). Voice runs
  in the agent, so Docker does not decide it, but the every-platform goal does.
- **Anything Windows-only is fenced behind a platform check and degrades with a
  sentence**, the way the manga setup already says "setting up automatically is
  for Windows" rather than failing.

**Where it stands (2026-10-14).** Server-side code that assumes Windows today,
found by searching for shell-outs, and what each would become:

| Where | What it does | Belongs |
| --- | --- | --- |
| `routes/restart.ts`, `routes/update.ts`, `routes/agent-start.ts`, `routes/desktop-icon.ts` | run the `.ps1` scripts through `cmd /c start` | the native install's own tools; in Docker the container restarts itself and updates by image |
| `routes/games.ts` | launches a game, shows it in Explorer | the agent |
| `modules.ts` | opens the packages folder in Explorer | the agent, or a download in the browser |
| `routes/connect.ts` | reads `tailscale.exe status` | per-platform lookup, or a Tailscale sidecar in Docker |
| `modules/manga/server/process.ts`, `setup.ts` | downloads a Windows Java, runs `java.exe`, opens logs in Notepad | in Docker, Suwayomi as its own container beside the server |

**The agent runs on Linux too (2026-11-29)**, for a Steam Frame: `sense.ts`
picks Win32 or `/proc` and D-Bus, popups are desktop notifications, and the
download is `BlueEverything-Linux-<version>.tar.gz`, one archive for x64 and
arm64 because it runs on plain Node with nothing compiled in it. Voice, the
tray and blueprints' key presses are still Windows-only and say so (agent:
Linux; scripts: Blue Everything for Linux).

**The Dockerfile is stale and would not work as it is.** It copies
`packages/shared` and `packages/server` only, so a container built from it has
no shipped packages (`packages/modules/`: manga, voice's server half,
integrations, weather, vault, push) and no built PWA to serve. It was written
before either existed and has never been run since.

## Features: switched off, or gone entirely

Only the nudge engine is always there; everything else is optional. Which optional parts
run is a property of the *install*, and there are two kinds of optional part
with two switches (rewritten 2026-11-27; this section used to describe voice and
the vault as features, which they stopped being):

- **Packages**: everything with a folder of its own, in `packages/modules/<id>`
  (shipped) or `modules/<id>` (installed from a zip). Switched in `modules.json`
  at the repo root, from **Settings → Packages**, where each can also be deleted.
  See the server's notes, "Packages, from the app".
- **Features**: `habits`, `notes` and `time` only, the parts woven into core
  with no folder to delete. Switched in `features.json` at the repo root
  (gitignored; copy `features.example.json`), from Settings or the CLI. A
  package id given to it (`--set voice=off`) is refused as "not a feature".

```
npm run features                        # which features are on
npm run features -- --set time=off      # switch a feature off
npm run features-check                  # prove it boots with packages off and deleted
```

`packages/shared/src/features.ts` is the one list of features all three
packages read. The PWA is the exception — it does not import `shared` — so the
server hands it a plain `string[]` on `/api/session`, with the running
packages' ids in the same list.

**Three levels, and they are genuinely different things:**

| | Means | Costs back |
| --- | --- | --- |
| **off** | routes unmounted, tab hidden, agent never loads it | the RAM and the microphone |
| **deleted** | the folder is gone; the app boots and says "not installed" | the disk, and the code you'd otherwise have to trust |
| **not removable** | can only be switched off | — |

`habits`, `notes` and `time` are switchable but **not** removable: the Dashboard
renders habits inline, and deleting them would leave a hole in the one screen
that is the point of the app. The manifest says so rather than pretending
otherwise, because a `removable: true` that isn't sends somebody deleting a
folder and into a broken build.

**Enabled and installed are tracked separately**, on purpose. "You switched the
vault off" and "the vault folder is gone" look identical if you collapse them
into one boolean, and they have completely different fixes. `/api/session`
returns `features` and `featuresMissing` for exactly that reason.

**Core must never import a package — not even a type.** A type-only import is
erased at runtime, so it would not crash; it would just fail the type check for
whoever removed the folder, silently, until they tried to build. That is why
`VoiceConfig` lives in the agent's `client.ts` (core, which fetches it) rather
than in `packages/modules/voice/agent/voice.ts` (deletable, which uses it).

Where core genuinely needs a package, it calls through a port:
`push-port.ts` holds a no-op implementation that the push package replaces when
it loads. The fallback is not a stub — "push is not installed" and "no phone is
subscribed" are the same situation, and the engine already handled the latter
correctly.

**What does not go away is the database schema.** Migrations are a linear
journal and skipping one breaks every later hash, so `vault`, `vault_entries`
and `voice_commands` are created whatever is switched on. They sit empty. That
is the honest boundary of "removable" here.

`features-check` copies `packages/modules` into `packages/server/.featurecheck`,
deletes a package (vault, integrations, voice) from the *copy*, and boots the
server against it, with a throwaway `modules.json` for the switched-off cases.
Nothing in the real tree is renamed or deleted, so an interrupted run cannot
cost anybody their source.

## Decisions already made (2026-08-05)

Paths that matter at runtime — the database, the agent's config, the migrations
folder — are resolved from the source file's own location, never from the
working directory. Task Scheduler starts processes in `C:\Windows\System32`, and
a relative database path would quietly create a second, empty database there.

| Decision | Choice | Why |
| --- | --- | --- |
| iPhone app | Installable PWA | No Mac, no Apple Developer account. iOS 16.4+ supports web push for home-screen PWAs, which was the blocker. |
| Sync | Server on the Windows PC, reachable over Tailscale | Free, private, no cloud. Trade-off: the phone only syncs while the PC is awake. |
| Password vault | Own vault, own browser extension | Decided 2026-08-06 after comparing Bitwarden, Vaultwarden, KeePassXC and 1Password. You want to own all of it. |
| Voice | Always-on wake word → local sherpa-onnx | Revised 2026-08-06, engine switched 2026-10-14. Push-to-talk is cheaper and cannot false-positive, but the requirement was a wake word you can *change from a text box*, and hands-free mid-game. Vosk did that with a closed grammar, which is what made it wake on "harvest festival"; a keyword spotter does it without one. See **Voice** below. |
| Source control | Local git, heading for a public GitHub repo | Revised 2026-08-08. `npm run publish-check` is the gate: it asks git whether the sensitive paths are ignored, refuses to pass on a tracked database or key, and warns about personal identifiers. Run it before pushing. |
| Licence | MIT | Decided 2026-08-08, over AGPL-3.0. AGPL's network clause would have forced anyone hosting it to publish their changes, which suits a product with users to protect; this has one user and the point of publishing it is that the ideas get taken. Copyright is held as `blue91321` rather than a legal name, matching the history rewrite that took the personal address out. |
| Commit identity | `blue91321 <blue91321@users.noreply.github.com>` | History was rewritten 2026-08-08 to remove a personal email. Trees verified byte-identical before and after; only metadata changed. `git config user.email` is set locally so new commits match — check it after any fresh clone, because that setting does not travel. |
| Platforms | Every platform eventually; the server in Docker | Decided 2026-10-14. The agent stays native per OS, since a container cannot ask about windows, idle time or the microphone. See **Where this is heading** at the top: the server must not shell out to the OS, and new dependencies should ship for Windows, macOS and Linux. |
| Windows agent | Headless Node service, **not Electron** | Electron costs 150–250MB resident to show a tray icon. The agent is 55MB — it raises no Windows toasts (the popup above games replaced them; each toast spawned PowerShell), and the UI is the PWA in a browser. It *does* now draw a tray icon, via `Shell_NotifyIconW` for well under a megabyte; what was rejected was Electron's price for one, not the icon. See **The tray icon**. |

## Leanness

This runs forever on a gaming PC, so cost is a measured constraint, not a vibe.
`npm run bench -w @everything/agent` prints the current numbers.

| | Naive | Now |
| --- | --- | --- |
| Resident memory | 150–250MB (Electron) | **55MB** (one Node process); with voice on about **120MB**, up to about 210MB for ten minutes after a command (below) |
| DB rows/day | ~43,000 | **~1,500** (measured: 5 rows per 201s of mixed activity) |
| CPU | 0.26% of a core | **~0.002%** typical |

Three mechanisms, all in `attention.ts` and `routes/attention.ts`:

1. **Games are found by snapshot, then watched by PID.** A full process scan is
   ~5ms and everything else combined is ~0.1ms. Once a game's PID is known,
   `processIsAlive` watches it ~2500x cheaper, so catching the end of a match
   never waits on a rescan.
2. **Tick rate follows state** — 5s in-game, 15s free, 30s away.
3. **Samples are coalesced server-side**, written only on a state change, a
   stopping point, or a 5-minute heartbeat. Attention history is pruned past 90
   days at boot and daily.

Before adding anything that runs on a timer, check it against these numbers.

**Voice is the one thing that breaks this budget**, and since the switch to
sherpa-onnx it breaks it in bursts rather than all day. Measured in the
listener harness (`voice-listen`), on top of whatever the agent already holds:

| | resident | when |
| --- | --- | --- |
| wake word spotter | **+50MB** | while voice is on |
| command recogniser | **+155MB** | from a wake until 10 minutes after the last command |
| speaker model | +25MB | from the first wake or enrolment |
| CPU | **~11ms per second of audio** | only while the room is audible — the RMS gate skips silence |

Under Vosk the whole set was resident whenever voice was on: **212MB** for the
agent, inside the 150–250MB this project rejected Electron over. Idle now, the
agent with voice on is roughly 120MB; it reaches Vosk's figure only for the ten
minutes after somebody actually spoke a command, which is the cost of a command
recogniser that can transcribe any English rather than a closed grammar of a
hundred words.

**Switching voice off gives it back.** `shutdown()` ends the command worker,
drops the spotter and the speaker model, and calls `global.gc` (the agent runs
with `--expose-gc` for exactly this). The binding has no explicit free, so
without the collection "off" would be a lie about everything except the
microphone until the collector next got round to it. What it does not return is
the onnxruntime DLLs, which stay mapped — about 30MB.

## Versions

All five packages carry the **same** version and move together, because they are
one app released as one thing — independent numbers would imply a release
cadence that does not exist, and would leave you diffing four of them to work
out what is actually deployed.

`version.ts` reads it from `package.json` at boot rather than keeping a second
copy in a constant, which is one `npm version` away from being a lie. It is
served on `/health` and `/api/session`, and shown on the Settings screen — the
PWA and the server update independently, so "which version am I looking at" is
the first question whenever something looks wrong.

Bump with `npm version patch --workspaces --include-workspace-root`. Patch unless Blake asks for minor or major.

**Check what it committed before you walk away, because it does not commit all
of it, and it no longer even *bumps* all of it.** Twenty-six files carry a version (counted 2026-11-27)
now and `npm version --workspaces` can see five: the root and the four
workspaces. It misses

- **the browser extension**, which has a `manifest.json` and no `package.json`,
  and moved to `packages/modules/vault/extension` when the vault became a
  package;
- **every shipped package** — `packages/modules/<id>/module.json` *and* its
  `package.json` — because the workspace glob is `packages/*` and those are one
  directory deeper.

The module manifests are the ones that matter to look at, because their version
is **on screen**: the Packages tab prints it against every row, so leaving them
behind puts the app at 0.3.0 and everything it ships at 0.2.3, on the one screen
whose whole job is saying what version things are.

And of the five it does bump, the commit and tag it creates contain **only the
root `package.json`** — the four workspace bumps are left sitting in the working
tree, unstaged. Nothing warns you about any of it.

That is worse than untidy. `version.ts` reads `packages/server/package.json`, so
a clone at the tag `v0.2.0` starts up and reports `0.1.0` on `/health` and on the
Settings screen — the exact question the version exists to answer, answered
wrongly, by a tag that looks authoritative. Caught when 0.2.0 was cut for the
integrations module.

So the bump is two steps, and the second is not optional:

```bash
npm version patch --workspaces --include-workspace-root
# then bump the twenty-one it cannot see (every module.json and package.json under packages/modules, and the extension's manifest.json), and only then:
git add -A && git commit --amend --no-edit && git tag -d v0.3.0 && git tag v0.3.0
```

Verify at the **tag**, not in the working tree — `git show v0.3.0:<file>` — since
that is what a clone gets and the whole failure mode is a file that never made it
into the commit.

That is about the **workspace packages**, which are one app. The *features* on
the Packages screen are a different axis: they report the app's version while
they ship with it, and gain their own `version` in the manifest if one is ever
downloaded separately. Keeping those apart is what stops "one version for the
app" and "this package is newer than that one" contradicting each other.

## Keeping the code easy to change (2026-11-15)

A pass over all of it, asked for as getting rid of tech debt "so less bugs pop
up in the future" and so that anyone can read and edit the code at a glance.
Measured first: 136,000 lines, and less debt than that suggests. No TODOs, no
`@ts-ignore`, about forty unused imports, locals and exports, five unused CSS
rule groups. What was done, and the rules that came out of it:

- **The compiler refuses unused code everywhere.** `noUnusedLocals`,
  `noUnusedParameters`, `noImplicitOverride` and `noFallthroughCasesInSwitch`
  are on for the server and the agent as they were (in part) for the PWA.
  A parameter that has to be there and is not read starts with `_`. A koffi
  struct registered only for its name is a bare `koffi.struct(...)` call with
  no binding (`win32.ts`).
- **One way to write a file: `writeFileAtomic`** (`server/src/atomic-write.ts`,
  on `module-api`). There were about twenty copies of "write `x.tmp`, rename
  it over `x`". Three retried when Windows refused the rename (the archive,
  blueprints, the calendar), each differently, and the rest did not, the manga
  library and reading places among them, in an app that lives in a OneDrive
  folder. Now all of them retry EPERM, EBUSY and EACCES ten times over about
  2.7 seconds. Weather's store, `modules.json`, `features.json` and the
  configuration files were plain `writeFileSync` and go through it too.
  `modules-check` asserts it. **Do not write a store any other way.**
- **One `isPrivateAddress`** (`server/src/private-address.ts`, on
  `module-api`), with `isPrivateHostName` beside it. The calendar had copied
  the manga package's, and the two had already drifted: the calendar refused
  `.lan` and `.home.arpa` names and FlareSolverr's door did not. Both use
  the one list now, so the door is the stricter of the two.
- **Smaller merges**: `useAction` (Trips and Calendar had the same hook) is
  core's, beside `useAsync`; `normalisePush` is exported from `routes/tasks.ts`
  for habits; blueprints' two `noise` generators are one, in `speech.ts`.
- **The integrations routes are a folder**, `server/routes/`, by subject
  (accounts, spotify, friends, follows, music, coursework, shared), moved line
  for line the way manga's were: a script compared every non-import line
  before and after. `routes.ts` lists them. Its header said the OAuth
  callback was under `/api/`, which had not been true since the callback
  moved; it says where it is now.
- **Long components have numbered banners**, `/* ==== 4. Loading ==== */`:
  `Reader.tsx` (ten parts, listed at the top of the file with the rule files
  it leans on), `App.tsx`, `Chapters.tsx` and `SoundShape.tsx`. No logic
  moved. **The reader was deliberately not taken apart**: its 2,400-line
  component shares the scroll position and page list across nearly every
  statement, its bugs have mostly been ones only an iPhone showed, and scroll
  mode cannot be checked in a hidden pane. Splitting it into hooks is worth
  doing only with the phone in hand, a part at a time.
- **Left as they are, on purpose**: `voice/server/routes.ts` and
  `blueprints/server/index.ts` are long, but they are many short routes and
  functions over module-level state (`let`), which another file can read and
  not assign, so splitting them is a rewrite and not a move. About 340 exports
  are used only in their own file; they are mostly types and constants and
  were left exported. The trips and calendar zone arithmetic stay two copies:
  different signatures, and the calendar's `time.ts` has no imports so its
  check can assert it.
- **The Dockerfile says in its first line that it is stale**, with what it
  leaves out, since somebody opening it has not read this file.
- **`.editorconfig`** states the layout the code already has, and the
  `prettier` options to use when formatting a file by hand.

**Not done, and worth doing:** there is no linter. About thirty (counted 2026-11-27)
`eslint-disable-next-line react-hooks/exhaustive-deps` comments are written
for one that is not installed. ESLint with the hooks rules and
`no-floating-promises` would catch two kinds of bug this file records (a hook
after an early return, error #310; an async handler whose rejection nobody
saw), at the price of three dev dependencies. And `drizzle-kit` is still a dev
dependency with a `drizzle.config.ts`, though it must never be run and its
scripts are gone: removing both would remove the trap and the esbuild override
it needs.

## Typechecking

`npm run typecheck` covers **server, agent and web**. The server was missing for
a long time and that is worth knowing about, because it is the package with the
most code in it and the one that runs through `tsx` — which strips types without
looking at them. The first thing to notice a mistake was therefore the process
failing to start, and a deleted closing brace shipped exactly that way.

Adding a tsconfig turned up eleven errors. Ten were one bug written ten times
and one was cosmetic:

- **A conditional spread does not override.** The zod schemas describe the
  *input* — booleans, because that is what JSON has — while the columns are
  integers, because SQLite has no boolean type. `{ ...body, pinned: x ? 1 : 0 }`
  is fine; `{ ...body, ...(x === undefined ? {} : { pinned: … }) }` is not,
  because on one branch it contributes nothing and the schema's boolean is left
  where a number belongs. The fix is to pull the field *out* of the spread,
  which `habits.ts` already did for `voicePhrases` and had already written down
  the reason for. The idiom was here; it just had not been applied to the
  booleans, because nothing was checking.
- `smoke.ts` built an `AttentionReport` without `audioPlaying` or `windowsDnd`,
  both of which are required — so the helper's return type was a claim it did
  not meet.
- `tasks.ts` re-tested `body.status !== 'done'` in an arm the first branch had
  already taken every `'done'` out of. Harmless, and dead.

None of these were live bugs. That is the point: they are the class of thing
that is invisible until it isn't, and the server had no net under it.

## Ground rules

- **Dependencies, as of 2026-10-23: `npm audit` reports none.** zod went 3 to 4
  for a memory-exhaustion advisory fixed only in 4, and one behaviour changed:
  `.default()` now applies inside `.partial()`, so update schemas are built with
  `patchOf` in `shared`, or an edit that leaves a field out gets its default
  back. drizzle-kit's loader pins an esbuild with a development-server advisory;
  an `overrides` entry gives it a patched one, and drizzle-kit still reads the
  schema. Majors not taken yet: Vite 8, TypeScript 7, koffi 3, sherpa-onnx 2,
  @fastify/cors 11. **sharp 0.35.5 added 2026-11-11** for smaller manga
  pictures (`compress.ts`); it brought no advisory. **Three moderate ones
  under `@fastify/static` cleared the same day**, by overrides rather than
  its 10.1.10, which also reworks path authorization: `@fastify/static` is
  pinned at 10.1.7, and the root `overrides` give it glob 14.0.3 (the first
  fixed is 14.0.2), minimatch 11.0.3 (11.0.1) and minimatch's new
  dependency `@isaacs/nonrecursive-glob-match` at 1.0.3. Each the oldest
  fixed release at least two weeks old, since the newest were days old. The
  glob code was never reachable here anyway: 10.1.7 globs only with
  `wildcard: false`, and the app registers it with the default. `npm ls`
  calls glob "invalid" (outside `^13`), as it does the esbuild override.
  **npm 11 does not apply an override added after the lockfile exists**,
  not even with the entries deleted or the parent reinstalled (reproduced in
  a scratch project): only a fresh lockfile does. So the entries were built
  in a scratch project with the overrides and spliced into this one, and a
  later `npm install` keeps them. Deleting entries by hand is how glob,
  minimatch and path-scurry briefly vanished from `node_modules` altogether,
  with the server still running on its loaded copies; check `npm ls` after.
  **Taken 2026-11-28**: fastify 5.12.8 (a medium advisory,
  GHSA-3qgw-9275-xf8w, a crash through `handlerTimeout` on a streaming reply,
  which this app never sets) and vite 6.4.6, by `npm update` within their
  ranges, so the overrides above stayed as they were. **Taken
  2026-12-22**: the overrides are now glob 14.0.6, minimatch 11.0.10 (11.0.5
  and 11.0.6 to 11.0.9 each have an advisory of their own) and
  nonrecursive-glob-match 1.1.0, with ws 8.23.0 and semver 6.3.2 and 7.8.6
  spliced into the lock the same way. sharp 0.35.6 is old enough now and was
  left: it fixes no advisory, and the running app holds its DLL. `npm audit`
  reports none.
- **Never run `drizzle-kit generate`.** Snapshots stop at `0007`; every later
  migration was written by hand, so it compares against a months-old schema and
  writes a migration re-creating tables that exist. Migrations are written by
  hand, with an increasing `when` (see the memory note). **Nor `drizzle-kit
  push`**, which rewrites the database to match `schema.ts` directly and can
  drop columns. Both were npm scripts (`generate`, and `migrate` for push) and
  were removed on 2026-10-27; the app applies its migrations at boot.

- **Never commit real data.** `data/`, `*.db`, `.env`, `agent.config.json`,
  `features.json`, `modules/` (installed packages, **not** `packages/modules/`,
  which ships), `modules.json`, the avatar and `logs/` are gitignored. The database is
  personal; treat it as such. `npm run publish-check` is the gate — run it
  before any push, and never loosen a rule to make it pass.

  Two things it exists to catch, both of which had already happened:
  `.claude/settings.local.json` was covered only by a *global* gitignore, which
  does not survive a clone; and the models rule named a path that stopped being
  true when the folder moved, which would have put 150MB of binaries in the
  first public commit. An ignore rule that silently stops matching looks exactly
  like one that is working.
- The agent is read-only about the system, **with one deliberate exception**. It
  observes windows and processes; it does not close, kill, or manipulate them.
  The blueprints package's agent half breaks that rule on purpose:
  `packages/modules/blueprints/agent/keys.ts` presses keys and `machine.ts`
  opens a site, presses a media key or starts a game, for a blueprint and so
  for a voice command. It is the most dangerous code here: a mis-heard phrase
  does not write a wrong row, it presses keys into whatever window has focus.
  Keep its guards intact (both files say what they are). It began as
  `voice/agent/actions.ts`, decided 2026-08-06, and moved when voice's commands
  became blueprints (2026-10-29); voice presses nothing now. Do not add another
  such file without the same care. Registering hotkeys only listens, and is
  core's (`agent/src/hotkeys.ts`).
- Prefer boring, debuggable code. This app has one user and needs to survive
  being ignored for six months and then edited again.

## Lessons that apply everywhere

Each was learned in one place and would bite in any other. The rule is here;
the story is in the file named.

### What the app is for

- **A number on screen that may be stale says how old it is.** A stale value
  shown as fact is the failure this app is built against: the weather's age, a
  friend's status decaying to *unknown*, "890 of 891 · 1 put away", a failed
  fetch kept beside the reading it could not replace.
- **A control that cannot work says why**, disabled with the reason, rather
  than failing when pressed or silently doing nothing (Restart, Check for
  updates, the `EVERYTHING_FEATURES` lock, a gauge's −).
- **When a decision about reminders, tasks, habits or the attention sensor is
  ambiguous, favour the one that makes nudges land at better moments.** In-game
  never yields to anything but a passed deadline; going quiet outranks even
  that (server). The manga reader, the vault and the other packages that stand
  on their own are decided on their own terms.
- **What the PC app looks at is the person's choice** (`noticeActivity`, asked
  in onboarding). Anything new that reads the screen, a window or the process
  list obeys it, and the server keeps no window or game name while it is off
  (server: Onboarding).

### Testing in the browser pane

- **A pane that is not drawing measures nothing.** No `requestAnimationFrame`,
  no `ResizeObserver` callbacks (not even the first), no `blur` or `focusout`,
  and CSS transitions stay at their start, so geometry reads as the start of a
  slide while the inline style says the end. Use `setTimeout`; snap a
  transition with `transition: none` and a reflow before believing a
  measurement. `visibilityState` reads `hidden` for ever. Scroll events need
  dispatching by hand. (web: Getting to a particular setting, Tapping the
  number; weather's graph.)
- **A hidden pane lays out no manga pages**, so scroll mode cannot be tested
  there; pages mode can, at 375×812. Reproduce a reader bug before fixing it
  (manga).
- **Block writes before driving anything that records**: opening the reader in
  the pane marks chapters read, and a faked `ok` is then re-sent by the
  reading log later (manga).
- **The pane refuses external-protocol launches, service workers and the
  clipboard**, which look exactly like a broken button. Say "not verified" for
  those rather than claiming them (web, blueprints).
- **Never test against the running app's real data with a write that
  replaces.** One fabricated friend pruned a 163-strong list (integrations);
  `smoke` and the other suites use their own database and `DATA_DIR`.

### Code

- **A route decision is made on `routePath(request)`, never on `request.url`**:
  `/%61pi/tasks` is `/api/tasks` to the router and was not to the auth check
  (server: Holes found by auditing).
- **A path from a request goes through `insideOf`** as well as its own pattern;
  **no path or value goes into a shell's command text** (`launch-script.ts`
  passes them in the environment); **HTML built by hand escapes `& < > " '`**;
  **a secret is sent with `apiSecretRequest`**, which has no cache and no
  outbox (server: code scanning).
- **A fetch of an address somebody typed refuses private addresses** at the
  lookup, through `isPrivateAddress` (calendar links, FlareSolverr).
- **Every store is written with `writeFileAtomic`**, which retries the renames
  OneDrive refuses. A typed store refuses a damaged file rather than reading
  it as empty; only a cache may treat it as empty (trips, weather).
- **A nudge is raised with `raiseNudge(kind, …)`**, never a bare insert, and a
  package registers each kind it raises with `provideNudgeKind`, handing over
  its own switch if it has one, so Settings → Notifications can count it and
  switch it off (server: Every kind of notification).
- **More than one agent may report.** What you are doing is the combination
  of every fresh device's report (`attention-devices.ts`), never one report
  alone: a game on any of them holds nudges, and a device that cannot show a
  popup is handed none (server: More than one agent).
- **The agent's code must run on plain Node** (the Linux app has no tsx): no
  constructor parameter properties, and a type imported with `type`. The
  agent's tsconfig refuses both, and `linux-check` imports the Linux path with
  `koffi` refused (agent: Linux).
- **A route an agent calls on a timer passes `config: { announce: false }`**
  and announces its own scope, or every open screen refetches on that timer
  (server: Live updates).
- **`useAsync`'s `loading` means nothing to show yet, never "refreshing"**;
  a screen that swaps itself for a spinner on reload loses its scroll (server:
  Live updates).
- **Hooks never follow an early return** (React error #310), and **a component
  is never declared inside another's render** (web: Tapping the number).
- **Importing any part of a module pulls the whole module into the chunk.**
  What a lazy panel or a check needs lives in a small file with no imports
  (`presence.ts`, `shelf.ts`, `chapter-nav.ts`), which `*-check` can then
  assert directly (web: the side column).
- **Core never imports a package, not even a type; a package never imports
  another.** They meet through a port core holds (`push-port.ts`,
  `spoken-port.ts`), or over HTTP on loopback. **The PWA never imports
  `@everything/shared`'s entry point**, which pulls in zod.
- **A boolean from a SQLite row is a `number` in `api.ts`**; `=== true` on it
  is always false.
- **A conditional spread does not override**: pull the field out of the
  spread (Typechecking, below).
- **An undefined CSS custom property makes the whole declaration invalid**, so
  a missing `--x` is no background at all; `make-icons.mjs` refuses one.
- **A field in a `.row` is as wide as the row unless told otherwise**: every
  `input`, `select` and `textarea` gets `width: 100%`, which squeezes the text
  beside it to a letter a line (a checkbox did it, then a trip's place
  dropdown on an iPhone). Core now gives `.row > select` its own width and
  `.row > .grow` a six-character floor; a text input in a row still needs
  `grow` or a width. After changing a row, run the squeeze sweep at 375px
  (web: A row never squeezes its words).
- **A `.btn` never wraps its words, so a `.row` of buttons that cannot wrap
  makes the page wider than a phone**, and the page can then be pushed
  sideways. Give such a row somewhere to go (`flex-wrap`, or a group that
  stacks), and check `document.documentElement.scrollWidth` at 375 after
  adding a button to one (manga: the skip at the end of a chapter).
- **WebKit gives a `<button>` `align-items: flex-start`**; a button used as a
  flex container states `align-items: stretch` (manga: the library tiles).
- **A container query styles descendants, never the container itself**, and a
  nested one names its container (web: Both columns; notes: layout).
- **Paths come from `paths.ts` or the source file's own location**, never
  from the working directory or `..` counted by hand: Task Scheduler starts in
  `System32`, and three hand-counted paths each pointed at the wrong folder.
- **A `.gitignore` pattern with no leading slash matches at any depth**:
  `modules/` hid `packages/modules/` (server: packages).
- **Nothing runs on a timer without a reason**: refresh on read where it can,
  else one `setTimeout` to the next thing due, `unref`ed and cleared on close
  (Leanness; trips, calendar and blueprints each have the one timer).
- **Untrusted formats are read by hand-rolled code**, not a dependency in the
  path of the input (zip, PNG, ICS, CSV), and every download is checked
  against its publisher's SHA-256 before use.

### Windows and the scripts

- **Every `.ps1` carries a UTF-8 byte-order mark**, and no control byte but
  tab, LF and CRLF; `publish-check` refuses both (scripts: Nothing to install
  first; Its own window).
- **Under redirection, PowerShell 5.1 turns a native program's stderr into
  errors**, which `$ErrorActionPreference = 'Stop'` makes fatal. npm goes
  through `Invoke-Npm` in `start.ps1` (agent: the tray icon).
- **A child that must outlive its parent is `cmd /c start /b "" …`**.
  `detached: true` stops PowerShell running at all, and a plain spawn dies with
  the parent. Log with PowerShell's own `*>>`, never `>>` on the cmd line
  (agent: the tray icon).
- **`*>>` onto a log another PowerShell has open runs nothing at all**, and cmd
  still says 0. Launch scripts through `shared/src/launch.ts`, which picks a log
  that is free (agent: the tray icon).
- **Match a process to this checkout by `<folder>\`, with the separator**, or a
  folder whose name extends this one's is taken for it (scripts: Its own
  window).
- **`start.ps1` keeps one run of logs back** (`server.prev.log`). Copy the log
  before restarting twice while investigating anything (manga: the reading
  log).
- **Start or restart the app outside Claude's shell** (`stop.ps1
  -KeepSuwayomi`, then `explorer.exe` on `Blue Everything.cmd`), or a Claude
  update kills it.

## Running it on this PC

Three double-clickable files in the repo root, because you should never need a
terminal to use your own app:

| File | Does |
| --- | --- |
| `Blue Everything.cmd` | Installs deps on first run, rebuilds the PWA if stale, starts both services, opens the app window. Double-clicking again just re-opens it. |
| `Stop Blue Everything.cmd` | Stops both. |
| `Create Desktop Icon.cmd` | Desktop + Start Menu shortcut with the app icon. |
| `Start Automatically.cmd` | Toggles the logon Scheduled Task on or off. |

Underneath they are `scripts\start.ps1 -Open`, `stop.ps1`,
`create-shortcut.ps1`, and `install-autostart.ps1 -Toggle`.

## Running the parts individually

```bash
npm run build -w @everything/web       # build the PWA; the server serves it from dist/
npm run dev -w @everything/server      # server on :8787, migrations applied on boot
npm run agent -w @everything/agent     # the Windows agent — needs the server up

npm run dev -w @everything/web         # PWA with hot reload, proxying /api to :8787

npm run doctor -w @everything/agent    # verify the Win32 layer is healthy
npm run bench -w @everything/agent     # what one poll costs
npm run tray-try -w @everything/agent  # show the tray icon, without running the agent
npm run tray-check -w @everything/agent  # a script runs whatever has its log, and the icon returns if a restart fails
npm run overlay-try -w @everything/agent   # show the popup — core, so it survives deleting voice
npm run sound-try -w @everything/agent     # hear the generated notification tones
npm run popup-check -w @everything/agent   # prove the popup stays up and goes when it should
npm run sensor -w @everything/agent    # live attention readout; --seconds N to bound it
npm run smoke -w @everything/server    # end-to-end proof the nudge engine holds and releases
npm run instance-check -w @everything/server  # a guest copy keeps to its folder, trusts no one, and only asks the host

npm run voice-setup -w @everything/agent   # fetch the models if missing; is the mic live?
npm run voice-try   -w @everything/agent   # prove the recognisers, without saying anything
npm run voice-listen -w @everything/agent  # drive the live listener with synthesised speech
npm run voice-enrol -w @everything/agent   # teach it your voice — say the wake word ten times
npm run voice-check -w @everything/server  # prove the phrase matcher, in memory
npm run wake-falsing -w @everything/agent  # how often ordinary conversation wakes it
npm run pair -w @everything/server -- "Device name" phone   # mint a bearer token, shown once

npm run notes-check -w @everything/server  # the Markdown parser, wiki-links, tags, folders
npm run archive-check -w @everything/server  # deleting a chapter from the Local collection, and what brings it back
npm run integrations-check -w @everything/server  # the categoriser, the Takeout reader, the coursework rules

npm run features         # what is switched on, and what is actually on disk
npm run features-check   # prove each one can be switched off and deleted
npm run modules-check -w @everything/server  # the zip reader, and installing a package
npm run publish-check    # is this repo safe to make public?
npm run typecheck        # all three TypeScript packages, server included
npm run checks           # every suite above that needs no hardware or network
```

The voice CLIs live inside the package (`packages/modules/voice/agent/cli/`), so they stop
existing when it does. That is correct: `npm run voice-setup` failing on an
install with no voice is a better answer than a setup script for a feature that
is not there.

The agent reads `packages/agent/agent.config.json` (gitignored — it holds this
machine's bearer token), or `EVERYTHING_SERVER_URL` / `EVERYTHING_TOKEN`.

Add games without editing source via `extraGames` in that file, or
`EVERYTHING_EXTRA_GAMES=starfield.exe,foo.exe`. Anything that grabs exclusive
fullscreen is already treated as a game; the list is for the ones that don't.

### Testing stopping points without playing a game

Set `EVERYTHING_EXTRA_GAMES=notepad.exe` and open and close Notepad. Opening it
reads as `in-game`, closing it fires a `prime` stopping point.

Note that idle time is real: if nothing touches the keyboard for 5 minutes the
state becomes `away` and *nothing* fires, which will look like a bug when it
isn't. A synthetic zero-pixel `mouse_event` resets the idle timer if a test
needs to look present.

## Attention model

`packages/agent/src/attention.ts` classifies each moment as `free`, `in-game`,
`focused`, or `away`, and emits a `stopping-point` event on the transitions that
matter. Ranked `prime` (a match just ended, back from a break) or `decent` (done
with a call or video) so a queue can wait for a good break instead of spending
itself on a mediocre one.

Game detection lives in `packages/agent/src/games.ts`. The launcher list matters
as much as the game list: `LeagueClientUx.exe` is the lobby — the *best* time to
interrupt — while `League of Legends.exe` is a live match. Unrecognised apps that
grab exclusive fullscreen fire `unknown-fullscreen-app` so the list can grow.
