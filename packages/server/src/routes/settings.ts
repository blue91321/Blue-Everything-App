import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { AWAY_FROM_PC_IDLE_MS, quietReason, updateSettingsSchema, voiceprintIsCurrent } from '@everything/shared';
import { db } from '../db/client.js';
import { settings } from '../db/schema.js';
import { getSettings } from '../nudge-engine.js';
import { phones } from '../push-port.js';
import { clearIconCache, hasStoredLogo } from './icon.js';
import { currentWindowsDnd } from './attention.js';

/**
 * The hidden-services list, out of the JSON text it is stored as.
 *
 * Exported because the integrations feature does the actual filtering and must
 * read the same column — one place knows that this is JSON, so a hand-rolled
 * second parse cannot disagree about what an empty value means.
 *
 * Anything unparseable reads as "nothing hidden". A corrupt setting must not be
 * able to empty the friends list, which is the failure that would look most
 * like the integration itself having broken.
 */
/**
 * The panel list out of the JSON it is stored as.
 *
 * Shares `parseHiddenProviders`' rule that anything unparseable reads as empty:
 * a corrupt setting must not be able to take the Dashboard down, and one column
 * is the state this app spent most of its life in.
 */
export function parsePanelList(stored: string): string[] {
  try {
    const parsed: unknown = JSON.parse(stored || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function parseHiddenProviders(stored: string): string[] {
  try {
    const parsed: unknown = JSON.parse(stored || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function quietFrom(row: Awaited<ReturnType<typeof getSettings>>, windowsDnd: boolean) {
  return quietReason(new Date(), {
    quietHoursEnabled: Boolean(row.quietHoursEnabled),
    quietStartMinute: row.quietStartMinute,
    quietEndMinute: row.quietEndMinute,
    followWindowsDnd: Boolean(row.followWindowsDnd),
    dndUntil: row.dndUntil,
    remindersEnabled: Boolean(row.remindersEnabled),
    windowsDnd,
  });
}

/**
 * Why nudges are being held right now, or null when they are not. Exported for
 * the blueprints package, whose "Nudge me" writes a nudge that this would keep
 * from ever showing, so its run log can say so instead of "Nudged".
 */
export async function currentQuietReason() {
  return quietFrom(await getSettings(), currentWindowsDnd());
}

async function describe(row: Awaited<ReturnType<typeof getSettings>>) {
  const windowsDnd = currentWindowsDnd();
  // Generated on first read so the phone always has a key to subscribe with.
  // `null` when the push feature is switched off or absent — the screen says so
  // rather than offering a subscribe button that could never work.
  const publicKey = await phones().vapidPublicKey();
  const reason = quietFrom(row, windowsDnd);

  // The private half must never leave the server. The voiceprint is dropped for
  // a different reason — it isn't secret, it's just 192 floats that no screen
  // has any use for, and the settings payload is fetched on every page load.
  // What a screen does need is whether it is from the old speaker model.
  // `nudgeKindsOff` is read and written through `/api/notifications` (`nudge-kinds.ts`), not here.
  const { vapidPrivateKey: _secret, vapidPublicKey: _stored, voiceprint, nudgeKindsOff: _kinds, ...safe } = row;

  return {
    ...safe,
    vapidPublicKey: publicKey,
    windowsDnd,
    quietNow: reason !== null,
    quietReason: reason,
    awayFromPcIdleMinutes: AWAY_FROM_PC_IDLE_MS / 60_000,
    hasVoiceprint: Boolean(voiceprint),
    voiceprintStale: Boolean(voiceprint) && !voiceprintIsCurrent(parseVoiceprint(voiceprint)),
    // Stored as whole percent; the shared threshold constants are fractions.
    speakerThreshold: row.speakerThreshold / 100,
    hiddenProviders: parseHiddenProviders(row.hiddenProviders),
    dashboardPanels: parsePanelList(row.dashboardPanels),
    dashboardBlocks: parsePanelList(row.dashboardBlocks),
  };
}

function parseVoiceprint(stored: string | null): number[] | null {
  try {
    return stored ? (JSON.parse(stored) as number[]) : null;
  } catch {
    return null;
  }
}

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/settings', async () => describe(await getSettings()));

  app.patch('/api/settings', async (request, reply) => {
    const body = updateSettingsSchema.parse(request.body);
    const current = await getSettings();

    // SQLite has no boolean type, so the flags convert on the way in.
    const toInt = (v: boolean | undefined) => (v === undefined ? undefined : v ? 1 : 0);

    // Turning this on with nothing enrolled would silently reject every command
    // — the speaker score would be compared against a voiceprint that doesn't
    // exist, and voice would simply stop working with no visible cause.
    if (body.requireKnownSpeaker && !current.voiceprint) {
      return reply.code(400).send({ error: 'enrol your voice first — there is nothing to compare against yet' });
    }

    // Same shape of mistake: `image` with nothing uploaded would silently draw
    // the pause glyph, which looks exactly like the upload having failed.
    if (body.logoShape === 'image' && !hasStoredLogo()) {
      return reply.code(400).send({ error: 'upload a picture first — there is nothing to show yet' });
    }

    const [updated] = await db
      .update(settings)
      .set({
        quietStartMinute: body.quietStartMinute,
        quietEndMinute: body.quietEndMinute,
        dndUntil: body.dndUntil,
        quietHoursEnabled: toInt(body.quietHoursEnabled),
        followWindowsDnd: toInt(body.followWindowsDnd),
        remindersEnabled: toInt(body.remindersEnabled),
        soundEnabled: toInt(body.soundEnabled),
        soundVolume: body.soundVolume,
        soundWake: body.soundWake,
        soundOk: body.soundOk,
        soundMiss: body.soundMiss,
        soundNudge: body.soundNudge,
        pushEnabled: toInt(body.pushEnabled),
        pushDefault: toInt(body.pushDefault),
        voiceEnabled: toInt(body.voiceEnabled),
        // Switching voice on clears any pause. "Stop listening until I turn it
        // back on" has to mean the obvious switch, or the only way out of an
        // open-ended pause is an endpoint with no button attached to it — which
        // is exactly how it shipped, and exactly how it stayed stuck.
        ...(body.voiceEnabled === true ? { voicePausedUntil: null } : {}),
        wakeWord: body.wakeWord?.trim().toLowerCase(),
        wakeDecoys: body.wakeDecoys?.trim().toLowerCase(),
        wakeAlikes: body.wakeAlikes?.trim().toLowerCase(),
        requireKnownSpeaker: toInt(body.requireKnownSpeaker),
        speakerThreshold:
          body.speakerThreshold === undefined ? undefined : Math.round(body.speakerThreshold * 100),
        voiceInputDevice: body.voiceInputDevice,
        voiceFollowUpSeconds: body.voiceFollowUpSeconds,
        voiceRetrySeconds: body.voiceRetrySeconds,
        voiceRetryMatchesFollowUp: toInt(body.voiceRetryMatchesFollowUp),
        /*
         * The empty string is how the screen clears one, and it has to reach the
         * column as null rather than as '' — a stored empty string would be
         * offered to `RegisterHotKey` as a combination and rejected, so the
         * screen would show a hotkey problem for a hotkey nobody had set.
         */
        voiceToggleHotkey:
          body.voiceToggleHotkey === undefined
            ? undefined
            : (body.voiceToggleHotkey?.trim().toLowerCase() || null),
        voiceListenHotkey:
          body.voiceListenHotkey === undefined
            ? undefined
            : (body.voiceListenHotkey?.trim().toLowerCase() || null),
        voiceListenHotkeyWhileOff: toInt(body.voiceListenHotkeyWhileOff),
        dashboardRefreshSeconds: body.dashboardRefreshSeconds,
        drawerBreakpoint: body.drawerBreakpoint,
        // `toInt`, like every other boolean here — SQLite has no boolean type,
        // and a conditional spread would drop the field on one branch and leave
        // the schema's boolean where a number belongs.
        drawerDocked: toInt(body.drawerDocked),
        gameDetectionEnabled: toInt(body.gameDetectionEnabled),
        noticeActivity: toInt(body.noticeActivity),
        interruptDuringGames: toInt(body.interruptDuringGames),
        overlayPlacement: body.overlayPlacement,
        overlayScreen: body.overlayScreen,
        overlayAvatar: body.overlayAvatar,
        theme: body.theme,
        accentColor: body.accentColor,
        logoShape: body.logoShape,
        // Stored as JSON text, since SQLite has no array type. `describe` reads
        // it back out, so an array is the only shape the API ever speaks.
        hiddenProviders:
          body.hiddenProviders === undefined ? undefined : JSON.stringify(body.hiddenProviders),
        dashboardPanel: body.dashboardPanel,
        livePanelScope: body.livePanelScope,
        /*
         * Deduplicated on the way in. The same panel twice would draw twice and
         * hand React two children with one key, and there is no reading of "show
         * me who is online, then who is online" worth supporting.
         */
        /*
         * Deduplicated like the panels, and for the same reason — but *not*
         * given an older-PWA fallback, because there is nothing to fall back
         * to: a browser that has not heard of this draws the built-in order,
         * which is exactly right.
         */
        ...(body.dashboardBlocks === undefined
          ? {}
          : { dashboardBlocks: JSON.stringify([...new Set(body.dashboardBlocks)]) }),
        ...(body.dashboardPanels === undefined
          ? {}
          : (() => {
              const panels = [...new Set(body.dashboardPanels)];
              return {
                dashboardPanels: JSON.stringify(panels),
                /*
                 * Kept in step for a PWA older than this column, which reads the
                 * single field and would otherwise show an empty side column
                 * with nothing saying why.
                 */
                dashboardPanel: panels[0] ?? '',
              };
            })()),
      })
      .where(eq(settings.id, current.id))
      .returning();

    // The rendered PNGs are keyed on the accent and the shape, so a change to
    // either makes every cached one wrong.
    if (body.accentColor || body.logoShape) clearIconCache();

    return describe(updated);
  });
}
