# Voice (packages/modules/voice)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

## Voice

Say the wake word, then `"I drank water"`, and the drink-water habit is ticked
off. `npm run voice-check -w @everything/server` proves the matcher; run it
before trusting any change to the phrase logic.

**Its own tab, not a section of Settings.** It is the only feature that holds a
microphone open, so the switch that turns it off must never be something you
have to go hunting through another screen for.

### Three tabs, split by how often you touch them

This screen grew from a switch and a text box into appearance, reminders,
shortcuts, enrolment, the vocabulary and every phrase you can say — one long
scroll in which whatever you came to change was always in the middle. It is
*General*, *Settings* and *Commands* now, the same idiom the Settings screen
uses, with the open tab in `useState` like every other bit of navigation here.

**The split is by how often you touch something, not by subject.** General is
what you actually open this screen for — is it on, is it hearing me, which
microphone, and the wake word. Everything set once and left is behind Settings.
The phrase list is long enough to deserve its own tab, and the two questions
"why is it not hearing me" and "what can I say" were never the same visit.

**The wake word is on two tabs, and it is one component rendered twice.** It
earns the duplication by being the setting people come back to: everything else
here is set once, while a wake word that keeps mishearing gets tried three or
four times in an evening — and somebody on Settings changing the decoys should
not have to switch tabs to change the word those decoys are about. What must not
happen is the two drifting, so there is one `WakeWordCard`; the version that
warns about a word the model cannot pronounce is the whole reason the box is
worth looking at, and a copy-pasted second one would be the one that quietly
lost it.

**The draft lives in the card, so switching tabs mid-edit discards it.** That is
the right loss rather than a bug: the two boxes are the same setting, and a
half-typed value appearing somewhere you did not type it is worse than starting
again.

### The screen must not be write-only

A switch reading "on" while the agent is stopped, the models are missing, or the
wrong microphone is selected is *worse* than no switch, because it looks like it
worked. So the agent reports what it is actually doing, and the Voice tab shows
it: whether the agent is alive, which device is open, a live input level, and
any error — the four states that have four different fixes.

`POST /api/voice/agent` is one endpoint doing both directions: the agent says
what it's doing and is told what to do in the same round trip. It has no live
connection to the server, so folding the answer into the report it was already
sending keeps that at one request rather than two.

**It long-polls.** The server holds the request open until something the agent
cares about changes, keyed on a `voiceVersion` counter bumped by settings and
habit edits and by arming a test. Asking on a timer instead lost both ways: at
10 seconds, a quarter of a test window was gone before the microphone was even
listening, *and* it cost a request every 10 seconds forever. Measured after the
change: **487ms** to enter a test, and 3 requests a minute idle instead of 6.

The exception is while a test runs, where the screen shows a live level meter
and wants frequent readings rather than a held connection — a 400ms poll, for
the forty-five seconds it lasts.

**A report is gathered before the config that arrives with it is applied**, so a
settings change would otherwise show up a whole poll late — which reads as "the
microphone I just picked didn't take", the exact doubt this screen exists to
remove. When something actually changed, the agent re-reports 600ms later, once
the new device has had a moment to open.

Status lives in memory on the server, like `currentWindowsDnd`. "Is a microphone
open right now" cannot be answered from a log, and writing a row every ten
seconds for it would be the polling this app avoids everywhere else.

### Starting it, rather than being told to go and start it

The status card answered a stopped agent with *"Nothing is listening. Start it
with Blue Everything.cmd."* — accurate, and exactly the friction the three
double-clickable files in the repo root exist to remove. An app that can tell
you something is not running can start it, so there is a **Start it** button
where that sentence was.

**It is not the Restart button.** Restarting stops the server too, and the
server is demonstrably fine — you are reading its response. Taking it down to
fix the other half would drop every open browser onto the offline screen to
solve a problem none of them had. `POST /api/agent/start` starts only the agent.

**And it hands off to `start.ps1 -AgentOnly` rather than spawning node itself.**
That script already owns the entry path, the working directory that lets
`--import tsx` resolve, and the log files; a second recipe here would be a
second thing to keep true. The switch exists because the ordinary path
**short-circuits on the server's port already being open** — so "the agent has
stopped while the server is fine" is precisely the case `start.ps1` could not
serve, and the button would have done nothing at all.

Registered in core beside `restartRoutes` and before anything optional, for the
same reason: "the agent has stopped" is a state the app must be able to fix from
inside, and a package must not be able to be the reason it cannot.

The button asks whether it *can* before offering, like the Restart button — over
Tailscale from the phone it genuinely cannot, since the agent runs on the PC. The
file name is still named in that fallback, because a machine with no
`start.ps1` has to be told something.

**The switch above it is the whole system, and now says so.** `voiceEnabled` is
a server-side setting, so turning it off from the phone closes the microphone on
the PC — but the card underneath reports a *second* thing, whether the agent is
running, and without a line saying which is which the two read as one confusing
switch.

**Which state the screen shows lags by up to `AGENT_STALE_MS` (45s).** That is
deliberate and not a bug to tighten: the agent long-polls, so an idle report
arrives about every twenty seconds, and a window much under a minute would
flicker the screen into "the agent is down" on an ordinary slow tick.

### Two keys, for what the wake word cannot do

**Voice → Keyboard shortcuts.** Both unset by default, both system-wide, so they
work from inside a game.

- **Turn voice on and off.** This is the one that had no alternative: a
  microphone that is off cannot hear you ask for it to be switched on, so before
  this the only ways back were the tray, a browser tab, or the phone.
- **Listen now, without the wake word.** Same tone, same popup, same command
  window — reached by a route that cannot be misheard. Strictly more reliable
  than the wake word, since nothing has to be recognised before it works.

**Neither ships set.** Registering one takes that combination away from every
other program on the machine, which is not a thing to do to somebody who has not
asked for it.

**It lives in the voice package, and works while voice is off.** Those are only
compatible because switching voice off does not *unload* the module — it disposes
the models and closes the microphone, while the agent half keeps polling, which
is how it learns to turn back on. Deleting the package takes the hotkeys with it,
which is right. The registering itself, and the virtual-key table, moved to core
(`agent/src/hotkeys.ts`, `agent/src/keys.ts`) when blueprints wanted hotkeys too;
the two keys and what they do stayed here.

**`RegisterHotKey` is given a window, not null.** With a window, `WM_HOTKEY` is
posted to it and `DispatchMessageW` routes it to a window procedure like any
other message. Registered against a null window the message lands in the bare
*thread* queue, where `DispatchMessageW` has nowhere to send it — and with three
pumps in this process, whichever peeked first would silently eat it.

**`MOD_NOREPEAT` is not optional.** Without it, holding the combination repeats
at the keyboard's autorepeat rate, which for "toggle voice" means flipping it
thirty times a second.

**A combination another program owns is reported, not logged.** `RegisterHotKey`
simply returns false, and a hotkey that does nothing is indistinguishable from
one that was never saved. Windows will not say *which* program has it, so the
message says what to do instead of pretending to diagnose it. Verified by asking
for `ctrl+alt+delete`, which Windows reserves.

**The server owns the flip.** `POST /api/voice/toggle` reads and writes in one
place, so two presses in quick succession cannot both read the same "before" and
have the second undo nothing. Local-only, like every other write that decides how
this machine behaves.

#### The number pad, and a Record button

`numpad0`–`numpad9` and the five operator keys are in `HOTKEY_KEYS`. They are the
natural home for a global hotkey — far from anything a game binds, and spare on
most keyboards — and they are spelled `numpad*` rather than reusing the digit
names because they are genuinely different virtual-key codes: registering `5`
does nothing for the pad.

Two things about them are worth stating on screen rather than leaving to be
found:

- **Numpad Enter is deliberately absent.** Windows gives it the same virtual-key
  code as the main Enter and separates them only by an extended flag
  `RegisterHotKey` cannot see, so offering it would be offering a key that
  silently binds a different one.
- **They follow Num Lock.** With it off the keyboard sends navigation codes
  instead, so the hotkey simply stops answering — and nothing else on screen
  would explain why. The field says so whenever the value contains `numpad`.

**`isGlobalHotkey` is stricter than `parseHotkey`, and the difference is real.**
`parseHotkey` refuses a bare *letter*, because sending one into whatever window
has focus is too easy to do by accident — but it allows a bare `f5`, which is
fine to *send* and disastrous to *register*: it would take F5 from every program
on the machine. Registering therefore requires a modifier outright. The screen
enforced this all along and the schema did not, which is the sort of gap that
holds until somebody uses the API directly.

**There is a Record button, and it reverses an earlier decision.** This shipped
as a text box only, on the reasoning that a capture box cannot see the
combinations Windows and the browser take first — `ctrl+w` closes the tab,
`alt+f4` the window, and neither reaches a `keydown` handler. That reasoning is
still true; it just is not a reason to withhold the button. **Both exist**: the
recorder for the ordinary case, the box for what it cannot capture, and a line
while recording saying which is which.

It reads `event.code`, the physical key, rather than `event.key`, which is what
that key produces. They differ exactly where it matters: `key` for the number pad
is `"5"` whether you pressed the digit row or the pad, and varies by layout;
`code` says `Numpad5` on every keyboard.

Three behaviours, all verified in the browser: a modifier on its own keeps
waiting rather than failing, since it is somebody still reaching for the second
key; a key with no modifier is ignored, matching what can actually be
registered; and Escape cancels.

#### Borrowing the microphone while voice is off

**Voice → "Let it work while voice is off"**, under the listen shortcut, off by
default. Switched on, that key is push-to-talk: voice stays off, the wake word
stays silent, and the key opens the microphone for **one exchange** before
closing it again. The setting is never changed — pressing it does not turn voice
on.

It is affordable only because of a number this project already measured. The
198MB resident cost is the price of an *always-on wake word*, not of listening,
and the models load in about 0.2s — which the leanness note names as exactly the
trade push-to-talk would make. Verified on this machine: **91MB with voice off,
222MB within a second of the press, back to 100MB when the window closed**, with
`voiceEnabled` still 0 throughout.

**A pause is borrowed through as well.** The agent cannot tell "off" from
"paused" — the server folds both into `enabled: false` — but the answer would be
the same either way: a pause silences the *wake word*, which is something the
room can trigger, and pressing a key on this keyboard is not. The pause is not
cleared.

**The window is a timer, not an event.** An exchange can end four ways — a
command lands, nothing usable is said, a retry reopens it, a follow-up reopens it
again — and hooking each would be four places that must all remember to close the
microphone. One bound that outlasts every path is a single thing to get right,
and being generous costs a few seconds of microphone rather than a leak.

#### Three ways it did nothing at all

Worth keeping, because each was silent and each looked identical from outside.

- **`EMPTY_VOICE_CONFIG` dropped the flag.** The agent rebuilds its config from
  that shell whenever voice is off — and this setting is *only ever read* in that
  state, so it was discarded in exactly the case it exists for. The hotkeys
  themselves had already been lost this way once.
- **`configure()` loads nothing.** It arms the listener's poll, and the models
  are pulled in on the first tick — so `listenNow()` on the next line found no
  recognisers and refused, every time. It is retried for up to
  `LISTEN_READY_MS` now rather than assumed.
- **The handler is `async`, so its rejection escaped the pump's `try/catch`**
  and landed as an unhandled rejection nobody prints. For the most consequential
  key on the machine, that is the worst available failure: indistinguishable from
  the key never being registered. It logs now, and so does every press.

All three were found the same way — by watching the agent's resident memory not
move — because none of them produced a message anywhere.

#### The hotkey outranks the speaker check

`requireKnownSpeaker` does not apply to a manually started exchange, and that is
a deliberate widening. It is a filter against the *room* — the television, a
video, somebody else talking — and none of those can press a key on this
keyboard. Holding it to a voiceprint would fail every time regardless, since
there is no wake word to take an embedding from, so the feature would read as
broken for exactly the people who had switched the protection on. The Voice
screen says so where the setting is, rather than leaving it to be discovered.

#### On and off mean what you can see, and four ways they did not

Reported as the hotkeys being weird and voice reading off when it was on. All
four were real, and each was the stored switch standing in for what the
microphone was doing.

- **The listen shortcut while voice is off never ran a command.** The agent
  opened the microphone and heard you, and `/api/voice/command` refused
  everything while `voiceEnabled` was 0, so every borrowed exchange came back
  `disabled`. It had been verified by watching memory rise when the key was
  pressed, which it did; nobody had looked at the answer. The listener now marks
  a shortcut exchange `manual`, and the server takes one while voice is off if
  *Let it work while voice is off* is on. It also skips the voiceprint for it,
  which it had been enforcing server-side even though the agent already
  skipped it: a key pressed here is the proof, and there is no wake word to
  take a voiceprint from. `smoke` covers all three answers.
- **The toggle flipped the stored switch.** Paused, or asleep because you had
  been away, the switch is on and the microphone is shut, so the key you pressed
  to get voice back turned it *off* and said "Voice off". The agent now works
  out what a press should make voice from what is actually happening
  (`effectivelyOn`: switched on, not paused, you at the desk, not a borrowed
  exchange) and sends that as a target; `/api/voice/toggle` takes it, and its
  own flip, kept for an older agent, counts a pause as off. A press within four
  seconds of the last goes from what that press asked for, since the answer
  takes a poll to come back. Turning it on also marks you present, because a
  key was just pressed here.
- **The screen showed the state from the last check-in**, which can be twenty
  seconds old: the voice loop spends most of its life parked in a long poll,
  and the report it parked with is what the server holds. Coming back to the
  desk, the toggle, and the listen shortcut now send a second report
  (`reportSoon`, 600ms after, once the models are in). The server keeps the
  latest body; the parked request only refreshes the timestamp. Measured with
  synthesised presses of the real shortcuts: on and listening 3s after the first
  toggle, off 3s after the second, and "listening for one command" 3s after the
  listen shortcut.
- **The big switch read "on" while paused.** It shows on only when the setting
  is on *and* not paused now, from the same two-second reading as the status
  card (`useVoiceStatus`, lifted out of the card so both use one answer).
  Switching it on while paused resumes, since saving `voiceEnabled` clears a
  pause. A borrowed exchange has its own line on the card, *Listening for one
  command*, instead of *Switched off* beside an open microphone.

#### It worked exactly once

The first version toggled voice off and then the key stopped working. Switching
voice off rebuilds the agent's config from `EMPTY_VOICE_CONFIG` — which is how it
forgets everything about a feature that is not running, and it dropped the
hotkeys with everything else. So the press that turned voice off also
unregistered the key that turns it back on, one poll later.

The code carried a comment saying the registration is deliberately *not* gated on
`enabled`. It was not; the config it read from had simply been emptied. **A
guard is only as good as the data still being there to guard**, and that is the
kind of gap only pressing the thing twice will find.

### Testing it

**Test it** arms a 45-second window in which the agent *reports* what it hears
instead of acting on it. `/api/voice/heard` refuses outside that window, so there
is no path by which checking whether the microphone works could quietly log four
glasses of water.

**A matched command ends the test immediately.** Running the full window anyway
meant standing there talking at a microphone that had already answered the
question, and every extra sentence added noise to the readout. Only a *match*
stops it — a command that matched nothing is exactly the case worth another go.

The window is generous because the first time through you are reading the
instructions and finding the wake word. It was 30s, and appeared to end early
for a second reason on top of that: the agent only learned a test had started on
its next poll, so up to a third of the window was spent not listening while the
countdown ran anyway.

The replay buffer is cleared at every utterance boundary, and at every wake —
under Vosk a close-talk headset could hold the gate open through breathing
between sentences, and a buffer spanning two deliveries came back transcribed
as one: "hey jarvis drink water hey jarvis drink water".

During a test the command recogniser runs alongside the spotter, and words
heard while still waiting for the wake word are reported as `speech`. That
distinction is the whole value of the test: "it can't hear me" and "it hears me
fine but the wake word isn't landing" look identical on a level meter and need
opposite fixes.

**The two models answer independently**, so the command recogniser can finish
before the spotter has said anything (under Vosk, a block or two before the wake
recogniser). Reporting that as "but not the wake
word" over a transcript that plainly contained it was a flat lie that sent you
looking for the wrong problem. The agent now decides `matchedWake` — it is the
only side that knows the wake word without the PWA importing zod — and the
readout says "wake word in there" instead.

`npm run voice-try -w @everything/agent` is the same idea without a microphone —
Windows' own speech synthesiser writes the audio, so it exercises the spotter,
the command recogniser and the block feed. It proves nothing about the speaker
check beyond the model producing an embedding, since it is not your voice.
`voice-listen` goes one further and drives the listener itself.

### Choosing a microphone

Stored as the device **name**, not its index. Windows renumbers inputs whenever
something is plugged in or unplugged, so a saved index quietly starts meaning a
different microphone. Matched on prefix, because `waveInGetDevCapsW` truncates
names to 31 characters — "Headset Microphone (5- Arctis Pro Wireless)" comes
back as "Headset Microphone (5- Arctis P".

A named device that is missing is reported as an error rather than silently
falling back to the default: "it stopped hearing me" and "your headset is
unplugged" want very different reactions.

### It stops listening when you are not there

An always-on microphone in an empty room is the one state this app should never
leave running by accident, so the agent closes it when `isAwayFromPc()` says the
chair is empty — the *same* function the server uses to decide whether a nudge
may go to your phone, so the two can never disagree about what "away" means.

It goes through the same `enabled: false` path as the off switch, which means
the speech models go too. Measured under Vosk, whose models were all resident
whenever it was listening:

| | listening | resident |
| --- | --- | --- |
| at the desk | yes | 204MB |
| away | no | **80MB** |
| back | yes | 199MB |

Decided in the agent from the snapshot it already has, rather than read back
from the server: closing a recording device must not wait on a round trip, and
must keep working while the server is down. So the call sits *above* the
in-flight and backoff guards in the attention tick.

The reason is reported on the heartbeat and the Voice screen has its own rung
for it — **"Asleep — you are away"** — placed before `listening` for the same
reason `paused` is: the setting is still on, so without it the screen would say
"Starting up…" at a microphone that had been closed deliberately.

**The trade is real and worth knowing.** Away needs 15 minutes with no keyboard
or mouse *and* no sound played, so reading something long in silence eventually
counts as gone — and the wake word will not answer until you move the mouse.
That is the honest cost of not holding a microphone open at an empty desk, and
the screen says which state it is in rather than leaving you guessing.

```
microphone ──► RMS gate ──► wake spotter ──► command recogniser
  (winmm)      (silence is    ("hey jarvis",      (any English, in a worker
                free)          ~50MB, always)      thread, loaded on wake)
                                                         │
                                                speaker check (ERes2Net)
                                                         │
                                                         ▼
                                                POST /api/voice/command
                                                (server decides intent)
```

### sherpa-onnx, and why it replaced Vosk

Switched 2026-10-14. Three models from the k2-fsa sherpa-onnx project, through
its prebuilt Node binding (`sherpa-onnx-node`, pinned at 1.13.8): a **keyword
spotter** for the wake word, a **streaming transducer** for the command, and a
**speaker model** for "only my voice". `engine.ts` holds all three; nothing
else touches the binding.

**The reason was the wake word.** Vosk could only listen for one by running a
general recogniser in a *closed grammar* — the wake word and `[unk]` — and a
closed grammar has to answer every sound with something it contains. Much of
this file's voice history was a fight with that: "harvest festival" landing on
"hey jarvis", a dog called Harley waking it, decoy words filled in by hand, and
confidence scores reading 1.00 for everything because inside a grammar the
chosen path is the only path. A keyword spotter is asked the right question —
*was this phrase said* — and can answer no.

Measured on the same synthesised audio with `wake-falsing`:

| | false wakes on chatter | wakes on the real thing |
| --- | --- | --- |
| Vosk, no decoys | 1 / 14 | yes |
| Vosk, decoys filled in by hand | 0 / 14 | yes |
| **spotter, no decoys** | **0 / 16** | yes — normal, fast, run together, name only |

Checked across "hey jarvis", "hey everything" and "hey computer", each 0/16.
The two new chatter lines are the ones most likely to catch a spotter out —
"hey are you coming to dinner" and "jars of jam".

**It answers mid-sentence, and that changed the shape of the listener.** Vosk
reported the wake word only when the whole *utterance* ended, so the command
had to be dug back out of a replay buffer once you stopped talking. The spotter
fires about 0.3s after the word itself, while the command is still being said.

**The wake word is still a runtime string**, which is the property Vosk was
chosen for in the first place. The spotter takes its keywords as text at
construction, so the box on the Voice tab still works without training
anything. The one wrinkle is that it takes them as **SentencePiece tokens**
(`▁JA R VI S`), not words, and the `modelingUnit`/`bpeVocab` options that encode
text for the streaming recogniser are not applied to keywords. `wake-tokens.ts`
encodes them. **The file is called `bpe.model` and is a unigram model**: BPE
merges got four of the nine example keywords that ship with it wrong, by id
order and by the stored scores alike, and unigram Viterbi got all nine. The
protobuf is read by hand — two fields of one message — the call `zip.ts` makes.

**The command recogniser is open-vocabulary**, which Vosk's grammar never was.
It writes "Hey, Jarvis, I drank 2 waters." with capitals, commas and digits, so
`cleanTranscript` lowers it, strips punctuation and spells numbers up to twenty
back out, since `spokenCount` reads words. The machinery that let the grammar
say "drank" (`spokenVariants`, the joined `nevermind` forms) no longer decides
whether a sentence can be heard. It stays, because the matcher still stems and
a recogniser that writes "nevermind" as one word still has to be answered.

#### Three models, three lifetimes

| | resident | loaded | why |
| --- | --- | --- | --- |
| spotter (gigaspeech 3.3M, int8) | ~50MB | while voice is on | it is what listens |
| command (kroko, English) | ~155MB | on wake, in a worker; dropped after 10 min unused | needed for seconds at a time |
| speaker (3D-Speaker ERes2Net) | ~25MB | on first use | only to check a wake word or enrol |

**The command model loads on the wake, and 10 minutes was the user's choice.**
Keeping it resident all day would be the 200MB this project already apologised
for under Vosk; loading it per utterance would put 1.4s in front of every
command. So the first command of a session pays the load and a run of them does
not.

**It loads in a worker thread, because the microphone's ring is 800ms.** Eight
100ms buffers, and the load is 1.4s: on the listener's thread it would drop the
start of the very command it was loaded for, and freeze the tray and the popup
while it did. In a worker, the audio sent meanwhile waits in the port's queue,
in order, for free. `command-worker.mjs` is plain JavaScript for that reason:
whether `--import tsx` reaches a worker is one more thing that could silently
leave voice deaf.

**And ending the worker is how its memory comes back.** The binding has no
explicit free; memory returns when the objects are collected. Terminating the
thread gives back all of it at a moment of our choosing — 196MB → 55MB in the
spike. The spotter and speaker model live on the listener's thread, so
switching voice off drops them and calls `global.gc`, which `start.ps1` exposes
with `--expose-gc` on the agent for exactly this.

**The window runs from when the recogniser could hear, not from the wake.** The
first command of a session waits 1.4s for the model, and what was said meanwhile
is queued rather than lost — so charging that second and a half to
`VOICE_COMMAND_TIMEOUT_MS` would time out commands that had been said perfectly
well.

#### Taking the wake word back out of the command, by time

The command recogniser is given **the whole sentence so far**, wake word
included, and the wake word is then dropped by *when* it was said. Each model
stamps every token with the moment its sound begins; the spotter's last token
is the start of the wake word's last syllable, and any word the recogniser says
started more than 0.1s after it belongs to the command.

Cutting the *audio* at the keyword was tried first, and it mangles the next word
however the cut is tuned, because a word cut in half is a different word:

| cut at the last token plus | "hey jarvis I drank two waters" | "…drink water" | "…skip this track" |
| --- | --- | --- | --- |
| 0.2s | "rank two waters" | "water" | "this track" |
| 0 | "i drank two waters" | "drink water" | "gip this track" |
| −0.1s | "i drank two waters" | "strike water" | "skip this track" |

Timing gets all of them right, and it beats dropping the wake word by *text* for
a reason that showed up on the first run: the recogniser heard one fast "hey
jarvis" as **"Hage Arba"**. Matched by text, that would have gone through as two
words of the command; matched by time, it went where it belonged. Speech
*before* the wake word in the same breath ("ok so hey jarvis…") goes the same
way.

`afterWake` still strips through a recognised wake word as a second line of
defence, and `hasCommand` still treats a transcript of nothing but the wake
word as you pausing to think.

**A test that stops feeding needs two seconds of silence, not one.** The
recogniser will not commit to an endpoint until its look-ahead has seen enough
quiet; a live microphone always supplies that, a test harness has to.

#### The tone waits for a pause

The spotter fires while you may still be talking, and a beep over the rest of
"…I drank two waters" is noise. So the "go ahead" tone plays once 300ms of
quiet follows the wake word, and not at all if you carried straight on — the
run-together case gets the result tone alone, as it always did. The popup still
goes up the instant the wake word is heard. `voice-listen` asserts both.

#### A quiet voice, and why boosting it would not help (2026-11-04)

Reported as "mute" in "mute my mic" being misheard, and quiet speech not
being picked up, with the question whether boosting the microphone would fix
it or cost accuracy. Measured with Windows' two voices over a room's noise, at
several volumes:

- **Gain changes nothing.** Every transcript was word for word the same with
  the audio normalised to an ordinary level as without. What goes wrong is how
  close the voice is to the room's noise, and gain raises both. At a sixth of
  normal volume "mute my mic" came back "use my mind" either way. So there is no
  gain stage, and the answer to a quiet voice is a closer microphone or less
  aggressive noise suppression in the headset's own software.
- **The gate was cutting off the wake word.** It opened on the first block over
  0.006, by which point a soft "hey" was half said, and the spotter heard half a
  wake word: at a peak of 0.012 it woke once in six, and fed everything, six.
  `gate.ts` now keeps the last half-second and hands it over when it opens, and
  sets the line at 2.5 times the room's noise (tracked as the quietest the room
  has been lately: down at once, up about twice a minute), between 0.002 and the
  old 0.006, so no room is stricter than before. In a room at 0.0015, wakes at a
  peak of 0.008 went from 0 of 6 to 6 of 6; at 0.0008 (a headset with noise
  suppression, as on this PC) 0.005 went from 0 to 6. A silent minute opens it
  0 times in all three rooms tried, `wake-falsing` still reads 0 / 20, and
  `speech-test.ts` uses the same class, so the harness measures the real rule.
- **"mike" is "mic"** (`SAME_WORD` in `shared/voice.ts`). The recogniser wrote
  "mic back on" as "mike back on" every time, so that phrase could never match.
- **Hotwords were tried and do not work with this model.** sherpa-onnx can bias
  the recogniser toward given phrases, but it needs the model's sentencepiece
  file to spell them, and the kroko release has only `tokens.txt`; spelled by
  hand, every line was refused. Beam search alone made no difference.

#### What carried over, and what did not

- **Leading attention words are still optional.** `wakeWordRequired` gives
  "jarvis" for "hey jarvis", and the spotter is handed both, so a swallowed
  "hey" still wakes it and a bare "hey" still does not.
- **One-word wake words are still allowed and warned about.** A spotter for
  "everything" fires on every "everything is fine" — that is the word's fault,
  not the engine's.
- **Decoys still work, differently.** They are keywords beside the wake word: a
  sound that matches "harley" better than "jarvis" is a hit on "harley", which
  the listener ignores. With no closed grammar they are needed far less, and the
  setting stays for the case `wake-falsing` cannot make — a slurred name across
  a room.
- **And the other way round: ways you say it** (`wakeAlikes`, 2026-10-29).
  Reported as it "thinking I said jervice and not jarvis", and the test's own
  readout showed what was going on: the *command recogniser*, which runs beside
  the spotter during a test, wrote "hey jervice", and the spotter, which is what
  wakes it, never fired. The spotter listens for the wake word's tokens as the
  model expects them said (`▁JA R VI S`), and a vowel off (`▁JE R VI S`) is not
  that. Measured on synthesised speech: "hey jervis", "hey jervice" and "hey
  jurvis" woke nothing listened for as "hey jarvis", and every one of them once
  "jervis" and "jervice" were listened for too, while "the service was slow",
  "I get nervous", "you deserve this" and "Jerry is coming" still woke nothing,
  in `wake-falsing`'s twenty lines of conversation (0 / 20 both ways). So a
  sound-alike is a keyword beside the wake word that **counts as it**, the
  opposite of a decoy, and one listed as both is a sound-alike.

  **Learned from you, not guessed.** The idea asked for was making
  phonetically similar words count for each other, and that is the matching
  `soundKey` does (`jarvis`, `jervis`, `jervice` and `jurvis` are all `jrfs`;
  `service` is `srfs`). But a key that coarse is far too generous to decide
  what wakes a microphone, so it only *offers*: during a test, speech that
  sounds like the wake word and did not wake it comes back with `soundsLike`,
  and the readout has **Count "jervice" as the wake word**. What wakes it is the
  spotter, told only the spellings you accepted. They can be typed too, on the
  card beside the decoys. Each is given to the spotter alone and after the wake
  word's leading words, as the wake word is.
- **The dictionary warnings mostly went away.** "Can this word be heard" was
  Vosk's lexicon: "unmute" was missing and a phrase using it never fired. An
  open vocabulary has no such list. What is left is spelling — a number written
  in digits is never in a transcript, since speech is written as words — so
  `unknownWords` flags that and nothing else, and the warnings on the commands
  screen say "write two, not 2". The wake word box only takes letters, so its
  warning was removed.
- **"Everything it can hear" was removed.** It listed the grammar, grouped by
  where each word came from, because a closed grammar's contents explained most
  of what voice did. An open recogniser has no list to show, and a screen
  presenting one would be a claim about a constraint that no longer exists.
- **The spotter is rebuilt only when the wake word or the decoys change**, not on
  every `version` bump, which also moves with each command phrase. It knows
  nothing about phrases, and a rebuild is half a second on the listener's thread.

#### Voiceprints from Vosk are stale, and say so

Vosk's speaker embeddings were 128 numbers and ERes2Net's are 192, and the two
cannot be compared — not even by truncating, since the dimensions mean nothing
to each other. `VOICEPRINT_DIMENSIONS` in `shared` is 192, and a voiceprint of
any other length is **kept but not enforced**: enforcing it would refuse every
command, since nothing can score against it, and deleting it would switch the
protection off behind your back. `/api/settings` carries `voiceprintStale`, and
the Voice screen says *Needs teaching again* until you enrol. The agent and the
server both skip the check, for the reason they both run it. `smoke` asserts
both lengths, both ways.

On synthesised voices the same voice scores 0.73–0.79 against itself and
0.15–0.21 against a different one, so the default 55% threshold sits well clear
of both.

#### The models arrive by themselves

Switching voice on with the models missing fetches them — about 100MB from the
sherpa-onnx GitHub releases, six seconds on this connection — and the Voice
screen says *Getting the speech models* with how far it has got. The agent
reports every second while it does, rather than parking in the long poll.
`models.ts` is the one function, and `voice-setup` calls it too. It replaced a
page of instructions — three zips, which folder each unpacks into, "keep the
folder name" — which was the open-a-terminal friction the double-clickable files
exist to remove.

**Each download's SHA-256 is pinned** in `voice-paths.ts` beside its size
(2026-11-11), and one that does not match is deleted and refused. The release
assets carry no checksum of their own, so the hashes were taken from a fresh
download whose unpacked models were byte for byte the ones this PC had run
since the spike.

Each archive is unpacked into a scratch folder and only the named files are
moved into place, so a half-finished download leaves nothing that looks
installed. Windows' own `tar.exe`, by path, for the reason the release packaging
gives. A failure becomes the error on the Voice screen and is retried after ten
minutes rather than at the listener's 10Hz. Once the new set is whole, Vosk's
DLLs and model folders are deleted; one still mapped by a running agent is left
for the next start.

**The file names are short on purpose.** onnxruntime reports a path over
Windows' 260 characters as the file *not existing*, and the upstream names
(`encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx`), under a checkout in a
OneDrive folder with spaces in it, did exactly that in the spike.

**It is cross-platform, which Vosk here was not.** The binding ships prebuilt
for Windows, Linux and macOS on x64 and arm64 as optional dependencies, so the
lockfile carries all six and npm installs the one that fits. That is a step
toward the platform goal above, not the end of it: the microphone is still
winmm, and on macOS the binding needs `DYLD_LIBRARY_PATH` pointed at its folder.

#### The tools

- `voice-setup` — fetch the models if missing, list the microphones, load the
  spotter and listen for three seconds.
- `voice-try` — the spotter, the speaker model and the command recogniser over
  synthesised speech, and what the server's matcher would do with the result.
- `voice-listen` — **the listener itself**, driven through a stand-in
  microphone at real speed: a paused command, a run-together one, chatter, and
  silence after the wake word, asserting what reaches `post` and when the tone
  plays. `createVoiceListener` takes a `microphone` option for it, and nothing
  else passes one.
- `wake-falsing` — the false-wake count. `EVERYTHING_WAKE_THRESHOLD` (0.25) and
  `EVERYTHING_WAKE_SCORE` (1.0) are read by the spotter, so a change can be
  measured here first.

`wake-probe`, `wake-confidence` and `voice-latency` were Vosk's: a partial
printed block by block, per-word confidence in grammar mode, and how long its
endpointer took. A spotter has no equivalent question to ask, so they went too.

The versions that were measured: `sherpa-onnx-node` 1.13.8,
`sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` (int8),
`sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06`, and
`3dspeaker_speech_eres2net_sv_en_voxceleb_16k`.

### The server decides what was said, the agent only hears it

The agent posts a transcript to `/api/voice/command`; all matching happens
server-side, like `/api/attention`. So phrases live next to the habit in the
database, are editable from the phone, and never have to be synced onto another
machine.

The agent *does* fetch a vocabulary hint from `/api/voice/config` to constrain
the recogniser. That is a recognition aid, not a decision. Its `version` is a
**hash of the words**, not a count — renaming a phrase from "drink water" to
"sip water" leaves the count identical, and a counted version left the agent
listening for the old vocabulary indefinitely.

**Audio never leaves the agent process.** There is deliberately no endpoint that
accepts a recording. Nothing is written to disk and nothing is logged but text.

**Voice cannot touch the vault.** Habits, tasks and notes only — a spoken
password manager is not a feature.

### What a phrase does is a blueprint (2026-10-29)

Asked for as "rework voice so it uses blueprints for its custom triggers and
all its outputs get put into blueprints". So a voice command is a blueprint: a
**When I say** box holds the phrases, and the Do boxes after it do the work,
which means a phrase can now do anything a blueprint can (check whether you are
in a game first, do three things, wait and nudge). The four choices asked
about, all taken as recommended: each old command became a blueprint of its
own; the Commands tab lists them with an **Open** button and **New voice
command**; *stop listening* and *never mind* stay voice's own; and a habit's
phrases are blueprints too.

**Voice keeps the hearing, blueprints the doing.** Matching a sentence, "this
and that" in one breath, asking when two tie and the follow-up window all stay
in voice, because they are about what was said. The two packages may not
import each other, so they meet in core's **spoken port**
(`server/src/spoken-port.ts`), the shape `push-port.ts` has: blueprints
provides the commands as it loads (`list`, `run`, `create`), voice asks, and
with Blueprints off there are none. One command per *When I say* box, its id
`<blueprint>:<box>`; `takesRest` is set when its Do boxes use `{said}`, so voice
never splits a dictated note as half of a chain; *Afterwards: stop listening*
is the old "no continuations".

**What the sentence knows goes in as words**: `{said}` is what came after the
phrase (a new note from "note buy milk"), and `{amount}` how many ("two
waters" is 2, "to max" is max), which *Tick a habit* reads when set to **As
many as I said**. A run answers voice within four seconds with what its Do
boxes said, in one line; one still going (a Wait, a Repeat) is "started, and
still going". Voice's outcome is `ran` or `failed` now in place of the eight
kinds it had, and "Try a phrase" asks the blueprint itself what it would do,
with nothing done and nothing written in its run log.

**Voice presses nothing any more.** Opening a site, media keys and starting a
game moved from `voice/agent/actions.ts`, which is deleted, to the blueprints
agent half (`agent/machine.ts`), with their guards: http and https only, a game
started from what the games list resolved (a path that exists, or
`steam://rungameid/<digits>`), and no media key while nothing is playing. The
server queues them as tasks on the long poll the agent half already makes for
key presses, and the step waits for the agent to say it did them, so a refusal
("Nothing is playing") is the answer voice speaks. New Do boxes: **Open a
website**, **Media control**, **Start a game** (a picker of the games list),
**Play music** (the Music tab's shuffle, asked over loopback as voice did) and
**Make a new note**.

**The conversion ran once, on the first start** (`blueprints/server/
convert-voice.ts`, the mapping in `rules.ts` so `blueprints-check` can test it).
Each `voice_commands` row of a converted kind became a blueprint, switched on if
it was, named by its label or by what it does ("Open youtube.com", "Start
Warframe"). The ids converted are in `data/blueprints-voice.json`, so a
converted blueprint you delete does not come back; the rows stay where they
were as the record, and voice reads only its own two kinds. Here it made seven.

**The habit editor's phrase box had done nothing for a while.** It wrote
`habits.voice_phrases`, which voice stopped reading when commands got their own
table (migration 0010), so a phrase typed there since was never heard. Those
were converted too, less any a command for that habit already had ("drink
water" was both, so it was made once). The editor now lists the voice
blueprints that tick the habit, each with **Open**, and makes a new one with the
tick already wired (`POST /api/habits/:id/spoken`, through the port, so core
names no package). The habit list's `voicePhrases` comes from the port too.

**The suites that boot the whole app have a data folder of their own now**
(`DATA_DIR`, set by `smoke`, `features-check`, `vault-api` and
`instance-check`). They had their own database and shared the real `data/`
with every package, so blueprints under `smoke` would have loaded your real
blueprints, written its test runs into your run log, and created its test
commands beside yours. Found before it happened, by asking where smoke's
blueprints would go. It also turned up that uploading a habit's picture did not
create the folder, which a fresh friend's copy would have hit too.

Verified on the running app: every converted phrase through Try a phrase,
landing on the right blueprint with the right action, two in one breath
included; a throwaway "When I say" blueprint run through voice for real, its
key press reported done by the agent ("Pressed ctrl+alt+shift+f11", a
combination another throwaway blueprint held, so nothing reached the window in
front); the Commands tab listing all seven with Open going to each; and the
habit editor's list. `smoke` drives the rest with the agent played by hand: a
gauge filled by "sipped two waters" and "to max", a game started by its path
and then by its Steam address, the agent's refusal coming back as the answer,
a path refused as a game, and a game not on the list or never run. **Not
verified**: saying any of it into the microphone, since voice is off here.

### A phrase can do five things, not one

*What follows describes the kinds before they became blueprints, kept for why
each rule exists; each kind is now the Do box named above, with the same
rules.*

`voice_commands` replaced `habits.voice_phrases`, which could only ever tick off
a habit. Migration `0010` copies the old phrases across and the column is then
left alone — the Voice tab is the single place phrases are edited, so two
sources of truth would only ever disagree.

| Kind | Does | Target |
| --- | --- | --- |
| `habit` | records one against it, honouring "two" / "three" | habit id |
| `note` | writes down whatever was said *after* the phrase | — |
| `url` | opens it in the default browser | http(s) address |
| `hotkey` | presses keys into the focused window | e.g. `ctrl+shift+m` |
| `media` | play/pause, skip, back, stop, volume, mute | one of `mediaActions` |
| `launch` | starts a game or app | an **exe on the games list** |
| `pause` | closes the microphone, for N minutes or until switched back on | — |
| `cancel` | drops the sentence in progress; the microphone stays on | — |

**`music` starts Spotify from the server, not by pressing keys**: shuffle,
random, queue, or stop topping up, as Connections → Music does. Voice and
integrations are separate packages and either can be deleted, so voice may not
import the shuffle. It POSTs to that package's own route on loopback instead,
which local trust lets through without a token. A 404 becomes "Music isn't
installed". The Music tab's settings are on the server, so voice plays with the same lists,
gap, recency, boosts and queue size; only Shuffle or Random comes from the command.

**The division of labour is deliberate.** Anything touching *data* happens on
the server, which owns the database. Anything touching *this machine* — a
browser, a keystroke — comes back as an instruction for the agent to carry out,
because the server is meant to be movable and has no business assuming it runs
on your desk.

#### Starting a game by voice, without a spoken "run anything"

**The target names a row on the games list, and the path is read from that
row.** That is the whole safety property of the kind, and it is the same rule
`POST /api/games/:exe/launch` follows: the path was filled in by the agent
watching that executable actually run here, so what a mis-heard phrase can start
is bounded by what this machine has already started on its own. A target that
could hold a path would be a spoken "run anything", which is a categorically
larger thing than "open the game I named".

So `isLaunchTarget` **refuses a separator rather than normalising it**. Accepting
`C:\Windows\System32\cmd.exe` and then merely failing to find a row for it
would work by accident, and what has to hold is the rule — that is what somebody
editing this next will read.

**Both ends check, and they are checking different things.** The server refuses a
target that is not a bare name and resolves the row; the agent refuses a path
that is not an existing `.exe` before handing it to the shell. One is about the
list and the other is about the disk, and they are the same check only while both
are right — the arrangement the zip reader's path guard already uses.

**Three failures are told apart, because they have three different fixes.** Not
on the list, on the list with no path known yet, and gone from disk. "It didn't
work" is not a fix; *"run it once and I will know where it is"* is — and the
editor says that at the moment you pick such a row rather than waiting for the
command to fail, since a row with no path saves perfectly and then answers with
what reads as the command being broken.

**The picker offers nothing when the list is empty**, and says why. An empty
dropdown is indistinguishable from a broken screen, and the fix — go and run the
thing once — is not guessable from one.

Nothing had to be added to the grammar: phrase words are expanded by
`vocabularyFor` whatever kind they belong to, so "start warframe" contributed
`start`, `warframe`, their generated forms and the run-together `startwarframe`
on its own. A game name the model cannot pronounce gets the same warning every
other phrase word already gets.

**Media commands are gated on something actually playing.** They go out as the
system media keys rather than a `hotkey`, so they reach whatever owns playback
without that window being focused — which is the point when the music is behind
a game. But an always-on microphone mishearing "skip" in a silent room is worse
than most misfires, because nothing happens that you would notice was wrong. So
`mediaIsPlaying()` in `audio.ts` gates them: no sound on the output meter in the
last two minutes and the key is never sent, with the overlay saying why.

The check lives in the agent because only it can see the meter, and it is the
same WASAPI reading `attention.ts` already takes each tick — so the guard costs
nothing. It refuses when the meter is *unavailable* too: an unknown answer is
not a yes for something that presses keys. The two-minute memory is deliberate,
so a track paused a moment ago still takes "play".

Volume steps send the key five times, because one press moves Windows' volume
about two percent and nobody means that by "volume up".

**`cancel` and `pause` are one choice on screen and two kinds underneath.** The
Voice tab offers a single "Stop listening", with a scope: *just this sentence*,
*for a few minutes*, or *until I switch it back on*. The first writes `cancel`,
the other two write `pause`. Offering them as two peers in the same dropdown
made two near-identical entries and left you guessing which meant "never mind".

The split stays in the data because they genuinely do different things: `cancel`
abandons the exchange, closes the follow-up window and takes the popup away
while the microphone stays open — the wake word works again immediately —
whereas `pause` shuts the microphone. Saying "never mind" should not cost the
next five minutes of voice, which is what using `pause` for it did. Editing a
saved command reads the scope back off the kind, so the round trip holds.

`pause` is the one that justifies the rest: an always-on microphone you can only
silence by walking to the keyboard is silent at exactly the wrong moment.
`voicePausedUntil` holds `-1` for "until switched back on by hand", which is
distinct from null, so the difference survives a restart.

**A pause needs a way out, and it must be the obvious one.** Two, in fact: the
Voice screen shows a **Paused** state with a *Start listening* button, and
switching the master toggle on clears the pause as a side effect. It first
shipped with neither — only a `/api/voice/resume` endpoint nothing called — so
an open-ended pause was a dead end, and the screen cheerfully reported
"Starting up… loading the speech models" at something that was never going to
start. `paused` has to be checked *before* `listening` in that status ladder,
because the setting is still on the whole time.

Guards on `hotkey` and `url`, since these are the parts with teeth: only stored
commands can fire, `parseHotkey` is an allow-list that requires a modifier so a
stray letter can never be sent, and only `http:`/`https:` open so the shell is
never handed a `file:` path or a protocol handler.

### The overlay at the cursor

`packages/agent/src/overlay.ts` — `CreateWindowExW` and GDI through koffi, the
same trick `audio.ts` uses for WASAPI and `mic.ts` for waveIn.
`npm run overlay-try -w @everything/agent` shows it without saying anything.

**It is core, not part of voice** — see **Popups and sounds** below. Voice was
where it was built, and leaving it there meant nudges could not use the one
surface in this app that draws above a fullscreen game.

Electron was rejected at 150–250MB to draw a tray icon and was never going to be
accepted to draw four lines of text. A borderless browser window was the other
candidate and fails the case that matters most: it takes most of a second to
appear and will not float above an exclusive-fullscreen game, which is exactly
when you are talking rather than typing. This appears in about a millisecond,
sits above everything, and is `WS_EX_NOACTIVATE` so it never steals focus from
whatever you are playing.

Three things there are easy to get wrong:

- **`DrawTextW` is in user32, not gdi32.** It is a layout helper built on GDI
  rather than a GDI primitive, and looking for it in the obvious library fails
  at load time with "cannot find function".
- **koffi's type registry is process-wide.** `win32.ts` already owns `RECT` and
  `MONITORINFO`, so the overlay's structs are prefixed. A collision throws on
  import and takes the agent down before it starts.
- **The message pump is polled, not looped.** Windows wants a thread sitting in
  `GetMessage`; Node owns this thread. So `PeekMessageW` runs on a timer — 16ms
  while visible, 200ms while hidden to drain strays — and `DispatchMessageW`
  calls the window procedure synchronously on the same thread, which is what
  makes the koffi callback safe. Nothing is ever invoked from a thread V8 has
  not heard of. The callback pointer is held in a variable so it cannot be
  collected while Windows still has it.

The window is created lazily on first use and kept, because recreating it per
utterance would waste the speed that justified building it. If it cannot be
created at all, voice carries on without it — a missing overlay is a poor reason
to lose the feature.

### Exclusive fullscreen, and why no window style fixes it

Reported from real use: in exclusive fullscreen, a popup made the game lose the
display and minimise, so it had to be clicked back into.

**It is not focus theft, and checking that first saved fixing the wrong thing.**
The window already refuses focus every way Windows offers — `WS_EX_NOACTIVATE`
at creation, `SW_SHOWNOACTIVATE` to show, `SWP_NOACTIVATE` to move, and
`WS_EX_TOOLWINDOW` to stay out of Alt-Tab. It never takes the foreground.

What happens instead is that **exclusive fullscreen owns the display rather than
merely the screen**. A game in true D3D fullscreen has the output to itself, and
for Windows to draw *anything* above it that mode has to break so the desktop
compositor can take over. Plenty of games read that as losing the display and
minimise. No style prevents it, because the cost is in compositing at all rather
than in who has focus.

So the only thing that works is to put the popup where the game is not.
`screenOwnedByGame()` finds the monitor the foreground window has claimed and
`place()` anchors to a different one — the primary if it is free, otherwise
whichever is left. With one monitor there is nowhere to go and nothing changes.

**Only for `RUNNING_D3D_FULL_SCREEN`, never for borderless.** Borderless is
already composited, so a popup over it costs nothing, and moving the window to
another screen would be a change of behaviour bought for no reason. That is why
the *shell's* notification state is asked rather than the geometry check the
games list uses: those two questions look identical and are not. It is also the
same call `quietReason` makes about Do Not Disturb, so nothing new is bound.

**A named screen wins.** Pinning the popup to a monitor is an explicit statement
about where popups go, and quietly overriding it would be worse than the flicker
this avoids.

Verified on this machine mid-game: the shell reported `RUNNING_D3D_FULL_SCREEN`,
the foreground window was a game owning the 3440×1440 primary, and the popup
resolved to the 1920×1080 beside it.

### Where it appears, and what face it wears

`cursor` is the original behaviour. A **5×5 grid** pins it somewhere fixed
instead, which is what a multi-monitor desk wants: the pointer is wherever you
last clicked, not where you are looking. Three by three only offered corners,
edges and dead centre, and a third of the way down the right-hand edge is a
perfectly reasonable place to want a popup.

Cells are `grid-<row><col>`, 1-indexed from the top left. Coordinates rather
than names because there is no honest English for the square two-fifths across
— "upper-midleft" is worse at saying where it is than a number. **The nine
original names are still accepted** and map onto the corners, edges and middle
of the finer grid, so nothing had to be migrated: a value the schema no longer
accepted would be a settings row that fails to save on the next unrelated
change. `placementCell()` in `shared` is the one place that reconciles the two,
and `place()` interpolates a fraction per axis rather than branching on names —
which is why a finer grid cost nothing to add. A pinned popup can follow **whichever screen
the mouse is on** or stay on **one named screen** — stored by device name
(`\.\DISPLAY25`), never by index, because unplugging a monitor renumbers the
rest exactly as it does microphones. A named screen that has gone falls back to
the mouse's rather than opening somewhere that no longer exists.

`listScreens()` uses `EnumDisplayMonitors` with a koffi callback and reports the
**work area**, so an anchored popup sits above the taskbar rather than under it.
The list is read live and comes from the agent — `window.screen` in the PWA
describes only the display that tab is on.

Avatars are **emoji by default**: Windows draws them in colour from Segoe UI
Emoji, so a gallery costs no checked-in binaries, matching how the app icons are
generated rather than committed. A picture of your own is uploaded to
`data/avatar.<ext>` — beside the database, not in it, because a settings row
read on every page load has no business carrying an image — and the agent
downloads it once per `avatarVersion`. GDI+ decodes it, since `LoadImageW` only
understands BMP and nobody has a BMP. A failed decode is silent: the gutter just
stays empty. (`probeAvatar()` was meant to report it, and nothing ever called
it; it was removed with the other unused exports on 2026-10-27.)

### It is a conversation, not a receipt

After answering, the listener calls `listenAgain()`: the microphone stays open
for one more command **without the wake word**, because having just replied it
is still your turn and making you say "hey jarvis" again would be the point
missed. A `pause` is the exception — you asked for silence, so carrying on
listening would be perverse.

**One box makes it one setting.** "Use this after a miss too" sits under the
follow-up slider and hides the retry card entirely — the two numbers are the
same for most people, and a second slider you have to keep in step is a chore
rather than a choice.

`voiceRetryMatchesFollowUp` is a **real flag, not `retry === followUp`**. Two
settings that happen to hold the same number is not the same statement as "keep
these together": inferring it would tick the box by coincidence and then start
dragging one slider with the other. `quietHoursEnabled` is a real flag for
exactly this reason, and for the same reason **the retry value is left alone
while the box is ticked** — resolved on read, so unticking gives back the number
you chose rather than whatever the follow-up happened to be. Verified: 12s,
ticked, follow-up moved to 9, unticked, still 12s.

Hidden rather than disabled, because a disabled slider sitting at a number that
is no longer in use is a worse lie than not showing it. The agent is told one
figure and never learns the box exists — judgement server-side, as everywhere
else here.

**It cost a type lie to get right.** `AppSettings` declared it `boolean`, the
row returns `1`, and `=== true` was quietly false — so the card never hid while
the setting saved perfectly. `api.ts` opens with a warning about exactly this;
every other boolean on that type is a `number`.

**How long it waits is two settings**, both 0–30 with sliders on the Voice tab.
`voiceFollowUpSeconds` is the wait after it *works* — you may add a second
thing. `voiceRetrySeconds` is the wait after it *misses* — you are about to
repeat yourself, which takes longer because you have to notice it failed first,
so it defaults higher at 8. **0 switches either off**, which is a legitimate
choice rather than a broken one.

The retry is **bounded to one per wake**. Reopening on every failure would let a
misheard cough hold the microphone open indefinitely: nothing said, retry,
nothing said, retry. `retryUsed` resets when the wake word actually fires again.

**Individual commands can opt out**, via `allowFollowUp` on `voice_commands`.
Chaining suits some and not others: two habits in a row is natural, while
opening a site or pressing a hotkey means attention has already gone elsewhere
and a live microphone is just exposure. Defaults on, so nothing changed for
commands that existed before the column did.

It is deliberately *not* the same number as `VOICE_COMMAND_TIMEOUT_MS`. That one
is how long it waits for the first thing after the wake word, where you are
part-way through a sentence and the answer is fixed. `inFollowUp` in `voice.ts`
is what keeps the two apart. The overlay stays up for whichever is longer, so
"it is still waiting for me" and "it has finished" are never the same picture.

When two commands answer to the same phrase the server returns `ambiguous` with
`choices` rather than guessing, and the overlay draws them as buttons.
`POST /api/voice/command/:id/run` carries out whichever is clicked. Guessing
would be the worst option available: a wrongly fired hotkey is not something
anyone would notice was wrong.

### Two commands in one breath

`"I drank water and skip this track"` does both. `segmentUtterance()` in
`shared` proposes the segments; `planChain()` in the server's `actions.ts`
decides whether to take them.

**Do not split on the word "and". It was tried, and it cannot be made to work.**
`spokenVariants` puts an `-ing` form of every phrase word into the grammar, so
`watering` is something the recogniser is allowed to emit — and *"water and" is
acoustically identical to "watering"*. Asked to choose, it frequently chose the
single word; the joint vanished and the sentence quietly did only its first
half. This is not fixable by tuning: `tracking`, `backing`, `minding` and
`thing` are all sitting in the same grammar, so narrowing it only moves which
pairs collide.

So the joint is never looked for. `segmentUtterance` walks the words left to
right and closes a segment the moment what it has accumulated matches a stored
command, then starts a new one. "and" is filler to `voiceTokens` and simply
lands inside whichever segment it falls in — and if it came back as "watering"
instead, that stems to `water` and the segment matches anyway. Dropping it
entirely ("drink water take vitamins") works too.

**Chaining is tried first, and has to be.** "I drank water and took my meds"
matches `drink water` perfectly as a whole sentence — every content word of the
phrase is in there — so resolving first and segmenting on failure would never
chain anything.

The rules are strict because the cost of being wrong is asymmetric. Failing to
chain means saying the second thing again; chaining something that was not a
chain fires a command nobody asked for, and with a hotkey in the list that is
not something you would notice was wrong. So:

- **every segment must match strictly** — no loose matching, no clipped-tail
  allowance. Those exist to rescue a sentence that would otherwise be lost
  entirely, and here there is a perfectly good fallback;
- **every meaningful word must be consumed**, or accounted for as a clipped
  command — see below. Words left over that are neither mean part of the
  sentence was not understood, and that abandons the whole chain, which is what
  keeps "I drank water and went to the shops" a single command. Trailing
  *filler* is tolerated; "…please" should not cost it;
- **at least two segments**, or it is simply one command;
- **no segment may be ambiguous**, because asking about one part of a chain
  means holding the rest of the sentence somewhere while a popup waits;
- **no `note`**, whose content is free text — "note buy milk and eggs" would
  file "buy milk" and try to run "eggs". A note is allowed to contain "and";
  that is rather the point of dictating one;
- **nothing runs until every segment has resolved**, so a chain never half-fires.

Anything that fails these falls back to resolving the sentence whole, exactly as
before. That is also what keeps a stored phrase containing "and" working: no
prefix of `salt and pepper` matches on its own, so it closes exactly one segment.

Segments close at the *earliest* point they match, so a phrase that is a strict
prefix of another would close early — but such a pair is already ambiguous in
the single-command path, and the leftover rule turns a mis-segmentation into a
clean fallback rather than a wrong action.

`and` stays in `ALWAYS_IN_VOCABULARY`, but for a smaller reason than it was put
there for: nothing reads it, and it is only there so the recogniser has
somewhere harmless to put the sound. A closed grammar must emit *something* for
every noise it hears, and denying it the real word only pushes the guess onto a
neighbour.

Each segment carries its own count — "two waters and three coffees" is 2 then 3.

#### A half-heard command must not vanish into the next one

A segment only has to *contain* its phrase's words, so a command whose tail is
clipped never closes and its words ride along until the next one closes for
both. `"pause the [music] and I drank water"` arrived as tokens
`[paus, drink, water]`, matched `drink water`, and **the pause was silently
dropped** — one command where two were asked for. That is worse than failing
outright, because the half that worked hides the half that did not.

So the words a segment carried that its own phrase cannot account for are
collected and offered to `matchVoiceCommandLoosely`, which exists for exactly
this: a command whose last word was never heard. Two conditions have to hold,
and the second is what stops it inventing commands:

1. **exactly one loose candidate**, and
2. **the leftovers contain only words of that candidate's phrase.**

The second is not optional. "went to the shops" loosely matches `go for a walk`
all on its own — "went" stems to "go", and the lenient matcher may lose the
phrase's last word. What rules it out is "shops", which belongs to nothing in
that phrase: a genuinely clipped command contains *only* its own words, while a
sentence about something else brings its own vocabulary.

Leftovers **inside** a segment that name nothing are ignored rather than fatal,
so a stray word the recogniser invented cannot cost a chain that is otherwise
perfectly clear. Leftovers **after** the last match are explained by no command
at all, so those do abandon it. The wake word is passed in and excluded, since
it is a leftover by this measure and must never become a command.

Recovered steps are flagged `lenient`, so the overlay says it guessed.

### The stemmer has to be the exact inverse of the generator

`spokenVariants` widens the grammar and `stem` folds it back, and CLAUDE.md has
claimed since the widening went in that "every generated form stems back to the
word it came from". **That was only ever tested on "drink", and was false
elsewhere**, in ways that silently lost common sentences:

- `-es` was stripped from anything, so `coffees` became `coffe` while `coffee`
  stemmed to itself — "I drank two coffees" could not match `drink coffee`. It
  is only a plural ending after a sibilant, which is exactly the condition
  `spokenVariants` uses to *add* it.
- `-ing` and `-ed` attach to a stem that has already dropped its silent `e`, so
  `taking` reduced to `tak` while `take` stayed `take` — **"I'm taking my
  vitamins" never matched `take vitamins`**. `dropSilentE` now collapses the `e`
  on both sides rather than trying to restore it, because putting it back
  correctly needs a syllable measure and still gets "agreed" and "paused" wrong
  in opposite directions. Two words differing only by a final `e` now collide,
  which costs nothing in a vocabulary of phrases you wrote yourself.
- The irregular table returned early and bypassed all of it, so `took` gave
  `take` against a stored `tak`.

**Doubling before `-ed` and `-ing` was the third case, and it broke a whole
class of ordinary short verbs.** "sip" gives "sipped", so stripping `ed` left
`sipp` while the stored `sip` reduced to `sip` — and the generator was no help
either, offering the grammar `siped` and `siping`, spellings nobody says and
Vosk drops as absent from its lexicon. So the recogniser could not emit the word
and the matcher could not have folded it back if it had. `jog`, `plan`, `stop`,
`nap`, `log` and `trim` all failed the same way. `undouble()` and
`doublesFinal()` are the two halves, and `l`, `s` and `z` are excluded from the
first because plenty of words simply end in those doubled — collapsing "pressed"
to "pres" would trade one broken class for another.

**A lone `-s` is never the plural of a word ending `-ss`**, which was a separate
pre-existing bug found by the round-trip check the above added: `press` reduced
to `pres` while `pressed` reduced to `press`, so the two halves of one word
stopped matching. `pass` and `floss` failed identically.

`voiceTokens` also filters filler **before** stemming as well as after, because
`FILLER` is spelled the way people write these words and `have` had already
become `hav` by the time it was checked.

`voice-check` now runs the round trip over a spread of endings rather than one
verb. A property this load-bearing has to be checked on the words that break it.

The outcome is `chained` with a `steps` array of ordinary outcomes. The agent
runs each `action` in the order it was said and gives the overlay a line per
step, so a part that failed stands out in its own colour instead of being buried
in a run-together summary. `allowFollowUp` is granted only if every part allows
it, and a `pause` or `cancel` anywhere in the chain closes the exchange —
otherwise the microphone would reopen on top of a pause that had just shut it.

`/api/voice/test` calls the same `planChain`, because a dry run that disagrees
with the real one is worse than none: it is believed.

### Matching is on meaning, not strings

`matchVoiceCommand()` in `packages/shared` compares stemmed content words with
irregular pasts folded, so one stored phrase `drink water` already covers "I
drank some water". Exact matching does not survive contact with speech
recognition.

Every content word of the phrase must appear — **except the last, and only on a
second pass.** The tail of a sentence is where speech actually gets lost: the
voice drops, Vosk decides the utterance ended, and "mute my mic" arrives as
"mute my". Strict matching then found nothing at all.

`matchVoiceCommandLoosely` is deliberately narrow, because looseness here ticks
off real things:

- only the **last** content word may be missing, never a middle one,
- the phrase needs at least two content words, so a one-word phrase can never
  match on nothing,
- it runs only after the strict pass found nothing, and
- it returns *every* candidate rather than a winner. "drink water" and "drink
  coffee" both reduce to "drink", and guessing between them is precisely the
  failure worth all this ceremony — so the overlay asks instead.

A single loose match still fires, but the overlay says so: *Drink water — 9 of
16 (heard "drink water" partly)*. Wrong data with nothing to prompt going to
look for it is the thing to fear, and that suffix is the prompt.

A habit with no phrases is unreachable by voice; it is never matched on its name.

**Unmatched speech is dropped, not filed as a note.** It used to become one, on
the reasoning that a silent drop had no way back so a junk note beat losing a
sentence. The overlay changed that: a miss is *visible* the moment it happens,
so the drop is no longer silent — while clipped speech had been filing a steady
stream of half-sentences ("mute my", "hey my go"). Notes come from a `note`
command now, and only from it. `/api/voice/misses` still lists the leftovers
from before.

The list is **grouped by what the command does**, in collapsible `<details>`
sections with a count each — a flat list stopped being scannable at about six
entries, and this is a list that only grows. `<details>` rather than hand-rolled
state, so keyboard and screen-reader behaviour comes from the browser.

Which sections are shut is remembered in `localStorage`; reopening them on every
visit is exactly the sort of small chore that makes a screen annoying. Empty
groups are hidden entirely, and saving a new command **opens the section it
landed in** — otherwise adding a hotkey while Hotkeys is collapsed looks like
nothing happened.

Phrases are editable in two places, on purpose. In the habit editor on the
Habits screen, next to the thing they belong to; and on the Voice tab, because
"what can I say, and how do I change it" is a question about voice, and
answering it used to mean leaving the screen and opening every habit in turn.
Both write the same `voicePhrases` array. Edits save immediately rather than
behind a Save button, matching how ticking a habit off works everywhere else.

`/api/voice/test` (Voice → "Try a phrase") answers "what would this
do" without doing it. The failure everyone hits is a phrase that reads perfectly
and never matches; the alternative way to find that out is repeating it at the
microphone while watching a log.

### The vocabulary was on screen

**Voice → "Everything it can hear"** listed Vosk's grammar, grouped by where each
word came from — typed, generated, always included — because a closed grammar's
contents explained most of the confusing things voice did ("I drank water" heard
as "resume water", since the grammar had no "drank"). Removed with Vosk: an
open-vocabulary recogniser has no list, and showing one would describe a
constraint that no longer exists. `/api/voice/vocabulary` and
`vocabularyBreakdown` went with it.

### Only responding to your voice

**Voice → "Teach it my voice"** — say the wake word ten times, and the mean of
the length-normalised embeddings is stored as the voiceprint. Enrolling on the
wake word rather than free speech means the enrolled vectors and the runtime
vectors come from the same words at the same distance from the same microphone,
which is what lets the threshold be strict.

**Enrolment is a mode the running agent enters, not a separate program.** It
cannot be anything else: the agent already holds the microphone, so a second
opener gets `MMSYSERR_ALLOCATED` — which meant the old CLI failed precisely when
someone was most likely to run it, with voice switched on. The server arms a
90-second window, the agent collects wake-word embeddings during it, and
progress appears both on the Voice screen and on the overlay at the cursor.
`npm run voice-enrol` still works and now drives that same path rather than a
second one.

Refused with a reason when voice is off or paused, since it borrows the
microphone that those turn off.

With an always-on microphone this is doing real work: it is what stops the
television, a video on this PC, or someone else in the room from logging habits.
**It is a filter against the room, not a security control** — a recording of your
voice passes it.

Checked in the agent *and* on the server. The agent's copy avoids a pointless
round trip per television advert; the server's is the one that cannot be
bypassed by a stale agent config.

`requireKnownSpeaker` defaults **off** and is switched on by enrolment. On by
default would have meant the settings screen reading "only respond to my voice:
on" while nothing was enrolled and nothing was being checked — a switch claiming
a protection it was not providing.

