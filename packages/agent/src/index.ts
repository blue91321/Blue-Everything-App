/**
 * The agent: on Windows, and on Linux since 2026-11-29 (`sense.ts`).
 *
 * One headless Node process: watch what you are doing, tell the server, and
 * raise the popup when the server says a nudge has earned it. No window and no
 * Electron — the UI is the PWA in a browser, and this stays a background
 * service that should be easy to forget is running.
 *
 * It raised Windows toasts once. Every one spawned PowerShell, because there is
 * no WinRT binding here — a process and a few hundred milliseconds for the half
 * of the notification you were *less* likely to look at. See the nudge loop.
 *
 * It does now put an icon in the notification area, which the header here used
 * to rule out. That line meant "not Electron, which wants 150-250MB to draw
 * one"; `Shell_NotifyIconW` wants four calls and a struct. See `tray.ts`. Being
 * easy to forget is running turned out to be a virtue only up to the point
 * where you want to stop it.
 *
 * On Linux it is the same loop with less around it: popups are desktop
 * notifications, sounds go through PipeWire, and the tray icon, closing with
 * the window, voice and blueprints' keys are Windows-only, each said once in
 * the log as it starts. None of those is what the agent is for; noticing a
 * game and holding a nudge for its end is, and that runs everywhere.
 *
 *   npm run agent -w @everything/agent
 */
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { isAwayFromPc, type AttentionReport } from '@everything/shared';
import { AttentionMonitor, type AttentionSnapshot, type StoppingPoint } from './attention.js';
import { ServerClient, ServerUnreachable } from './client.js';
import { agentConfig, assertConfigured } from './config.js';
import { applyServerGames, registerExtraGames, setGameDetection } from './games.js';
import * as popup from './popup.js';
import { setAccent } from './display.js';
import { setSoundEnabled, setSoundVolume, setTones } from './sound.js';
import { platformName } from './sense.js';
import type { Tray, TrayCopy } from './tray.js';

/** The tray, closing with the window, voice and blueprints' keys are Win32, and load only here. */
const windows = process.platform === 'win32';

assertConfigured();
/*
 * The config file's list is still honoured, and is now the *fallback* rather
 * than the source: the server owns this list so the Games screen can edit it,
 * and `EVERYTHING_EXTRA_GAMES` stays useful for a machine that has not paired
 * yet or a server that predates the screen.
 */
registerExtraGames(agentConfig.extraGames);

/**
 * What the server last told us, so a list that has not moved costs no request.
 *
 * Empty rather than null to start with: an older server sends no version at all,
 * and the agent must then keep behaving exactly as it did rather than fetching a
 * list that does not exist.
 */
let knownGamesVersion = '';

const client = new ServerClient();
const monitor = new AttentionMonitor();

/** Backoff so a stopped server produces one line of log, not one per tick. */
const BACKOFF_START_MS = 15_000;
const BACKOFF_MAX_MS = 5 * 60_000;
let backoffUntil = 0;
let backoffMs = BACKOFF_START_MS;
let offlineReported = false;

/** Serialises reports so a slow response can't overlap the next tick. */
let inFlight = false;
/** Asked to check in now while a report was already out: look once more after it. */
let lookAgain = false;

/** Check in now: a blueprint has just queued a nudge, which shows on the next report. */
function checkInNow(): void {
  if (inFlight) lookAgain = true;
  else monitor.checkNow();
}

/**
 * How long a nudge's popup stays up.
 *
 * Longer than a voice result, which answers a question you just asked and can
 * go as soon as it is read. A nudge arrives unprompted, so it has to survive
 * you looking up a moment after it appeared.
 */
const NUDGE_POPUP_MS = 9000;

const clock = () => new Date().toLocaleTimeString('en-US', { hour12: false });

function toReport(snapshot: AttentionSnapshot, stoppingPoint: StoppingPoint | null): AttentionReport {
  return {
    at: snapshot.at.getTime(),
    state: snapshot.state,
    reason: snapshot.reason,
    exe: snapshot.foreground?.exe ?? null,
    title: snapshot.foreground?.title ?? null,
    idleMs: snapshot.idleMs,
    ...(snapshot.idleKnown ? {} : { idleUnknown: true }),
    // A nudge handed to a device that cannot show it is a nudge lost (`popup.canShow`).
    ...(popup.canShow() ? {} : { cannotShow: true }),
    liveGames: snapshot.liveGames,
    fullscreenApp: snapshot.fullscreenApp,
    gamePaths: snapshot.gamePaths,
    gameUrls: snapshot.gameUrls,
    windowsDnd: snapshot.windowsDnd,
    audioPlaying: snapshot.audioPlaying,
    stoppingPoint: stoppingPoint ? { quality: stoppingPoint.quality, reason: stoppingPoint.reason } : null,
  };
}

monitor.on('tick', async (snapshot, stoppingPoint) => {
  /*
   * Release the microphone when the chair is empty.
   *
   * Decided here, from the snapshot the agent already has, using the same
   * `isAwayFromPc` the server uses to decide whether a nudge may go to the
   * phone — one definition of "away", so the two can never disagree about it.
   *
   * Deliberately *above* the in-flight and backoff guards: whether to hold a
   * recording device open must not depend on a round trip, and must keep
   * working while the server is down. An always-on microphone in an empty room
   * is the one state this app should never leave running by accident.
   */
  voice?.setPresent(!isAwayFromPc(snapshot));

  if (inFlight || Date.now() < backoffUntil) return;
  inFlight = true;

  try {
    const { deliver, soundEnabled, soundVolume, accentHex, tones, gameDetectionEnabled, noticeActivity, gamesVersion } =
      await client.report(toReport(snapshot, stoppingPoint));

    // Whether to look at the screen at all (onboarding asks). Absent from an
    // older server, which means yes, as it always did.
    monitor.setWatching(noticeActivity ?? true);

    /*
     * Detection, and the list, from the server.
     *
     * `?? true` for the switch, because an older server sends nothing and the
     * default is on — the same reading of silence `soundEnabled` takes.
     *
     * The list is only fetched when the *hash* has moved, so the ordinary cost
     * of this block is one comparison. An older server sends no version, which
     * leaves `knownGamesVersion` empty and this never fires: the agent then
     * keeps the shipped list and whatever the config file added, which is
     * exactly what it did before any of this existed.
     */
    setGameDetection(gameDetectionEnabled ?? true);
    if (gamesVersion && gamesVersion !== knownGamesVersion) {
      try {
        const watched = await client.watchedGames();
        applyServerGames(watched.exes, watched.off ?? []);
        knownGamesVersion = watched.version;
        console.log(
          `[${clock()}] games: ${watched.exes.length} added, ${(watched.off ?? []).length} switched off`
        );
      } catch {
        /*
         * Left for the next tick rather than retried here. The version is
         * unchanged, so this simply happens again in a few seconds — and
         * failing to update a game list must never cost the heartbeat, which is
         * what actually delivers nudges.
         */
      }
    }

    // A server that predates the column sends nothing; on rather than off is the
    // right reading of silence for a setting whose default is on.
    setSoundEnabled(soundEnabled ?? true);
    setSoundVolume(soundVolume ?? 50);
    /*
     * The popup follows the app's accent. Applied on every heartbeat rather
     * than once at startup: picking a colour on the Settings screen should
     * reach the one window that appears over a fullscreen game without
     * restarting the agent, and this costs a regex on six characters.
     */
    if (accentHex) setAccent(accentHex);
    // Likewise: an absent map leaves every event on its default rather than
    // silencing the app because an older server did not know about tones.
    setTones(tones ?? {});

    if (offlineReported) {
      console.log(`[${clock()}] server back`);
      offlineReported = false;
    }
    backoffMs = BACKOFF_START_MS;

    for (const nudge of deliver) {
      const suffix = nudge.escalated ? ' (deadline passed)' : '';
      const body = nudge.body ?? stoppingPoint?.reason ?? '';
      console.log(`[${clock()}] nudge: ${nudge.title}${suffix}`);

      /*
       * The overlay, and only the overlay.
       *
       * This used to raise a Windows toast as well, on the reasoning that the
       * two fail in opposite ways: the overlay gets *noticed* — it draws above
       * an exclusive-fullscreen game, which is exactly where a nudge lands —
       * while the toast *persists* in the Action Centre afterwards.
       *
       * The toast is gone because of what it costs to raise one. There is no
       * WinRT binding here, so every notification spawned PowerShell: a process,
       * a few hundred milliseconds, and a flash of console at the moment the app
       * is trying to be unobtrusive. Paying that for the half you were less
       * likely to look at was the wrong way round.
       *
       * What is genuinely lost is the Action Centre entry — a nudge you miss is
       * now missed, rather than waiting in a list. The queue still holds it: an
       * undelivered nudge is on the Dashboard either way, which is the place
       * this app already asks you to look.
       */
      popup.show({
        title: nudge.title + suffix,
        lines: body ? [{ text: body, tone: nudge.escalated ? 'bad' : 'muted' }] : [],
        forMs: NUDGE_POPUP_MS,
        sound: 'nudge',
        // An older server sends none, and the app's accent is the right answer then too.
        accent: nudge.accent ?? undefined,
      });

      // The popup cannot fail the way a spawned process could, so there is no
      // longer a "did it actually reach the screen" to gate this on.
      await client.acknowledge(nudge.id).catch(() => {});
    }
  } catch (error) {
    if (error instanceof ServerUnreachable) {
      if (!offlineReported) {
        console.log(`[${clock()}] server unreachable at ${agentConfig.serverUrl} — retrying quietly`);
        offlineReported = true;
      }
      backoffUntil = Date.now() + backoffMs;
      backoffMs = Math.min(backoffMs * 2, BACKOFF_MAX_MS);
    } else {
      console.error(`[${clock()}] ${(error as Error).message}`);
      backoffUntil = Date.now() + BACKOFF_MAX_MS;
    }
  } finally {
    inFlight = false;
    if (lookAgain) {
      lookAgain = false;
      setImmediate(() => monitor.checkNow());
    }
  }
});

monitor.on('change', (snapshot, from) => {
  console.log(`[${clock()}] ${from} -> ${snapshot.state}  (${snapshot.reason})`);
});

monitor.on('stopping-point', (sp) => {
  console.log(`[${clock()}] stopping point (${sp.quality}): ${sp.reason}`);
});


/* ------------------------------------------------------------------ */
/* Voice — optional, and loaded only if it is actually here            */
/* ------------------------------------------------------------------ */

/**
 * Everything voice does lives in `./features/voice/`, which can be deleted.
 *
 * Presence is checked before importing rather than by catching the import's
 * failure. Both would work for a missing folder, but `ERR_MODULE_NOT_FOUND` is
 * also what you get when the feature *is* installed and something it depends on
 * is not — koffi, say. Catching the error alone would report a broken
 * installation as an absent one, and send whoever is debugging it looking for a
 * folder that is sitting right there.
 *
 * So: if the folder is gone, say so and carry on. If it is present and fails to
 * load, that is a real error and it is thrown.
 *
 * The import is `await`ed at the top level, which this file can do — it is ESM.
 * The cost is that the attention monitor starts a few milliseconds later, which
 * matters not at all against a 5-second tick.
 */
/**
 * Structurally typed rather than imported from the feature.
 *
 * Core must not import `features/voice`, not even a type: a type-only import is
 * erased at runtime and so would not crash, it would just fail the type check
 * for whoever deleted the folder — silently, until they tried to build. Naming
 * the two methods used here costs a line and keeps the boundary real.
 */
let voice: { stop(): void; setPresent(present: boolean): void } | null = null;

/**
 * Where a package's agent half lives, or null if the package is not installed.
 *
 * `packages/modules/<id>/agent/index.ts`, found by looking rather than by a
 * static import — the folder is deletable, and a static `import` of a path that
 * may not exist is exactly what stops the build for whoever deleted it.
 *
 * Both extensions are tried, because the agent runs through `tsx` from source
 * today and a compiled build would leave `.js` beside it. This must not start
 * lying then.
 */
function moduleAgentEntry(id: string): string | null {
  const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../modules', id, 'agent/index');
  for (const extension of ['.ts', '.js']) {
    if (existsSync(`${base}${extension}`)) return `${base}${extension}`;
  }
  return null;
}

const voiceEntry = moduleAgentEntry('voice');

if (voiceEntry && !windows) {
  // Its microphone and hotkeys are winmm and user32; sherpa-onnx itself would run here.
  console.log(`[${clock()}] voice is Windows-only for now — running without it on ${platformName}`);
} else if (voiceEntry) {
  /*
   * A genuine dynamic import of a file URL, unlike the static
   * `() => import('./features/voice/index.js')` this replaced. The path is only
   * known at runtime now, which works because the agent runs through tsx rather
   * than a bundle — the same trade the server's module loader makes.
   */
  const { startVoice } = (await import(pathToFileURL(voiceEntry).href)) as {
    startVoice: (serverClient: typeof client, clock: () => string) => typeof voice;
  };
  voice = startVoice(client, clock);
} else {
  console.log(`[${clock()}] voice is not installed — running without it`);
}

/* ------------------------------------------------------------------ */
/* App integrations — also optional, also deletable                    */
/* ------------------------------------------------------------------ */

/**
 * The friends only this machine can see — the League client's own API.
 *
 * Same presence check as voice, for the same reason: a missing folder and a
 * broken dependency both raise ERR_MODULE_NOT_FOUND, and reporting the second
 * as the first sends somebody looking for a folder that is right there.
 */
let integrations: { stop(): void } | null = null;

const integrationsEntry = moduleAgentEntry('integrations');
if (integrationsEntry) {
  const { startIntegrations } = (await import(pathToFileURL(integrationsEntry).href)) as {
    startIntegrations: (serverClient: typeof client, log: (message: string) => void) => typeof integrations;
  };
  integrations = startIntegrations(client, (message: string) => console.log(`[${clock()}] ${message}`));
}

/* ------------------------------------------------------------------ */
/* Blueprints — the hotkeys that start one, and the keys one presses   */
/* ------------------------------------------------------------------ */

/**
 * A blueprint runs on the server, which cannot hear a key or press one. So
 * this half listens for the hotkeys the server names and presses the keys it
 * asks for, and nothing else. Same presence check as the two above.
 */
let blueprintKeys: { stop(): void } | null = null;

const blueprintsEntry = moduleAgentEntry('blueprints');
if (blueprintsEntry && !windows) {
  // The half that presses keys is the most careful code in the app (see its files); it is not ported lightly.
  console.log(`[${clock()}] blueprints' hotkeys and key presses are Windows-only — running without them on ${platformName}`);
} else if (blueprintsEntry) {
  const { startBlueprints } = (await import(pathToFileURL(blueprintsEntry).href)) as {
    startBlueprints: (serverClient: typeof client, log: (message: string) => void, checkNow: () => void) => typeof blueprintKeys;
  };
  blueprintKeys = startBlueprints(
    client,
    (message: string) => console.log(`[${clock()}] ${message}`),
    // A blueprint just queued a nudge: check in now so it shows now.
    checkInNow
  );
}

/* ------------------------------------------------------------------ */
/* The notification-area icon                                          */
/* ------------------------------------------------------------------ */

/**
 * Somewhere to find the app.
 *
 * Both services run hidden, so without this the only way to reach them is a
 * `.cmd` file in a folder you have to remember. The icon is the answer to
 * "is it running, and how do I stop it".
 *
 * Failing to create it must never cost the agent. There is no desktop under a
 * service account and no shell in a container, and neither is a reason to stop
 * watching for stopping points — the same call the overlay makes.
 */
/*
 * The popup is started here, before anything can need it.
 *
 * Creating it costs ~3ms, and the alternative is paying that at the exact
 * moment someone is waiting to see whether the wake word worked. It is core
 * rather than part of voice because nudges use it too — see `popup.ts`.
 */
popup.startPopups({ log: (message) => console.log(`[${clock()}] ${message}`) });

/*
 * Friends' copies, for the tray's menu: every server on this PC under one
 * icon. Asked of the host's People route as the menu opens, which the agent
 * on the host may use as this PC. Not on the desktop client, which has no copies.
 */
let copies: TrayCopy[] = [];
const refreshCopies = async (): Promise<void> => {
  const { people } = await client.people();
  copies = people.map((p) => ({
    name: p.name,
    label: p.displayName && p.displayName !== p.name ? `${p.displayName} (${p.name})` : p.name,
    running: p.running,
  }));
};

let tray: Tray | null = null;
if (windows) {
  const { createTray, desktopOnly, runAppScript } = await import('./tray.js');
  try {
    tray = createTray({
      copies: desktopOnly
        ? undefined
        : {
            list: () => copies,
            refresh: refreshCopies,
            toggle: (copy) => {
              const action = copy.running ? client.stopCopy(copy.name) : client.startCopy(copy.name);
              void action
                .then(refreshCopies)
                .catch((error: Error) => console.log(`[${clock()}] could not ${copy.running ? 'stop' : 'start'} ${copy.name}: ${error.message}`));
            },
          },
      tooltip: `Blue Everything — ${agentConfig.serverUrl}`,
      // Through `start.ps1 -Open` rather than launching a browser here, so there
      // is one definition of "open the app". The script sees the port is already
      // listening and goes straight to opening the window.
      onOpen: () => (desktopOnly ? runAppScript('desktop.ps1', { Open: true }) : runAppScript('start.ps1', { Open: true })),
    });
  } catch (error) {
    console.log(`[${clock()}] no tray icon: ${(error as Error).message}`);
  }
  // Stops the app the way its launcher would.
  const quit = () => (tray ? tray.quit() : runAppScript(desktopOnly ? 'desktop.ps1' : 'stop.ps1', desktopOnly ? { Stop: true } : {}));

  /* Closing the app's window: stay in the tray or stop, as chosen. See `closing.ts`. */
  const { watchClosing } = await import('./closing.js');
  watchClosing({
    client,
    side: desktopOnly ? 'desktop' : 'host',
    quit,
    log: (message) => console.log(`[${clock()}] ${message}`),
  });
} else {
  console.log(
    `[${clock()}] on ${platformName}: popups are desktop notifications, and there is no tray icon — ` +
      'scripts/blue-everything-linux.sh stop ends it'
  );
}
console.log(`Blue Everything agent -> ${agentConfig.serverUrl}`);
monitor.start();

/*
 * Checking in, for as long as this process — and its tray icon — is here. A
 * server started by `start.ps1` closes itself after 90s without one, so the app
 * is never running with no icon. Every 20s whatever the attention loop is
 * doing, because that loop deliberately goes quiet for five minutes after a
 * server error, which the server would read as the icon being gone. Failures
 * are ignored: the server being down is the attention loop's to report.
 */

const checkIn = () => void client.alive().catch(() => {});
checkIn();
setInterval(checkIn, 20_000).unref();

/** Cheap visibility that the leanness claims still hold in a long-running process. */
setInterval(() => {
  const { ticks, snapshots, snapshotMsTotal } = monitor.stats;
  const rss = Math.round(process.memoryUsage().rss / 1024 / 1024);
  console.log(
    `[${clock()}] ${ticks} ticks, ${snapshots} process scans (${snapshotMsTotal.toFixed(0)}ms total), rss ${rss}MB`
  );
}, 60 * 60_000).unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    monitor.stop();
    // Taken down explicitly rather than left to the process exiting: the shell
    // does not notice an owner dying until something hovers the icon, so a
    // ghost sits in the tray until then and clicking it does nothing.
    tray?.destroy();
    // Closes the microphone and stops the long-poll. Null when voice is not
    // installed, which is the ordinary case for anyone who does not want a
    // microphone open.
    voice?.stop();
    integrations?.stop();
    blueprintKeys?.stop();
    popup.stopPopups();
    console.log('\nagent stopped.');
    process.exit(0);
  });
}
