# Blueprints (packages/modules/blueprints)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

### Blueprints: boxes and wires that make the app do things

`packages/modules/blueprints/`, asked for as "blueprints like Unreal Engine",
and chosen as *nodes that do things* (the app runs the graph) rather than
nodes that write TypeScript, which would be far harder and far more fragile.
A blueprint starts at a **When** box (red), goes through **Check** boxes that
leave by *yes* or *no*, **Logic** boxes (violet) that decide from more than one
thing, and **Do** boxes that do one thing and carry on. The boxes are
`web/catalogue.ts`; `npm run blueprints-check -w @everything/server` proves the
rules below.

**Values travel as `{words}`, and one kind has a wire: yes or no.** An event
*gives* `{game}`, `{habit}`, `{task}` or `{time}`, a repeat gives `{count}`,
and any text box after it can use them ("Played {game} at {time}"). That was
the only way at first, on the grounds that one idea is easier than two. A logic
gate changed it (2026-10-29): AND over two checks needs both answers at once,
which a run going one way or the other cannot give. So every check has an
**Answer** pin, a diamond, and a gate's lettered inputs take them, drawn as a
thinner green wire. It is Unreal's pure node: a gate asks its inputs when a run
reaches it, so a check wired only into a gate is asked then. A diamond only
wires into a gate's input and an input only takes a diamond, one answer each,
so the two kinds cannot be crossed; `cleanGraph` refuses anything else, and a
wire carrying an answer is marked by its `port`.

**Core says what happened, and does not know who is listening**
(`happenings.ts`). `changes` only says which part of the app moved, so every
screen can refetch; a blueprint needs "this task was finished". The attention
route says when the state changes or a stopping point arrives, `recordHabitDone`
when a habit is ticked, and the tasks routes when one is added or finished
(only on the change to done). With no listener an emit costs nothing, which is
why the heartbeat can afford it. `habitProgress` joined `module-api` so a check
asks a habit what the Dashboard asks it.

**A gauge counts as done while it is above its reminder line.** A gauge is
never *finished*: it drains the moment it is full. Asked "is Drink water done?"
with `met`, every blueprint about a gauge would have gone the *no* way for ever.
Found on the first test against the real habits.

**The one timer** is for the timed boxes, *At a time of day* and *Every so
often*: a single timeout to whichever is next due, re-armed on every change and
at least every six hours, nothing with no such box. A time the PC slept through
by more than ten minutes is skipped, not run late, because "at 9:00" at 11:00
is a different instruction.

**Every so often counts from one of three places**, asked for with options
because "every 15 minutes" means different things (`web/schedule.ts`):

- **Lined up with the clock**, counted from midnight, so 15 minutes is :00,
  :15, :30, :45. That lines up with the hour only when the interval divides 60
  (or, in hours, 24), and the box says which under itself: "lines up with the
  hour", "the same times every day but not the same minutes each hour" (45,
  90), or "starts again at midnight, the last gap is 5 minutes" (7). A day
  always starts the count again, so an odd interval still begins each day the
  same way.
- **Starting at a time each day**, until another (9:10 to 17:00, or 22:00 to
  02:00 across midnight); the end counts when it lands on one.
- **From when the app starts, or the blueprint is switched on or its timed
  boxes changed**, with the first run straight away or after the first wait.
  Moving a box about does not restart the count; the start of the count is
  kept in memory, since a restart is a new start anyway.

All three can be limited to weekdays or weekends, and the fields a mode does
not use are hidden (`showWhen` on a field). The note under the box lists the
next times from the same arithmetic the server runs by, so the box cannot
promise 9:15 and fire at 9:12. It shares the time-of-day box's one timeout;
**a run missed while the PC slept is not made up**, only the latest one that
came round in the last ten minutes runs. At most once a day: a longer
interval is held to a day and the note says so.

#### Macros: a hotkey in, keys out

Asked for so a blueprint can be a macro (2026-10-29). **When: I press a
hotkey** and **Do: Press keys**, plus a Logic section to build one with.

**The keyboard is the agent's, never the server's.** The server is meant to
move to Docker, which has no keyboard, and must not shell out to the OS. So
the blueprints package has an agent half (`agent/index.ts`), loaded by the
agent like voice and integrations, that long-polls `/api/blueprints/agent` for
the hotkeys to register and the keys to press, presses them, and reports on its
next ask; a hotkey it hears comes back on `/api/blueprints/hotkey`. Both are
the agent's side only (this PC, the agent's key, or on a guest copy that
person's devices), the rule voice's agent routes follow. A press reaches the
keyboard in milliseconds, an idle agent asks every twenty seconds, and with the
package switched off the agent asks every five minutes. **Press keys waits
for the agent to say it pressed them**, up to five seconds, and fails in words
when no agent has asked for 45 seconds, so a run never claims a press that did
not happen. The desktop client's zip carries the agent half too.

**Registering moved to core** (`agent/src/hotkeys.ts`, `agent/src/keys.ts` for
the key table). Voice had its own registrar, and a second copy would define the
same koffi structs twice, which throws at import time. Voice's `hotkeys.ts` is
now a voice-shaped face on core's; checked after the move by asking Windows to
register voice's two shortcuts again from another process and being refused,
which only happens while something holds them.

**A hotkey needs a modifier; keys to press do not.** Registering takes the key
from every program, so a bare `e` or `f8` as a hotkey is refused, as voice's
are. But a macro that presses `e` in a game is the point, and there is no
misheard sentence to fear, so *Press keys* takes a bare key. Both go through
`web/keys.ts` (no imports), whose key names `blueprints-check` holds to
`HOTKEY_KEYS` and to the agent's table. Presses carry the scan code and the
extended flag, since plenty of games read scan codes and ignore a press without
one, and every key pressed is released in reverse even if something fails.
**Hold down for** (30ms by default) exists because some games miss a press
shorter than a frame. **Record** captures the keys from the browser by
`event.code`, as voice's recorder does, and says why it will not take a bare key
for a hotkey.

**Pressed again while it is still going** is the hotkey box's choice: stops it
(the default, which makes a repeat a toggle), starts it again, starts another
alongside, or does nothing. Runs still going are kept in memory with an
`AbortController` each, which is also how Stop on the screen, switching off,
changing and deleting end them; ending one on purpose is a `stopped` step, not
a failure.

**A blueprint's own press does not start it again.** Pressing keys that are a
registered hotkey sets that hotkey off, so one heard within half a second of
the agent pressing those very keys is ignored. Without it, a blueprint pressing
its own hotkey would start itself for ever. Runs started by a hotkey are a
person, so the runaway guard does not count them: twenty presses of a macro in
ten minutes is using it.

#### Game macros: watched keys, sequences, switches, counts (2026-11-03)

Asked for to replace an AutoHotkey script for Warframe (a melee slide on the
side mouse button; on the left button, press 2 every 8 to 16 shots, toggled
by F1), and to cost nothing outside the game. Four pieces:

- **A hotkey can watch instead of take** (`listen: 'watch'`): any key, bare,
  or a mouse button (`lbutton`, `rbutton`, `mbutton`, `xbutton1`, `xbutton2`,
  `MOUSE_BUTTONS` in `web/keys.ts`), let through to the game, for one game.
  **Not a low-level hook**, which is how AutoHotkey does it: a hook makes
  every key and click on the PC wait for this process, and a Node thread
  polling its queue would lag the mouse everywhere. `agent/watch.ts` asks
  `GetAsyncKeyState` about those few keys every 10ms instead, only while the
  server lists one, and **the server lists a watched key only while its game
  is being played** (`listening` in the server, from the attention
  happening, which wakes the agent when the list changes). A press counts
  only with that game's window in front, asked by the agent at the moment
  (the script's `IsWarframeActive`), since the list follows the game a
  heartbeat late. **Letting go** is said too, and `release: 'stop'` ends the
  run, which with a Repeat is "while I hold it". A registered hotkey can name
  a game as well, and is only registered while it is played.
- **Press keys plays a timeline** (`mode: 'timeline'`): a row per key, each a
  bar from when it goes down (`at`) to when it comes up (`until`), in ms from
  when the box runs, with **Only if I'm not holding it** (`ifUp`) per row,
  which leaves your own W alone at both ends. **A skipped row skips its wait
  too**: the next key goes down at once and everything after moves up by the
  gap (`soonerIfSkipped`), because the script's `Sleep 20` followed `w down`
  and so only happened when W was pressed. Reported the first evening, when a
  held W still waited 20ms. *If I am, start the rest N ms sooner* is ticked
  by default; unticked (`keepGap`) keeps to the clock. The order and timing
  are `runTimeline` in `web/keys.ts`, which the agent hands the real keyboard
  and `blueprints-check` a fake one, so both cases are asserted without a key
  pressed. It first shipped as typed steps
  (`hold w 20`, `wait 40`) and was replaced the same day on being asked for a
  timeline to drag instead, on the model of a controller remapper's. The box
  shows a small picture and opens `Timeline.tsx` over the screen (240px is no
  room for a timeline), drawn into `body` and stopping its own pointer and key
  events, since React carries a portal's events up to the board, which pans
  and deletes. Bars are dragged by the middle or either end with pointer
  events, snapping to 5ms (Alt for 1), typed exactly in the boxes under them,
  or moved with the arrow keys; a row's key is typed or recorded, and a
  modifier on its own (a bar of Ctrl) records by pressing and letting go.
  Stored as JSON text in the field (`parseTimeline` in `web/keys.ts` cleans
  it for the server, the box and the agent). The agent plays it whole
  (`playTimeline`), each moment timed from the start rather than after the
  last, a let-go before a press at the same moment, and lets go of whatever
  is still down, in reverse, however it ends.
- **Flip a switch / Is a switch on?**: named, shared by every blueprint, in
  memory (all off when the app starts, as a script's variables are). The
  screen's side column lists those on. `{switch}` is on or off after a flip.
- **When a switch turns on or off** (2026-11-11, `on-switch`), asked for as
  "while the switch is on, trigger every 4 seconds". It had been built as
  *Every 1 minute* → *Repeat every 4s, 15 times* → *Is a switch on?*, which
  took up to a minute to start and ticked all day with the switch off. Now
  it is *switch turns on* → *Repeat until stopped*, and **turning it off
  stops what the box started** (`off: 'stop'`, the default, the way
  `release: 'stop'` ends a held key's run), so nothing runs while it is off.
  Only a real change fires it (`switchChanged`, from *Flip a switch*). It is
  **the one event a blueprint's own Do box may start** (`own` on `fire`):
  the hotkey half and the loop half of one blueprint talk through the
  switch, and the depth limit of three still bounds a switch box flipping
  its own switch. A run set off by a hotkey or Run carries `hand` down, so
  toggling a loop twenty times in ten minutes is not the runaway guard's
  business. `smoke` drives it with the agent played by hand.
- **Counter** and **Random number** (Logic). They were one box, *Every so
  many times*, until asked to be split the same day: a counter whose number
  comes in by a wire, and a random number generator to feed it. See
  **Numbers on a wire** below.

**The run log is written at most once a second** (`record` schedules
`flushLog`): a hotkey on the left button is a run per click, and a file
write plus every screen refetching per click was the cost to avoid.

Built as two blueprints, switched off: *Warframe: melee slide* and
*Warframe: Cyte-09 reload*. `smoke` drives the flow with the agent played by
hand: not watched at the desktop, watched in Warframe, the timeline sent
whole, 2 pressed every second go while held, stopped on letting go, and the
list emptied on leaving. **Not verified**: anything pressed into Warframe,
since nothing here presses keys into a game being played.

#### Logic: gates, repeats, sequences

- **Logic gate**: AND, OR, NAND, NOR or XOR over 1 to 8 lettered inputs (NOR
  of one is NOT), leaving by yes or no, with its own Answer so gates can feed
  gates. An input with nothing wired in is left out; with none wired at all
  the run fails and says so, and gates feeding each other in a circle fail
  rather than hang. The step says which input said what: "OR of A no, B yes:
  yes".
- **Repeat**: every so many seconds (to a tenth) or minutes, a number of times
  (up to 10,000) or until stopped, the first go straight away or after one
  wait. *Each time* is run to its end on every go, then *After the last*.
  "Until stopped" still stops at 100,000 goes. Only the first three goes are
  written in the run log step by step, then a count ("Went 57 times of 100"),
  and the log is shown as it goes at most every two seconds; a run keeps at
  most 200 steps. A **Test** goes three times without the gaps, since a test of
  "every second until stopped" would never come back.
- **Sequence**: 2 to 8 outputs, each run to its end in turn.

Cutting a gate's inputs or a sequence's outputs drops the wires on the pins that
went (`keepWires`, which the board and `cleanGraph` share). **The no-wait loop
rule became "fifty boxes with no pause"**: it was fifty steps a run, which a
repeat of fifty goes would hit by doing exactly what it was asked. A Wait or a
repeat's gap starts the count again, so a loop with a pause in it now runs until
stopped, which is what "nudge, wait, check again" wants.
**And then two hundred** (2026-12-18): Towers of Babble's quest path, a box per
step from a refresh through reading the quests to a reroll for each, went 52
boxes straight through and was stopped as "a loop". The limit is now as many
boxes as a blueprint holds (`LIMITS.steps` = `LIMITS.nodes`), since a path
longer than that without a pause must have gone round one twice; a loop with no
pause still stops, a few milliseconds later. `blueprints-check` holds both.

**Found while testing, and older than this**: *Write in a note* appended a
line by saving the body alone, and `saveNote` takes a missing title from the
first line, so the log renamed itself "tick 1" and the next run started a new
note. It sends the title and folder back with the body now. No blueprint here
wrote notes, so nothing of yours was renamed.

Verified against the running app with throwaway blueprints and a note, then
deleted: Ctrl+Alt+Shift+F10 pressed through Windows started a repeat that wrote
a line a second and pressing it again stopped it (four lines in 3.2s, then
*stopped*); a Run repeating *Press keys* three times half a second apart, each
reported pressed by the agent, with a second blueprint's hotkey on those same
keys correctly not set off; on screen, an Answer tapped onto input A and
another onto the gate itself landing on B, Test reading "OR of A no, B yes:
yes" with four wires lit, a gate cut to one input losing B's wire, Record
refusing a bare K and taking Ctrl+Alt+K, and no sideways scroll at 375px.
**Not verified**: keys pressed into a game, since every press went to a
combination something had registered, so that nothing reached whatever
window was in front.

**A new blueprint is off, and Test changes nothing.** Test asks the checks for
real and has every action say what it *would* do; the board lights the path
and the run is listed under it. **Run** works only from a *When I press Run*
box, since starting *a match ends* by hand would be a match that did not end.

**Nudges went through the queue, and no longer do** (2026-11-07). *Nudge me*
wrote an ordinary nudge, so it waited for a good moment, kept quiet hours and
went to the phone like any reminder. It is **Notification** now, asked for as
"not tied to the nudge system but keep the UI": the same fields, but the app's
popup on its own (`showNotice` in the server half). **It shows the moment the
box runs, in a game or not** (2026-11-11). It kept a *When* choice from the
nudge's UI (*at the next good break*, the default, and *whenever it can*) that
held it in memory until the attention happening said the moment had come, and
reported from use: a Warframe hotkey's "toggled" waited until the game was
closed. Holding something for a good moment is the nudge engine's job, so the
choice went, and a saved *when* is dropped as it is read (`blueprints-check`
asserts it). **Stays on screen for** is the box's own time (2026-11-11,
asked for in place of "Give up after (minutes)", when the popup was always up
for 12 seconds): seconds, minutes, or *until I close it* (`staysFor` in
`rules.ts`, 0 to the popup, which is how it already meant "stay up"). A box
saved before keeps 12 seconds, its old time, since the unknown field is
dropped as it is read. Reminders being off and quiet hours do not hold it, since it is not a
reminder, so the banner below and its `HELD_BECAUSE` check went from the board.
**Silent unless given a sound** (*Sound*, one of the app's tones, with a volume),
because a blueprint often plays its own beside it. The type stays `nudge`, so saved blueprints keep it.
The paragraphs below are its history as a nudge.

**And it says when it cannot show** (2026-11-03). Going quiet outranks
everything in the engine, a passed deadline included, so with reminders off
a *Nudge me* wrote a nudge that waited and expired unseen while the run log
said "Nudged". Reported as a "welcome" on coming back that never appeared:
six of them in the queue, all `expired`, `attempts: 0`, with
`reminders_enabled` at 0. Now the step asks core (`currentQuietReason`, in
`module-api`) and says "…, but reminders are switched off, so it will not
show", and the board has a banner over it while any *Nudge me* is on it and
something is holding nudges, with **Turn reminders on** or **Resume now**
where one press undoes it, and a link to Settings → Notifications → Reminders
otherwise. The wording is `HELD_BECAUSE` in `catalogue.ts`, shared by both.

**"Am I in a game" can name the game**, and so can *I start playing*
(2026-11-03): a picker of every game on the list, empty for any. The game is
the one the heartbeat says is in front, by exe. Core's attention happening now
speaks when one game follows another with no stopping point between, or "I
start playing Warframe" straight after League would never have been heard.

**"Right now" is not a passed deadline.** It is written as a nudge whose
deadline is the instant it starts, which breaks through as a deadline does,
and the popup then said "(deadline passed)" in red over a welcome.
`shouldDeliver` now delivers a deadline *equal* to `earliestAt` unescalated.
Equal and not "no later": a task swept after it was already due has its
deadline before its start, and that one is late. Trips' gate changes take the
same path and lost the label too, rightly.

**And it shows at once.** A nudge is delivered on the agent's heartbeat,
which is 15s apart at the desk, so a hotkey's "Welcome" took up to that long.
After writing one that may show now (*Right now* or *Whenever it can*, and
nothing holding nudges), the step queues a `check` task on the long poll the
agent half already holds open, and the agent ticks at once
(`AttentionMonitor.checkNow`, and once more after a report already out). No
timer and no polling: one report per nudge. Measured on this PC: 21ms and
61ms from Run to delivered. *At the next good break* sends none, since a
check now could not deliver it.

**Found looking for more, the same day:**

- **A wait added an abort listener it never took off**, so "Repeat every
  second, until stopped" piled one onto the run's signal per go. `sleep`
  removes it when the wait ends.
- **Dragging a box stopped a running blueprint.** Saving compared the whole
  graph, positions included, so moving a box while a repeat ran ended it as
  "changed". `behaviour()` compares the graph without where boxes sit (or
  wire ids). `smoke` covers both halves.
- **`{game}` was the file name**: "Played {game}" wrote "Played warframe".
  It is the games list's name now (`gameLabel`), in Test too.
- **At the desktop read as busy.** The agent's "something covers the screen,
  so you are busy" rule had no exception for the shell, which covers its
  monitor too: with nothing open, "Am I… free" said no and a nudge waiting for
  a good break waited on. It now skips `looksLikeSystemApp`, as discovery
  already did.
- **Not fixed, and not this app**: since 2026-10-28 the idle time on this PC
  has never passed a few seconds, overnight included, resetting about every
  5s. Nothing here injects input on a timer, so something else on the PC is,
  and until it stops nobody is ever away, so *I come back* cannot fire.

**Switched on is not the same as able to start** (2026-11-03). A blueprint
whose only "When" was a phrase read **on**, in green, with voice off, and the
Warframe macro read on all day. Each "When" box now says whether it could fire
now (`live`), could once something it waits for comes (`idle`: its game
opening, voice coming off pause, the app on the PC checking in), or cannot as
things are set (`dead`: voice switched off or not installed, no keys or
phrases, a key another program holds). The blueprint is **on** if any box is
live, **idle** (a ringed dot) if the best is waiting, and **disabled** (a
dashed one) if none can start it, with the reason in the line under its name
(`statusOf` in the server, on `/api/blueprints` as `statuses`). Nothing that
cannot fire is listened for already, so idle and disabled cost nothing. A
watched key now waits for its game to be *open*, from the heartbeat's whole
list of running games (`games`, added to core's attention happening, which
also speaks when that list changes), rather than first in it. The screen is
told when a status moves: a game opening or closing, the agent checking in
after being away, and voice switched (it reads `settings`).

**A switch box is only as able to start as what flips it** (2026-11-16,
`switchState`), asked for as "if the only way for the switch to be flipped is
in a game, idle the blueprint". *A switch turns on or off* read **on** always,
so *Warframe Hotkeys* (an F1 watched in Warframe flipping a switch, and the
loop on that switch, in one blueprint) read on all day with Warframe closed.
Now the box asks every switched-on blueprint with a *Flip a switch* that can
turn that switch the right way (to on for "turns on", the other way counting
for both), this one included, and takes the best answer: on if one can start,
idle with its reason (*waiting for Warframe to be open*) if the best waits,
disabled ("nothing flips …") if none can. A switch already on is live. The
switches being asked about are carried down (`seen`), so a switch only its own
switch box flips, or two that flip each other, end the asking as unable to
start themselves rather than going round.

**A hotkey can count only in a game** (2026-11-16, *Only when* on the hotkey
box, `hotkeyOnly`): anywhere, while a game is in front, or while a game you
pick is in front. It is registered only while that game (or any game) is open,
so it takes its keys from nobody otherwise, and **a press counts only with the
game in front at that moment**: the agent sends the exe of the window in front
with every press (`front`, `pressCounts`), since the heartbeat that says which
game is in front can be seconds behind an alt-tab. An agent older than this
sends none and the heartbeat stands in. A box saved before with a game named
reads as *a game I pick* (`upgradeFields`), which changes one thing: a
registered key for a game used to count while the game was open and now counts
only with it in front, as asked. A watched key was always checked that way.
`showWhen` took an `or`, so the game picker shows for a watched key or for
*a game I pick*. Verified on the real blueprints: *Warframe Hotkeys* idle,
waiting for Warframe, the hotkey box drawing as before. **Not verified**: a
press in a game, since nothing here plays one.

**And Press keys can press only into a game** (2026-11-16, *Only into* on the
box, `pressInto`), asked after it was pointed out that *Warframe Hotkeys*,
toggled on in Warframe, went on pressing 4 every five seconds into whatever
was in front once you alt-tabbed out, and after Warframe closed (a switch
stays on until flipped). Whatever is in front, a game when one is in front, or
a game you pick. The server sends the exes allowed (the game picked, or the
games open by the heartbeat) with the task as `into`, and **the agent compares
them with the window in front at the moment of the press**: a press that
would land elsewhere is not made, the agent answers `false`, the step reads
"Skipped 4: Warframe was not in front", and the run carries on, so alt-tabbing
back resumes it. A timeline is checked once, before it plays. Verified on this
PC with a throwaway blueprint and Warframe closed: both kinds skipped, the run
went on, nothing was typed. *Warframe Hotkeys*' press of 4 was set to Warframe.

**Adding a box is a search** (`web/search.ts`): by name, by what it does, and
by the other things somebody might call it (`KEYWORDS`), so "while playing",
"if playing" and "am I" find **Am I…**, "reload" finds the **Counter**
and "afk" finds leaving the PC, and a box found by another word says which.
The whole phrase in a name ranks first, then in another word, then every word
of it somewhere in the box (by the start of a word, so "remi" works; a
one-letter word only in names). Chips narrow it to a kind; arrows and Enter
pick; empty, it lists them under their kinds as before. `blueprints-check`
holds the searches asked about to their answers.

**It cannot run away with itself.** "When a habit is ticked, tick a habit"
would go round for ever. A run's actions carry its depth (`AsyncLocalStorage`),
so what they set off starts other blueprints one deeper, never the same one,
and nothing past three deep. A blueprint that runs 20 times in ten minutes
switches itself off and says why (hotkey runs aside, see above). A wire looping
back is allowed (nudge, wait, check again); fifty boxes in a row with no pause
stop as a failure that says so.

**A wait or a repeat is held in memory**, and a restart ends it with a step
saying so. Changing, switching off or deleting the blueprint ends its runs,
because carrying on would do what the blueprint no longer says, and **■ Stop**
appears above the board while one is going.

**The board** is pointer events throughout, so a finger works as a mouse does
(`reorder.ts`'s lesson): drag a box by its head, drag from an output to a box,
drag the background to pan, wheel or two fingers to zoom. Because a drag over
a moving board on a phone is fiddly, **tapping an output then tapping a box**
makes a wire too, and adding a box while an output is waiting joins it. Pin
positions are arithmetic (every box is 240px wide and its outputs sit on fixed
rows), so nothing is measured after rendering. One wire per output was the
rule until 2026-11-05 (a run has to know where it goes next); a way out may
now lead to several boxes, all started at once, below.

#### Several boxes at once, several wires, and loops said (2026-11-05)

Asked for as "options when I right-click a block for duplicating, copy,
paste, and shift/ctrl click to add to the selection; for triggers and outputs
multiple inputs and outputs, with a warning if something could get
recursive".

**What is selected is a set.** Shift or Ctrl and a click adds a box or takes
it out; pressing any selected box keeps them all, so dragging one moves the
lot, each from where it was by the same amount. A right-click on a box offers
Duplicate, Copy, Cut, Paste, Select everything and Delete, for it or for
everything selected with it; on the empty board, Paste here and Add a box
here. The same are Ctrl+D, C, X, V, A and Delete, heard only while the board
has the keyboard (it takes focus on a press) and nothing is being typed, so
Ctrl+C in a text box still copies text. The menu is core's `useContextMenu`.
**Copy keeps the boxes and the wires between them** in `localStorage`
(`blueprints.clipboard`), per device, so it pastes into another blueprint;
wires to boxes left behind are not copied. What is pasted gets new ids and is
selected. The selection is kept in a ref as well as state, set at once,
because a Shift-click straight after a click read the old one.

**A way out can lead to several boxes**, and a box could always be led into
from several. **They all start at once** (2026-11-06), each its own path
carrying on by itself, and the way out is done when every path is. This
was first built the other way, one after another top to bottom with a number
on each wire, on the grounds that a run's steps, its no-pause count and a
failure ending it are all about one path. It was confusing in use: a *Play a
sound* wired beside the melee slide's hold-and-repeat loop never played,
because the loop came first and only ended when the run did. So now:

- **Each path counts its own boxes since a pause** (`Path` in `walk`), so a
  Wait on one path does not excuse a loop with no pause on another; a split
  path starts from its parent's count.
- **A failure or a stop on one ends them all.** `end()` sets `over`, which
  every other path checks before its next box and after the box it was in,
  saying nothing more; `effects.halt()` (the server aborts the run's signal)
  wakes one asleep in a Wait so it ends now rather than when the wait would.
- **A Sequence still keeps its order**, being the box for exactly that: each
  of its ways out runs to its end before the next.

`nextAll` still lists the boxes top to bottom, only so the steps read the way
the board does. `keepWires` keys a run wire by both its ends, so the same wire
twice is kept once. A value wire is unchanged: one into each way in.

**Loops are said above the board** (`loops.ts`, pure, asserted by
`blueprints-check`). Loops of wires are found as strongly connected groups
(Tarjan's), and each is one of: **no Wait or Ask in it** (red: a run stops
itself after fifty boxes), **a Repeat leading back into itself** (red: every
go starts another Repeat inside the last), or **waiting with no way out**
(amber: it goes until ■ Stop). A loop that waits and has a check or an Ask
that can leave it (the "again while I hold it" shape) is not warned about.
(A wire into a loop that never ends used to be said to hold up the wires
after it; with all of them starting at once it holds up none.) The boxes of a red or amber
loop are outlined, and **Show** selects them. **Blueprints that set each
other off** are said as well (`chainsBack`): ticking a habit sets off *When a
habit is ticked*, adding a task *When a task is added*, among switched-on
blueprints and this one as drawn. They cannot run away (a run never starts
its own blueprint again, and nothing goes past three deep), so it is a note,
not a refusal; a blueprint hearing only its own Do boxes is left out for the
same reason.

Verified in the browser pane on a throwaway blueprint, then deleted: Shift
and Ctrl clicks adding and removing, Ctrl+D duplicating and selecting the
copies, two selected boxes dragged together, the menu on a box acting on both,
Copy and Paste carrying the two wires between the copies, Delete, the order
numbers drawn, the server keeping both wires from one way out, and the
warnings for a waiting loop and for the wire it holds up.

#### Numbers on a wire: a Random number into a Counter (2026-11-03)

**Counter** counts the runs that reach it and says yes on the Xth, then counts
from 1 again; no the rest. X is its field, or a number wired into its **X**,
which is read only when a count starts, so a **Random number** (8 to 16) wired
in picks a new target each time round, which is the AutoHotkey script's
reload. Counted per box across runs, in memory; a Test counts in a copy. The
engine asks it like a check (`asked`), though it is filed under Logic.

**A number is the third kind of wire**, beside the run's and the answer's: a
blue line from a rounded square into a rounded square, where an answer is a
green diamond into a diamond. `Output.number` and `Port.number` say which, and
`keepWires` only joins the same kind, so a number cannot go into a gate's
letter nor an answer into X. **Random number is `pure`**: it has no way in and
no way on, and is only asked for its value (`numberOf` in the engine, through
the `Inputs` a check is now handed), the way a gate asks its checks. Its step
says what it picked. `Effects.number` lets a test hand in its own.

**An old *Every so many times* is rebuilt as the two when read**
(`splitEveryBoxes` in `cleanGraph`): the counter keeps the old box's id, so its
wires and run log stay, and a Random number between the old two ends is added
under it and wired into X; exactly-N becomes a counter alone. The Cyte-09
macro converted that way, 8 to 16. `blueprints-check` holds the conversion,
that reading it twice changes nothing, and the wire rules; `smoke` drives the
Warframe macro with a random number into its counter.

#### Maths, variables, colours and a popup you can type into (2026-11-04)

Asked for as "more inputs for existing blocks, variable blocks and math
similar to Desmos, colour pickers, and something that brings up an input in a
notification I can type into if I click it, so it doesn't take away from the
game if I trigger it by accident".

**Sums are read by a parser of their own** (`web/maths.ts`, no imports), never
`eval`: a text box that ran JavaScript would be a way to run anything on this
PC from a phone. Desmos's reading: `2a` and `3(a+1)` multiply, `^` binds
right to left, `-2^2` is −4, `mod` takes the divisor's sign, angles are
radians (`30deg`), `e` is Euler's number, and a comparison is 1 or 0. Single
letters are **inputs** and `{words}` are a run's words or variables. A sum that
cannot be worked out fails the run in words (which letter has nothing wired,
which word is not a number, dividing by zero), never Infinity or NaN.

**Every number a box is filled in with has a way in** (`inputsOf`: the box's
own ports, then `l-<letter>` per letter its sums use, then `f-<key>` per number
field shown), except on a When box, which starts before a run has a value, and
fields marked `wire: false` (a gate's count of inputs, a sequence's outputs, a
Counter's times, which X does). The walk hands the server each box
**resolved** (`resolve` in the engine): a wired number in place of the typed
one, kept to the field's limits by `fieldValue`, and each sum worked out to its
number, so the server reads a Wait's minutes the same however they came.
**A sum half typed keeps its letters** (`lettersOf` falls back to the letter
runs it can see): reading "a + b *" as no letters dropped the wires into them
on the way to "a + b * 2". Found by typing one in the browser pane.

**Math** is pure, like Random number; **Is it true that…** is a check the walk
works out itself; **Set a variable** writes `data/blueprints-variables.json`
a second after the last change (a running total that emptied on every restart
would not be one), and a Test sets them in a copy. Variables fill in every
text box as `{name}`, after the run's own words, and the side column lists
them with a ✕ to forget one. A box's colour is `color` on the node, cosmetic,
so `behaviour()` ignores it and recolouring stops no run. **Nudge me** has a
colour field too, which is a field rather than cosmetic: it is stored on the
queued nudge (`nudges.accent`, migration 0054) because the nudge may show an
hour later, and the agent passes it to the popup's title. Null is the app's
accent, which every other nudge keeps; a phone notification has no colour.

**Show a popup** and **Ask me** go to the agent's half as tasks and use core's
one popup. A popup carries its own `accent`. A question is a popup with a box
(`input` on `OverlayContent`), and **the window still refuses focus however it
is shown**: the box takes the keyboard only on a click on it
(`SetForegroundWindow`, allowed because the click was this window's input),
and Enter or Esc hands it back to the window that had it. Clicking away lets
go and keeps what was typed. `popup.ask` keeps the question's place: something
shown over it covers it and it comes back when that goes; something shown
while you type waits until you send it; questions asked together go one after
another. The answer comes back on `POST /api/blueprints/answer`, not on the
next long poll, which may sit for twenty seconds, and an ask does not hold up
the presses behind it. A run stopped while it asks takes the question off the
screen (`unask`). `npm run ask-try -w @everything/agent` drives the real
window with posted clicks and keys: typing, Enter, the keyboard back where it
was, a timeout, covered and back. **Not verified**: a real click taking the
keyboard, which a posted message cannot stand in for, and the popup over a
game.

#### Am I holding a key? (2026-11-05)

Asked for as "a delay block so that if I am still holding a button after the
delay it goes again". The delay was already there (Wait, in seconds); what was
missing was the question, so **Am I holding a key?** is a check, `if-held`:
any key, combination or mouse button, asked of the agent at the moment the
run reaches it (`isHeld` in `agent/keys.ts`, `GetAsyncKeyState`, which only
reads). Press keys, Wait, Am I holding it, Yes wired back to Press keys is
"again while I hold it", and works for a registered hotkey, which reports no
letting go, and for a key other than the one that started the run.

It is the first agent task that answers with a value, so a `done` entry may
carry `value` (a boolean only; a typed answer keeps its own route). A Test
asks it for real, like every check. The loop is the existing rule's: a Wait
resets the fifty-boxes count, and a hotkey's runs are not counted by the
runaway guard. Also asked in the same message, and already so: Press keys'
**Then** goes on only once the agent says the whole timeline has played (the
step waits the timeline's length plus five seconds). `smoke` plays the agent
by hand: held once, the wait, asked again, let go, the other way.

#### Waits to the millisecond (2026-11-05)

Asked for as "milliseconds and more decimal points for wait, for more control
over how fast my macro loops". The box was the small part: a `ms` unit, and a
step of 0.001 (`toStep` and `decimalsOf` in the catalogue, which rounded every
decimal field to one place before). Running, a wait is held between 1 ms, so a
loop always gives way, and a day.

**The number on the box was not what happened.** Windows wakes a program's
timers every 15.6 ms unless it asks for finer: measured here, asked for 1, 5
or 10 ms a wait took 15.4, 16 or 25 took 30.8, 50 took 61.1. So a finer
number alone would have changed nothing, and the same rounding was in the
agent, where a 30 ms hold was 31 and a 20 ms gap on a timeline was 31.
`timeBeginPeriod(1)` fixes it for the process that asks (per process since
Windows 10), measured 5 ms to 5.1 and 20 to 20.1, and going back costs
nothing.

- **The agent** asks while it presses keys or plays a timeline (`finely` in
  `agent/keys.ts`, counted) and gives it back after.
- **The server half** asks during a wait under two seconds
  (`server/fine-timer.ts`), which is the one Windows call in it: fenced to
  Windows, koffi imported only there and only if it loads. Where it cannot be
  had, the wait sleeps to 17 ms short and checks closely (`setImmediate`) for
  the rest, which is on time too but cost over half a core during a loop of
  20 ms waits; the finer timer costs none. Measured with it: 20 ms to 20.1,
  50 to 50.4, at no processor time.

The Repeat's gap was left as it was (a tenth of a second at least).

#### Repeat in milliseconds, a Variable box, and percentages (2026-11-05)

- **Repeat's gap** has the `ms` unit and three decimals Wait got, and is held
  between 1 ms and a day (`everyMs`); it was a tenth of a second at least. It
  goes through the same `sleep`, so the finer timer covers it.
- **Variable** is a pure box like Random number: a name, no way in, and a
  number on a wire, asked for when a box that wants it runs. A variable not
  set yet, or holding words, fails the run in words. `variableName` moved to
  `maths.ts` so the walk tidies a name by the same rule the store does.
- **`%` is a percentage**, as Desmos reads it, where it had been remainder:
  postfix, a hundredth (`50%`, `{hp}%`), and `of` after one is times
  (`10% of {hp}`); `of` anywhere else is refused, saying where it goes.
  Remainder is `mod(a, b)`. No blueprint here used `%`, checked before
  changing it. Set a variable gained **Increase / Decrease it by a
  percentage** (by 10 is ×1.1 or ×0.9), its own sum field, `percent`.
- **A Variable box declares** (later the same day): a name, *What goes in it*
  for whoever reads the blueprint, and *Starts at*, which stays as typed. Under
  it, what the variable holds now and **Back to its start** (which forgets the
  held value). A variable nobody has set reads as its start (`startOf` on the
  server: this blueprint's box first, then any other's), so Add starts from
  there rather than 0, and "Forget it" is now *Put it back to its start*. It
  is never marked "not joined to a When box": it is read by name, not wired.
- **The name is the link.** A Set a variable and a Variable box with the same
  (tidied) name are one variable, and the board draws a dashed line from the
  Set box's name to the Variable box's, worked out from the names, so nothing
  is stored and renaming either moves it. Dragging from the pin beside a Set
  box's name to a Variable box, or tapping one then the other, gives both one
  name: the Set box's, else the Variable box's, else `variable_N`. The pins sit
  beside the name boxes, measured after drawing (a field's height is the
  layout's), unlike the run pins, which are arithmetic. A Set box's name offers
  the variables there are. Verified in the browser pane: the line for a
  matching pair, a drag joining two unnamed boxes as `variable_1`, a run
  showing *Now: 10, changed from 8*, and Back to its start reading 8 again.
- **A sum shows what it comes to, wires and all** (2026-11-06,
  `web/preview.ts`). A Math box whose letters were wired said only "a, b come
  in when it runs". Now each input is the values it can take (a Variable box
  what it holds or its start, a Random number every whole number it can pick),
  every combination is tried, and the box says "= 66.4 right now" or
  "= 12 to 20, one of 9". Every value, not the two ends, because a sum need not
  be largest at an end: `(a - 12)^2` over 8 to 16 is 0 to 16. Past 4,000
  combinations the inputs are thinned to evenly spaced values with both ends
  kept and it says "about"; a `random()` inside the sum is tried 40 times per
  combination and says "about" too. A number field with a wire in it (a Wait's
  time) says what the wire brings, kept to the field's step and limits. A
  `{word}` the run gives waits for the run. Worked out on the board only, keyed
  on the graph without positions so a drag does not redo it, and the sum is
  parsed once (`evaluator` in `maths.ts`) rather than once per try.
- **A Variable box can hold a percentage** (`as: 'percent'`). The number is
  kept as typed, 123.5, shown with a % after it and in *Now*, and divided by
  100 only where it leaves the box on a wire (`numberOf` and the preview), so a
  Set a variable adding 10 makes it 133.5%, as anybody reading it would expect.
  It is set by typing % after the start, in the box itself, and deleting the %
  sets it back: a separate *It holds* dropdown was tried first and was not
  found. The field is kept with the box but not drawn (`hidden` on a field).
- **The Math field draws fractions** (2026-11-06, `web/math-doc.ts` and
  `web/MathInput.tsx`). Asked for after `a/1.5*(1+b)` came out as
  (a ÷ 1.5) × (1 + b), which is how the parser reads it and not how Desmos
  does. Typing `/` takes what is just before the cursor (a run of letters and
  digits, a bracket with its function name, or a fraction) as the top and puts
  the cursor below the line, so what is typed next is underneath until →
  leaves it; `/` again below the line nests, as in Desmos. **What is stored is
  still text**, so the server and the parser are unchanged: a fraction is
  written `top/bottom`, each half bracketed unless it is one number, name or
  `{word}`, and the whole bracketed unless it is all there is. `fromText` reads
  any sum back by the parser's own precedence (each `/` makes a fraction of
  everything before it in its term), so a sum typed before this opens as what
  it always worked out to, and `blueprints-check` holds both directions over a
  dozen shapes. Opening a box never rewrites its text; only typing does.
  The keys go to a hidden text box holding one space, so a phone's keyboard
  comes up and its Backspace has something to delete; text and deletion are
  taken from `beforeinput`, a word built by a phone keyboard at
  `compositionend`, and anything that still reaches the box is taken from it
  on `input`. The field is a div, not a label, or every click would go to the
  hidden box. Verified in the browser pane: `a/1.5*(1+b)` typed drew a over
  1.5·(1+b) and saved `a/(1.5*(1+b))`, → then `+2` went after the fraction,
  Backspace went back into it, and a click beside the top put the cursor there.
- **Exponents and selecting, the same day.** `^` makes a `sup` item, a raised
  row after its base, which `toText` writes as `^p` with `p` bracketed unless
  it is one number, letter, constant or `{word}` (the parser takes one thing as
  a power, so `x^ab` is x^a times b). `fromText` finds a power by the parser's
  own reading (`powerAt`: signs, one thing, its %, and a power of its own), so
  `2^3^2`, `2^-1` and `e^(a+1)` open as they work out. `/` takes a base with
  its power onto the top. A selection is an anchor caret beside the cursor and
  is always whole things in the row they share, so from inside a fraction to
  outside it takes the fraction; Shift+arrows step over a fraction or power
  whole. A drag finds the row under the pointer by `data-row` and the place in
  it by the midpoints of its things, with the pointer captured by the field.
  **Typing under the line jumped out of it**, reported with this: a save's
  echo arrived after more had been typed, the field took it for a change from
  elsewhere, and read the older sum again with the cursor at the end. The field
  now ignores any text it handed up itself, and the editor ignores a copy of
  the blueprint older than its own last save (`newest`, by `updatedAt`).
- **Mouse buttons are `mouse1` to `mouse5`** (2026-11-06): left, right,
  middle, the side button nearer you, the other. Windows' names (`lbutton`,
  `xbutton1`…) were the spelling before and are aliases now, so a saved
  blueprint reads as the new name, and both agent tables answer to both in case
  the server is older than the agent. Record takes all five, the left and right
  too: it starts on a click of Record, so the next press is the one recorded,
  and a press on Record itself is left to cancel. The hints listing the names
  went, since Record shows them; so did the one under a Variable's start.
- **Random number gives decimals too** (`gives: 'decimal'`, `places`).
  `randomRange` and `pickRandom` in `engine.ts` are the one rule, used by the
  run and by the board's preview: a decimal is counted in steps of its last
  place, so the far end comes up as often as any value; whole numbers are those
  between the ends (8.5 to 12 is 9 to 12, and 3.2 to 3.8 fails in words). A box
  saved before the choice reads as whole. The ends take three decimals and go
  to −100,000.
- **Recording mouse4 went back a page.** Recording ends on the press, and the
  listeners that cancelled what the buttons do went with it, so the let-go,
  which is when Chromium goes back, got through. `swallowRelease` cancels that
  button's let-go, click and menu for a moment after, and a `popstate` while
  recording (and 1.5s after) goes forward again. Not verified with a real
  side button: the browser pane cannot press one, and a made-up event never
  goes back a page.
- **Play a sound** (2026-11-06), asked for to hear that a blueprint is
  working, then for clicks and "very customizable". Four kinds now: an app
  tone (`playTone`, as nudges use), a click, a sound you draw, and a .wav or
  .mp3 on the PC (a beep and a sweep were two more until 2026-11-07, below).
  The middle two are drawn by `web/sound-design.ts` (no imports), which the
  board's ▶ plays as a blob and the agent writes to a temp file named by its
  contents and plays through `playWavBytes` in core's `sound.ts`: the same
  bytes both ways, the click noise from a fixed seed so it is too. Clicks are
  short decaying bursts, of noise (tap, snap) or of a pitch (tick, pop, wood);
  the edged waves are kept down, being louder to the ear at the same peak; and
  nothing plays past ten seconds. **A file must be a .wav or .mp3 on one of
  the PC's own drives** (`localSoundPath`, checked on the server and again in
  the agent): never `\\somewhere\x.mp3`, since Windows would sign in to that
  machine to fetch it, and no `"`, which would end MCI's quoting. Files play
  through MCI (`playSoundFile` in core's `sound.ts`, `mciSendStringW` from the
  winmm already loaded), since PlaySound plays only WAV; MCI also says how long
  the file is, which the agent hands back as the task's value, so *Goes on once
  it has played* waits for a file too. Each play opens its own MCI device and
  closes it a second after it ends. Verified on this PC: a quiet tap twice
  reported played; a missing file and a network path each refused in words;
  and an .mp3 of 1,385ms played with the run going on at about 1,450ms.
- **Every sound has a volume, on a slider** (2026-11-07): `volume` on Play a
  sound and on a Notification's tone, 0 to 100, 50 by default, a range input
  beside the number (`slider` on a field, `SliderField` in `Canvas.tsx`);
  letting go plays it. A file is turned down by MCI's `setaudio … volume`, a
  tone by scaling the palette's gains in its WAV (`toneWav` in the agent, and
  `?v=` on `/sounds/<tone>.wav` for the board), a drawn sound in its samples.
  **The board's preview has the volume in the bytes, never in the audio
  element**: an iPhone ignores `HTMLMediaElement.volume`, so a tone previewed
  at 10% played at full there, reported as the slider doing nothing for tones
  only. The app's own tones (nudges, voice) have a volume too,
  `settings.sound_volume` (migration 0055), 50 by default because they were
  too loud at full, under Settings → Notifications → Sounds, sent to the agent
  on the attention heartbeat like `soundEnabled`.
- **A sound you draw** (2026-11-07), asked for as "a custom sound that allows
  me to add more than one point to the graph and even do overlapping lines".
  It replaced the beep and the sweep, which were one line with two ends.
  Up to 64 lines of up to 128 points (eight of 32 at first, a guess that
  stopped harmonics and speech; raised the same day), each line with its own
  wave and loudness and **each point with its own loudness** (`v`, 0 to 1,
  written as a third number only when under full, moving straight from point
  to point, drawn as the dot's opacity, set by a slider for the selected
  points), kept as JSON text in `shape` (a field kind of its own, `sound`, cleaned by
  `parseSoundShape`: in time order, 20 Hz to 12 kHz, at least 5 ms a line,
  five seconds at most; two points at one moment are a jump). Between points
  the pitch moves by equal steps of the ear and the phase carries on, so a
  bend is smooth. Lines add up, and are turned down together only if they
  would go past full, so one line alone is byte for byte the old beep, which
  `blueprints-check` asserts. A box saved with a beep or a sweep is rebuilt as
  one line as it is read (`upgradeFields` in `cleanGraph`, `shapeFromBeep`).
  **The editor is worked with tools, as a drawing program is** (`SoundShape.tsx`,
  `TOOLS`, rebuilt the same day on being asked for "tools like Photoshop"): grab
  (H: the background scrolls, a line moves whole, a point moves alone), select
  (V: a click takes a line or a point, Alt a segment; Ctrl adds or takes away,
  Shift adds every point between it and the last one clicked; dragging what is
  selected moves it; empty space draws a box), box select (M, with the same
  Ctrl and Shift), new line (L: a drag from start to end, a click a short flat
  line), new point (P: a click on a line selects it, a click on the selected
  line puts a point exactly on it, beside it where the pointer is, and either
  can be dragged at once) and erase (E: a click takes a point or a line, a drag
  a box of points), with undo and redo (`past` and `future`, a hundred steps,
  the lines and the fade, volume, times and gap). Icons, drawn in the text's
  colour, with the name and key on hover and the tool in hand named, with what
  it does, under the bar. **What is selected is a set of points** (`line:index`),
  so a line, a segment and any run are one idea, and moving several goes
  through `shifted`, which keeps each line in time order: a point never passes
  a neighbour that is staying put. Right click a line, a point or the selection
  for Cut, Copy, Paste (here, on empty space), Duplicate, Delete, Select the
  whole line, Select all, Undo and Redo; ⋯ on the bar opens it for a phone. A
  copy is the selected points of each line, kept in `localStorage`
  (`blueprints.sound-clipboard`) so it pastes into another box's sound. **The
  keys are heard by the window while the editor is open**, in the capture
  phase and stopped only when used: a click on the graph or a menu item leaves
  the keyboard on the page, so a listener on the dialog missed Ctrl+V, and
  Ctrl+V there is the Blueprints screen's own paste, which imports a blueprint.
  The old buttons (New line, Copy the line, Delete point, Delete line) and the
  double click went. *Snap to notes* rounds pitches to semitones. Each dot is
  caught by an invisible ring of 13 units round it, and New point's press on
  empty space within 18 screen pixels of a dot takes that dot rather than
  adding one. **Zoom and scroll**: the graph shows a window on the sound
  (`View`, down to 20 ms), with a strip of the whole sound at its foot whose
  window is dragged to scroll and by its ends to zoom; the wheel scrolls it,
  Ctrl and the wheel (a trackpad pinch arrives as that) zoom at the pointer,
  and −, ＋ and *All of it* sit by the tools. The view is frozen during a drag so nothing rescales under the
  pointer; zoomed in past a tenth of a second, times snap to 1 ms, and the
  lower lane draws the samples joined up rather than as columns. The box's
  choice reads *Make your own sound*. **The
  waveform in the lower lane had never drawn**: the editor is a portal into
  `body`, outside `.bp-screen` where `--bp-number` was declared, so its stroke
  was nothing. The four `--bp-*` colours are on `.bp-tl-overlay` too now.
  **Harmonics and a spoken "hello"** (`sound-examples.ts`, asked for with
  "I want to have harmonics and try to make it say hello"): *Harmonics up to
  ×N* under the selected lines adds copies at 2, 3… N times the pitch, each
  quieter by its number, stopping before 12 kHz. The menu offers two examples
  in place of what is there (undoable): a whistled "hello", sine-wave speech,
  three lines on the first three formants; and a voiced one, a line per
  harmonic of a speaking pitch (26 lines of 27 points), each as loud as the
  formants then let it be, a Lorentzian bump per formant. The "h" is breath,
  which is noise, so it is only the vowel starting quietly. `addLine` now works
  segment by segment, multiplying the pitch by a fixed step a sample rather
  than raising to a power; the voiced example renders in 12 ms.
  Verified in the browser pane on a throwaway blueprint, then deleted, with
  real pointer and key presses: grab moving a line whole and a point alone,
  Select's click and Shift-click range (3 of 4 points), the right click menu,
  Ctrl+C, V, Z and Y, box select, a click with New line, New point on and
  beside the selected line, and Erase by click and by box. **Formatting**: the
  repo has no Prettier config, so `npx prettier` alone rewrites a file in
  double quotes at 80 columns; this file was put back with
  `--single-quote --print-width 180 --trailing-comma es5`.
- **Text to speech** (2026-11-07), asked for as "a separate section in the
  sound section for text to speech with a text field" after a drawn "hello"
  proved too fiddly to make higher at the end. *Text to speech* on Play a
  sound: the words (`say`, `{words}` filled in by the server before the PC
  gets them), a voice (deep, man, woman, child, robot) and a speed. It is
  `web/speech.ts`, with no imports (sound-design's one import is it, and the
  desktop zip carries it): **formant synthesis**, as speech synthesisers
  worked before recordings, a Rosenberg glottal pulse (its slope, as the lips
  radiate it) and breath noise through four resonators in a row set to the
  formants, with a peak-normalised resonator beside them for hiss (s, sh, f,
  th) and a closure, burst and breath for a pop (p, t, k). 42 sounds, ARPAbet
  named (`PHONEMES`), the formants the usual ones from Peterson and Barney and
  Klatt. **Words to sounds**: a dictionary of about 200 common and awkward
  words, then spelling rules (letter groups, a final e lengthening the vowel
  before it, soft c and g, an open first syllable being long, -ed and -s by
  what they follow), numbers said, a comma and a full stop pausing, and square
  brackets giving sounds exactly (`[HH AH L OW1]`). The pitch falls through a
  statement, lifts on stressed vowels and rises at a question's end
  (`autoPitch`). The noise has a fixed seed, so the board and the PC make the
  same bytes, which `blueprints-check` asserts. A sentence of ten words is
  made in about 20 ms. Not a modern voice: it sounds like the speech chips of
  the eighties, and English spelling defeats any short set of rules.
  **The voice editor** (`VoiceEditor.tsx`, *Edit the voice* on the box): the
  sounds as blocks as long as they last (click to pick and hear one, drag the
  right edge to lengthen, Delete to remove, *Stressed* on a vowel), the pitch
  line over them as dots (drag, click the lane to add, right click to remove;
  dashed while automatic), the waveform, the sounds typed, and every sound in
  a palette by group with a word that has it, a click playing it and adding it
  after the picked one or swapping the picked one for it. Undo and redo; keys
  heard by the window as in the sound editor. Kept as `voiceEdit` (a field
  kind of its own, `voice`) for the words it was made for, at 100% speed and in
  semitones from the voice's pitch, so speed and voice still apply; change the
  words and the box says the edit no longer applies, with *Forget them*.
  **A dialog taller than the screen squeezed its graph**: `.bp-tl` is a flex
  column, so the SVG shrank in height and drew small in the middle; it is
  `flex-shrink: 0` now. Verified: a real run on this PC said "Hello there" at
  5% (the agent made the WAV and reported it played), and in the browser pane
  the last pitch dot dragged up, OW lengthened by its edge, and AX swapped for
  EH from the palette, all saved as one edit; no sideways scroll at 375px.
- **Sharing as a picture** (2026-11-06), asked for as "png files where the
  details are inside the data for the PNG and it shows as an image of the
  blueprint". **Share** draws the board on a canvas (`share-draw.ts`, with the
  board's own `outAt` and `inAt`, so wires land on the same pins), always dark
  so a shared picture looks alike whoever made it, and `share-png.ts` writes the
  blueprint into it as an `iTXt` chunk keyed `BlueEverythingBlueprint`: name,
  graph, a format and a version. Any viewer shows the picture and ignores the
  chunk. **Import** (or a PNG dropped on the list) finds the chunk, checks its
  CRC, and offers the blueprint in a card that says how many boxes it has and
  what it could do on this PC once switched on (press keys, open websites,
  start games, listen for keys…), that habit boxes name the maker's habits, and
  how many boxes are a kind this app lacks. Adding it makes an empty blueprint
  and puts the graph on it, so the server cleans it box by box as any save is
  cleaned; **it arrives switched off**, as every new blueprint does. Share asks
  first when a box plays a file from this PC, since the path says where things
  are here. No library: the chunk and its CRC are a page of code, the call the
  icon and WAV writers made. Verified in the browser pane on the melee slide: a
  2650×3258 picture of nine boxes and six wires, imported back as a switched-off
  copy with every box, position, setting and wire the same, then deleted.
  **Share ▾ and Import ▾** are one button each with a menu (core's
  `useButtonMenu`): *As a file* or *To clipboard*, and *From a file* or *From
  clipboard*. Four buttons side by side crowded the bar and wrapped the list's
  top row. **The clipboard** (the same day). A browser re-encodes a picture put on the
  clipboard and drops its chunks, so the picture alone cannot carry it there:
  *To clipboard* writes the picture and a line of text in one `ClipboardItem`, so a chat
  that takes pictures gets the picture and a text box gets the text. The text
  is `toCode`: the name, so it reads as what it is, then `BEBP1.` and the
  blueprint deflated (`CompressionStream`, `deflate-raw`) in base64url; the
  melee slide is about 1,000 characters. `BEBP0.` is the same uncompressed,
  for a browser without the stream. `fromCode` finds the code anywhere in a
  pasted message. The two parts are handed to `ClipboardItem` as promises, so
  the copy starts inside the click, which Safari insists on; a browser that
  will not take the picture still gets the text. *From clipboard* reads it
  (the code first, then a picture whose chunk survived), and **Ctrl+V** on the
  screen does the same from the paste event, except in a text box, the Math
  field or the board, where Ctrl+V pastes boxes. Not verified end to end: the
  browser pane denies clipboard access outright. Ctrl+V was driven with a real
  code made by `toCode` from the melee slide, and *From clipboard*'s refusal
  says to use Ctrl+V instead.
- **A window older than a box type now says so** instead of going blank. Found
  testing this: the pane held the build from before the Variable box, opened a
  blueprint with one, and `specOf(...)!` threw. The board is not drawn when a
  blueprint has a box the screen does not know, because drawing the rest would
  save it without that box at the first change; it says to reload instead.

#### Folders on the list (2026-11-03)

A folder is a name in `blueprints.json` (`folders`), and a blueprint names the
one it is in (`folder`), so renaming moves nothing. They only arrange the side
list: nothing about a run reads them, and moving a blueprint (`PUT` with only
`folder`) changes nothing else, not even `updatedAt`, and starts and stops no
runs. Folders come first, by name, then what is in none. Each folds, per
device (`blueprints.folded`), and starts open; a folded one still shows the
blueprint that is open. A blueprint moves by its ⠿ grip, onto a folder or
anywhere else in the list to take it out (`web/List.tsx`, pointer events, the
menu folders' way), or by the **Folder** box above the board, for a keyboard
or a phone. **＋ Folder** names one in place; ✎ or a double click renames;
✕ removes the folder and moves what was in it to the top. A folder the file
no longer has puts what named it back at the top as it is read. Verified in
the browser pane: made, dragged into and out of, renamed, the box, removed,
with the eleven blueprints intact.

**Stored like Trips**: `data/blueprints.json`, written to a temporary file and
renamed, and a damaged file is refused rather than read as empty, since saving
over it would lose everything built. The last 100 runs are a file of their own
so the log churning does not rewrite the blueprints, and deleting a blueprint
deletes its runs. Runs are announced under a scope core does not name
(`blueprints`), which reaches only readers that ask for it, so a run does not
refetch every other screen.

Verified against the running app with throwaway blueprints, then deleted: a
template fitted and tested (a missing habit stopping the run with the reason,
then the right path once picked); a box dragged and a wire removed and pulled
again, both saved; a "task added" box started by a real task with the right
name and not by one without it; Run by hand, and refused from a non-button
event; the runaway limit; and at phone width, no sideways scroll and wires made
by two taps. **Not verified**: the attention events (a match ending), which
need the agent and a game, and the time-of-day timer firing at its minute.
*Every so often* was run for real: counted from switching on at one minute with
the first run straight away, it ran at 0.0s and 60.0s.

### Pictures of windows (2026-12-16)

Asked for from a video of a browser extension (github.com/arin-s/idleon-wisdom-helper,
MIT; the idea was taken, not the code) for the card-matching game in IdleOn,
which works only on the web version: a picture at the start of a round, and
one key that keeps whatever differs from it, so a card that has turned back
over still shows. Blake wanted it doable in Blueprints, with whatever boxes
that took.

**The boxes are general, on Blake's word the same day** ("add general features
to go into making this possible, not a specialized block for this purpose
only"). The first version was three boxes that fitted together one way (*Start
remembering a window*, *Remember what changed*, *Stop remembering*) and a
template. Now five, with pictures kept by name as variables are: *Take a
picture*, *Keep the difference* (gives `{different}`), *Do pictures
differ?*, *Show a picture*, *Forget a picture*. No template either: the
blueprint made from them is in his own list. **A new box is a piece that other
blueprints can use; what one blueprint wants is wired out of pieces.**

- **The agent takes the picture** (`agent/pictures.ts`): `PrintWindow` with
  `PW_RENDERFULLCONTENT` (without it a game drawn by the graphics card comes
  back black), which gives that one window's picture even when covered, so
  what is drawn over it is never in it. 18 to 26ms on IdleOn at 3440x1392,
  about 6ms more to compare. About 19MB each at that size, eight at most.
- **What differs** is in `web/pictures.ts`, with no imports: a pixel counts
  when red, green or blue moved by more than 24 (`TOLERANCE`). Where two are
  the same, the gathered picture is left alone, which is what lets it gather.
- **"How it normally looks"** (`watchNormal`) is the answer to the first real
  round, reported as "it forgets what cards were flipped over previously
  whenever I press Alt+W". The log had 10 to 14% kept a press where two cards
  are 1 to 2%: Alt+Q had been pressed before the cards were dealt, so every
  card's *back* differed from the start and was drawn over the faces. A
  picture taken this way is looked at five times a second, only with its window
  in front, until it is known to be right: retaken if a lot changes before it is first
  compared (2.5% of the window), or if something changes and goes back to what
  is not the picture. Going back to the picture proves it right and the looking
  stops. Judged in 16px blocks, so a timer bar proves nothing.
- **Shown with a layered window** (`UpdateLayeredWindow`), see-through,
  click-through, never focused, hidden whenever another window is in front. It
  follows its picture: what is kept later appears by itself.
- **Or in a box to move and resize** (later the same day, asked for "instead of
  the things like small, top left", with "make sure it's on top instead of
  getting behind the window when I click on IdleOn"). The four corners went, and
  one saved is read as the box (`upgradeFields`). Drag it anywhere, another
  screen included; sides and corners resize it and it keeps its shape
  (`gripAt`, `draggedBox`, asserted). **It takes clicks and never becomes the
  window in front** (`WM_MOUSEACTIVATE` answered `MA_NOACTIVATE`), or the game
  would lose the keyboard and the box, which is hidden while the game is not in front,
  would hide itself on the first press. **Every look puts it back above its
  window if that got over it** (`buried`): being topmost is enough for IdleOn,
  and not for a game that is topmost too and comes up on a click. A move
  without the button down ends the drag, since a press is heard up to 60ms late
  and the letting go may have been missed. Where it is left is a share of the
  game's window, kept by the picture's name in `data/blueprints-places.json`;
  off every screen, it starts in its first place again.
- **The box can be placed before a game** (*Show the box on my PC*, under the
  box, asked for "so I can pre position it"; `POST /api/blueprints/picture-box`,
  `placeBox`). It is up whatever is in front, until *Done*, leaving the
  blueprint, or five minutes untouched. What it will show is worked back to the
  *Take a picture* it comes from (`takenBy`), so it is the game as it looks now,
  in its shape and by its window; with the game not open, or looking switched
  off, a plain panel placed as if the game filled the main screen. That is a
  stand-in, never a picture: the other boxes say there is none yet, and the
  first real one takes its place where it is.
- **It obeys `noticeActivity`**: off, the boxes refuse and say where the switch
  is, and pictures already taken are let go of at once (from the settings
  change: the `attention` happening is said only when something moved).
- **Let go of** by *Forget a picture*, when their window closes, when the
  blueprint that took them is switched off or deleted (its run is long over by
  then, so the server keeps whose each is, `pictureOf`), after half an hour
  unused, and as the agent stops. Never written or sent; the server hears a
  percentage.
- **Only black counts as a window refusing its picture** (`isBlank`). It was any
  one colour, which refused a plain part of a window; found on the test window.

**The IdleOn blueprint listens only while IdleOn is open**, and acts only with
it in front. Its three combinations are registered, so meanwhile no other
program gets them either; Alt, Q, W and E on their own are untouched. The game
has to be on the games list to count as open, and an idle game is likely not on
it (a maximised window is not fullscreen): it is added by name in Settings →
Games, with *Interrupt me during this one* at Yes, or it holds every nudge for
as long as it is open.

Verified by replaying a recorded round of the real game (47 changes, its own
card faces) from a start with no cards on the table: the old rule kept 12.3% a
press, as reported, and lost the faces; this kept every face shown at a press,
with the deal seen, with it missed, and from a right start. Drawing, see-through,
the box, click-through and hiding were checked on a window made for it, the box
by presses posted to it: moved, resized, covered by its window and back on top,
shown again and after being forgotten in the place it was left, with whatever
was in front still in front.
**Not verified**: a game in exclusive fullscreen (nothing can be drawn over
one), a screen scaled past 100%, and a real
mouse on the box.

### Reading text, and lists (2026-12-16)

Asked for as "a block that reads text on screen with outputs an array with text
content, location on screen, and text color. That and ways to use/decipher
arrays", ahead of a blueprint for Towers of Babble that says what words the
rack can make. **Box packs to show or hide in the Add a box menu were said to
be for later**, and so is that blueprint.

- **A list is kept by name, as variables and pictures are** (`lists` in the
  server half, `web/lists.ts` for what is done to one), not carried on a wire:
  a fourth kind of wire would have needed every list box to be one thing after
  another anyway. An item is its text and, when read off a screen, its place and
  size in percent of the window and its color. Percent, so a filter still holds
  when the window is another size. `{item}`, `{item_x}`, `{item_color_name}`
  and the rest are one item in words.
- **In memory only**, since a list is whatever a screen said. Reading obeys
  `noticeActivity` as pictures do, and switching it off forgets every list with
  a place in it. A **Test** reads nothing: it goes by what is in the list now,
  and changes a copy.
- **For each** runs on the walk like Repeat: an inner one hands the outer its
  `{item}` back, going through a long list is not "a loop with no pause", and
  one wired back into itself still is (`loops.ts` says it above the board).
- **The reader is Windows' own** (`Windows.Media.Ocr`), in a PowerShell child
  given pixels on stdin (`agent/read-text.ps1`), so nothing is installed or
  downloaded. About a second the first time, then about 100ms a window; let go
  of after three minutes unused, and it ends when the agent does.
- **It finds nothing at all for letters on their own**, which a rack is. So
  *letter* mode finds the shapes itself (`web/letters.ts`), writes each one out
  over and over on a line of its own in six layouts, and the readings vote.
  Measured on made-up tiles, ten fonts at three sizes: 98% of letters and of
  numbers, the misses mostly under 14 pixels tall or very heavy type. The holes
  in letters are found too and settled by which was read better: taking them
  out sooner looked tidier and lost 85 letters of 1,560.
- The answer comes back on `POST /api/blueprints/read`, as a question's does,
  since the agent's next ask may sit for twenty seconds.

Verified with the real agent half against a window made for it: ten tiles read
in order, the little numbers in their corners filtered out by height, the red
word picked out by color. `smoke` drives the server's half by hand.
**Not verified**: the real Towers of Babble rack. A pixel font (IdleOn's)
reads poorly in word mode.

#### Words from letters, details, and writing on the screen (2026-12-16)

For Towers of Babble, whose rack *Read text* reads whole. Its file says what
every word does (`StreamingAssets/units.json`, 195,000 words), so the pieces
had to carry that along, and none of them knows the game:

- **Find words** (`find-words`): letters in, a list out. The file is read by
  `web/word-file.ts`: JSON with a list of things that have a word in them,
  wherever in it that is, or a word a line. What a thing says is laid flat
  (`flat`), so `{stat: "range", op: "add", value: 7}` is `range_add: 7`.
- **The file is read in a process of its own** (`agent/word-child.mjs`),
  ended after five minutes unused. A thread was tried first and gave back 70MB
  of 390; a process gives back all. 1.2s to read 33MB, then milliseconds;
  142MB while it is kept. **A task spread into a message brings its own `id`**:
  put the one it is answered by last, or the answer is nobody's.
- **An item has `info`** (details by name, `{item_damage}`) **and a `note`**:
  what is out of the ordinary, leaving out what most words say (`usualOf`), so
  it reads "tower, damage 26.3, range 9.2" and not nine numbers. Filter and Sort
  go by a detail or a sum of them (`detailOf`). *Best by* takes several with `;`
  between: a word goes by the first it has, those with an earlier one are before
  those with only a later (a tower's range and what a modifier adds to one are not
  the same sort of number), and those with none are last. It left those out at
  first, which emptied the list once it could be filtered. *Only where* … *says*
  filters before *Only the best* counts, which a Filter box after it cannot.
- **Write a picture** (`picture-write`) makes words a picture, so *Show a
  picture*'s box, its placing and its staying on top are all used as they were.
  It is drawn again at the size of its box, so it stays sharp. A line starting
  with # is a heading and " | " starts a column.
- **A written picture can have buttons** (the same day, asked for as "buttons I
  can press to change sorting instead of keybinds"): *Buttons above it* on
  Write a picture, one a line, and *Lit button*; *When I press a button in a box*
  (`on-picture-button`) hears them, giving `{button}` and `{button_number}`, so
  one box can set a variable for a whole row of them. The agent says which was
  pressed (`POST /api/blueprints/pressed`) and knows nothing of what it does.
  They are above the words so they stay put while the list under them grows.
  A press that goes under 5 pixels is a press and further is a drag, so a box
  that is all buttons can still be moved. Where they are is kept in shares of
  the picture (`Chip`), measured once, so a resized box wraps them the same.
  Pressed again while going starts over. The box is *idle* until its picture is showing.
- **A title, corner buttons, a second row, and lines that carry on** (the same day:
  "like an x button and a refresh button in the top right like it's a window", a
  filter, "more room for the text descriptions"). Corner names worth a sign are
  drawn as one (`CORNER_SIGNS`). Each row counts its buttons from 1 and the press
  says its `row`. `layOut` works out where everything goes once, for letters 1
  tall, so a resized box never wraps anew; `writeOut` only draws it. A change to
  something else reads as one (`range_add` 7 is "+7 range").
- **Best letters to keep** (`letters-keep`, asked for as "the most optimal
  rerolls"; `web/letter-odds.ts`). Dealt, not worked out: every way to keep some
  of up to 11 letters, or for more what nearly made words want kept, is dealt a
  few hands, the better ones more, and the last twenty thousands from a fresh
  start, or the luckiest would look the best. Every way has the same luck, and
  the seed is the hand, so the same rack gets the same advice. **A hand's best
  word is looked up by its letters** (each set of the different ones, a table of
  which words have just those): going through the words, best first, took 10 to
  18 seconds for a poor hand and this takes one to three. It is the finder's
  task with `keep` on it, so *Best by* and *Only where* mean the same. With
  several *Best by*, an average is of the first that any word has.
  **It goes by the best single word**, not the several a hand may be spent on.
  How Towers of Babble deals (read from its code, not guessed): Scrabble's
  counts; the chance of a vowel is 40% plus 35% of how far the hand is under
  40%, kept to 30 to 70%; letters put in the word are kept by a reroll and
  counted in that share. That is typed in his blueprint and not in the box.
- **Use up the letters** (`letters-use`, asked for as "a button I can press to make a
  guide to full clear my board"; `web/letter-cover.ts`). Towers of Babble calls it a Rack
  Clear: the rack empty after a word, which pays 10 wood, 10 ore and 5 crystal, the
  word bar's letters counting as still had. The order of the words does not matter.
  Worked out, not dealt: the best of what is left after a word is kept by which letters
  those are, as counts packed into two numbers, so 16 letters take about 0.1s and 24 of
  them seconds (20 all different, 14s, is the worst found). Fewest left over first,
  then the highest total. Two words that both have the rarest letter can be taken either
  way round, so a way is compared with those already kept. Checked against trying
  everything on 60 small hands. It keeps two lists, the words of the best way with their
  details and the ways, and is the finder's task with `cover` on it.
- **What to keep so they can all be used** (*To get: words that use every letter* on
  Best letters to keep, `aim`, asked for as "the best reroll possible to make sure I full
  clear"). The same dealing, with a hand worth 1 or 0 (`uses` on `keeping`, the task's
  `clear`), so the average is the chance. Whether a hand can be used up is asked tens of
  thousands of times, which `covering` is far too slow for: `clearer` stops at the first
  way, looks at every pair of words before any three, and keeps what it has worked out of
  a rest for the next hand (about 2µs for 8 letters, 40 for 16; it agreed with `covering`
  on 400 hands). A large hand also tries swapping every one, two and three letters. It is
  for one swap, the next one: a second in the same round costs ore in that game. About 3
  in 10 hands of 7 cannot be cleared, and 1 in 16 of 16.
- **Quests** (2026-12-18, asked for as "do the quests in the sorting too like you did full
  clear"). Towers of Babble's quests were read from its code (`Sim.Quests`: `Title`, `Tooltip`,
  `OnWordFormed`): 34 kinds, of which about twenty are about a word's spelling. What each needs is
  wired in his blueprint, and three general pieces made that possible:
  **a word's spelling is a detail of any list** (`spelling` in `lists.ts`: `vowels`,
  `consonants` without y, `letter_e`, `most_repeated`, `repeated_letters`, `same_ends`,
  `palindrome`; worked out only when a sum names one, and a detail the file has by that name wins),
  **`==` in a filter is says exactly**, **Look it up takes patterns** (`*`, `#`, `$1`; the first
  line that fits), and **`within` on the word boxes** keeps only the words also in another file,
  with the first file's details (cursed words and the mystery word's candidates are in the game's
  own lists, and in `units.json` too). The quest names are read off the screen as lines
  (*Read text*, ordinary writing since 2026-12-18: *small*, which reads it twice as large, took
  800ms where this takes 20 and read the same on a screenshot; the left 30% and from 3% to 50% down; it was 16%, which at another
  window shape cut off the major quest and the line under it), kept only when written on
  white (the panel; the map's building names are on green) and not in black (the *Major quest*
  heading). On a screenshot of the real game at 2560 wide every name came out right but a 5, read
  as S, and "LETTER" was once "LEITER", so the patterns are loose (`use * *s`, `*triple*word*`,
  `*8*r word`, which "8+ letter meta word" does not fit) and the picture lists what was not matched.
  The filter rows work on quests too (wired, with `babble_quests` remembering the view): a quest
  with more words than are shown is filtered, and one the filters would empty shows them all and
  says so. A quest nothing on the rack fits gets a reroll: *Best letters to keep* with that
  quest's needs and every fitting word worth 1 (`by: 1`), so its average is the chance of having
  one after the reroll. **The quests show first** and the rerolls follow: a first pass writes
  "Reroll: working it out…" under each and shows the box, then the loop goes round once more
  (`babble_qpass` 2, after a 1 ms Wait) and works them out, about a second each, which had held
  the box back. From 3% down the level's own panel is read too (on white like the quests), so lines
  with "difficult", "mods" or "wave" in them, and a map label starting with a bullet, are dropped.
  **"12+" is beyond Windows' reader at that size** (tried on a screenshot: "124", or gone), so
  `*a *r word` is the 12+ quest and `*an *r word` the 8+: the game only ever writes "A 12+" and
  "AN 8+".
  **The rack is read from 15% to 90% across**: at 16:9 it runs to 81%, and the 80% it stopped at
  lost the last tile. **Not verified on the game itself**, only on screenshots of it; the panel
  hides itself during a wave.
  **Three quests about the board are words too** (2026-12-19), and had been listed as not about
  spelling: *3 of a kind* is the same tower or harvester word standing three times at once (the
  easiest to spell again first), *Fully modded* is 4 buildings with 2 modifiers each (the best
  modifiers the rack makes), and the 8+ meta word is any word of 8 or more, not from the rack, so
  its letters are looked up as empty and its `shape` as `*`. Read off the screen they come as
  "3 CF A KIND" and "AN LETTER META WORD", which the patterns allow. The meta box is in
  his blueprint since the same day, and its typing box has been used in the game.
  **Meta words are a tab beside quests** (later that day, asked for so it "can inherit the
  filters"), having been a box of their own: `babble_quests` is 2 for it, the run works out the
  kinds, filters and order as for any list and parts from it just before *Find words*, then goes
  by the first filter's sum as a reroll does. *type letters* asks for the shape, a `+` at
  either end (he typed one, and the shape ignored it) is looked up into the shapes with 0 to 3 more
  `?` there, since `*` put 15-letter words first; none typed yet is any word. A shape can hold 64
  with commas now, not 20, as a `+` at both ends is 16.
  **And one can be locked** (the same day, "so I can focus on filling out the meta word and let me
  check off completed letters"): *lock a word* puts a button per word where the filters are, and the
  locked word's letters are buttons there after, numbered since a word may have one twice. Those the
  typed shape had are checked off by going through the word beside `{item_fill}`. Each letter left
  lists the best two on the rack starting with it, and the letters nothing can start get one reroll.
  It is all kept in variables, so it outlives a restart. A dry run's *List to words* did not see what
  the run had set, and a `+` at both ends of a long shape was cut at 200 letters; both fixed.
  **The mystery word is worked out from its definition** (2026-12-19, from a screenshot of the
  quest's tooltip): the game's `definitions.json` is a word file as it stands (`w`, and `d` for the
  meaning), and all 2,000 of `definition_quest_words.txt` have one, none the same. Alt+W with the
  pointer on the quest reads the tooltip (what is between *whose definition is* and *Reward*); the
  *definition* button asks for a few of its words instead. What it needed is general:
  **`detail ~ some words` in a filter is says nearly** (`nearlySays`), 7 in 10 of the words of three
  letters or more, a letter wrong in each allowed. On 500 of them, none missed, 95% came to one
  word and the rest to a few, as written or with a letter wrong in one word of six. The word
  helper keeps six files, not three, since this and the cursed words made five and the largest was read again each time.
  **It loads its code when it starts**, so a change to `lists.ts` reaches it five idle minutes later.
  The hover works in the game. **The level's panel ends at its *Show Mods* or *Hide Mods* line**
  (his idea, the same day): open, its mods were taken for quests, so only lines under that one count
  (looked for as "hide m" and "show m", since it reads as "Hide Mads"), and the words dropped before
  stay for when a tooltip covers it.
  **The reader drops spaces as well as numbers** ("A POINTWORD", 2026-12-22), so no pattern for a
  quest may need a space before WORD; every title in the game was tried without both. Vowel-heavy
  is 6+ letters with 2 consonants at most (y is a vowel): the code has a looser one for 5 letters
  behind `Quest.variant`, which the quest is never made with, and offering both cost him an *ayaya*.
  **A blueprint holds 400 boxes now, not 200** (`LIMITS`, with 800 wires and the no-pause limit):
  that blueprint was at 195, and boxes past the limit are dropped as it is saved, with nothing said.
- **Easier to read and make (2026-12-18)**, asked for as the board being hard to see, with
  "anything else to make everything easier to read, use, make, edit". **No more "Can use"
  lists**: a text box of an action has a `{ }` button by its label (`WordsPicker` in
  `Canvas.tsx`), and typing `{` opens it too, from the input's `InputEvent.data`, not a keydown,
  since focus moving to the finder during the keydown would put the `{` there. It finishes
  that `{` rather than adding another, and puts the word at the cursor. The field is a div then,
  or a label would hand the button's click to the text box. **Hints are two lines** until the
  field has focus (`.bp-field > .bp-hint`), with the whole of it as a tooltip. **A text area is as
  tall as its lines**, two to twelve (`rowsFor`). **A box can fold** (`folded` on the node,
  cosmetic like `color`: `cleanGraph` keeps it, `behaviour()` ignores it): only its head, its
  ways in and out (which sit above the fields, so no pin moves) and a line of what its fields say
  (`foldedSummary`). ▾ on the head, and the right-click menu for it, the selection or every box.
  **The status line says each kind of When once** (`whenItRuns` in `view.tsx`): a blueprint with
  eleven button boxes said "when I press a button in a box" eleven times.
- **The part of a window is drawn** (the same day, asked for as "a button where you draw a box,
  but there may be problems with full screen applications, so still let people edit the bounding
  box with text in a condensed format"). The four *Leave out* fields are `hidden` and drawn by
  `AreaField`: a 16:9 frame to drag a box in (or drag the box to move it, saved once on letting
  go), the four numbers in a row, and **Draw it on my PC**. That puts a sheet over the window the
  box looks at (`drawArea` in `agent/pictures.ts`): layered, dimmed, the part clear (alpha 1, not
  0, so clicks inside still land on it), never activated, with what to do written at its top.
  A drag keeps it (`trimOfBox`, `boxBetween` in `web/pictures.ts`), a click that drew nothing
  keeps the one before, a right click or three minutes gives up. It is a task answered on
  `/api/blueprints/read` like reading, since it waits on a person; `POST
  /api/blueprints/draw-area` waits for it, with `stop` to take it down. *The window in front*
  cannot be known from the board, where the browser is in front, so it draws over the main
  screen and says so; so does a game that is not open. Percentages go to a tenth now. Verified:
  posted clicks on the sheet over a test window gave 9.9 / 25.7 / 11.5 / 23.4, which is the
  window's arithmetic; a click left it up and a right click gave up. In the pane, with writes
  blocked: a drag in the frame, a move, the `{ }` list at the cursor, `{` typed, a fold, and no
  sideways scroll at 375. **Not verified**: the sheet over a real game, and a real mouse on it.
- **Find a box, and frames (2026-12-18)**, asked for from the suggestions after the pass
  above. **Find a box** on the board's bar (Ctrl+F with the board focused) matches every word
  typed against a box's kind, name and what each field says, and frames by name; the list
  says the field it was found in, the box's own line (`foldedSummary`) and the frame it sits
  in, since a blueprint has a dozen *Write a picture* boxes that differ only in their words.
  Enter goes to it (centred, at 80% zoom or closer) and on to the next; the arrows pick from
  the list while it is open. **Frames** are `frames` on the graph (`Frame` in `engine.ts`),
  cosmetic like `color`: `cleanGraph` keeps them only when there are any, so a graph without
  stays as saved, and `behaviour()` never read past nodes and wires. Which boxes are in one is
  where they sit (the middle of a box's head inside it), worked out when it is dragged, so
  nothing to keep in step. Dragged by its name it takes its boxes and any frame wholly inside;
  by the corner it changes size alone. **Pressed twice it is renamed**, not double-clicked:
  the board captures the pointer, so a `dblclick` lands on the board, and the second press
  has to `preventDefault`, or the browser moves focus to the board once the name box has
  opened and it closes again. The name grows as the board zooms out (15px / zoom, 48 at most)
  so it can be read from far off. *Put it in a frame* on a box's menu, *Add a frame here* on
  the board's, ▭ Frame on the bar; the frame's menu selects, folds or opens what is in it.
  Shared pictures draw them. Graphs were rebuilt as `{ nodes, wires }` in five places on the
  board, which would have dropped them; they spread the graph now. Verified in the pane with
  writes blocked and real clicks: found and gone to, a frame round four boxes, dragged (the
  four moved, the rest did not), resized, renamed by two presses, its menu, no sideways scroll
  at 375.
- **The sheet's words had no room**: `wide: 46` gave the text a line it measured as fitting
  and drew wider, so "give up" was cut to "give …". `wide: 54`; drawn at 16, 20 and 28 they
  end at 83% to 85% of the panel.
- **Quicker rerolls, and remembered (2026-12-18)**, asked for as "it takes a while". Three
  changes in `letter-odds.ts`, the same advice either way on the racks measured: the last long
  count is for the best five ways, not twenty (`FINAL_WAYS`), most of which were never shown;
  when every word is worth the same, a hand stops at the first that fits, except in that last
  count, which says which words come up and would have said "eeew"; and for long words (6 or
  more) a set of a hand's letters is counted first and skipped when it has too few for any of
  them, so a hand of 12 with no 12+ word tries one set and not a thousand (for short words that
  counting cost more than it saved). Measured on one quest each: 1.3s to 0.8, 1.8 to 0.7, 1.0
  to 0.5. And `word-child.mjs` keeps the last 32 answers by what was asked, since the dealing is
  seeded by the hand: a filter or a refresh on the same rack is answered at once.
- **The reroll aims at the filter** (2026-12-18, asked for as "based on getting higher of the
  modifier I am filtering for, not just score"): while the list is in order by score, *Best letters
  to keep* goes by the first filter picked, from its own table of the attributes' sums (a tower's
  number, then a modifier's add, then its multiplier), and the advice says what it counts ("26 →
  40 damage on average"). Put in order by anything else, it goes by that, as before.
- **Words of a shape** (2026-12-18, `shape` on both word boxes, `shapedLike` in `word-file.ts`),
  asked for as working out Towers of Babble's meta words from the buildings on the board. As a
  crossword asks: `?` one letter, `*` any number, `[aeiou]` one of those, commas between several;
  each word found has `fill`, the letters that went in the spaces (`{item_fill}`, left out of its
  note). With a shape, *Find words* with no letters is any word, since a meta word is not made
  from the rack; without one, no letters still finds nothing, so a rack read as empty does not
  list the whole file. *Only words starting with* takes several with commas, so `[{fill}]*` and
  a list of beginnings both ask "a word starting with one of these". **A running server drops a
  field it does not know as it saves**, so a blueprint using a new field is put in only after a
  restart.
  How the game makes meta words, read from its code (`Sim.MetaWords`): a building of foot size 2
  with a word, its first letter; a run is every such building touching the last, left to right or
  top to bottom (and backwards with the *mirrored* relic), and **the whole run** must be a word in
  `units.json` of 3 or more, not a factory; a building beside a meta word that does not spell on
  with it breaks it. Each building in one gets half the word's stats (`Strength` 0.5, raised by a
  talent): a modifier word's adds and grants at half, its multipliers half as far from 1; a tower
  or harvester word half what it has beyond its kind's default. A third modifier slot comes from
  claiming a quest (`GameController`: "gained a third mod slot!"), one per building, never a
  civilian, and a level's mod limit can hold it lower.
- **A loop through a Repeat's or For each's way on after the last is a plain loop**: only one
  back through *Each* nests a go inside the last, which is what `loops.ts` warns of in red.
- **The finder answers a press while it works that out**: the dealing is a
  generator run 15ms at a time, newest first (three at most), or every press of
  a sort button would have waited two seconds for an answer nobody wanted.
- **Stop my other runs** (`stop-others`): a second press of one box starts it
  over, but nothing ended what *another* box had started, so a slow run from
  Alt+W would have written its old words over what a button had just asked for.
- **Read text can keep to what is on one color** (`on`, `behind`, `near`; asked for
  as "so we can specify beige"). In letter mode it is applied before anything is
  read (`onlyOn`), which is also what makes it quick: the real game, 738ms to
  124. **The holes in what is kept are kept too**, since a letter may be told by
  its hole and what is behind a hole is the letter. They go again after the vote.
- **It can keep to several colors** (`also`), since an upgraded letter's tile in Towers of
  Babble is another: a V turned gold was missed. Silver `#bec0ae`, gold `#e7b43d`, diamond
  `#86c9cd`; gold measured, the others worked out from the tint the game puts on the same
  picture. To try a tile in another color, scale that color by the shading of a real one:
  multiplying a compressed screenshot by a tint blows up the noise in its darkest channel.
- **Only words starting with / with these letters in them** (`first`, `holds`,
  `spelledWith`) are on both word boxes, so the advice on what to keep is for the
  word being aimed at. His blueprint fills them from the tiles in the game's word
  bar, which are still letters he has, so both rows are read and told apart by how
  far down they are. **Holding tiles for a reroll puts them in that same bar**, so
  a *word bar: on* button in the corner switches the filter off.
- **Several filters at once, and a right click to sort** (asked for as "filter for
  multiple attributes"). The general pieces: `needs` on both word boxes (`having`:
  a line each, all of them, `;` for any one of), a third row, lit and marked
  buttons by name (`litAre`, `marked`), `mouse` on the button box, *Put in or take
  out* (`list-flip`) and *Look it up* (`look-up`), which is what turns a button's
  name into what it filters and sorts by without a box for each. **What is picked is
  kept in a variable as words**, since lists are forgotten with the app. A plain
  number every tower has (range 4, damage 5) is not *having* range, so those ask for
  more than the usual. Sorting by a detail counts only while it is one of two or
  more filters, and is the score otherwise: that rule is wired, as a list of what
  can be sorted by, and not in any box.
- **`{splash|0}` in a sum** is 0 where there is none (`or` on a word in `maths.ts`),
  without which a sum over six abilities was no number for any word lacking one. A
  `longtext` holds 4,000 characters now, for a table of such sums.
- **A note says whatever the words were sorted by** (`detailsIn`), even when it is what
  most words have. Eleven towers at 114.99 toughness with no health or armor beside
  them read as the box having lost them; they were all the ordinary 100 and 1.
- **What Towers of Babble does with its numbers**, read from its code and wired in
  his blueprint, not in any box: armor blocks `a / (a + 6.67)`, with no cap; shots a
  second are `((1 + 1/interval) / 2)^0.78`; crit is worth `1.1 + 0.007c` on average;
  poison is dealt each second for 3 seconds and every hit adds another, never crit;
  a burn aura is 0.63 a second for each point, to each enemy in it. Multishot and
  pierce multiply by his rule (1 + each, half for pierce, burn counted on 5 enemies).
  **Splash and chain go by the game's own numbers since 2026-12-18**, asked for from a
  guide's "Generic stat calculation" (Steam guide 3846138119, build 253): splash hits
  two others for 15% of the hit plus 1.25% a point, 40% at most; chain hits 1 + chain
  enemies, each jump 90% of the last (`10 * (1 - 0.9^(1 + chain))`); and no tower attacks
  more than 10 times a second. Splash had counted each point as a whole extra target, so a
  splash 4 tower read 75 where it does 21, and a +4 splash modifier 60 where it adds 6.
  The two others a splash reaches are his blueprint's guess, as the five in a burn are.
  **A tower does 10 more damage than its file says** (and reaches 1.32 further):
  `balance.json` has a scale that only the loader uses, and the loader was the one
  method the reader could not show. It said nothing, so the first DPS was wrong by
  that much while matching "the game's rules" exactly. A method that comes back
  empty is a question, not an answer.
- **Harvesting** is rounded to a whole amount, taken from 1 + multi harvest nodes
  at once, every interval (1.25 times it for ore, 1.5625 for crystal, no less than
  0.25s) and then a rest of `0.85 + 1.65 √(interval / 3.2)` seconds. The rest is why
  a fast harvester is worth less than its interval says.
- **A box hears its clicks through the hotkeys' pump**, so a test of one by itself
  has to run `PeekMessageW` and `DispatchMessageW` or it hears nothing.
- **A Variable box starts as a number**: words for its start come out as 0. A
  variable holding words is set by a *Set a variable* on the way.
- **A letter told by the hole in it is the whole letter** (`oneOfEach`): the A
  of the real rack was read right and measured as its hole, so a filter by
  height would have dropped it.

Verified on the real rack with the game open: ten letters of ten, and every
sort. **Not verified**: the box over the game itself. **Never test this by
copying a piece of the screen**: the test window was not in front, and the
copy was of whatever was. Draw `writeOut` to a file.

## Words that go together (2026-12-25)

Asked for as Towers of Babble's semantic bonuses: a modifier often seen with a
building's word gives it up to +50%. The box is the general piece, two lists
matched by what the words mean, and the game's rule is a sum in *How good a
match is*; nothing of the game is in the code.

- **Its files are ones the game has.** `resources.assets#semantic_vectors` is
  a file inside a Unity one, found by its length and name (`takeOut` in
  `word-child.mjs`, 8MB at a time) and only read. `web/word-vectors.ts` (no
  imports) reads the packed kind and the text one GloVe and word2vec come as.
- **`{rank}`, not `{closeness}`, is what the game goes by**: a modifier's place
  among the *common* ones of its own kind for that building (*Ranked among
  words with the same* `kind`). In full: a known pair, or the first 50, is
  +50%; 51 to 150 falls to +30%; and the second file counts only its first 50.
  All 6 pairs in the save it was worked out from agree.
- **Ties keep the second list's order**, so finding the modifiers best first by
  the lit sort is what orders those that give the same.
- **1.5 seconds the first time, 20ms after**: the files and the ranked groups
  are kept with the word lists, in the process that ends when unused.

**In that blueprint, not here:** what is built comes from the words in the
Inventory and Damage panels that the word list calls towers or harvesters,
plus *add buildings*, since the game writes it nowhere and its map labels
cannot be read reliably. A new level's name empties it. The list adds up, so
**one bad read stays all level**: the game's note "Buildings that can be moved
because they were placed this round" shows there, and half its words are
towers. Names are in capitals and messages are not, which is what *is in
capitals* is for (`ALONE_TESTS`: the tests with nothing to look for).

**A level's own word rules** ("must include the letter 'S'") are read off the
panel under the level's name. **"Level Mods:" says it is open, not "Hide
Mods"**, which is pale gray on white and was missed by the reader in one of two
screenshots; either will do. The panel is one text, asked of *Look it up* once
for each sort of rule (`1 {text}, 2 {text}`), since only the first line that
fits is taken. Closed, the last rules stand while the level's name is the same.
A letter alone on a line of its own is not read, and I and l look alike: the
box says so for both. `{first_letter}` and `{last_letter}` are there for the
rules about vowels at either end.

**A copy of a blueprint with test boxes added stops at 400 like any other**,
and drops the rest without a word: a trial of nine starts ran four of them
half joined up.

## Audited before 0.6.6 (2026-12-22)

- **A pattern somebody types is never made into a regular expression with
  more than one `*`.** *Look it up*'s `*` and `#` were one, and a line of stars
  took exponential time on the server, which is every screen. `patternOf`
  (`lists.ts`) walks the pattern by hand and remembers the places that failed.
  `shapedLike` collapses neighboring stars. `blueprints-check` times a hundred.
- **For each gives the server a turn** (`Effects.breathe`, awaited each go):
  `setImmediate` every 20ms or so. A loop of lists with nothing to wait for
  never let go of the thread, so nothing else answered and Stop was not heard.
  Tried on a real server with 2,000 rows inside 2,000: `/health` answered in 4
  to 44ms throughout and Stop ended it.
- **Words looked up in an object use `Object.hasOwn`**: `{constructor}` was
  filled with a function's source.
- **A picture opened as a blueprint is inflated with a count** and stops past
  `MAX_TEXT`; the size was only checked after it had all been unpacked.
- **The shared picture** (`share-draw.ts`) is up to 8,192 a side and 16 million
  pixels. The board shrinks to fit that; the title and foot do not shrink with
  it (`big`), since on 307 boxes the name was unreadable. The bounds include
  the wires' curves: one looping left went off the edge. A blueprint of
  hundreds of boxes is still too small to read box by box; the picture is for
  opening, and shows its shape.
- **`okToShare` looks for a path** (a drive, or `\\server`) in any field,
  since a word list's says the Windows user name.
