# The agent (packages/agent): Windows, and Linux

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

Popups and sounds, the tray icon, closing the window, the games list the attention model reads, and running on Linux.

### Popups and sounds

`popup.ts` owns the one overlay window; `sound.ts` makes the noises. Both are
**core**, and everything with something to say goes through them.

The overlay started inside `features/voice/`, which made it deletable along with
the microphone and — much worse — meant **nudges could not use it**. A nudge is
delivered at a stopping point, which very often means the instant a match ends
with a game still holding the screen. A Windows toast raised then is a toast you
may never see, so the app spent all that effort picking the right moment and
then announced it somewhere invisible. The overlay draws above exclusive
fullscreen; that is the whole reason it exists.

**The Windows toast is gone.** It was raised alongside the popup on the
reasoning that the two fail in opposite ways — the overlay gets *noticed*, above
an exclusive-fullscreen game, while the toast *persists* in the Action Centre.
What killed it is what one costs: there is no WinRT binding here, so every
notification spawned PowerShell — a process and a few hundred milliseconds, for
the half you were less likely to look at. `notify.ts`, `toast.ps1` and
`npm run toast` went with it.

What is genuinely lost is the Action Centre entry: a nudge you miss is now
missed rather than waiting in a list. The queue still holds it, and an
undelivered nudge is on the Dashboard either way.

**The popup wears the app's accent, and did not.** `COLOR.accent` was
`#ffb454` hard-coded — amber, the default — so every popup title came up orange
whatever the Settings screen said, and the one window that draws above a
fullscreen game was the one place the app did not look like itself.

The colour rides the **attention heartbeat** rather than the voice config, for
the reason `soundEnabled` does: the popup is core, an install with the voice
package deleted still raises nudges through it, and that is the only request the
agent always makes. Applied every heartbeat, so picking a colour reaches the
overlay without restarting the agent.

The **dark** value always, since the overlay has one background and it is the
dark one — the light-theme variants are the pair darkened to carry white text.

`accentFromHex` is split out from `setAccent` purely so it can be asserted:
**GDI wants `0x00BBGGRR`**, so a byte-order slip does not throw, it draws blue as
orange — which is the bug being fixed, and would be a poor thing to reintroduce
inside the fix. `popup-check` covers all eight accents, a missing `#`, capitals,
and that no two collide.

`overlay-try` reads the accent from the server too. Without that the diagnostic
would be the last place still showing amber, and would "prove" a bug that had
been fixed.

**The popup reads as a conversation.** Within one exchange each turn is appended
rather than replacing the last, and the window grows — measured at 76px for a
bare "Listening…" up to 164px for a wake, a command, a reply and a follow-up.
What you said is right-aligned and what it did is left-aligned, so the two are
distinguishable without a "you said" prefix eating the width of a 380px window.
A fresh wake word calls `show` and starts over; that is the reset, and it is
deliberate rather than a timer.

**It has a ✕.** Every other way out was a timer, Escape, or clicking somewhere
that is not a choice — none of them *visible*, so a popup that had stayed up
looked like something to wait out. It is the one control here that needs an `x`
as well as a `y` in the hit test: choice rows span the full width, so testing
height alone was enough until something sat in a corner.

**The pointer over it is the hand** (2026-11-03), since a click anywhere picks
a choice or closes it. The window class had no cursor, which tells Windows
nothing, so the pointer kept the "app starting" spinner from the agent's
launch: that feedback ends when a thread calls `GetMessage`, and this one only
ever peeks. It read as the popup still loading.

**`show({forMs: 0})` means "stay up"; `hide(0)` means "hide now".** They are
opposites and they briefly shared a code path, which drew the "Listening…"
popup and hid it in the same frame. The symptom was not a missing popup — it
was *apparent latency*: the wake sound played instantly, nothing appeared, and
the first visible popup was the result one a second later, so the fast path
looked like the slow one. `npm run popup-check -w @everything/agent` asserts the
timing against `visible()`, because "did that window flash for one frame" is not
something anyone can check by eye.

The window itself is not a latency cost and never was: **2ms median to show,
6ms worst, 2ms to create at boot** — measured, when this was suspected. Anything
that looks like popup lag is somewhere else.

There is exactly one popup instance. Two owners would eventually both be
visible, or would fight over the hide timer and leave a window up forever — so
the lifecycle lives in `popup.ts` and callers pass content. Voice claims only
the click handler, being the only thing that offers a choice. It is created at
startup rather than on first use: ~3ms, and the alternative is paying it exactly
when somebody is waiting to see whether the wake word worked.

**The sounds are generated, not shipped** — the same reasoning that has the app
icons drawn by `make-icons.mjs` rather than committed. A WAV header is 44 bytes
of arithmetic and a sine is one line, so binaries in git would buy nothing.
Each tone fades in and out over a few milliseconds, which is not decoration: a
sine cut off mid-cycle clicks, and on a 70ms blip the click is most of what you
hear. `npm run sound-try -w @everything/agent` plays them.

They go out through `PlaySoundW` from winmm — the library `mic.ts` already loads
— rather than PowerShell like `notify.ts` does. A toast is rare and can afford
a few hundred milliseconds to spawn a process; a sound accompanies the wake word,
where a few hundred milliseconds is the entire point missed.

**Which tone goes with which moment is a setting.** Four moments — a nudge
arriving, voice starting to listen, a command working, a command missed — each
pointed at a name from a palette of nine (`rise`, `chime`, `arrive`, `sink`,
`knock`, `soft`, `blip`, `fall`, `none`).

A named list rather than a synth editor: what anybody wants from "customise the
tones" is for the wake sound to be distinguishable from the nudge sound and for
neither to be irritating, which is a choice between options rather than a design
task. Empty means "the default for that moment" rather than storing the default
name, so changing `DEFAULT_TONE` later reaches installs that never touched it.
The WAVs are cached by *tone*, not by event, so two moments set to the same tone
share one file. An unknown name falls back to the default rather than to
silence.

### Picking a tone plays it

A dropdown of nine words is not a choice anybody can make — `knock` and `blip`
are not self-describing — and for a while the only way to tell them apart was
`npm run sound-try -w @everything/agent -- --tones`, which is exactly the "open
a terminal to change a setting" friction the three double-clickable files exist
to remove.

**The browser cannot ask the agent to play one.** The agent holds no inbound
connection; it polls. A preview routed through the attention heartbeat would
land five to fifteen seconds after the click, and from the phone — where the
setting is equally editable — it would never land at all.

So the *server* renders the WAV and the browser plays it, from
`/sounds/<tone>.wav`. Measured at **6ms** from selecting a tone to the bytes
arriving.

That is why `TONES`, the palette and the WAV encoder now live in
`packages/shared/src/sound.ts` rather than in the agent that plays them: both
the server and the agent have to reach them. The agent keeps the part that is
genuinely about this machine — winmm, the temp file, and which tone each event
currently points at.

**The gain is not tidiness, it is that the preview cannot lie.** The obvious
alternative was a Web Audio approximation in the PWA, and its failure mode is
the worst available: a preview that sounds nearly like what interrupts you, with
nothing to catch the drift. This project already fails a build over `ACCENT_HEX`
drifting from `styles.css`. Both sides call the same `wav()` over the same
table, and the agent's temp files were compared byte-for-byte against the
route's responses for all eight audible tones — identical.

Two details:

- **It is outside `/api/`, like the icons and the manifest.** `auth.ts` protects
  exactly that prefix, and an `<audio>` element sends no bearer token — under
  `/api/` this would 401 in a way whose only symptom is silence. Nothing is
  exposed: a tone is a sine computed from nine numbers.
- **`none` answers 204, not a zero-length WAV.** An empty audio file is
  something every browser is entitled to call broken, and the console error
  would be the only feedback from choosing "silent". The picker does not ask for
  it anyway; the route is honest regardless.

The tone is played *before* the save returns, for the same reason the accent
swatches apply their colour before theirs: you are choosing by listening, and a
round trip in front of that is the one latency that cannot be spent.

`soundEnabled` rides on the **attention** heartbeat, not the voice one, because
popups are core: an install with `features/voice` deleted still raises nudges,
and that is the only request the agent always makes. On by default, unlike
voice — it attaches to something you already asked to be told about rather than
opening a device — but a noise you cannot switch off is the fastest way to make
someone switch the whole app off instead.

### The tray icon

`packages/agent/src/tray.ts` puts Blue Everything in the notification area —
under the `^` arrow, with the other background apps. Left-click opens the app;
right-click offers **Open**, **Restart** and **Stop**.

**Every server on this PC is under this one icon.** With friends' copies, the
menu lists each under *Friends' copies*, ticked while running, as **Stop
sam** or **Start sam** (`TrayCopies`), and Restart and Stop read *everything*,
which they already were. The list is the People route, asked as the menu
opens; the menu waits up to 1.5s for it, so it is current without a timer.
Copies never had icons of their own; this is where they are run from now.

**The icon is the claim that the app is running, so Stop takes Suwayomi with
it.** Suwayomi is started by the server and stopped by its `onClose` hook — but
`stop.ps1` force-kills the server, so that hook never ran and the JVM carried on
serving manga sources with no icon anywhere. `stop.ps1` now stops anything whose
command line names this checkout and "suwayomi" and is a Java or CEF helper
process (the JVM, rooted in our data folder, and its helpers), which leaves a
Suwayomi you run yourself alone. Restart passes `-KeepSuwayomi`: the icon is
back in seconds and the server adopts the JVM on its port rather than paying
most of a minute to start another. Suwayomi's own tray icon and its
open-a-browser-on-launch are both switched off at launch, so the one icon is the
only one.

**And when the icon goes, the app goes.** The icon belongs to the agent, so an
agent that has stopped, crashed or been killed means the server is running with
nothing on screen admitting it. A server started by `start.ps1`
(`EXIT_WITHOUT_AGENT`, set there and nowhere else) closes itself after 90s
without a word from the agent, and its `onClose` hooks stop Suwayomi — passing
the port, so a JVM adopted after a restart and not yet asked anything still
goes. `npm run dev`, `smoke` and a server on a VPS leave the switch off and run
as they always have. `agent-watch.ts` has the rest; two things there matter:

- **The signal is `POST /api/agent/alive` every 20s, not the attention
  heartbeat.** After an ordinary server error the agent goes quiet for five
  minutes by design (`BACKOFF_MAX_MS`), which would have read as the icon being
  gone. The check-in writes nothing and is not announced. The heartbeat still
  counts, so an agent from before the check-in keeps a newer server up.
- **Sleep is not absence.** Nothing runs while the PC sleeps, so on waking the
  last check-in is hours old. A watch tick arriving far later than due means the
  machine was suspended, and the agent gets a fresh window instead of the app
  shutting itself down the moment the PC wakes.
- **`forceCloseConnections: true`, or the close never finishes.** Fastify runs
  `onClose` hooks only after in-flight requests end, and the event stream never
  ends: every open app window holds one. The first live test stopped listening
  and then sat there, process alive and Suwayomi still up, because the hook
  that stops it was waiting on a browser tab. Connections are cut on close now,
  and the shutdown is bounded at 15s on top, since a close that hangs leaves
  exactly the iconless process this exists to prevent.

This changes what the Voice screen's **Start it** is for on this PC: it now
brings the agent back within the ninety seconds before the server follows it,
rather than into a server that would have waited indefinitely.
`npm run tray-try -w @everything/agent` shows it without starting the agent.

It exists because both services run hidden, so the app had nowhere to be
*found*: two anonymous `node.exe` processes and a `.cmd` file in a folder you
had to remember the path to.

**This is not the tray Electron was rejected for.** That comparison was
150–250MB to draw an icon. `Shell_NotifyIconW` is four calls and a 976-byte
struct, and Windows owns the pixels — the same reasoning that let `overlay.ts`
draw a real window without a browser engine, with less to justify because this
draws nothing.

The agent hosts it rather than the server, and that is load-bearing: the server
ships a Dockerfile and is meant to move to a VPS. Win32 code in
it would end that. The agent is already the Windows-side process and already
owns every `koffi` binding here.

Three things there are easy to get wrong:

- **The menu items shell out through `cmd /c start`, and that form is not
  optional.** Two requirements pull against each other, and only it satisfies
  both — measured, after the obvious version shipped doing nothing at all:

  | launched as | runs? | survives the parent being killed? |
  | --- | --- | --- |
  | `spawn('powershell.exe', …)` | yes | **no** |
  | …plus `detached: true` | **no** | — |
  | `cmd /c start /b "" powershell.exe …` | yes | yes |

  The child must outlive its parent, because `stop.ps1` kills every Node
  process whose command line names this project — including the agent whose menu was
  just clicked. But `detached: true` on Windows means `DETACHED_PROCESS`, and
  `powershell.exe` needs a console host: with no console it exits instantly
  without running a line. `start` has the command processor create the process
  and cmd then exits, so what runs belongs to nobody and has a console of its
  own. `restart.ps1` exists for the same reason: the sequencing has to survive
  the process that asked for it.
- **A menu item that fails has to say so.** The first version used
  `stdio: 'ignore'` and no logging, which is why the above was invisible: a
  broken launch and an unclicked menu item look identical. Output goes to
  `logs\tray.log` — via PowerShell's own `*>>`, not a `>>` on the cmd line,
  because `start /b` hands the new process cmd's handles and cmd's were
  `ignore`, so a shell redirect there creates the file and captures nothing.
  The icon is also **put back if the launch fails**, since it is taken down
  before restarting and an app with no icon and no explanation is the worst of
  both.
- **`NOTIFYICONDATAW` fails silently when its size is wrong.** `cbSize` is how
  the shell picks which version of the struct it was handed, and a mismatch is
  not an error — it is a `FALSE` return and an icon that never appears. On x64
  the modern layout is 976 bytes.
- **The window must not be message-only.** `HWND_MESSAGE` looks right for a
  window that is never shown, but such a window cannot receive broadcasts — and
  `TaskbarCreated`, which is how the shell says Explorer has restarted and taken
  every tray icon with it, is broadcast. Without it an Explorer crash leaves the
  agent running and unreachable until a reboot.

**A warning on stderr ended a restart halfway.** `start.ps1` runs with
`$ErrorActionPreference = 'Stop'`, and Windows PowerShell 5.1 turns each line a
native program writes to stderr into an error, but only when the output is
redirected. In a console it passes through, so `Blue Everything.cmd` was fine,
while the tray's Restart, which sends everything to `logs\tray.log`, died at
vite's "rendering chunks" on a harmless dynamic-import warning: after the stop,
before any start, so the app was left stopped. npm goes through `Invoke-Npm`
now, which lowers the preference for that call and leaves failure to
`$LASTEXITCODE`. Reproduced both ways under `*>>` before trusting it.

**A log in use stopped a restart before its first line (2026-12-24).** "I tried
restarting but not sure if it restarted... the icon disappeared." `*>>` opens
its file before the script runs and holds it until the script ends, and
PowerShell refuses a second one on it. *Open* had been clicked ten seconds
before and still had `tray.log` (it waits for the window, up to sixteen
seconds), so Restart's PowerShell ended with "being used by another process",
which only Windows' own event log recorded. Two things came of it:

- **The command is `shared/src/launch.ts`**, used by the tray and by the
  server's `launch-script.ts`, which had the same fault on `restart.log`. A log
  in use is passed over for `tray-2.log`, then `tray-3.log`, then none. The
  tray's paths go in the environment now, as the server's did.
- **Still being here is how the tray knows it failed.** The icon was put back
  only on cmd's exit code, and cmd hands PowerShell off and leaves with 0
  whatever happens next. Both scripts end this process, so if it is alive 30s
  later (`LEFT_BEHIND_MS`) the icon goes back.

`npm run tray-check -w @everything/agent` proves both with a made-up script,
never `restart.ps1`. To see what a script launched this way did, look in
Event Viewer under PowerShell (Operational) when its log says nothing.

The message pump is polled like the overlay's, at 250ms rather than 16ms — a
tray click can afford a quarter of a second, and a menu nobody has opened should
not cost 60Hz forever. The two pumps are safe together: `PeekMessageW` with a
null window drains the whole *thread* queue, and `DispatchMessageW` routes each
message to the window procedure it belongs to.

If the icon cannot be created at all the agent logs one line and carries on. A
session with no desktop is not a reason to stop watching for stopping points.

### Closing the window: the tray, or everything

**Settings → General → When you close the app**, also asked in onboarding on a
computer (`Closing.tsx`): keep running in the background (the tray icon, like
Discord or Steam), or close everything with the window. Per copy, in
`data/closing.json` (`closing.ts`). Keep is the default.

**It closes anyway when nothing needs it.** `keeps(side)` lists in words what
needs the background now: voice, reminders (an active habit that reminds, or
an open task with a due time), and on the PC that runs the server, friends'
copies that are running and devices used in the last month. Empty, the window
closing ends it whichever was chosen: a friend here for manga has nothing for a
tray icon to do. The list is on the setting live, as what closing would stop.

**The agent notices and acts** (`packages/agent/src/closing.ts`). The
launcher writes each app window it opens to `logs\app-windows.txt`
(`Save-AppWindows`); a three-second check asks Windows whether those are still
windows, and when the last one goes it asks `/api/closing`. Stopping waits five
seconds (opening it again in that time keeps it), then is the tray's own Stop
(`tray.quit()`). **No popup**, as asked: the choice and what it stops are said
where it is made. On the host, stopping is `stop.ps1`, so friends' copies and
Suwayomi go too, which the list says.

**Not verified live**: closing a window and watching it stop. The rule, the
routes and the defaults are in `instance-check`.

### Games: what counts as one, and what may interrupt it

**None of this runs when the person said no to being watched**
(`noticeActivity`, asked in onboarding, 2026-11-28): `setWatching(false)` stops
the foreground window being read and the process list being scanned, so no game
is recognised or found. See the server's notes, Onboarding.

**Settings → Games.** The nudge engine's most consequential rule lives here —
`in-game` has never been a moment, which is the whole reason this is a nudge
engine rather than a to-do list — and until now that rule had no screen at all.
The game list was a constant in `packages/agent/src/games.ts` plus an
`extraGames` array in a config file on the PC, and an app that grabbed exclusive
fullscreen was written to the agent's console and nowhere else.

**No game names ship onto the list.** A row means "this ran here" — anything
else is a catalogue of titles you may not have installed, which buries the two
you do. The built-in names still exist, in `shared`, purely so a game is
*recognised* the first time it runs; they never create a row.

That distinction is what the deadlock below is really about, and it is worth
stating as a rule: **the agent recognises, the server records.**

#### How a game is found, and why the first answer was wrong

Discovery originally hung off `RUNNING_D3D_FULL_SCREEN`, which is Windows'
*exclusive* fullscreen flag. Most people play **borderless**, which never sets
it — so an entire library was invisible and the only thing ever discovered was
the rare game that grabs the display outright. Reported from real use, and the
sort of bug that looks like nothing happening.

Two signals replaced it, and they answer different halves of the question:

- **The window covers its monitor** — `isFullScreen`, which is geometry rather
  than a Windows flag, so borderless counts and exclusive fullscreen still does.
  A *maximised* window does not, because it stops at the work area, which makes
  this narrower than "a big window". Held for two consecutive snapshots, so a
  transition or an installer flashing up does not get listed.
- **The executable lives in a game library** — `looksLikeGameInstall`, matching
  `steamapps/common`, `Epic Games`, `Riot Games`, `GOG`, `Xbox Games` and the
  rest. This is by far the stronger signal, because it is true whatever shape
  the window is.

**Covering the screen gets it listed; the path is what switches it on.** A
browser at F11 and a film both fill a monitor, so that alone can only ever make
a candidate — while an executable under `steamapps/common` is a game whatever it
looks like, and making somebody tick that would be busywork. Verified live: a
borderless Warframe was found, switched on from its Steam path, and its location
recorded, on a machine where the old check had found nothing at all.

The markers are deliberately unambiguous. `Battle.net/` is the launcher's own
folder rather than where Blizzard games install, and `WindowsApps/` holds every
Store app including Notepad — **a marker that catches non-games is worse than
one that misses games**, because a wrongly detected game silently holds your
reminders back and nobody would think to blame this list for it.

**And the desktop is a window covering its whole monitor.** `explorer.exe` was
listed as having filled the screen within a day of this shipping, which it had:
the shell becomes the foreground window every time you alt-tab out of a game, so
the geometry check was right and the conclusion was absurd. `looksLikeSystemApp`
is the counterpart to the library markers and stops something being a *candidate*
at all — a stronger claim, so the folders in it have to be unambiguous.

The omission that matters there is `WindowsApps/`: every Game Pass title installs
beside Notepad, so excluding it would hide a library to be rid of a text editor.
It is checked in the **agent and the server both** — one stops the shell being
reported, the other stops an older agent putting it back — which are the same
check only while both are right, the arrangement the zip reader's path guard
already uses.

**"Interrupt me during this one" is three-state** — yes, no, and follow the
setting above. The null is the design, not laziness about a boolean: stamping
every row with today's default would look identical on the day it was made and
diverge silently forever after. `push_to_phone` made the same choice for the
same reason, and `gamesAllowInterruption` in `shared` is the one place the three
states become two.

**The most restrictive running game wins.** Being interrupted mid-match is the
exact failure this app exists to prevent, and the cost is asymmetric: a nudge
held back arrives a few minutes later, one let through lands in a fight.

**Resolved by rewriting the state, not by teaching `momentQuality` about games.**
That function is the policy table this project keeps small and testable, and
"which executables count" is not a fact about attention states. `resolveMoment`
turns `in-game` into `free` when the settings allow it and hands that to the
same table.

#### The deadlock, and the fix that was worse than the bug

The agent takes its list from the server so the screen can edit it, and it has
to *suppress* anything the screen unticks — otherwise unticking would do nothing
until a restart.

Written as "watch exactly these", that produced: empty table → agent watching
nothing → nothing detected → table stays empty. It reported itself as
`watching 0 games`.

**The first fix was to seed the table from the built-in list, and it was wrong.**
It cured the deadlock and filled a fresh install's screen with sixteen titles the
machine had never run — a list of games you do not own, which is exactly what
this screen should not be.

So the server **overrides** rather than replaces: `exes` adds names the agent
would not know, `off` removes ones the screen has unticked, and the shipped list
stays where it is as recognition. An empty table now means "nothing has run yet",
which is true, rather than "watch nothing", which was fatal.

Both halves of the version hash matter for the same reason: unticking a *shipped*
game removes nothing from `exes`, so hashing only the watch list would leave the
change never reaching the agent.


#### Some games cannot be started by their own executable

Reported from real use: `"start warframe"` ran `Warframe.x64.exe` and got
**"start warframe from launcher"** back. That is not a Warframe quirk — plenty
of Steam games are a thin binary behind a launcher that expects Steam to have
set the environment up first, so the executable is the wrong thing to run even
though it is exactly what was running when the app saw it.

So a row carries a `launch_url` beside its path, and **the address wins whenever
there is one**. `steam://rungameid/230410` is what the desktop shortcut holds,
and it is what works.

**The app id is not in the path, but it is next to the game.** Steam writes an
`appmanifest_<appid>.acf` per install into the library's `steamapps` folder, and
each one records its `installdir` — which *is* the folder name in the path. So
`steamapps/common/Warframe/…` finds the manifest whose `installdir` is
`Warframe`, and that manifest carries `230410`. The `.acf` is read with a regex
rather than parsed, the same call `zip.ts` makes about its own format: two quoted
strings on a line is all that is needed.

**The agent resolves it, and only for games it sees running** — the same rule the
path already follows, and the same division voice and the Riot reader draw. A row
that predates this gets its address the next time the game runs, or you paste one
in: the Games tab has a field for it, because the address is already sitting in
the properties of a shortcut you have.

**This is the one place the shell is handed a protocol other than http, and the
guard is a shape rather than a scheme.** Voice commands may open `http:` and
`https:` only, precisely so a registered handler is never invoked with an
argument we did not write. `isLaunchUrl` allows `steam://rungameid/<digits>` and
nothing else — no query, no fragment, no second segment — because `steam://` can
also install, uninstall and open pages in its own browser. Checked when the value
is stored, and again by the launcher before the shell sees it: those are two
different claims, and they agree only while both are right.

#### Run it, or see where it lives

Each row carries the executable's full path, read from the PID the monitor is
already tracking — so it costs one call per game per snapshot, only while one is
running, and only until the path is known.

**The path is never taken from the caller.** `POST /api/games/:exe/launch` reads
it from the row, which the agent filled in by watching that executable actually
run here; a route that accepted a path would be a remote "run anything" button
wearing a game's name. Local-only on top of that, and `cmd /c start` with the
game's own folder as the working directory, since plenty of games look for files
beside themselves.

Filling a path in had to bypass the write cache, which is the one non-obvious
part: a row created before paths existed is "recently written", so every
heartbeat carrying its location was skipped and the Run button would never have
appeared — on precisely the rows an upgraded install starts with.

#### It costs nothing per poll

The heartbeat arrives every two to fifteen seconds and names the same
executables every time, so `recordSeen` keeps an in-memory set of what this
process has already written and does nothing for anything seen in the last five
minutes. The steady state — one game running for an hour — is zero queries, not
one per poll, which is the row-per-tick cost the attention log was shaped to
avoid arriving by a different door.

The response carries a **hash of the list**, not the list: a hundred executables
on every poll would be the same waste in bandwidth. The agent fetches
`/api/games/watching` only when the hash moves. Hashed rather than counted, for
the reason the voice vocabulary already learned — swapping one game for another
leaves the count identical.

### Linux (2026-11-29)

Asked for to use the app from a **Steam Frame** (SteamOS on an arm64
Snapdragon; KDE in desktop mode, gamescope in game mode). The app itself needed
nothing for that: it is the web page, over Tailscale. What needed work is the
agent, so a game played on the headset holds reminders the way one on the PC
does.

**One seam, `sense.ts`**, imported by the attention model in place of
`win32.ts`: the same questions, answered by `sense-windows.ts` (re-exports of
`win32.ts` and `audio.ts`) or `sense-linux.ts`, and only the one for this
machine is imported (top-level `await import`). The popup's drawing half is
`display.ts` the same way (`overlay.ts` or `overlay-linux.ts`); `sound.ts`
loads winmm only on Windows; `index.ts` imports the tray and `closing.ts` only
there, and skips voice and blueprints with a line in the log. **`linux-check`
imports the whole Linux path in a child Node that claims to be Linux and
refuses `koffi` and `sherpa-onnx`**, so a static import of either anywhere on
it fails a check rather than the Frame.

What Linux answers, and what it cannot (`sense-linux.ts` says the same):

- **Processes, from `/proc`.** A Proton game runs as `wine64-preloader`, but
  Wine rewrites `argv[0]` to the Windows path, so `pathFromArgv0` turns
  `Z:\home\…\Game.exe` into `/home/…/Game.exe` and the game has the name it
  has on Windows: one row on the Games screen for both machines, and the Steam
  address found from the manifests beside it as on Windows.
- **No window in front.** Wayland gives no app the window list, so there is no
  fullscreen discovery. **Games are found by where they are installed**
  (`libraryGames`, `isLibraryGame`): anything running out of a Steam library's
  `common` folder, except Proton, the Steam Linux Runtime, Steamworks Shared and
  **SteamVR**, whose compositor runs whenever the headset is on and would read
  as a game all day, and except crash handlers and Wine's helpers, which would
  be second rows. Unticking one on the Games screen still wins
  (`mayCountAsGame`). This is Linux only: on Windows the path switches on a
  game the window found, and finding one by path alone would change Windows'
  behaviour.
- **Idle time, usually not.** GNOME's Mutter answers in ms. KDE's
  `GetSessionIdleTime` answers 0 for ever under Wayland (KDE bug 449488), which
  would read as somebody typing for ever, so it is not asked. Unknown is sent as
  `idleUnknown: true` with `idleMs: 0`, and the server reads it as "here while
  awake" (server: More than one agent).
- **Do Not Disturb**: the notification spec's `Inhibited` property (KDE has
  it), once a minute. **Sound**: `pactl list sink-inputs`, and only while idle
  time is known, since all it decides is film or empty room.
- Every outside question is a `gdbus` or `pactl` child in the background
  (`probe`), the tick reading the last answer; three failures and it is never
  asked again, so a KDE machine spawns one `gdbus` a minute and nothing else.
  `steam` and `steamwebhelper` are launchers (`BUILTIN_LAUNCHERS`), so with
  Steam open `/proc` is read every 10s, as Windows snapshots.

**Popups are desktop notifications** (`overlay-linux.ts`, `gdbus` calling
`Notify` with each argument its own argv entry, strings quoted in GVariant's
text form, the body markup-escaped). Kept in the desktop's history: `hide`
does not close one. No choices, no box to type in, no accent. **SteamOS's game
mode and the headset have no notification service**, and a nudge handed to the
Frame there would be marked delivered and shown nowhere. So the agent says on
every heartbeat whether a popup would reach a screen (`popup.canShow`, sent as
`cannotShow`; on Linux `GetServerInformation`, asked at most once a minute and
kept asking, since game mode and the desktop take turns; no answer yet counts
as no), and the server hands such a device nothing (server: More than one
agent). Sounds go to `pw-play`, `paplay` or `aplay`, whichever is on the PATH.

**It runs on plain Node, with no tsx.** tsx is esbuild, a binary per platform,
and the Windows install that builds a release has only Windows'. Node 24 strips
types itself; `scripts/ts-resolve.mjs` (`registerHooks`) adds the one thing it
lacks, trying `x.ts` for an `./x.js` that is not there. Two TypeScript forms
plain Node cannot strip, and **the agent's tsconfig now refuses both**
(`erasableSyntaxOnly`, `verbatimModuleSyntax`): constructor parameter
properties (`ServerClient` had two) and a type imported without `type`
(`shared/src/vault.ts` had one). `@everything/shared` resolves through a
symlink to `packages/shared`, outside `node_modules`, which is the only place
Node will strip a file.

`npm run doctor` says what this machine can see on either platform, and on
Linux waits a moment for the background questions first. `npm run sign-in`
(`cli/sign-in.ts`) is `desktop.ps1`'s code exchange in Node, used by the Linux
script, and writes `agent.config.json` mode 0600.

**Verified**: typecheck, `linux-check` (argv paths, which processes are games,
the Steam lookup from a Linux path, and the import refusal), and the Windows
agent unchanged (`doctor`). **Not verified**: anything on a real Linux machine.
`/proc`, `gdbus`, the notification, `pw-play`, systemd and the Node download
have run nowhere yet; the first `sh blue-everything.sh doctor` on the Frame is
that test.
