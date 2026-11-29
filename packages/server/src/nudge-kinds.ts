/**
 * Kinds of nudge: what each part of the app tells you about, how often it has,
 * and the one switch for each (2026-11-28).
 *
 * Asked for as "I have no idea how many there are and how to turn them off".
 * Every reminder already went through the one queue, but nothing said where a
 * row came from, and the switches were wherever their package happened to put
 * them: chapter nudges and "more chapters elsewhere" in two different cards on
 * Manga → More, calendar reminders on the Calendar, flight alerts on Trips,
 * and nothing at all for tasks, habits or the Spotify fix. So a nudge now
 * carries a `kind`, and Settings → Notifications lists every kind with how
 * many it raised this week, how many reached you, and a switch.
 *
 * **One switch, not two.** A package whose kind already had a switch hands it
 * over (`isOn`, `setOn`), and the Settings row *is* that switch: off in either
 * place is off in both. A kind with no switch of its own is kept in
 * `settings.nudge_kinds_off`, which only this file reads.
 *
 * **Off is checked twice**: when a nudge is raised (`raiseNudge` refuses it,
 * so nothing waits on the Dashboard), and again by the engine in the instant
 * before delivery, so a package that inserted a row itself is still held to
 * it. Switching a kind off also expires what of it is waiting, the way
 * switching manga's chapter nudges off always has.
 *
 * Core registers its own three (`task`, `habit`, `other`); a package registers
 * its kinds as it loads, so a package switched off or deleted is simply not
 * listed. Core never names a package's kind.
 */
import { and, count, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { db } from './db/client.js';
import { nudges, settings } from './db/schema.js';
import { changes } from './events.js';
import { parsePanelList } from './routes/settings.js';

export interface NudgeKind {
  /** Stored on each nudge. Lowercase, a package's prefixed with its id: `manga-release`. */
  id: string;
  /** "New chapters", "Flight changes". */
  label: string;
  /** One short line: what raises it, and where its other settings are if it has any. Shown under the label on a phone. */
  about: string;
  /** The heading it is listed under: "Reminders", a package's name, or "Other" (always last). */
  group: string;
  /** The package's own switch, when it has one; then Settings reads and sets that. */
  isOn?: () => boolean | Promise<boolean>;
  setOn?: (on: boolean) => void | Promise<void>;
}

const CORE: NudgeKind[] = [
  {
    id: 'task',
    label: 'Tasks',
    about: 'A task with a due time, from an hour before.',
    group: 'Reminders',
  },
  {
    id: 'habit',
    label: 'Habits',
    about: 'A habit that wants doing. Never mid-match.',
    group: 'Reminders',
  },
  {
    id: 'other',
    label: 'Anything else',
    about: 'Asked for by another program, through the API.',
    group: 'Other',
  },
];

const kinds = new Map<string, NudgeKind>(CORE.map((k) => [k.id, k]));

/** Called by a package as it loads, once per kind it raises. A second call with the same id replaces the first. */
export function provideNudgeKind(kind: NudgeKind): void {
  kinds.set(kind.id, kind);
}

/** Every kind this boot knows of: by group in the order groups first appear, "Other" last. */
export function nudgeKinds(): NudgeKind[] {
  const all = [...kinds.values()];
  const groups = [...new Set(all.map((k) => k.group))].sort((a, b) => Number(a === 'Other') - Number(b === 'Other'));
  return groups.flatMap((g) => all.filter((k) => k.group === g));
}

async function coreOff(): Promise<string[]> {
  const [row] = await db.select({ off: settings.nudgeKindsOff }).from(settings).limit(1);
  return parsePanelList(row?.off ?? '[]');
}

async function isOnWith(kind: NudgeKind | undefined, id: string, off: string[]): Promise<boolean> {
  if (kind?.isOn) return Boolean(await kind.isOn());
  return !off.includes(id);
}

/** Whether a kind may raise and deliver. An id nobody registered follows the core list, so it is on unless switched off there. */
export async function nudgeKindIsOn(id: string): Promise<boolean> {
  return isOnWith(kinds.get(id), id, await coreOff());
}

/** The kinds among these that are switched off: the engine's check before delivery. */
export async function kindsSwitchedOff(ids: Array<string | null>): Promise<Set<string>> {
  const out = new Set<string>();
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
  if (wanted.length === 0) return out;
  const off = await coreOff();
  for (const id of wanted) if (!(await isOnWith(kinds.get(id), id, off))) out.add(id);
  return out;
}

/** Switch a kind on or off; off also expires what of it is waiting. */
export async function setNudgeKind(id: string, on: boolean): Promise<void> {
  const kind = kinds.get(id);
  if (kind?.setOn) {
    await kind.setOn(on);
  } else {
    const off = new Set(await coreOff());
    if (on) off.delete(id);
    else off.add(id);
    await db.update(settings).set({ nudgeKindsOff: JSON.stringify([...off]) });
  }
  if (!on) {
    await db
      .update(nudges)
      .set({ state: 'expired' })
      .where(and(waitingOf(id), or(eq(nudges.state, 'pending'), eq(nudges.state, 'snoozed'))));
  }
  changes.emitChange('nudges');
  changes.emitChange('settings');
}

/** Rows of a kind; `other` takes the untagged ones too, since that is what it says it holds. */
function waitingOf(id: string) {
  return id === 'other' ? or(eq(nudges.kind, 'other'), isNull(nudges.kind)) : eq(nudges.kind, id);
}

type NudgeValues = Omit<typeof nudges.$inferInsert, 'kind'>;

/**
 * The one way to raise a nudge: with its kind, and not at all while that kind
 * is switched off. Returns the new row's id, or null when it was not raised.
 */
export async function raiseNudge(kind: string, values: NudgeValues): Promise<string | null> {
  if (!(await nudgeKindIsOn(kind))) return null;
  const [row] = await db.insert(nudges).values({ ...values, kind }).returning({ id: nudges.id });
  return row?.id ?? null;
}

const WEEK_MS = 7 * 24 * 60 * 60_000;

export interface NudgeKindReport {
  id: string;
  label: string;
  about: string;
  group: string;
  on: boolean;
  /** Raised in the last seven days. */
  raised: number;
  /** Of those, shown on the PC or sent to the phone. */
  shown: number;
  /** Waiting for a good moment right now. */
  waiting: number;
}

/** Every kind with its week, for Settings → Notifications. */
export async function nudgeKindReport(now = Date.now()): Promise<NudgeKindReport[]> {
  const since = now - WEEK_MS;
  const tally = (rows: Array<{ kind: string | null; n: number }>) => {
    const out = new Map<string, number>();
    for (const r of rows) {
      const id = r.kind ?? 'other';
      out.set(kinds.has(id) ? id : 'other', (out.get(kinds.has(id) ? id : 'other') ?? 0) + r.n);
    }
    return out;
  };
  const [raised, shown, waiting] = await Promise.all([
    db.select({ kind: nudges.kind, n: count() }).from(nudges).where(gte(nudges.createdAt, since)).groupBy(nudges.kind),
    db.select({ kind: nudges.kind, n: count() }).from(nudges).where(gte(nudges.deliveredAt, since)).groupBy(nudges.kind),
    db
      .select({ kind: nudges.kind, n: count() })
      .from(nudges)
      .where(inArray(nudges.state, ['pending', 'snoozed']))
      .groupBy(nudges.kind),
  ]).then((all) => all.map(tally));
  const off = await coreOff();
  const out: NudgeKindReport[] = [];
  for (const kind of nudgeKinds()) {
    out.push({
      id: kind.id,
      label: kind.label,
      about: kind.about,
      group: kind.group,
      on: await isOnWith(kind, kind.id, off),
      raised: raised.get(kind.id) ?? 0,
      shown: shown.get(kind.id) ?? 0,
      waiting: waiting.get(kind.id) ?? 0,
    });
  }
  return out;
}

export async function nudgeKindRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/notifications', async () => ({ kinds: await nudgeKindReport() }));

  app.put('/api/notifications/:kind', async (request, reply) => {
    const { kind } = request.params as { kind: string };
    const body = request.body as { on?: unknown } | null;
    if (typeof body?.on !== 'boolean') return reply.code(400).send({ error: 'send on: true or false' });
    if (!kinds.has(kind)) return reply.code(404).send({ error: `no kind of notification called "${kind}"` });
    await setNudgeKind(kind, body.on);
    return { kinds: await nudgeKindReport() };
  });
}
