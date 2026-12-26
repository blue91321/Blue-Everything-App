import { and, desc, inArray, lt, or, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { attentionReportSchema, isAwayFromPc,
  ACCENT_HEX,
  type AccentColor,
  type AttentionReport,
  type DeliverableNudge,
  type NudgeQuality,
} from '@everything/shared';
import { db } from '../db/client.js';
import { attentionSamples, nudges } from '../db/schema.js';
import { echoTo, noteReport, takeEchoes } from '../attention-devices.js';
import { changes } from '../events.js';
import { happenings } from '../happenings.js';
import { agentCheckedIn } from '../agent-watch.js';
import { gamesVersion, recordSeen } from './games.js';
import { looksLikeGameInstall, looksLikeSystemApp } from '@everything/shared/games';
import {
  collectDeliverable,
  expireStaleNudges,
  getSettings,
  resolveMoment,
  sweepDueTasks,
  sweepHabitReminders,
} from '../nudge-engine.js';

/**
 * Writing a row per report would mean ~43k rows a day and a constant trickle of
 * SSD writes for data that says "still doing the same thing". A sample is only
 * worth storing when it changes the story: a new state, or enough time passing
 * that a gap would look like missing data.
 */
export const SAMPLE_HEARTBEAT_MS = 5 * 60_000;

/** Sweeping on every report re-runs the same queries for nothing. */
export const SWEEP_INTERVAL_MS = 30_000;

/** What "away" is read as when you are present but no screen can show a popup: past the phone's threshold. */
const UNREACHABLE_IDLE_MS = 24 * 60 * 60_000;

/** How long attention history is kept before pruning. */
export const SAMPLE_RETENTION_MS = 90 * 24 * 60 * 60_000;

/**
 * In-memory because it's a cache, not a fact — a restart costs one extra row
 * and one extra sweep, which is the right trade for keeping it off disk.
 */
let lastPersisted: { state: string; at: number; away: boolean } | null = null;
/** What was last said to `happenings`, kept apart from what was last written. */
let lastSaid: { state: AttentionReport['state']; away: boolean; game: string | null; games: string } | null = null;
let lastSweepAt = 0;
/** When an agent last reported, for `phoneOnlyDelivery` to stand aside. */
let lastReportAt = 0;

/**
 * A report with nothing in it that names a window or a game, for an install
 * that said no to being watched (`noticeActivity`, asked in onboarding).
 *
 * What stays is whether you are at the PC: idle time, sound and Windows' Do
 * Not Disturb, which is what sends a reminder to the phone when you are away.
 * `in-game` becomes `free`, since off means a reminder may arrive mid-game,
 * and a reason is kept only where it names nothing ("no input for 12m",
 * "Windows reports quiet time").
 */
export function withoutNames(report: AttentionReport): AttentionReport {
  const state = report.state === 'in-game' ? 'free' : report.state;
  const reason =
    state === 'away' || (state === 'focused' && report.reason.startsWith('Windows reports'))
      ? report.reason
      : state === 'focused'
        ? 'something is fullscreen'
        : 'at the PC';
  return {
    ...report,
    state,
    reason,
    exe: null,
    title: null,
    liveGames: [],
    fullscreenApp: null,
    gamePaths: {},
    gameUrls: {},
    stoppingPoint: report.stoppingPoint ? { quality: report.stoppingPoint.quality, reason: 'a break' } : null,
  };
}

/** No word from an agent for this long, and a copy delivers to the phone by itself. */
const NO_AGENT_MS = 5 * 60_000;
/** How often it does. */
const PHONE_ONLY_EVERY_MS = 60_000;

/**
 * Delivery for a copy with no agent: a friend's copy on this PC, whose owner
 * may have nothing but a phone.
 *
 * Everything is delivered from the agent's heartbeat (`POST /api/attention`),
 * which is where the nudge engine learns what the moment is. A copy that hears
 * from no agent therefore never delivered anything at all, so a friend who
 * turned notifications on in onboarding would never have had one. With nothing
 * to say whether they are mid-game, they are treated as away from a PC, which
 * is what sends to the phone: `free` with a long idle, not `away`, because the
 * engine never delivers a passed deadline to `away` (nobody at the desk) and a
 * phone is exactly where a passed deadline should go. Quiet hours still hold.
 *
 * A guest copy only, once a minute, and standing aside whenever an agent has
 * reported in the last five minutes, so a friend who later runs the agent on
 * their own PC gets the ordinary rules back. The host always has an agent, and
 * closes itself without one.
 */
export function phoneOnlyDelivery(): () => void {
  const tick = async () => {
    const at = Date.now();
    if (at - lastReportAt < NO_AGENT_MS) return;
    const expired = await expireStaleNudges(at);
    const queued = (await sweepDueTasks(at)) + (await sweepHabitReminders(at));
    const result = await collectDeliverable(
      attentionReportSchema.parse({
        at,
        state: 'free',
        reason: 'no agent on a PC: delivering to the phone',
        idleMs: 24 * 60 * 60_000,
      }),
      null
    );
    if (expired + queued > 0 || result.pushed > 0) changes.emitChange('all');
  };
  const timer = setInterval(() => void tick().catch(() => {}), PHONE_ONLY_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * The agent's most recent word on whether Windows Do Not Disturb is on.
 *
 * Live state, not history, so it's held in memory rather than added as a
 * column. Samples are coalesced anyway, so the stored log couldn't answer
 * "is it on right now" reliably.
 */
/**
 * Nudges handed to another device that this one should show too, as long as
 * they are still the delivered nudge they were: one snoozed or dismissed on
 * the Dashboard since is not put back on screen, nor acknowledged over the
 * snooze when this agent says it showed it.
 */
async function echoedNudges(ids: string[]): Promise<DeliverableNudge[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select()
    .from(nudges)
    .where(and(inArray(nudges.id, ids), or(eq(nudges.state, 'delivered'), eq(nudges.state, 'acknowledged'))));
  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    taskId: n.taskId,
    habitId: n.habitId,
    minQuality: n.minQuality as NudgeQuality,
    escalated: Boolean(n.escalated),
    accent: n.accent,
  }));
}

let lastWindowsDnd = { value: false, at: 0 };

/** False if the agent hasn't checked in recently — stale is not the same as off. */
export function currentWindowsDnd(now = Date.now()): boolean {
  if (now - lastWindowsDnd.at > 2 * 60_000) return false;
  return lastWindowsDnd.value;
}

export async function pruneOldSamples(now = Date.now()): Promise<number> {
  const deleted = await db
    .delete(attentionSamples)
    .where(lt(attentionSamples.at, now - SAMPLE_RETENTION_MS))
    .returning({ id: attentionSamples.id });
  return deleted.length;
}

export async function attentionRoutes(app: FastifyInstance): Promise<void> {
  /**
   * The agent's heartbeat, and the busiest endpoint in the app.
   *
   * One round trip does everything: record what you are doing, refresh the
   * queue from tasks coming due, and hand back whatever has earned the right to
   * interrupt. The agent stays dumb; all the judgement lives server-side.
   */
  app.post('/api/attention', async (request) => {
    // Counts as the agent being here, before anything can fail — so an agent
    // from before `/api/agent/alive` existed still keeps a newer server up.
    agentCheckedIn();
    lastReportAt = Date.now();
    const sent = attentionReportSchema.parse(request.body);
    // Off, nothing that names a window or a game is kept or acted on, whatever
    // the agent sent: it learns the switch from this answer, so its first report
    // after starting, or an older agent's every report, may still carry them.
    const own = (await getSettings()).noticeActivity ? sent : withoutNames(sent);
    /*
     * This device's report, combined with every other device that is still
     * reporting (`attention-devices.ts`): a game on the PC holds nudges while
     * the headset sits idle, and the other way round. With one agent, `report`
     * is `own`. Everything below judges the combined one, except what was
     * running, which is recorded as each device saw it.
     */
    const device = request.deviceId ?? 'this-pc';
    const { report, alsoPresent, reachable } = noteReport(device, own);
    const at = report.at ?? Date.now();

    lastWindowsDnd = { value: report.windowsDnd, at: Date.now() };

    // A stopping point is always worth a row — it's the event the app exists
    // for, and losing it to coalescing would hide why a nudge fired.
    const away = isAwayFromPc(report);
    const changed = lastPersisted?.state !== report.state || lastPersisted?.away !== away;
    const stale = !lastPersisted || at - lastPersisted.at >= SAMPLE_HEARTBEAT_MS;
    if (changed || stale || report.stoppingPoint) {
      await db.insert(attentionSamples).values({
        at,
        state: report.state,
        reason: report.reason,
        exe: report.exe ?? null,
        title: report.title ?? null,
        idleMs: report.idleMs,
        liveGames: JSON.stringify(report.liveGames),
        stoppingQuality: report.stoppingPoint?.quality ?? null,
        audioPlaying: report.audioPlaying ? 1 : 0,
        awayFromPc: away ? 1 : 0,
      });
      lastPersisted = { state: report.state, at, away };
    }

    /*
     * Said only when something moved: a different state, coming or going, or a
     * stopping point. The game is the one in front, or on the stopping point
     * that ends a match, the one that was — "after Warframe" is the useful half.
     */
    const game = report.liveGames[0] ?? (report.state === 'in-game' ? (report.exe ?? null) : null);
    // A different game in front counts too, or one game straight after another is unheard.
    const otherGame = report.state === 'in-game' && lastSaid?.state === 'in-game' && game !== null && game !== lastSaid.game;
    // And a game opening or closing behind the one in front, for whatever waits on a particular game.
    const games = [...new Set(report.liveGames.map((g) => g.toLowerCase()))].sort();
    const otherGames = lastSaid !== null && lastSaid.games !== games.join('|');
    if (!lastSaid || lastSaid.state !== report.state || lastSaid.away !== away || report.stoppingPoint || otherGame || otherGames) {
      happenings.say('attention', {
        state: report.state,
        previous: lastSaid?.state ?? null,
        away,
        previousAway: lastSaid?.away ?? null,
        stoppingPoint: report.stoppingPoint ?? null,
        game: game ?? lastSaid?.game ?? null,
        games,
      });
    }
    lastSaid = {
      state: report.state,
      away,
      game: game ?? (report.state === 'in-game' ? lastSaid?.game ?? null : null),
      games: games.join('|'),
    };

    let queueChanged = false;
    if (at - lastSweepAt >= SWEEP_INTERVAL_MS) {
      // Expire first, so a stale reminder can't be delivered and doesn't block
      // its habit's next one.
      const expired = await expireStaleNudges(at);
      const queuedTasks = await sweepDueTasks(at);
      const queuedHabits = await sweepHabitReminders(at);
      lastSweepAt = at;
      queueChanged = expired + queuedTasks + queuedHabits > 0;
    }

    /*
     * No device you are at can show a popup (a headset in SteamOS's game mode):
     * judged as away, so a nudge goes to the phone. Not while a game runs,
     * which holds nudges whatever the screens can do. And a device that cannot
     * show one is never handed one (`toast: false`).
     */
    const forDelivery =
      reachable || report.state === 'in-game' ? report : { ...report, idleMs: Math.max(report.idleMs, UNREACHABLE_IDLE_MS), audioPlaying: false };
    const result = await collectDeliverable(forDelivery, request.deviceId, { toast: !own.cannotShow });
    // Shown on the other devices you are at as well, each at its next report.
    echoTo(alsoPresent, result.deliver.map((n) => n.id));
    const echoed = (await echoedNudges(takeEchoes(device))).filter((n) => !result.deliver.some((d) => d.id === n.id));
    const prefs = await getSettings();

    /*
     * Record what was running, so the Games screen has something to show.
     *
     * Cheap by design: `recordSeen` remembers what this process has already
     * written and does nothing at all for an executable it has seen in the last
     * five minutes, so the steady state — the same game running for an hour —
     * costs no queries rather than one per poll.
     *
     * A fullscreen app is recorded as *not* a game. Films, browsers and photo
     * viewers all go fullscreen, and assuming otherwise would silently start
     * holding nudges back for something nobody would think to look at this list
     * about.
     */
    await recordSeen([
      ...own.liveGames.map((exe) => ({
        exe,
        source: 'seen' as const,
        isGame: true,
        path: own.gamePaths[exe],
        url: own.gameUrls?.[exe],
      })),
      /*
       * The shell never becomes a row, checked here as well as in the agent.
       * The two are about different things: the agent's copy stops it being
       * *reported*, this one stops an older agent — or a replayed report —
       * putting `explorer.exe` back on the list. They are the same check only
       * while both are right, which is the arrangement the zip reader's path
       * guard already uses.
       */
      ...(own.fullscreenApp &&
      !own.liveGames.includes(own.fullscreenApp) &&
      !looksLikeSystemApp(own.gamePaths[own.fullscreenApp] ?? '')
        ? [
            {
              exe: own.fullscreenApp,
              source: 'fullscreen' as const,
              /*
               * Covering the screen gets it *listed*; the path is what switches
               * it on. A browser at F11 and a film both cover the screen, so
               * that alone can only ever be a candidate — but an executable
               * living under `steamapps/common` is a game whatever shape its
               * window is, and making you tick that would be busywork.
               */
              isGame: looksLikeGameInstall(own.gamePaths[own.fullscreenApp] ?? ''),
              path: own.gamePaths[own.fullscreenApp],
              url: own.gameUrls?.[own.fullscreenApp],
            },
          ]
        : []),
    ]);

    // This endpoint fires every few seconds, so it announces changes only when
    // it genuinely made one — otherwise every open client would reload on a
    // timer, which is the polling this was meant to avoid.
    if (queueChanged || result.deliver.length > 0 || result.pushed > 0) changes.emitChange('nudges');

    return {
      /*
       * The same moment `collectDeliverable` judged by, not a second opinion.
       * They were two calls to `momentQuality` and would have disagreed the
       * moment the game settings came into it — the agent showing "in-game" on
       * a screen while the engine had already decided it was interruptible.
       */
      moment: await resolveMoment(report, prefs),
      deliver: [...echoed, ...result.deliver],
      pushed: result.pushed,
      awayFromPc: result.awayFromPc,
      /*
       * Carried on the *attention* heartbeat rather than the voice one, because
       * popups and their sounds are core: an install with `features/voice`
       * deleted still raises nudges, and the switch has to reach it. This is the
       * only request the agent always makes.
       */
      soundEnabled: Boolean(prefs.soundEnabled),
      /** How loud the app's tones are, 0 to 100, for the same reason. */
      soundVolume: prefs.soundVolume ?? 50,
      /*
       * So the popup drawn over a fullscreen game is the colour the rest of the
       * app is. The dark value, always: the overlay has one background and it is
       * the dark one, so the light-theme variant would be the pair that was
       * darkened to carry white text.
       */
      accentHex: ACCENT_HEX[(prefs.accentColor as AccentColor) ?? 'blue'] ?? ACCENT_HEX.blue,
      /*
       * Game detection rides here for the same reason `soundEnabled` does: this
       * is the one request the agent always makes, whatever is installed.
       *
       * The *version* rather than the list. A hundred executables on every poll
       * would be the bandwidth equivalent of the row-per-tick cost this endpoint
       * was shaped to avoid; the agent compares the hash and fetches the list
       * only when it has actually moved.
       */
      // Not watching at all means not watching for games either.
      gameDetectionEnabled: Boolean(prefs.gameDetectionEnabled) && Boolean(prefs.noticeActivity),
      noticeActivity: Boolean(prefs.noticeActivity),
      gamesVersion: await gamesVersion(),
      /*
       * Which tone each moment gets. On the *attention* heartbeat for the same
       * reason the on/off switch is: popups are core, so an install with voice
       * deleted still needs them, and this is the only request the agent always
       * makes. Empty means "your default" and is sent as such rather than being
       * resolved here — the palette lives in the agent.
       */
      tones: {
        wake: prefs.soundWake,
        ok: prefs.soundOk,
        miss: prefs.soundMiss,
        nudge: prefs.soundNudge,
      },
    };
  });

  app.get('/api/attention/recent', async (request) => {
    const { limit } = request.query as { limit?: string };
    return db
      .select()
      .from(attentionSamples)
      .orderBy(desc(attentionSamples.at))
      .limit(Math.min(Number(limit) || 100, 1000));
  });
}
