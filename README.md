# Blue Everything

A personal app for one person, one Windows PC and one phone: the things used
every day, in one place. Tasks and habits, notes, a manga reader, a password
vault, a calendar, trips, weather, blueprints, voice commands, and connections
to Spotify, Steam, Discord and the rest.

The core, and the one part that can't be switched off, is an
**interruption-aware nudge engine**. It knows what you are doing on Windows,
holds a reminder while you are mid-match, and delivers it at the next natural
break. Everything else is a package you can switch off or delete. Being watched
is a choice too: setup asks whether the PC app may notice which window is in
front, and with that off, reminders arrive whenever you are at the PC.

Built for one user. There is no multi-tenancy, no accounts and no sign-up flow,
and there is not going to be. If you want to run it, you run your own copy.

```
Windows agent  ──┐
 · attention sensor │
 · popups and tray  ├──►  Fastify + SQLite  ◄── Tailscale ── phone PWA
 · voice listener  ─┘      (runs on your PC)         · web push
                           · tasks/habits/notes      · quick capture
                           · nudge queue
```

## Pick what you actually want

Only the nudge engine is always there. Everything else is optional:

| | What it does |
| --- | --- |
| **on** | the default for everything that ships |
| **off** | routes unmounted, tab hidden, the agent never loads it |
| **deleted** | remove the folder; the app boots and reports it as not installed |

**Settings → Packages** lists them — the password vault, voice, app
integrations, phone push, weather, trips, calendar, manga, the code screen and blueprints, each in `packages/modules/<name>/`
— with a switch, its size and a Remove button. A change takes a restart, and
the screen has the button for it. Habits, notes and time tracking can be
switched off but not deleted: the Dashboard uses them.

The same switches are in `features.json` and `modules.json` (per-install, and
gitignored), and `npm run features-check` proves each package can be switched
off and deleted without breaking the build.

## Running it

**You need:** Windows 10 or 11, 64-bit, and an internet connection the first
time. Nothing else — don't install Node.js or Java: the app keeps its own
copies inside its folder and never uses ones installed on the PC.

**Easiest:** download the zip from the
[releases page](https://github.com/blue91321/Blue-Everything-App/releases/latest),
unzip it anywhere, and double-click **`Blue Everything.cmd`**. `START HERE.txt`
in the folder says the same, with the manga steps.

**Or with git:**

```bash
git clone https://github.com/blue91321/Blue-Everything-App.git
```

then double-click `Blue Everything.cmd` in the folder. The first run downloads
Node.js into `runtime\node` and installs dependencies, a few minutes once.

Either way it opens in its own window, with an icon in the tray under the `^`
arrow. **`Create Desktop Icon.cmd`** adds a shortcut, **`Start
Automatically.cmd`** starts it at logon, and **`Stop Blue Everything.cmd`**
stops it, as does **Stop** on the tray icon.

Everything lives in the folder: your database is in `packages\server\data`,
and is never committed or uploaded.

### Manga, if you want it

Open **Manga** and press **Set up manga**. It downloads Suwayomi — the program
that finds and serves chapters — and the Java 21 it needs, about 210 MB once,
into the app's folder, and starts it. Then press **Manage extensions** and add a
source or two. Don't download Suwayomi or Java yourself; if you already run
Suwayomi, "Use a Suwayomi you already have" on the same card takes its `.jar`.

### Updating

Double-click **`Update Blue Everything.cmd`**, or use **Settings → Packages →
Check for updates**. Either way:

- your database, settings, installed packages and the agent's token are backed
  up to `backups\` first (the last five are kept), and are never replaced;
- a git clone is updated with `git pull`, and refuses rather than pulling over
  files you have changed;
- an unzipped release downloads the new zip and replaces only the files the app
  ships, removing any the new version no longer includes.

Updates only ever happen when you ask. The app never checks on its own.

### The phone

The PWA installs from the server over Tailscale. iOS requires a **secure
context** for service workers and push, so a plain tailnet IP will not do:

```bash
tailscale serve --bg 8787
```

That publishes it at `https://<machine>.<tailnet>.ts.net` with a real
certificate, which iOS accepts. `serve` keeps it inside your tailnet; `funnel`
would expose it to the internet, which this app should never use.

### Voice, if you want it

Recognition is local, through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).
Its models are about 100MB of third-party files and are **not in git**: they
download by themselves the first time you switch voice on, and the Voice screen
shows the progress. To fetch them ahead of time, or to check the microphone:

```bash
npm run voice-setup -w @everything/agent
```

Voice is off by default — it is the only feature that holds a microphone open,
so it should be something you switched on rather than something you find
already running.

## Working on the code

[ARCHITECTURE.md](ARCHITECTURE.md) is the map: where everything is, how a
nudge travels from the agent to your screen, and the few rules the code keeps.
Each package has a short README of its own.

Each risky subsystem has a script that proves it, because the failures here are
quiet ones. These run on every push, and you can run them yourself:

```bash
npm run typecheck        # server, agent and web
npm run checks           # every suite that needs no hardware or network
npm run features-check   # each package can still be switched off and deleted
npm run doctor -w @everything/agent   # the Win32 layer
npm run bench  -w @everything/agent   # what one poll costs
```

## Leanness

This runs forever on a gaming PC, so cost is a measured constraint.

| | Naive | Here |
| --- | --- | --- |
| Resident memory | 150–250MB (Electron) | **55MB**, about 120MB with voice on |
| DB rows/day | ~43,000 | **~1,500** |
| CPU | 0.26% of a core | **~0.002%** typical |

Voice is the one thing that breaks this budget, and it does so in bursts: the
wake word listener costs about 50MB while voice is on, and the command
recogniser adds about 155MB from a wake word until ten minutes after the last
command. Switching voice off gives all of it back; deleting it gives back the
disk too. That trade is the reason the feature switches exist.

## Make it yours

**Settings → General** picks the theme (dark by default), one of eight accent
colours, and the app mark — a pause glyph, circle, triangle, square, or your own
picture. The accent applies to the icon too, so the tab, the taskbar and your
phone's home screen all match the app.

Icons are rendered per request rather than built, which is what lets them follow
the setting; a static file would keep showing whatever was current when the app
was built. The Windows shortcut icon is the exception — it is a real file the
shell reads, so `npm run icons -w @everything/web -- --accent green --shape
triangle` rebuilds it to match.

## Your data stays yours

`data/`, `*.db`, `.env`, `agent.config.json`, `features.json`, the avatar and
`logs/` are all gitignored. Before pushing anything anywhere:

```bash
npm run publish-check
```

It asks git whether the sensitive paths are genuinely ignored — rather than
re-reading `.gitignore` — refuses to pass on a tracked database or key, and
warns about personal identifiers such as tailnet hostnames and real email
addresses. It runs with no dependencies, so it works on a fresh clone.

Audio never leaves the agent process. There is deliberately no endpoint that
accepts a recording, nothing is written to disk, and nothing is logged but text.

## Licence

[MIT](LICENSE). Take it, change it, build on it — just keep the copyright
notice. No warranty: it reads your window titles and holds your passwords, so
satisfy yourself it does what you want before trusting it with either.
