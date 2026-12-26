/**
 * More than one agent: what each device last said, and what that makes you
 * (2026-11-29, for a Steam Frame beside the PC).
 *
 * The attention state was one value, and whichever agent reported last set
 * it. With one agent that is right. With two it is a coin toss every few
 * seconds: the PC says `in-game`, the headset says `free` ten seconds later,
 * and a nudge goes out mid-match to whichever device asked while the other
 * was quiet, while every flip writes a row and tells blueprints the game
 * ended.
 *
 * So the server keeps each device's latest report and combines the fresh ones
 * (heard from in the last 90 seconds; an agent reports every 5 to 30, and a
 * device that is asleep or switched off stops counting by itself):
 *
 * - **A game on any device holds nudges.** In-game yields to nothing but a
 *   passed deadline, whichever screen it is on: a game streamed from the PC
 *   to the headset is in-game on the PC while the headset looks idle.
 * - **Otherwise the device you are at says what you are doing**: of the
 *   devices you are present at, the one touched most recently. A device that
 *   cannot measure idle time (`idleUnknown`, SteamOS) counts as present while
 *   it is awake, since a headset sleeps when it comes off, but ranks after any
 *   device that can say it was just touched.
 * - **You are away only when every fresh device says so**, so the phone is
 *   not buzzed while you are sitting in the headset.
 * - **A stopping point counts when it is where you are**: a device's own
 *   transition is kept when it lands on the combined state, and never while a
 *   game runs anywhere. The headset's match ending while the PC sits at the
 *   desktop is a real break; its video ending while the PC plays one is not.
 *
 * With one device fresh, its report is returned untouched, so a single agent
 * behaves exactly as it did before any of this.
 *
 * Delivery is not changed here: a nudge still goes to the device that asked
 * at the right moment, and the attention route then shows it on the other
 * devices you are present at too (`echoTo`), so it is on the screen in front
 * of you whichever that is. A device that cannot show a popup just now
 * (`cannotShow`) is handed nothing and echoed nothing; when every device you
 * are at is like that, and no game is running, the moment is judged as away,
 * so a nudge goes to the phone rather than to a screen that would swallow it.
 */
import { isAwayFromPc, type AttentionReport } from '@everything/shared';

/** How long a device's last report still counts. */
export const FRESH_MS = 90_000;

export interface DeviceReport {
  device: string;
  report: AttentionReport;
  /** When the server received it, by the server's clock. */
  receivedAt: number;
}

export interface Combined {
  report: AttentionReport;
  /** Fresh devices you are at that can show a popup, other than the one reporting: where a nudge is also shown. */
  alsoPresent: string[];
  /**
   * Some device you are at can show a popup. False when the only ones are,
   * say, a headset in SteamOS's game mode (`cannotShow`): you are there, and a
   * popup would reach nobody, so a nudge that is due goes to the phone.
   */
  reachable: boolean;
}

/** Idle time as of now: what it said, plus how long ago it said it. Null when it cannot tell. */
const idleNow = (entry: DeviceReport, now: number): number | null =>
  entry.report.idleUnknown ? null : entry.report.idleMs + Math.max(0, now - entry.receivedAt);

const presentAt = (entry: DeviceReport, now: number): boolean => {
  const idle = idleNow(entry, now);
  return idle === null || !isAwayFromPc({ idleMs: idle, audioPlaying: entry.report.audioPlaying });
};

/**
 * The person's state from every device's latest report. Pure, so a check can
 * drive it with made-up devices and clocks.
 */
export function combine(entries: readonly DeviceReport[], reporting: string, now: number): Combined {
  const own = entries.find((e) => e.device === reporting);
  if (!own) throw new Error('the reporting device has no report');
  const fresh = entries.filter((e) => e.device === reporting || now - e.receivedAt <= FRESH_MS);
  if (fresh.length === 1) return { report: own.report, alsoPresent: [], reachable: !own.report.cannotShow };

  const present = fresh.filter((e) => presentAt(e, now));
  // Touched most recently first; a device that cannot tell goes after those that can.
  const rank = (e: DeviceReport): number => idleNow(e, now) ?? Number.MAX_SAFE_INTEGER;
  const byRecent = [...(present.length ? present : fresh)].sort((a, b) => rank(a) - rank(b) || a.device.localeCompare(b.device));
  const playing = fresh.filter((e) => e.report.state === 'in-game');
  // The device whose words describe the moment: the one with the game, else the one you are at.
  const lead = playing.find((e) => e.device === reporting) ?? playing[0] ?? byRecent[0]!;

  const known = fresh.map((e) => idleNow(e, now)).filter((idle): idle is number => idle !== null);
  const anyUnknownPresent = present.some((e) => idleNow(e, now) === null);
  const idleMs = anyUnknownPresent || known.length === 0 ? 0 : Math.min(...known);

  const state = lead.report.state;
  const ownPoint = own.report.stoppingPoint;
  const stoppingPoint = ownPoint && state !== 'in-game' && own.report.state === state ? ownPoint : null;

  const liveGames = [...new Set(fresh.flatMap((e) => e.report.liveGames))];
  const gamePaths = Object.assign({}, ...fresh.map((e) => e.report.gamePaths), own.report.gamePaths) as Record<string, string>;
  const gameUrls = Object.assign({}, ...fresh.map((e) => e.report.gameUrls ?? {}), own.report.gameUrls ?? {}) as Record<string, string>;

  return {
    report: {
      ...own.report,
      at: now,
      state,
      reason: lead.report.reason,
      exe: lead.report.exe ?? null,
      title: lead.report.title ?? null,
      idleMs,
      idleUnknown: known.length === 0 ? true : undefined,
      liveGames,
      gamePaths,
      gameUrls,
      windowsDnd: fresh.some((e) => e.report.windowsDnd),
      audioPlaying: fresh.some((e) => e.report.audioPlaying),
      stoppingPoint,
    },
    alsoPresent: present.filter((e) => !e.report.cannotShow).map((e) => e.device).filter((d) => d !== reporting),
    // With nobody present the phone leg decides anyway; this only matters while you are somewhere.
    reachable: present.length === 0 || present.some((e) => !e.report.cannotShow),
  };
}

/* ------------------------------------------------------------------ */
/* The latest from each device, in memory                              */
/* ------------------------------------------------------------------ */

const latest = new Map<string, DeviceReport>();

/** Record a device's report and return the combined view as of now. */
export function noteReport(device: string, report: AttentionReport, now = Date.now()): Combined {
  latest.set(device, { device, report, receivedAt: now });
  // Forgotten once long gone, so the map holds what is in use.
  for (const [id, entry] of latest) if (now - entry.receivedAt > 10 * FRESH_MS) latest.delete(id);
  return combine([...latest.values()], device, now);
}

/** How many devices are reporting now, for the screen that shows attention. */
export function reportingDevices(now = Date.now()): number {
  return [...latest.values()].filter((e) => now - e.receivedAt <= FRESH_MS).length;
}

/* ------------------------------------------------------------------ */
/* A nudge shown where you are, on every device you are at             */
/* ------------------------------------------------------------------ */

/** Nudges another device was handed, to show on this one at its next report. */
const echoes = new Map<string, { ids: string[]; at: number }>();
/** Long enough to cover the slowest heartbeat (30s) with room; a nudge older than this is old news. */
const ECHO_MS = 2 * 60_000;

/** Show these nudges on those devices too, at each one's next report. */
export function echoTo(devices: readonly string[], ids: readonly string[], now = Date.now()): void {
  if (ids.length === 0) return;
  for (const device of devices) {
    const waiting = echoes.get(device);
    const kept = waiting && now - waiting.at <= ECHO_MS ? waiting.ids : [];
    echoes.set(device, { ids: [...new Set([...kept, ...ids])], at: now });
  }
}

/** The nudge ids waiting to be shown on this device, taken: each is shown once. */
export function takeEchoes(device: string, now = Date.now()): string[] {
  const waiting = echoes.get(device);
  echoes.delete(device);
  return waiting && now - waiting.at <= ECHO_MS ? waiting.ids : [];
}

/** For checks. */
export function forgetDevices(): void {
  latest.clear();
  echoes.clear();
}
