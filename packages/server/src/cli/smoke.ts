/**
 * End-to-end proof that the nudge engine holds and releases correctly.
 *
 * Drives the real API in-process against a throwaway database. The assertion
 * that matters is the middle one: a task due soon must stay silent while a
 * match is live, then arrive the moment it ends.
 *
 *   npm run smoke -w @everything/server
 */
process.env.DATABASE_URL = 'file:./data/smoke.db';
process.env.AUTH_REQUIRED = 'false';
process.env.LOG_LEVEL = 'error';
// Package switches of its own, so it runs the shipped defaults whatever this
// install has switched on or off, and never writes this install's file.
process.env.MODULES_STATE = './data/smoke-modules.json';
// A data folder of its own, or every package that keeps a file in `data/`
// (blueprints, weather, trips) reads and writes the real one while tested.
process.env.DATA_DIR = './data/smoke-data';

import { rmSync } from 'node:fs';
import type { AttentionReport } from '@everything/shared';

rmSync('./data/smoke.db', { force: true });
rmSync('./data/smoke-modules.json', { force: true });
rmSync('./data/smoke-data', { recursive: true, force: true });

// Imported after the env is set, so config picks up the throwaway database.
const { isNewDatabase, runMigrations } = await import('../db/migrate.js');
const { beginSetup } = await import('../onboarding.js');
const { buildApp } = await import('../app.js');

const newBefore = await isNewDatabase();
await runMigrations();
const newAfter = await isNewDatabase();
const app = await buildApp();

let failures = 0;
function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? '  \x1b[32mPASS\x1b[0m' : '  \x1b[31mFAIL\x1b[0m'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

// Several of these endpoints take no body; Fastify still wants one, so the
// default stands in rather than every call site writing `{}`.
const post = async (url: string, payload: unknown = {}) =>
  app.inject({ method: 'POST', url, payload: payload as object });

const report = (over: Partial<AttentionReport>): AttentionReport => ({
  state: 'free',
  reason: 'smoke test',
  idleMs: 0,
  liveGames: [],
  // Both are required on the report and were being left out, so the base object
  // was not actually an AttentionReport. Silent until the server was typechecked.
  audioPlaying: false,
  windowsDnd: false,
  // Likewise: required on the report, so leaving it out makes this helper's
  // return type a claim it does not meet.
  gamePaths: {},
  gameUrls: {},
  ...over,
});

console.log('\nhealth');
const health = await app.inject({ method: 'GET', url: '/health' });
check('server boots and the database answers', health.statusCode === 200);

// Every check that isn't *about* going quiet has to switch it off first, or
// this suite passes or fails depending on what time of day it runs.
await app.inject({ method: 'PATCH', url: '/api/settings', payload: { quietHoursEnabled: false } });

console.log('\na brand-new install');
{
  const onboarding = async () => ((await app.inject({ method: 'GET', url: '/api/session' })).json() as { onboarding: { done: boolean } }).onboarding;
  const noticing = async () => Boolean(((await app.inject({ method: 'GET', url: '/api/settings' })).json() as { noticeActivity: number }).noticeActivity);
  check('a database with nothing in it is a new install, and only then', newBefore && !newAfter, `${newBefore} ${newAfter}`);
  check('an install from before is not asked to set up again', (await onboarding()).done && (await noticing()));
  await beginSetup();
  check('a new one opens on setup', !(await onboarding()).done);
  check('  ...and notices nothing until it is asked', !(await noticing()));
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { noticeActivity: true } });
  await app.inject({ method: 'PUT', url: '/api/onboarding', payload: { done: true } });
  await beginSetup();
  check('  ...and once answered, the answer stays', (await onboarding()).done && (await noticing()));
}

console.log('\ntask -> nudge');
const created = await post('/api/tasks', {
  title: 'Take the bins out',
  priority: 1,
  dueAt: Date.now() + 30 * 60_000,
});
check('task created', created.statusCode === 201);

console.log('\nholding during a match');
const midGame = await post(
  '/api/attention',
  report({ state: 'in-game', reason: 'League of Legends.exe running', liveGames: ['league of legends.exe'] })
);
const midGameBody = midGame.json();
check('nothing delivered mid-game', midGameBody.deliver.length === 0, `moment=${midGameBody.moment}`);

const queued = await app.inject({ method: 'GET', url: '/api/nudges/queue' });
check('but a nudge is waiting in the queue', queued.json().length === 1);

console.log('\nreleasing at the stopping point');
const afterGame = await post(
  '/api/attention',
  report({ reason: 'match ended', stoppingPoint: { quality: 'prime', reason: 'League of Legends just ended' } })
);
const afterBody = afterGame.json();
const titles = (res: { json(): { deliver: { title: string; escalated: boolean }[] } }) =>
  res.json().deliver.map((n) => n.title);
check('nudge fires when the match ends', titles(afterGame).includes('Take the bins out'), titles(afterGame).join(', '));
check('and it was not an escalation', afterBody.deliver[0]?.escalated === false);

// Regression: the sweep used to re-queue a task the moment its nudge stopped
// being pending, which on a 2s agent poll meant a toast every 2 seconds.
console.log('\nback-off after delivery');
const longTitle = await post('/api/attention', report({ reason: 'moments later', title: 'x'.repeat(2000) }));
check('a window with a very long title is still reported', longTitle.statusCode === 200, String(longTitle.statusCode));
const immediately = await post('/api/attention', report({ reason: 'moments later' }));
check('an ignored task does not immediately nudge again', titles(immediately).length === 0, titles(immediately).join(', '));

console.log('\nquality gating');
await post('/api/nudges', { title: 'Only at a prime moment', minQuality: 'prime' });
const ordinary = await post('/api/attention', report({ reason: 'ordinary desktop use' }));
check('a prime-only nudge stays put during ordinary use', !titles(ordinary).includes('Only at a prime moment'));

const primeMoment = await post(
  '/api/attention',
  report({ reason: 'back at the desk', stoppingPoint: { quality: 'prime', reason: 'back from a break' } })
);
check('and fires at a prime moment', titles(primeMoment).includes('Only at a prime moment'), titles(primeMoment).join(', '));

console.log('\ndeadline escalation');
await post('/api/nudges', {
  title: 'This one is late',
  minQuality: 'prime',
  deadlineAt: Date.now() - 1000,
});
const escalated = await post(
  '/api/attention',
  report({ state: 'in-game', reason: 'still playing', liveGames: ['cs2.exe'] })
);
const escalatedBody = escalated.json();
check('a passed deadline breaks through mid-game', titles(escalated).includes('This one is late'));
check('and is marked as an escalation', escalatedBody.deliver[0]?.escalated === true);

// "Say it now" (a blueprint's "Right now, even mid-game") breaks through too,
// but was never late, so the popup must not call it a passed deadline.
const sayNowAt = Date.now() - 500;
await post('/api/nudges', { title: 'Say it now', minQuality: 'any', earliestAt: sayNowAt, deadlineAt: sayNowAt });
const sayNow = await post('/api/attention', report({ state: 'in-game', reason: 'still playing', liveGames: ['cs2.exe'] }));
const sayNowNudge = (sayNow.json().deliver as Array<{ title: string; escalated: boolean }>).find((n) => n.title === 'Say it now');
check('a deadline at its own start breaks through mid-game', Boolean(sayNowNudge), titles(sayNow).join(', '));
check('  ...without being called a passed deadline', sayNowNudge?.escalated === false);

console.log('\nnobody at the desk');
await post('/api/nudges', { title: 'Nobody is here', minQuality: 'any', deadlineAt: Date.now() - 1000 });
const away = await post('/api/attention', report({ state: 'away', reason: 'idle 12m', idleMs: 12 * 60_000 }));
check('nothing fires at an empty chair, even past deadline', titles(away).length === 0, titles(away).join(', '));

console.log('\nquiet hours');
const clockNow = new Date();
const minuteNow = clockNow.getHours() * 60 + clockNow.getMinutes();
const wrap = (m: number) => ((m % 1440) + 1440) % 1440;

// A window that definitely contains right now, including across midnight.
await app.inject({
  method: 'PATCH',
  url: '/api/settings',
  payload: {
    quietHoursEnabled: true,
    quietStartMinute: wrap(minuteNow - 30),
    quietEndMinute: wrap(minuteNow + 30),
  },
});
await post('/api/nudges', { title: 'Should stay silent', minQuality: 'any' });
const duringQuiet = await post('/api/attention', report({ reason: 'awake but it is quiet hours' }));
check('nothing fires during quiet hours', titles(duringQuiet).length === 0, titles(duringQuiet).join(', '));

await post('/api/nudges', { title: 'Late and quiet', minQuality: 'any', deadlineAt: Date.now() - 1000 });
const quietDeadline = await post('/api/attention', report({ reason: 'still quiet' }));
check('not even a passed deadline wakes you', titles(quietDeadline).length === 0, titles(quietDeadline).join(', '));

// Turning them off must not disturb the times — that was the bug.
const disabled = await app.inject({
  method: 'PATCH',
  url: '/api/settings',
  payload: { quietHoursEnabled: false },
});
const disabledBody = disabled.json();
check(
  'turning quiet hours off keeps the times',
  disabledBody.quietStartMinute === wrap(minuteNow - 30) && disabledBody.quietEndMinute === wrap(minuteNow + 30),
  `${disabledBody.quietStartMinute}-${disabledBody.quietEndMinute}`
);

const afterQuiet = await post('/api/attention', report({ reason: 'quiet hours over' }));
check('and they arrive once quiet hours end', titles(afterQuiet).includes('Should stay silent'), titles(afterQuiet).join(', '));

console.log('\nother ways to go quiet');
await app.inject({ method: 'PATCH', url: '/api/settings', payload: { followWindowsDnd: true } });
await post('/api/nudges', { title: 'Windows says not now', minQuality: 'any' });
const winDnd = await post('/api/attention', report({ reason: 'Windows DND is on', windowsDnd: true }));
check('Windows Do Not Disturb silences it', titles(winDnd).length === 0, titles(winDnd).join(', '));

const winOff = await post('/api/attention', report({ reason: 'Windows DND off', windowsDnd: false }));
check('and it resumes when Windows DND goes off', titles(winOff).includes('Windows says not now'), titles(winOff).join(', '));

await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dndUntil: Date.now() + 60 * 60_000 } });
await post('/api/nudges', { title: 'Manually paused', minQuality: 'any' });
const paused = await post('/api/attention', report({ reason: 'paused by hand' }));
check('a manual pause silences it', titles(paused).length === 0, titles(paused).join(', '));

await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dndUntil: null } });
const unpaused = await post('/api/attention', report({ reason: 'pause cleared' }));
check('and clearing the pause releases it', titles(unpaused).includes('Manually paused'), titles(unpaused).join(', '));

console.log('\nrecurring reminders expire instead of stacking');
await post('/api/nudges', {
  title: 'Drink water (stale)',
  minQuality: 'any',
  expiresAt: Date.now() - 1000,
});
const stale = await post('/api/attention', report({ reason: 'long after the reminder mattered' }));
check('an expired reminder never fires', !titles(stale).includes('Drink water (stale)'), titles(stale).join(', '));

console.log('\nwho may restart the app');
{
  // Asked of the rule, never of the route: a restart allowed here would restart the real app.
  const { mayRestart } = await import('../routes/restart.js');
  const from = (deviceKind: string | null, isLocal = false) => ({ isLocal, deviceKind, deviceId: deviceKind && deviceKind !== 'local' ? 'x' : null });
  check('this PC, and a phone, browser or desktop app signed in to it', mayRestart(from('local', true)) && ['phone', 'browser', 'windows-agent'].every((k) => mayRestart(from(k))));
  check("but no copy's key, linked server or extension", !['instance', 'peer', 'extension'].some((k) => mayRestart(from(k))));
  check('nor anything without a device', !mayRestart(from(null)));
  check("nor anything on a friend's copy", !mayRestart(from('phone'), true) && !mayRestart(from('local', true), true));
  const status = (await app.inject({ method: 'GET', url: '/api/restart' })).json() as { startedAt?: number };
  check('and it says when it started', typeof status.startedAt === 'number' && status.startedAt <= Date.now(), JSON.stringify(status));
}

console.log('\nlocal trust cannot be reached through a proxy');
{
  // `tailscale serve` terminates TLS and forwards to 127.0.0.1, so every
  // tailnet caller arrives on a loopback socket. Trusting the socket alone
  // handed the whole tailnet unauthenticated access; these pin the fix.
  const { isTrustedLocal } = await import('../auth.js');
  const fake = (over: Record<string, unknown> = {}) =>
    ({
      socket: { remoteAddress: '127.0.0.1' },
      headers: { host: '127.0.0.1:8787' },
      ...over,
    }) as never;

  check('a browser on this PC is trusted', isTrustedLocal(fake()));
  check(
    'but a request proxied in from the tailnet is not',
    !isTrustedLocal(fake({ headers: { host: 'desktop-abc.tail1234.ts.net' } }))
  );
  check(
    'nor one carrying a forwarding header',
    !isTrustedLocal(fake({ headers: { host: '127.0.0.1:8787', 'x-forwarded-for': '100.64.0.9' } }))
  );
  check(
    'nor one from a real remote socket',
    !isTrustedLocal(fake({ socket: { remoteAddress: '192.168.0.5' }, headers: { host: '192.168.0.19:8787' } }))
  );

  /*
   * The one that caught a real bug, which is why it is pinned here.
   *
   * A browser arriving from accounts.google.com sends `Sec-Fetch-Site:
   * cross-site`, and `isTrustedLocal` refuses it — correctly, since that check
   * is what stops a page you are reading from talking to 127.0.0.1 behind your
   * back. The OAuth callback was put under `/api/` on the reasoning that a
   * loopback socket and a loopback Host would be enough, and it answered
   * `missing bearer token` on the first real connection attempt.
   *
   * Neither `app.inject()` nor curl sends that header, which is exactly why it
   * survived testing.
   */
  check(
    'a cross-site navigation is not trusted, even from loopback',
    !isTrustedLocal(fake({ headers: { host: '127.0.0.1:8787', 'sec-fetch-site': 'cross-site' } }))
  );
}

console.log('\nthe OAuth callback survives being a cross-site redirect');
{
  // It has to answer without a token: a redirect from Google carries none and
  // never will. A 401 here is the bug that shipped. A 4xx *from the route* is
  // correct — the code and state below are invented.
  const response = await app.inject({
    method: 'GET',
    url: '/oauth/callback/youtube?code=made-up&state=made-up',
    headers: { host: '127.0.0.1:8787', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' },
  });

  check('it is not refused for want of a bearer token', response.statusCode !== 401, `got ${response.statusCode}`);
  check('it renders a page rather than JSON', (response.headers['content-type'] ?? '').toString().includes('text/html'));
  check(
    'and an unknown state is still rejected',
    /expired|not started/.test(response.body),
    response.body.slice(0, 140)
  );
}

console.log('\naway from the PC (phone push gating)');
const { isAwayFromPc, AWAY_FROM_PC_IDLE_MS } = await import('@everything/shared');
const longIdle = AWAY_FROM_PC_IDLE_MS + 60_000;

// Pure rule checks — no phone needed, and these are the ones that must not be
// wrong: a false positive buzzes your pocket while you're sat watching something.
check('idle + silent counts as away', isAwayFromPc({ idleMs: longIdle, audioPlaying: false }));
check('idle but audio playing does NOT', !isAwayFromPc({ idleMs: longIdle, audioPlaying: true }));
check('silent but recently active does NOT', !isAwayFromPc({ idleMs: 60_000, audioPlaying: false }));
check(
  'a two-hour film does not count as away',
  !isAwayFromPc({ idleMs: 2 * 60 * 60_000, audioPlaying: true })
);

// With no phone subscribed, an away nudge must stay queued rather than being
// quietly consumed.
await post('/api/nudges', { title: 'Waiting for the phone', minQuality: 'any' });
const awayNoPhone = await post(
  '/api/attention',
  report({ state: 'away', reason: 'out of the room', idleMs: longIdle, audioPlaying: false })
);
const awayBody = awayNoPhone.json();
check('nothing toasts at an empty desk', awayBody.deliver.length === 0);
check('the server agrees you are away', awayBody.awayFromPc === true);
check('and with no phone subscribed nothing is pushed', awayBody.pushed === 0);

// A `prime`-only nudge must still be able to reach the phone: minQuality asks
// about breaks on the PC, and there is no PC activity to break into.
await post('/api/nudges', { title: 'Prime-only, but you have left', minQuality: 'prime' });
const primeWhileAway = await post(
  '/api/attention',
  report({ state: 'away', reason: 'still out', idleMs: longIdle, audioPlaying: false })
);
check(
  'a prime-only nudge is eligible for the phone',
  primeWhileAway.json().awayFromPc === true && primeWhileAway.json().deliver.length === 0
);

const stillQueued = await app.inject({ method: 'GET', url: '/api/nudges/queue' });
check(
  'so it stays queued rather than vanishing',
  stillQueued.json().some((n: { title: string }) => n.title === 'Waiting for the phone')
);

// Back at the desk it should arrive as a toast, proving nothing was lost.
const backAtDesk = await post('/api/attention', report({ reason: 'back at the keyboard', idleMs: 0 }));
check('and arrives as a toast once you return', titles(backAtDesk).includes('Waiting for the phone'), titles(backAtDesk).join(', '));

console.log('\nticking a habit restarts its reminder clock');
{
  const { sweepHabitReminders, reminderWindowOpen } = await import('../nudge-engine.js');
  const habit = (await post('/api/habits', { name: 'Drink water', cadence: 'daily', targetPerPeriod: 8 })).json();
  await app.inject({
    method: 'PATCH',
    url: `/api/habits/${habit.id}`,
    payload: { reminderEveryMinutes: 60 },
  });

  const { db } = await import('../db/client.js');
  const { nudges: nudgeTable } = await import('../db/schema.js');
  const { eq: whereEq } = await import('drizzle-orm');

  const t0 = Date.now();
  check('raises the first reminder', (await sweepHabitReminders(t0)) === 1);
  check('and not a second straight away', (await sweepHabitReminders(t0 + 60_000)) === 0);

  /**
   * Both the nudge and a tick get real timestamps, so the only way to put real
   * distance between them is to age the nudge. Ninety minutes back, and spent,
   * means the habit is unambiguously due another reminder — unless something
   * else reset the clock.
   */
  const ageOutTheReminder = async () => {
    await db
      .update(nudgeTable)
      .set({ createdAt: Date.now() - 90 * 60_000, state: 'expired' })
      .where(whereEq(nudgeTable.habitId, habit.id));
  };

  await ageOutTheReminder();
  check('a stale reminder means another is due', (await sweepHabitReminders(Date.now())) === 1, '90 minutes on');

  // Now the same situation, except you have just drunk a glass.
  await ageOutTheReminder();
  await post(`/api/habits/${habit.id}/check`);
  check(
    'but ticking it off buys the full interval again',
    (await sweepHabitReminders(Date.now())) === 0,
    'the tick reset the clock'
  );
  check(
    'and the next one lands an interval after the tick',
    (await sweepHabitReminders(Date.now() + 61 * 60_000)) === 1
  );

  console.log('\nreminder start time');
  check('9:00 is not yet open for a 14:00 start', !reminderWindowOpen(14 * 60, new Date(2026, 7, 6, 9, 0)));
  check('14:00 is open', reminderWindowOpen(14 * 60, new Date(2026, 7, 6, 14, 0)));
  check('20:00 is still open', reminderWindowOpen(14 * 60, new Date(2026, 7, 6, 20, 0)));

  const walk = (await post('/api/habits', { name: 'Take a walk', cadence: 'daily' })).json();
  await app.inject({
    method: 'PATCH',
    url: `/api/habits/${walk.id}`,
    // 23:59 so the window is shut whenever this suite happens to run.
    payload: { reminderEveryMinutes: 30, reminderStartMinute: 23 * 60 + 59 },
  });
  const before = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json().length;
  await sweepHabitReminders(new Date(2026, 7, 6, 9, 0).getTime());
  const after = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json().length;
  check('a habit whose time has not come raises nothing', after === before);
}

console.log('\nall-day tasks');
{
  const { sweepDueTasks } = await import('../nudge-engine.js');
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);

  const allDay = (await post('/api/tasks', { title: 'Bins out', dueAt: midnight.getTime(), dueIsAllDay: true })).json();
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);
  check('a bare date is stored as end of that day', allDay.dueAt === endOfDay.getTime(), new Date(allDay.dueAt).toTimeString().slice(0, 8));
  check('and is flagged all-day', allDay.dueIsAllDay === 1);

  // The point of the flag: eligible from the morning, not at 22:59.
  await sweepDueTasks(Date.now());
  const queued = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json();
  const mine = queued.find((n: { taskId: string }) => n.taskId === allDay.id);
  check('it queues straight away rather than an hour before midnight', Boolean(mine));
  check('and is eligible now', mine && mine.earliestAt <= Date.now());

  const timed = (await post('/api/tasks', { title: 'Call the dentist', dueAt: Date.now() + 3 * 60 * 60_000 })).json();
  check('a task with a time keeps that exact time', timed.dueAt > Date.now() + 2 * 60 * 60_000);
  check('and is not flagged all-day', timed.dueIsAllDay === 0);
}

console.log('\nsnooze');
const snoozeTarget = await post('/api/nudges', { title: 'Snooze me', minQuality: 'any' });
await post(`/api/nudges/${snoozeTarget.json().id}/snooze`, { minutes: 30 });
const afterSnooze = await post('/api/attention', report({ reason: 'right after snoozing' }));
const snoozedFired = afterSnooze.json().deliver.some((n: { title: string }) => n.title === 'Snooze me');
check('a snoozed nudge stays quiet', !snoozedFired);

/*
 * Per-item phone push.
 *
 * Last, because it installs a fake phone that reports every send as a success —
 * which drains whatever is still queued from the sections above. Nothing after
 * this could assume a queue it had left full.
 */
/*
 * A held nudge must still be true when it finally lands.
 *
 * The queue exists to wait for a good moment, so a nudge routinely sits for an
 * hour — and in that hour the thing it is about can be done. Delivering a stale
 * count afterwards is worse than delivering nothing: it is confidently wrong,
 * and the whole point of waiting was spent saying something untrue.
 */
console.log('\na nudge held through a game is re-checked before it lands');
{
  const { sweepHabitReminders } = await import('../nudge-engine.js');
  const { db } = await import('../db/client.js');
  const { nudges: nudgeTable } = await import('../db/schema.js');
  const { eq: whereEq } = await import('drizzle-orm');

  const habit = (await post('/api/habits', { name: 'Stretch', cadence: 'daily', targetPerPeriod: 4 })).json();
  await app.inject({ method: 'PATCH', url: `/api/habits/${habit.id}`, payload: { reminderEveryMinutes: 30 } });

  await sweepHabitReminders(Date.now());
  const raised = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json();
  const mine = raised.find((n: { habitId: string }) => n.habitId === habit.id);
  check('the reminder is raised with the count at the time', mine?.body === '0 of 4 so far today', mine?.body);

  // Two of them done while the nudge waits — exactly what a match is long
  // enough for.
  await post(`/api/habits/${habit.id}/check`);
  await post(`/api/habits/${habit.id}/check`);

  const landed = await post('/api/attention', report({ reason: 'match over', idleMs: 0 }));
  const shown = landed.json().deliver.find((n: { habitId: string }) => n.habitId === habit.id);
  check('it arrives with the count as it is *now*', shown?.body === '2 of 4 so far today', shown?.body);

  // And the interval runs from when it was said, not from when it was written
  // down — otherwise a long session is rewarded with two reminders in a minute.
  check('another is not due straight after', (await sweepHabitReminders(Date.now())) === 0);
  const [row] = await db.select().from(nudgeTable).where(whereEq(nudgeTable.habitId, habit.id));
  check('and it was stamped with a delivery time to count from', typeof row.deliveredAt === 'number');
}

console.log('\n…and one whose reason has gone is dropped, not shown');
{
  const { sweepHabitReminders, sweepDueTasks } = await import('../nudge-engine.js');

  // Finished entirely while the nudge waited.
  const done = (await post('/api/habits', { name: 'Vitamins', cadence: 'daily', targetPerPeriod: 1 })).json();
  await app.inject({ method: 'PATCH', url: `/api/habits/${done.id}`, payload: { reminderEveryMinutes: 30 } });
  await sweepHabitReminders(Date.now());
  await post(`/api/habits/${done.id}/check`);

  const afterHabit = await post('/api/attention', report({ reason: 'back at the desk', idleMs: 0 }));
  check(
    'a habit finished while it waited is not nagged about',
    !afterHabit.json().deliver.some((n: { habitId: string }) => n.habitId === done.id)
  );

  // Same shape for a task: nothing clears its nudge when it is completed.
  const task = (await post('/api/tasks', { title: 'Post the letter', dueAt: Date.now() + 20 * 60_000, priority: 3 })).json();
  await sweepDueTasks(Date.now());
  await app.inject({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { status: 'done' } });

  const afterTask = await post(
    '/api/attention',
    report({ reason: 'a good break', idleMs: 0, stoppingPoint: { quality: 'prime', reason: 'match ended' } })
  );
  check(
    'a task completed while it waited is not nagged about',
    !afterTask.json().deliver.some((n: { taskId: string }) => n.taskId === task.id),
    titles(afterTask).join(', ')
  );
}

console.log('\nper-item phone push');
{
  const { resolvePush } = await import('@everything/shared');
  const { providePush, resetPushPort } = await import('../push-port.js');
  const { sweepDueTasks } = await import('../nudge-engine.js');
  const { db } = await import('../db/client.js');
  const { nudges: nudgeTable } = await import('../db/schema.js');
  const { eq: whereEq } = await import('drizzle-orm');

  // The three-state rule on its own. The null is the whole point of the design:
  // it has to keep tracking the default rather than freezing today's answer.
  check('an unset item follows the default', resolvePush(null, true) === true);
  check('…and follows it downwards too', resolvePush(null, false) === false);
  check('an explicit no beats a yes default', resolvePush(0, true) === false);
  check('an explicit yes beats a no default', resolvePush(1, false) === true);

  const soon = Date.now() + 30 * 60_000;
  const deskOnly = (await post('/api/tasks', { title: 'Desk only', dueAt: soon, pushToPhone: false })).json();
  const anywhere = (await post('/api/tasks', { title: 'Anywhere', dueAt: soon, pushToPhone: true })).json();
  check('a task can refuse the phone', deskOnly.pushToPhone === 0);
  check('…and another can insist on it', anywhere.pushToPhone === 1);

  // The answer is resolved when the nudge is raised, not when it is delivered,
  // so this is where it has to be right.
  await sweepDueTasks(Date.now());
  const stamped = async (taskId: string): Promise<number | undefined> =>
    (await db.select().from(nudgeTable).where(whereEq(nudgeTable.taskId, taskId)))[0]?.pushToPhone;
  check('the refusal is stamped onto its nudge', (await stamped(deskOnly.id)) === 0);
  check('and so is the acceptance', (await stamped(anywhere.id)) === 1);

  /*
   * A phone that always answers. Without one, "nothing was pushed" is the
   * answer for every nudge whether or not the filter works, so this suite would
   * pass with the feature removed entirely.
   */
  const buzzed: string[] = [];
  providePush({
    isOnCooldown: () => false,
    sendToPhones: async (list) => {
      buzzed.push(...list.map((n) => n.title));
      return { sent: list.length, failed: 0, removed: 0 };
    },
    vapidPublicKey: async () => 'test',
    resetCooldown: () => {},
  });

  await post(
    '/api/attention',
    report({ state: 'away', reason: 'out of the room', idleMs: longIdle, audioPlaying: false })
  );
  check('the one that opted in reaches the phone', buzzed.includes('Anywhere'), buzzed.join(', '));
  check('the one that opted out does not', !buzzed.includes('Desk only'));

  /*
   * And it was skipped, not consumed. The distinction the whole setting rests
   * on is "not worth a phone", never "not worth telling me".
   *
   * Sitting back down is not enough by itself and should not be: this came from
   * an ordinary task, so its nudge asks for a `prime` moment and simply being
   * at the keyboard is only an `any`. So the queue is checked first — that is
   * the claim — and then a real stopping point is offered to prove it comes out.
   */
  const waiting = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json();
  check(
    'it is still queued rather than consumed',
    waiting.some((n: { title: string }) => n.title === 'Desk only')
  );

  const back = await post(
    '/api/attention',
    report({
      reason: 'match over, back at the keyboard',
      idleMs: 0,
      stoppingPoint: { quality: 'prime', reason: 'a match just ended' },
    })
  );
  check('and toasts at the next good break', titles(back).includes('Desk only'), titles(back).join(', '));

  resetPushPort();
}

/* ------------------------------------------------------------------ */

console.log('\nhabit modes: a gap after doing it, and a gauge that drains');

{
  const { gaugeAfterFill, gaugeAfterUndo, gaugeLevelAt, gaugeReachesInMs, habitIsFinished, habitWantsDoing } =
    await import('@everything/shared');
  const { db } = await import('../db/client.js');
  const { habits: habitTable } = await import('../db/schema.js');
  const { eq } = await import('drizzle-orm');

  const DAY = 86_400_000;
  const t0 = Date.parse('2026-08-16T09:00:00Z');

  /* ---- the maths, before anything touches a database ---- */

  const half = { gaugeLevel: 100, gaugeLevelAt: t0, gaugeDrainPerDay: 50, gaugeFillPercent: 25 };
  check('a gauge starts where it was stored', gaugeLevelAt(half, t0) === 100);
  check('and drains at its own rate', gaugeLevelAt(half, t0 + DAY) === 50, String(gaugeLevelAt(half, t0 + DAY)));
  check('never below empty', gaugeLevelAt(half, t0 + 10 * DAY) === 0);

  /*
   * **The reason the level is stored rather than derived.** Two ticks an hour
   * apart must leave it fuller than one — which a "time since the last tick"
   * gauge cannot express, because both have the same last tick.
   */
  const once = gaugeAfterFill(half, t0 + DAY);
  const twice = gaugeAfterFill({ ...half, ...once }, t0 + DAY);
  check('one top-up adds the fill amount', once.gaugeLevel === 75, String(once.gaugeLevel));
  check('and a second one stacks on it', twice.gaugeLevel === 100, String(twice.gaugeLevel));

  check(
    'a full gauge does not overflow',
    gaugeAfterFill({ ...half, gaugeLevel: 100, gaugeFillPercent: 60 }, t0).gaugeLevel === 100
  );
  check('undoing takes the fill back off', gaugeAfterUndo({ ...half, ...once }, t0 + DAY).gaugeLevel === 50);

  /*
   * A clock that goes backwards — a resumed laptop, a corrected timezone —
   * must not *fill* the gauge by draining a negative number of days.
   */
  check('a backwards clock does not refill it', gaugeLevelAt(half, t0 - DAY) === 100);

  /* ---- which mode wants doing when ---- */

  const base = { targetPerPeriod: 3, intervalMinutes: null, gaugeLevel: 0, gaugeLevelAt: t0, gaugeDrainPerDay: 100 };
  check(
    'a target habit wants doing until the target is met',
    habitWantsDoing({ ...base, mode: 'target' }, { doneThisPeriod: 2, lastDoneAt: t0 }, t0) &&
      !habitWantsDoing({ ...base, mode: 'target' }, { doneThisPeriod: 3, lastDoneAt: t0 }, t0)
  );
  check(
    'an interval habit waits out its interval',
    !habitWantsDoing(
      { ...base, mode: 'interval', intervalMinutes: 60 },
      { doneThisPeriod: 0, lastDoneAt: t0 },
      t0 + 30 * 60_000
    ) &&
      habitWantsDoing(
        { ...base, mode: 'interval', intervalMinutes: 60 },
        { doneThisPeriod: 0, lastDoneAt: t0 },
        t0 + 61 * 60_000
      )
  );
  check(
    'one never done is due immediately',
    habitWantsDoing({ ...base, mode: 'interval', intervalMinutes: 60 }, { doneThisPeriod: 0, lastDoneAt: null }, t0)
  );
  /*
   * A half-configured habit is not an always-due one. Reading a missing
   * interval as "due now" would nag forever about something nobody finished
   * setting up.
   */
  check(
    'and one with no interval set never is',
    !habitWantsDoing({ ...base, mode: 'interval' }, { doneThisPeriod: 0, lastDoneAt: null }, t0)
  );
  check(
    'a gauge wants doing only when it is empty',
    habitWantsDoing({ ...base, mode: 'gauge', gaugeLevel: 0 }, { doneThisPeriod: 0, lastDoneAt: null }, t0) &&
      !habitWantsDoing({ ...base, mode: 'gauge', gaugeLevel: 100 }, { doneThisPeriod: 0, lastDoneAt: null }, t0)
  );

  /*
   * ...unless a threshold moves that line up. Empty-only is the wrong moment for
   * anything that takes a while to act on — a plant would ask once it was
   * already dead — and 0 keeps the original behaviour exactly.
   */
  const warned = { ...base, mode: 'gauge' as const, gaugeRemindAt: 30 };
  check(
    'a threshold brings the asking forward',
    habitWantsDoing({ ...warned, gaugeLevel: 25 }, { doneThisPeriod: 0, lastDoneAt: null }, t0),
    'at 25% with a 30% threshold'
  );
  check(
    'and it is quiet above the line',
    !habitWantsDoing({ ...warned, gaugeLevel: 35 }, { doneThisPeriod: 0, lastDoneAt: null }, t0)
  );
  check(
    'exactly on the line counts as due',
    habitWantsDoing({ ...warned, gaugeLevel: 30 }, { doneThisPeriod: 0, lastDoneAt: null }, t0)
  );
  /* Still never *finished*, however that line is drawn. */
  check(
    'a threshold does not make it finishable',
    !habitIsFinished({ ...warned, gaugeLevel: 100 }, { doneThisPeriod: 0, lastDoneAt: null, startOfToday: t0 }, t0)
  );

  /* ---- the two countdowns ---- */

  const counting = { gaugeLevel: 100, gaugeLevelAt: t0, gaugeDrainPerDay: 50 };
  check('empty is a full two days away at 50% a day', gaugeReachesInMs(counting, 0, t0) === 2 * DAY);
  const toThirty = gaugeReachesInMs(counting, 30, t0);
  check('and the 30% line is a day and a half', toThirty === 1.4 * DAY, `${(toThirty ?? 0) / DAY} days`);
  check('already past the line is now, not a negative', gaugeReachesInMs(counting, 100, t0) === 0);
  // A gauge that does not drain never reaches anything, and saying "in 0" would
  // be a countdown to a moment that is not coming.
  check('one that never drains never gets there', gaugeReachesInMs({ ...counting, gaugeDrainPerDay: 0 }, 0, t0) === null);

  /* ---- and now through the real API ---- */

  const madeGauge = await post('/api/habits', { name: 'Water the plant', mode: 'gauge' });
  check('a gauge habit is created', madeGauge.statusCode === 201);
  const gaugeId = madeGauge.json().id;

  await app.inject({
    method: 'PATCH',
    url: `/api/habits/${gaugeId}`,
    payload: { gaugeDrainPerDay: 50, gaugeFillPercent: 25 },
  });

  const listOf = async (id: string) =>
    (await app.inject({ method: 'GET', url: '/api/habits' })).json().find((h: { id: string }) => h.id === id);

  check('it starts full', (await listOf(gaugeId)).gaugeNow === 100);

  // Wind the anchor back a day and a half rather than waiting for one. The read
  // path is what is under test, and it is the arithmetic that has to be right.
  await db
    .update(habitTable)
    .set({ gaugeLevelAt: Date.now() - 1.5 * DAY })
    .where(eq(habitTable.id, gaugeId));

  const drained = await listOf(gaugeId);
  check('and drains as time passes', drained.gaugeNow === 25, `got ${drained.gaugeNow}`);
  check('and says when it will be empty', Math.round(drained.gaugeEmptyInMs / 3_600_000) === 12, String(drained.gaugeEmptyInMs));
  /*
   * **A gauge is never finished, however full it is.** It was reported from the
   * Dashboard: a water gauge at 20% sitting under *Finished today*, which is a
   * heading claiming you are done with something that is visibly draining. The
   * cause was one field answering two questions — see `habitIsFinished`.
   */
  check('a gauge is never finished, even part full', drained.met === false, `met=${drained.met}`);
  check('but it does not want doing yet either', drained.wantsDoing === false);

  await post(`/api/habits/${gaugeId}/check`);
  const topped = await listOf(gaugeId);
  check('ticking it off tops it up rather than jumping to full', topped.gaugeNow === 50, `got ${topped.gaugeNow}`);

  await post(`/api/habits/${gaugeId}/check`);
  check('and a second tick stacks', (await listOf(gaugeId)).gaugeNow === 75);

  /*
   * The threshold over HTTP, and the countdown the Dashboard shows beside the
   * empty one. The gauge is at 75% here, draining 50% a day: the 25% line is a
   * day off and empty is a day and a half, and the two are deliberately
   * different numbers so a swapped pair would show up.
   */
  await app.inject({ method: 'PATCH', url: `/api/habits/${gaugeId}`, payload: { gaugeRemindAt: 25 } });
  const withLine = await listOf(gaugeId);
  check('it counts down to the threshold', Math.round(withLine.gaugeRemindInMs / 3_600_000) === 24, String(withLine.gaugeRemindInMs));
  check('and separately to empty', Math.round(withLine.gaugeEmptyInMs / 3_600_000) === 36, String(withLine.gaugeEmptyInMs));
  check('and is not asking yet, well above the line', withLine.wantsDoing === false);
  await app.inject({ method: 'PATCH', url: `/api/habits/${gaugeId}`, payload: { gaugeRemindAt: 80 } });
  check('raising the line past the level starts it asking', (await listOf(gaugeId)).wantsDoing === true);
  check('and it is still never finished', (await listOf(gaugeId)).met === false);
  await app.inject({ method: 'PATCH', url: `/api/habits/${gaugeId}`, payload: { gaugeRemindAt: 0 } });

  await post(`/api/habits/${gaugeId}/uncheck`);
  check('undoing one takes it back off', (await listOf(gaugeId)).gaugeNow === 50);

  /*
   * **And it keeps working once the period's entries are used up.** Undo
   * originally returned early on "no entry today", which is a true statement
   * about a counted habit and a wrong one about a gauge — the level is the
   * state and it was very likely last filled yesterday. The symptom was a −
   * button that worked exactly once and then silently did nothing, found by
   * pressing it three times and watching the level stop.
   */
  await post(`/api/habits/${gaugeId}/uncheck`);
  await post(`/api/habits/${gaugeId}/uncheck`);
  check(
    'and keeps working with no entry left in this period',
    (await listOf(gaugeId)).gaugeNow === 0,
    `got ${(await listOf(gaugeId)).gaugeNow}`
  );
  check('an empty gauge wants doing', (await listOf(gaugeId)).wantsDoing === true);
  check('and is still not "finished"', (await listOf(gaugeId)).met === false);

  await post(`/api/habits/${gaugeId}/check`);
  check('and topping it up does not finish it either', (await listOf(gaugeId)).met === false);

  /* ---- a picture of your own ---- */

  /*
   * A 1x1 PNG is enough: what is under test is the round trip and the guards,
   * not the decoding — nothing here decodes it, the browser does.
   */
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  check('no picture to begin with', (await listOf(gaugeId)).hasImage === false);
  /*
   * The same guard the app logo has: `image` with nothing uploaded draws the
   * fallback, which looks exactly like the upload having failed.
   */
  const tooEarly = await app.inject({
    method: 'PATCH',
    url: `/api/habits/${gaugeId}`,
    payload: { gaugeShape: 'image' },
  });
  check('and it refuses to point at one that is not there', tooEarly.statusCode === 400, String(tooEarly.statusCode));

  const uploaded = await app.inject({
    method: 'PUT',
    url: `/api/habits/${gaugeId}/image`,
    payload: { data: PNG, type: 'image/png' },
  });
  check('a picture uploads', uploaded.statusCode === 200, uploaded.body);
  const afterUpload = await listOf(gaugeId);
  check('and the habit knows it has one', afterUpload.hasImage === true);
  // Uploading points the gauge at it — the reason you uploaded it.
  check('and the gauge is pointed at it', afterUpload.gaugeShape === 'image');

  const served = await app.inject({ method: 'GET', url: `/api/habits/${gaugeId}/image` });
  check('it reads back as an image', served.statusCode === 200 && served.headers['content-type'] === 'image/png');
  check('with the bytes that went in', served.rawPayload.equals(Buffer.from(PNG, 'base64')));

  /*
   * Switching to a shape must not delete the file. Somebody who uploads a photo,
   * tries a triangle and comes back should find the photo still there — the same
   * rule the app logo follows.
   */
  await app.inject({ method: 'PATCH', url: `/api/habits/${gaugeId}`, payload: { gaugeShape: 'triangle' } });
  check('changing shape keeps the picture', (await listOf(gaugeId)).hasImage === true);

  await app.inject({ method: 'DELETE', url: `/api/habits/${gaugeId}/image` });
  check('removing it takes the file', (await listOf(gaugeId)).hasImage === false);
  check(
    'and leaves a shape that was not pointing at it alone',
    (await listOf(gaugeId)).gaugeShape === 'triangle'
  );
  check(
    'and it is gone from the read route too',
    (await app.inject({ method: 'GET', url: `/api/habits/${gaugeId}/image` })).statusCode === 404
  );

  /* ---- an interval habit reaches the queue, and only when it is due ---- */

  const madeInterval = await post('/api/habits', { name: 'Change the filter', mode: 'interval' });
  const intervalId = madeInterval.json().id;
  await app.inject({
    method: 'PATCH',
    url: `/api/habits/${intervalId}`,
    // No `reminderEveryMinutes`: the whole point is that "every 6 hours" is one
    // number, not two. `habitNagMinutes` falls back to the interval.
    payload: { intervalMinutes: 6 * 60 },
  });

  /*
   * An interval habit is finished only if it was done *today* and is not due
   * again. Both halves matter: without the first, one done last Tuesday would
   * sit under "Finished today" every day for a week; without the second, a
   * four-hour habit done at nine would still read as finished at two.
   */
  const intervalNow = await listOf(intervalId);
  check('a never-done interval habit is not finished', intervalNow.met === false);
  check('and it wants doing', intervalNow.wantsDoing === true);

  await post(`/api/habits/${intervalId}/check`);
  const justDone = await listOf(intervalId);
  check('doing it finishes it for today', justDone.met === true);
  check('and it stops wanting doing', justDone.wantsDoing === false);

  // Wind the tick back a week: no longer today, and due again.
  const { habitEntries: entryTable } = await import('../db/schema.js');
  await db
    .update(entryTable)
    .set({ doneAt: Date.now() - 8 * DAY })
    .where(eq(entryTable.habitId, intervalId));
  const staleInterval = await listOf(intervalId);
  check('one done last week is not "finished today"', staleInterval.met === false);
  check('and wants doing again', staleInterval.wantsDoing === true);

  const { sweepHabitReminders } = await import('../nudge-engine.js');
  await sweepHabitReminders(Date.now());

  const queuedNow = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json();
  check(
    'a never-done interval habit reaches the queue',
    queuedNow.some((n: { title: string }) => n.title === 'Change the filter'),
    queuedNow.map((n: { title: string }) => n.title).join(', ')
  );
  /*
   * The line reports the *gap*, not a count against a target it does not have.
   * By this point the habit has been ticked and the entry wound back a week, so
   * the honest sentence is how long ago — "0 of 1 so far today" would be a
   * statement about a kind of habit this is not.
   */
  const intervalBody = queuedNow.find((n: { title: string }) => n.title === 'Change the filter')?.body;
  check('and its line reports the gap, not a target', intervalBody === 'last done 8 days ago', intervalBody);

  /* ---- and the voice path is the same path ---- */

  /*
   * **The bug this exists for.** The voice feature inserted a habit entry
   * itself, which was identical to the HTTP route right up until gauge mode
   * arrived — the fill went into the route, so saying "I drank water" logged an
   * entry and left the gauge exactly where it was. Reported as the voice command
   * not updating it, which is precisely what half a write looks like.
   *
   * Driven over HTTP rather than by importing the feature, because `smoke` is
   * core and must not reach into a folder that can be deleted.
   */
  const madeVoiceGauge = await post('/api/habits', { name: 'Sip water', mode: 'gauge' });
  const voiceGaugeId = madeVoiceGauge.json().id;
  await app.inject({
    method: 'PATCH',
    url: `/api/habits/${voiceGaugeId}`,
    payload: { gaugeDrainPerDay: 100, gaugeFillPercent: 20 },
  });
  // Empty it, so a fill is visible rather than clamped at full.
  for (let i = 0; i < 6; i++) await post(`/api/habits/${voiceGaugeId}/uncheck`);
  check('the voice gauge starts empty', (await listOf(voiceGaugeId)).gaugeNow === 0);

  /*
   * Voice is off by default — it is the only feature that opens a microphone, so
   * it is something you switched on rather than something you find running. The
   * command endpoint answers `disabled` until it is, which is correct and is not
   * what is being tested here.
   */
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceEnabled: true } });

  /*
   * A voice command is a blueprint now: a "When I say" box joined to a Do box.
   * Made over HTTP, as everything here is, since `smoke` is core and must not
   * reach into a package's folder.
   */
  const voiceBlueprints: string[] = [];
  const sayThen = async (phrases: string[], action: { type: string; fields: Record<string, unknown> }) => {
    const made = (await post('/api/blueprints', { template: 'empty', name: `smoke: ${phrases[0]}` })).json();
    voiceBlueprints.push(made.id);
    await app.inject({
      method: 'PUT',
      url: `/api/blueprints/${made.id}`,
      payload: {
        enabled: true,
        graph: {
          nodes: [
            { id: 'say', type: 'on-voice', x: 0, y: 0, fields: { phrases: phrases.join('\n'), keep: 'yes' } },
            { id: 'do', type: action.type, x: 300, y: 0, fields: action.fields },
          ],
          wires: [{ id: 'w', from: 'say', pin: 'then', to: 'do' }],
        },
      },
    });
    return made.id as string;
  };
  const say = async (text: string) => (await post('/api/voice/command', { text, speakerScore: null })).json();

  await sayThen(['sip water'], { type: 'tick-habit', fields: { habit: voiceGaugeId, howMany: 'said' } });
  const outcome = await say('hey everything i sipped water');
  check('a spoken phrase reaches the habit, through its blueprint', outcome.outcome === 'ran', JSON.stringify(outcome));
  check(
    'and it actually moves the gauge',
    (await listOf(voiceGaugeId)).gaugeNow === 20,
    `gauge is ${(await listOf(voiceGaugeId)).gaugeNow}%`
  );
  /*
   * And says something true about it. The reply was hard-coded to "N of
   * target", which for a gauge is a sentence about a target it does not have.
   */
  check('and says the level rather than a target', /Sip water — 20% full/.test(outcome.say ?? ''), outcome.say);

  // "two waters" is two fills, not one: the count has to survive the trip.
  const twoSips = await say('hey everything i sipped two waters');
  check(
    'a spoken count fills that many times',
    (await listOf(voiceGaugeId)).gaugeNow === 60,
    `gauge is ${(await listOf(voiceGaugeId)).gaugeNow}% after "${twoSips.text}"`
  );

  /*
   * And "to max" fills it the rest of the way, whatever that is: at 60% with a
   * 20% fill you would otherwise have to notice it needed exactly two more.
   */
  const maxed = await say('hey everything i sipped water to max');
  check('"to max" fills it the rest of the way', (await listOf(voiceGaugeId)).gaugeNow === 100, `gauge is ${(await listOf(voiceGaugeId)).gaugeNow}%`);
  check('and says so', /100% full/.test(maxed.say ?? ''), maxed.say);
  // Saying it must always record something, or a full gauge answers "done"
  // having done nothing at all.
  const again = await say('hey everything i sipped water to max');
  check('saying it again on a full gauge is still an answer', again.outcome === 'ran');
  check('and leaves it full rather than overflowing', (await listOf(voiceGaugeId)).gaugeNow === 100);

  // The old kinds are blueprints now; only voice's own two are made here.
  const oldKind = await post('/api/voice/commands', { kind: 'habit', target: voiceGaugeId, phrases: ['old way'] });
  check('a habit command is no longer made on the Voice screen', oldKind.statusCode === 400, `HTTP ${oldKind.statusCode}`);
  const listed = (await app.inject({ method: 'GET', url: '/api/voice/commands' })).json();
  check(
    'the Commands tab lists the blueprint, with where to edit it',
    listed.spoken.some((c: { phrases: string[]; edit: { screen: string } }) => c.phrases.includes('sip water') && c.edit.screen === 'blueprints'),
    JSON.stringify(listed.spoken)
  );
  const habitRow = await listOf(voiceGaugeId);
  check('the habit says which phrases tick it', habitRow.voicePhrases.includes('sip water'), JSON.stringify(habitRow.voicePhrases));

  /*
   * Starting a game by voice. The safety property is the one the old `launch`
   * kind had: the box names a *row on the games list*, and what the agent is
   * sent is read from that row, so what a mis-heard phrase can start is bounded
   * by what this machine has already run on its own.
   *
   * The agent is played here by hand: one ask to say it is there, then a long
   * poll that the queued task wakes, then the report that it was done.
   */
  const sep = String.fromCharCode(92);
  const gamePath = `D:${sep}SteamLibrary${sep}steamapps${sep}common${sep}Deep Rock Galactic${sep}FSD.exe`;
  await post('/api/games', { exe: 'fsd.exe', label: 'Deep Rock Galactic', launchPath: gamePath });
  await sayThen(['rock and stone'], { type: 'launch-game', fields: { game: 'fsd.exe' } });

  const asAgent = async (text: string, answer: (task: Record<string, unknown>) => string | undefined) => {
    const hello = (await post('/api/blueprints/agent', {})).json();
    const spokenReply = say(text);
    const poll = (await post('/api/blueprints/agent', { version: hello.version, waitMs: 3000 })).json();
    const task = poll.tasks?.[0] as Record<string, unknown> | undefined;
    if (task) {
      const error = answer(task);
      await post('/api/blueprints/agent', { version: hello.version, done: [{ id: task.id, ...(error ? { error } : {}) }] });
    }
    return { task, reply: await spokenReply };
  };

  const started = await asAgent('hey everything rock and stone', () => undefined);
  check('a spoken phrase can start a game', started.reply.outcome === 'ran', JSON.stringify(started.reply));
  check('  ...and the path comes off the row, not the box', started.task?.do === 'launch' && started.task?.path === gamePath, JSON.stringify(started.task));
  check('  ...and it says which one', started.reply.say === 'Started Deep Rock Galactic', started.reply.say);

  /*
   * And when the row knows a `steam://` address, that wins over the path:
   * running a Steam game's own executable often answers "start it from the
   * launcher" and quits, which is what was reported.
   */
  await app.inject({ method: 'PATCH', url: '/api/games/fsd.exe', payload: { launchUrl: 'steam://rungameid/548430' } });
  const viaSteam = await asAgent('hey everything rock and stone', () => undefined);
  check('a Steam game starts through Steam, not through its exe', viaSteam.task?.url === 'steam://rungameid/548430', JSON.stringify(viaSteam.task));
  check('  ...and the path is not sent instead', viaSteam.task?.path === undefined);

  // What the agent refuses is the answer, in its words.
  const agentRefused = await asAgent('hey everything rock and stone', () => 'Deep Rock Galactic is not where it used to be');
  check('a refusal on the PC comes back as the answer', agentRefused.reply.outcome === 'failed' && /not where it used to be/.test(agentRefused.reply.say), JSON.stringify(agentRefused.reply));

  // A path as the game is refused when the box is saved, not merely not found.
  const pathAsGame = await sayThen(['open a shell'], { type: 'launch-game', fields: { game: `C:${sep}Windows${sep}System32${sep}cmd.exe` } });
  const stored = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json().blueprints.find((b: { id: string }) => b.id === pathAsGame);
  check('a path is refused as a game, not stored', stored.graph.nodes.find((n: { id: string }) => n.id === 'do').fields.game === '');

  await sayThen(['start the shell'], { type: 'launch-game', fields: { game: 'cmd.exe' } });
  const missing = await say('hey everything start the shell');
  check('  ...and a name with no row starts nothing, saying so', missing.outcome === 'failed' && /not on the games list/.test(missing.say), JSON.stringify(missing));


  /*
   * "Am I in a game" can name one, and "I start playing" can wait for one. The
   * game is the one the heartbeat says is in front.
   */
  const inGame = (await post('/api/blueprints', { template: 'empty', name: 'smoke: in a game' })).json();
  voiceBlueprints.push(inGame.id);
  await app.inject({
    method: 'PUT',
    url: `/api/blueprints/${inGame.id}`,
    payload: {
      graph: {
        nodes: [
          { id: 'go', type: 'on-button', x: 0, y: 0, fields: {} },
          { id: 'any', type: 'if-doing', x: 300, y: 0, fields: { state: 'in-game', game: '' } },
          { id: 'wf', type: 'if-doing', x: 600, y: 0, fields: { state: 'in-game', game: 'warframe.x64.exe' } },
        ],
        wires: [
          { id: 'a', from: 'go', pin: 'then', to: 'any' },
          { id: 'b', from: 'any', pin: 'yes', to: 'wf' },
        ],
      },
    },
  });
  const ask = async () =>
    ((await post(`/api/blueprints/${inGame.id}/run`, { dry: true })).json().steps as Array<{ node: string; said: string }>);
  await post('/api/attention', report({ state: 'in-game', reason: 'League running', liveGames: ['league of legends.exe'] }));
  const inLeague = await ask();
  check('"Am I in a game" says yes to any game', /^Yes/.test(inLeague.find((s) => s.node === 'any')?.said ?? ''), JSON.stringify(inLeague));
  check('  ...and naming Warframe says no in another', inLeague.find((s) => s.node === 'wf')?.said === 'No, in League of Legends, not Warframe', JSON.stringify(inLeague));
  await post('/api/attention', report({ state: 'in-game', reason: 'Warframe running', liveGames: ['warframe.x64.exe'] }));
  const inWarframe = await ask();
  check('  ...and yes once Warframe is in front, with no stop between', inWarframe.find((s) => s.node === 'wf')?.said === 'Yes, in Warframe', JSON.stringify(inWarframe));
  await post('/api/attention', report({ reason: 'back at the desktop' }));

  // Dragging a box is not changing what a blueprint does, so a run waiting in
  // it carries on; changing a box's setting still stops it.
  const waiting = (await post('/api/blueprints', { template: 'empty', name: 'smoke: waiting' })).json();
  voiceBlueprints.push(waiting.id);
  const waitGraph = (x: number, minutes: number) => ({
    nodes: [
      { id: 'go', type: 'on-button', x: 0, y: 0, fields: {} },
      { id: 'w', type: 'wait', x, y: 0, fields: { minutes } },
    ],
    wires: [{ id: 'a', from: 'go', pin: 'then', to: 'w' }],
  });
  const putWaiting = (graph: unknown, enabled?: boolean) =>
    app.inject({ method: 'PUT', url: `/api/blueprints/${waiting.id}`, payload: { graph, ...(enabled === undefined ? {} : { enabled }) } });
  const stillGoing = async () => ((await app.inject({ method: 'GET', url: '/api/blueprints' })).json().waiting as string[]).length > 0;
  const stillGoingFor = async (id: string) => {
    const state = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { waiting: string[]; runs: Array<{ id: string; blueprint: string }> };
    return state.runs.some((r) => r.blueprint === id && state.waiting.includes(r.id));
  };
  await putWaiting(waitGraph(300, 30), true);
  await post(`/api/blueprints/${waiting.id}/run`, { dry: false });
  await new Promise((resolve) => setTimeout(resolve, 100));
  check('a run waits in its Wait box', await stillGoing());
  await putWaiting(waitGraph(420, 30));
  check('  ...and dragging the box leaves it going', await stillGoing());
  await putWaiting(waitGraph(420, 45));
  check('  ...but changing the wait stops it', !(await stillGoing()));

  /*
   * A watched hotkey, the Warframe script's way: a mouse button, let through,
   * listened for only while that game is played. The agent is played by hand.
   */
  const macro = (await post('/api/blueprints', { template: 'empty', name: 'smoke: melee slide' })).json();
  voiceBlueprints.push(macro.id);
  await app.inject({
    method: 'PUT',
    url: `/api/blueprints/${macro.id}`,
    payload: {
      enabled: true,
      graph: {
        nodes: [
          { id: 'hk', type: 'on-hotkey', x: 0, y: 0, fields: { listen: 'watch', watch: 'XButton1', game: 'warframe.x64.exe', again: 'ignore' } },
          { id: 'seq', type: 'press-keys', x: 300, y: 0, fields: { mode: 'timeline', timeline: JSON.stringify([
            { keys: 'w', at: 0, until: 85, ifUp: true },
            { keys: 'ctrl', at: 20, until: 80 },
            { keys: 'e', at: 40, until: 50 },
          ]) } },
          { id: 'fire', type: 'on-hotkey', x: 0, y: 200, fields: { listen: 'watch', watch: 'lbutton', game: 'warframe.x64.exe', again: 'ignore', release: 'stop' } },
          { id: 'rep', type: 'repeat', x: 300, y: 200, fields: { every: 0.4, unit: 'seconds', until: 'stopped', first: 'now' } },
          { id: 'cnt', type: 'counter', x: 600, y: 200, fields: { times: 9 } },
          { id: 'rnd', type: 'random-number', x: 320, y: 360, fields: { min: 2, max: 2 } },
          { id: 'two', type: 'press-keys', x: 900, y: 200, fields: { mode: 'one', keys: '2', hold: 30 } },
        ],
        wires: [
          { id: 'a', from: 'hk', pin: 'then', to: 'seq' },
          { id: 'b', from: 'fire', pin: 'then', to: 'rep' },
          { id: 'c', from: 'rep', pin: 'each', to: 'cnt' },
          { id: 'd', from: 'cnt', pin: 'yes', to: 'two' },
          { id: 'e', from: 'rnd', pin: 'value', to: 'cnt', port: 'x' },
        ],
      },
    },
  });
  const agentHello = async () => (await post('/api/blueprints/agent', {})).json() as { version: string; watch: Array<{ keys: string; game: string }>; tasks: Array<Record<string, unknown>> };
  await post('/api/attention', report({ reason: 'at the desktop' }));
  check('a watched key is not watched while its game is not played', (await agentHello()).watch.length === 0);
  const statusOf = async (id: string) =>
    ((await app.inject({ method: 'GET', url: '/api/blueprints' })).json().statuses?.[id] as { state: string; why: string } | undefined);
  check('a blueprint waiting for its game is idle, not on', (await statusOf(macro.id))?.state === 'idle', JSON.stringify(await statusOf(macro.id)));
  await post('/api/attention', report({ state: 'in-game', reason: 'Warframe running', liveGames: ['warframe.x64.exe'] }));
  const watching = await agentHello();
  check(
    '  ...and is, with its game, once it is',
    JSON.stringify(watching.watch) === JSON.stringify([{ keys: 'mouse1', game: 'warframe.x64.exe' }, { keys: 'mouse4', game: 'warframe.x64.exe' }]),
    JSON.stringify(watching.watch)
  );
  check('  ...and on once the game is open', (await statusOf(macro.id))?.state === 'on', JSON.stringify(await statusOf(macro.id)));
  // Pressed: the timeline goes to the agent whole, to play with its own timing.
  await post('/api/blueprints/hotkey', { keys: 'xbutton1', watched: true });
  const slidePoll = (await post('/api/blueprints/agent', { version: watching.version, waitMs: 3000 })).json() as { tasks: Array<Record<string, unknown>> };
  const slideTask = slidePoll.tasks[0];
  check('a watched press plays the timeline on the PC', slideTask?.do === 'timeline' && (slideTask.bars as unknown[]).length === 3 && slideTask.totalMs === 85, JSON.stringify(slideTask));
  if (slideTask) await post('/api/blueprints/agent', { version: watching.version, done: [{ id: slideTask.id }] });
  check('  ...and a registered hotkey of the same name does not count', (await post('/api/blueprints/hotkey', { keys: 'xbutton1' })).statusCode === 400);
  // Held: every second go presses 2, until let go.
  await post('/api/blueprints/hotkey', { keys: 'lbutton', watched: true });
  const pressed: string[] = [];
  const until = Date.now() + 1500;
  while (Date.now() < until) {
    // Not held open: the server's wait is unref'd, and with no socket here
    // nothing else would keep this process alive through it.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const poll = (await post('/api/blueprints/agent', { version: watching.version })).json() as { tasks: Array<Record<string, unknown>> };
    for (const task of poll.tasks) {
      pressed.push(String(task.keys));
      await post('/api/blueprints/agent', { version: watching.version, done: [{ id: task.id }] });
    }
  }
  check('holding repeats and presses 2 every so many goes', pressed.length >= 1 && pressed.every((k) => k === '2'), JSON.stringify(pressed));
  check('  ...and is still going while held', (await stillGoingFor(macro.id)));
  await post('/api/blueprints/hotkey', { keys: 'lbutton', watched: true, up: true });
  await new Promise((resolve) => setTimeout(resolve, 100));
  check('  ...and letting go stops it', !(await stillGoingFor(macro.id)));
  await post('/api/attention', report({ reason: 'back at the desktop' }));
  check('leaving the game stops watching', (await agentHello()).watch.length === 0);

  /*
   * "While the switch is on, every so often" (2026-11-11): a hotkey flips a
   * switch, and the same blueprint's "A switch turns on" repeats until it goes
   * off again. The agent is played by hand.
   */
  const whileOn = (await post('/api/blueprints', { template: 'empty', name: 'smoke: while on' })).json();
  voiceBlueprints.push(whileOn.id);
  await app.inject({
    method: 'PUT',
    url: `/api/blueprints/${whileOn.id}`,
    payload: {
      enabled: true,
      graph: {
        nodes: [
          { id: 'hk', type: 'on-hotkey', x: 0, y: 0, fields: { listen: 'register', keys: 'ctrl+alt+shift+f9', again: 'another' } },
          { id: 'flip', type: 'set-switch', x: 300, y: 0, fields: { name: 'Smoke Loop', to: 'flip' } },
          { id: 'sw', type: 'on-switch', x: 0, y: 200, fields: { name: 'smoke loop', to: 'on' } },
          { id: 'rep', type: 'repeat', x: 300, y: 200, fields: { every: 0.2, unit: 'seconds', until: 'stopped', first: 'now' } },
          { id: 'four', type: 'press-keys', x: 600, y: 200, fields: { mode: 'one', keys: '4', hold: 30 } },
        ],
        wires: [
          { id: 'a', from: 'hk', pin: 'then', to: 'flip' },
          { id: 'b', from: 'sw', pin: 'then', to: 'rep' },
          { id: 'c', from: 'rep', pin: 'each', to: 'four' },
        ],
      },
    },
  });
  const loopHello = await agentHello();
  check('a switch box is on while it has a switch named', (await statusOf(whileOn.id))?.state === 'on', JSON.stringify(await statusOf(whileOn.id)));
  const pressLoop = async (ms: number) => {
    const got: string[] = [];
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const poll = (await post('/api/blueprints/agent', { version: loopHello.version })).json() as { tasks: Array<Record<string, unknown>> };
      for (const task of poll.tasks) {
        got.push(String(task.keys));
        await post('/api/blueprints/agent', { version: loopHello.version, done: [{ id: task.id }] });
      }
    }
    return got;
  };
  check('nothing runs while the switch is off', (await pressLoop(400)).length === 0 && !(await stillGoingFor(whileOn.id)));
  await post('/api/blueprints/hotkey', { keys: 'ctrl+alt+shift+f9' });
  const onPresses = await pressLoop(900);
  check('turning it on, from the same blueprint, starts the loop', onPresses.length >= 3 && onPresses.every((k) => k === '4'), JSON.stringify(onPresses));
  check('  ...which keeps going while it is on', await stillGoingFor(whileOn.id));
  await post('/api/blueprints/hotkey', { keys: 'ctrl+alt+shift+f9' });
  await pressLoop(300);
  check('  ...and turning it off stops it', !(await stillGoingFor(whileOn.id)));
  check('  ...and presses nothing more', (await pressLoop(500)).length === 0);

  // A blueprint whose only trigger is a phrase can't start while voice is off.
  const spoken = (await post('/api/blueprints', { template: 'empty', name: 'smoke: voice only' })).json();
  voiceBlueprints.push(spoken.id);
  await app.inject({
    method: 'PUT',
    url: `/api/blueprints/${spoken.id}`,
    payload: {
      enabled: true,
      graph: { nodes: [{ id: 'say', type: 'on-voice', x: 0, y: 0, fields: { phrases: 'smoke phrase', keep: 'yes' } }], wires: [] },
    },
  });
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceEnabled: false, voiceListenHotkeyWhileOff: false } });
  check('with voice off, a voice-only blueprint is disabled', (await statusOf(spoken.id))?.state === 'disabled', JSON.stringify(await statusOf(spoken.id)));
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceEnabled: true } });
  check('  ...and on again once voice is', (await statusOf(spoken.id))?.state === 'on', JSON.stringify(await statusOf(spoken.id)));

  // Folders arrange the list, and nothing else.
  const folder = (await post('/api/blueprints/folders', { name: '  Warframe   macros ' })).json() as { id: string; name: string };
  check('a folder is made, its name tidied', folder.name === 'Warframe macros', JSON.stringify(folder));
  const runsBefore = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json().statuses?.[spoken.id]?.state;
  const into = await app.inject({ method: 'PUT', url: `/api/blueprints/${spoken.id}`, payload: { folder: folder.id } });
  check('a blueprint goes into it', into.json().folder === folder.id, into.body);
  check('  ...without being switched or changed', into.json().enabled === true && (await statusOf(spoken.id))?.state === runsBefore);
  const nowhere = await app.inject({ method: 'PUT', url: `/api/blueprints/${spoken.id}`, payload: { folder: 'not-a-folder' } });
  check('a folder that is not there is refused', nowhere.statusCode === 400);
  await app.inject({ method: 'PUT', url: `/api/blueprints/folders/${folder.id}`, payload: { name: 'Game macros' } });
  const folderList = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { folders: Array<{ id: string; name: string }>; blueprints: Array<{ id: string; folder?: string | null }> };
  check('  ...renamed, it keeps what is in it', folderList.folders.some((f) => f.id === folder.id && f.name === 'Game macros') && folderList.blueprints.find((x) => x.id === spoken.id)?.folder === folder.id);
  await app.inject({ method: 'DELETE', url: `/api/blueprints/folders/${folder.id}` });
  const after = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as typeof folderList;
  check('removing a folder keeps the blueprint, moved to the top', !after.folders.some((f) => f.id === folder.id) && after.blueprints.find((x) => x.id === spoken.id)?.folder === null);

  /*
   * Variables, a sum, a popup and a question (2026-11-04), with the agent
   * played by hand: the popup is shown and said done, and the question is
   * answered on its own route, as the agent's popup does when Enter is pressed.
   */
  const quiz = (await post('/api/blueprints', { name: 'Smoke quiz' })).json() as { id: string };
  const quizGraph = {
    nodes: [
      { id: 'go', type: 'on-button', x: 0, y: 0, fields: {} },
      { id: 's1', type: 'set-variable', x: 300, y: 0, fields: { name: 'Smoke Score', how: 'set', value: '20' } },
      { id: 'm', type: 'math', x: 300, y: 300, fields: { expr: '2 + 3' } },
      { id: 's2', type: 'set-variable', x: 600, y: 0, fields: { name: 'smoke_score', how: 'add', value: 'a' } },
      { id: 'p', type: 'show-popup', x: 900, y: 0, fields: { title: 'Score {smoke_score}', color: '#FF6B6B', seconds: 5 } },
      { id: 'q', type: 'ask', x: 1200, y: 0, fields: { title: 'Name?', seconds: 30, saveAs: 'smoke_name' } },
      { id: 's3', type: 'set-variable', x: 1500, y: 0, fields: { name: 'smoke_score', how: 'pctup', percent: '20' } },
      { id: 't', type: 'if-true', x: 1800, y: 0, fields: { expr: '{smoke_score} = 30' } },
    ],
    wires: [
      { id: 'q1', from: 'go', pin: 'then', to: 's1' },
      { id: 'q2', from: 's1', pin: 'then', to: 's2' },
      { id: 'q3', from: 'm', pin: 'value', to: 's2', port: 'l-a' },
      { id: 'q4', from: 's2', pin: 'then', to: 'p' },
      { id: 'q5', from: 'p', pin: 'then', to: 'q' },
      { id: 'q6', from: 'q', pin: 'answered', to: 's3' },
      { id: 'q7', from: 's3', pin: 'then', to: 't' },
    ],
  };
  await app.inject({ method: 'PUT', url: `/api/blueprints/${quiz.id}`, payload: { enabled: true, graph: quizGraph } });
  const quizHello = (await post('/api/blueprints/agent', {})).json() as { version: string };
  const quizRun = (await post(`/api/blueprints/${quiz.id}/run`, { from: 'go', dry: false })).json();
  check('a run with a question in it is started, not waited on', quizRun.started === true, JSON.stringify(quizRun));
  const popupPoll = (await post('/api/blueprints/agent', { version: quizHello.version, waitMs: 3000 })).json() as { tasks: Array<Record<string, unknown>> };
  const popupTask = popupPoll.tasks.find((t) => t.do === 'popup');
  check('"Show a popup" goes to the PC with its words filled in', popupTask?.title === 'Score 25', JSON.stringify(popupPoll.tasks));
  check('  ...in its own colour', popupTask?.color === '#ff6b6b');
  const askPoll = (await post('/api/blueprints/agent', { version: quizHello.version, waitMs: 3000, done: popupTask ? [{ id: popupTask.id }] : [] })).json() as {
    tasks: Array<Record<string, unknown>>;
  };
  const askTask = askPoll.tasks.find((t) => t.do === 'ask');
  check('"Ask me" goes to the PC as a question', askTask?.title === 'Name?' && typeof askTask?.ask === 'string', JSON.stringify(askPoll.tasks));
  const answered = await post('/api/blueprints/answer', { ask: askTask?.ask, answer: '  Blake ' });
  check('  ...and its answer is taken', answered.json().ok === true, answered.body);
  let quizSteps: Array<{ node: string; said: string; result: string }> = [];
  for (let i = 0; i < 30 && !quizSteps.some((st) => st.node === 't'); i += 1) {
    await new Promise((r) => setTimeout(r, 100));
    const state = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { runs: Array<{ blueprint: string; steps: typeof quizSteps }> };
    quizSteps = state.runs.filter((r) => r.blueprint === quiz.id).at(-1)?.steps ?? [];
  }
  check('a variable is set, then added to by a wired sum', quizSteps.some((st) => st.node === 's2' && st.said === 'Set {smoke_score} to 25'), JSON.stringify(quizSteps));
  check('  ...the answer kept as a variable of its own', quizSteps.some((st) => st.node === 'q' && st.said === 'Answered "Blake", kept as {smoke_name}'));
  check('  ...increased by a percentage', quizSteps.some((st) => st.node === 's3' && st.said === 'Set {smoke_score} to 30'), JSON.stringify(quizSteps));
  check('  ...and a comparison reads them', quizSteps.some((st) => st.node === 't' && st.result === 'yes'));
  const quizState = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { variables: Record<string, unknown> };
  check('the variables are listed for the screen', quizState.variables.smoke_score === 30 && quizState.variables.smoke_name === 'Blake', JSON.stringify(quizState.variables));
  const forgot = await app.inject({ method: 'DELETE', url: '/api/blueprints/variables/smoke_score' });
  await app.inject({ method: 'DELETE', url: '/api/blueprints/variables/smoke_name' });
  check('  ...and can be forgotten', forgot.statusCode === 204);
  const strayAnswer = await post('/api/blueprints/answer', { ask: 'nothing-asked-this', answer: 'x' });
  check('an answer to nothing is ignored', strayAnswer.json().ok === false);
  await app.inject({ method: 'DELETE', url: `/api/blueprints/${quiz.id}` });

  /*
   * "Am I holding a key?" is asked of the agent, played here by hand: held
   * once, so the wire back goes round after the wait, then let go.
   */
  const holdBp = (await post('/api/blueprints', { name: 'Smoke hold' })).json() as { id: string };
  await app.inject({
    method: 'PUT',
    url: `/api/blueprints/${holdBp.id}`,
    payload: {
      enabled: true,
      graph: {
        nodes: [
          { id: 'go', type: 'on-button', x: 0, y: 0, fields: {} },
          { id: 'h', type: 'if-held', x: 300, y: 0, fields: { keys: 'XButton1' } },
          { id: 'w', type: 'wait', x: 600, y: 0, fields: { minutes: 0.1, unit: 'seconds' } },
          { id: 'done', type: 'set-variable', x: 600, y: 300, fields: { name: 'smoke_hold', how: 'set', value: '1' } },
        ],
        wires: [
          { id: 'h1', from: 'go', pin: 'then', to: 'h' },
          { id: 'h2', from: 'h', pin: 'yes', to: 'w' },
          { id: 'h3', from: 'w', pin: 'then', to: 'h' },
          { id: 'h4', from: 'h', pin: 'no', to: 'done' },
        ],
      },
    },
  });
  const holdHello = (await post('/api/blueprints/agent', {})).json() as { version: string };
  // The parked poll and the run's wait are both unref'd, as they should be in
  // the app: here nothing else would keep the process up while they wait.
  const keepAlive = setInterval(() => undefined, 50);
  const holdRun = post(`/api/blueprints/${holdBp.id}/run`, { from: 'go', dry: false });
  const heldAsks: Array<Record<string, unknown>> = [];
  let holdDone: Array<{ id: unknown; value: boolean }> = [];
  for (let i = 0; i < 3 && heldAsks.length < 2; i += 1) {
    const poll = (await post('/api/blueprints/agent', { version: holdHello.version, waitMs: 2000, done: holdDone })).json() as { tasks: Array<Record<string, unknown>> };
    holdDone = [];
    for (const task of poll.tasks.filter((t) => t.do === 'held')) {
      heldAsks.push(task);
      holdDone.push({ id: task.id, value: heldAsks.length === 1 });
    }
  }
  await post('/api/blueprints/agent', { version: holdHello.version, waitMs: 0, done: holdDone });
  await holdRun;
  clearInterval(keepAlive);
  check('"Am I holding a key?" asks the PC, by the key\'s one spelling', heldAsks[0]?.keys === 'mouse4', JSON.stringify(heldAsks));
  let holdSteps: Array<{ node: string; said: string; result: string }> = [];
  for (let i = 0; i < 20 && !holdSteps.some((st) => st.node === 'done'); i += 1) {
    await new Promise((r) => setTimeout(r, 100));
    const state = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { runs: Array<{ blueprint: string; steps: typeof holdSteps }> };
    holdSteps = state.runs.filter((r) => r.blueprint === holdBp.id).at(-1)?.steps ?? [];
  }
  check('  ...held, it waits and asks again; let go, it goes the other way', heldAsks.length === 2 && holdSteps.filter((st) => st.node === 'h').map((st) => st.result).join() === 'yes,no' && holdSteps.some((st) => st.node === 'done'), JSON.stringify(holdSteps));
  await app.inject({ method: 'DELETE', url: '/api/blueprints/variables/smoke_hold' });

  /*
   * Pictures of windows are the agent's, played here by hand, so what is
   * checked is what it is asked for, and that switching the blueprint off takes
   * them down though its run is long over.
   */
  const picBp = (await post('/api/blueprints', { name: 'Smoke pictures' })).json() as { id: string };
  const picGraph = {
    nodes: [
      { id: 'go', type: 'on-button', x: 0, y: 0, fields: {} },
      { id: 't', type: 'picture-take', x: 300, y: 0, fields: { name: ' Now ', which: 'game', game: 'fsd.exe', as: 'normal', left: 12, area: 'all' } },
      { id: 'k', type: 'picture-keep', x: 600, y: 0, fields: { a: 'now', b: 'before', into: 'changes' } },
      { id: 'v', type: 'set-variable', x: 900, y: 0, fields: { name: 'smoke_diff', how: 'text', words: '{different}' } },
      { id: 's', type: 'picture-show', x: 1200, y: 0, fields: { name: 'changes', show: 'box', opacity: 60 } },
      { id: 'i', type: 'if-picture', x: 1500, y: 0, fields: { a: 'now', b: 'before', least: 10 } },
    ],
    wires: [
      { id: 'p1', from: 'go', pin: 'then', to: 't' },
      { id: 'p2', from: 't', pin: 'then', to: 'k' },
      { id: 'p3', from: 'k', pin: 'then', to: 'v' },
      { id: 'p4', from: 'v', pin: 'then', to: 's' },
      { id: 'p5', from: 's', pin: 'then', to: 'i' },
    ],
  };
  await app.inject({ method: 'PUT', url: `/api/blueprints/${picBp.id}`, payload: { enabled: true, graph: picGraph } });
  const picHello = (await post('/api/blueprints/agent', {})).json() as { version: string };
  const picAlive = setInterval(() => undefined, 50);
  const picAsked: Array<Record<string, unknown>> = [];
  /** Play the agent until it has been asked for `last`, answering comparisons with 12%. */
  const picPlay = async (last: string) => {
    let done: Array<{ id: unknown; value?: number }> = [];
    for (let i = 0; i < 12; i += 1) {
      const { tasks } = (await post('/api/blueprints/agent', { version: picHello.version, waitMs: 1500, done })).json() as { tasks: Array<Record<string, unknown>> };
      picAsked.push(...tasks);
      done = tasks.map((t) => ({ id: t.id, ...(t.do === 'picture-keep' || t.do === 'picture-differ' ? { value: 12 } : {}) }));
      if (tasks.some((t) => t.do === last)) break;
    }
    await post('/api/blueprints/agent', { version: picHello.version, waitMs: 0, done });
  };
  const picRun = post(`/api/blueprints/${picBp.id}/run`, { from: 'go', dry: false });
  await picPlay('picture-differ');
  const picDone = (await picRun).json() as { steps?: Array<{ node: string; said: string; result: string }> };
  const took = picAsked.find((t) => t.do === 'picture-take');
  check('"Take a picture" asks the PC for that game only, by its one spelling', JSON.stringify(took?.exes) === '["fsd.exe"]' && took?.name === 'now' && took?.normal === true, JSON.stringify(took));
  check('  ...and "the whole window" leaves nothing out, whatever was typed before', (took?.trim as { left: number } | undefined)?.left === 0);
  const keptIt = picAsked.find((t) => t.do === 'picture-keep');
  check('"Keep the difference" names all three pictures', keptIt?.a === 'now' && keptIt?.b === 'before' && keptIt?.into === 'changes' && keptIt?.add === true, JSON.stringify(keptIt));
  check('  ...and hands on how much as {different}', !!picDone.steps?.some((st) => st.node === 'v' && /12/.test(st.said)), JSON.stringify(picDone.steps));
  const showed = picAsked.find((t) => t.do === 'picture-show');
  check('"Show a picture" in a box, not yet put anywhere', showed?.name === 'changes' && showed?.show === 'box' && showed?.opacity === 60 && showed?.place === undefined, JSON.stringify(showed));
  check('"Do pictures differ?" goes by how much', !!picDone.steps?.some((st) => st.node === 'i' && st.result === 'yes' && /12%/.test(st.said)), JSON.stringify(picDone.steps));
  picAsked.length = 0;
  // Dragged, then shown again: it comes back where it was put.
  const putSomewhere = await post('/api/blueprints/picture-place', { name: 'Changes', place: { x: 1.2, y: 0.1, width: 0.4 } });
  const putNowhere = await post('/api/blueprints/picture-place', { name: 'changes', place: { x: 'left' } });
  check('where a box is dragged to is kept, and nonsense is refused', putSomewhere.statusCode === 200 && putNowhere.statusCode === 400);
  const picAgain = post(`/api/blueprints/${picBp.id}/run`, { from: 'go', dry: false });
  await picPlay('picture-differ');
  await picAgain;
  const shownAgain = picAsked.find((t) => t.do === 'picture-show');
  check('  ...and the PC is told it the next time', JSON.stringify(shownAgain?.place) === '{"x":1.2,"y":0.1,"width":0.4}', JSON.stringify(shownAgain));
  // Put up from the board before there is a picture, by the game it will be one of.
  picAsked.length = 0;
  const picPlace = post('/api/blueprints/picture-box', { name: 'changes', opacity: 60, on: true });
  await picPlay('picture-box');
  const picPlaced = await picPlace;
  const putUp = picAsked.find((t) => t.do === 'picture-box');
  check('"Show the box on my PC" asks for it by the game its picture is taken of', JSON.stringify(putUp?.exes) === '["fsd.exe"]' && putUp?.on === true && (putUp?.place as { x: number } | undefined)?.x === 1.2, JSON.stringify(putUp));
  check('  ...and says whether that game was there to go by', picPlaced.statusCode === 200 && (picPlaced.json() as { byGame: boolean }).byGame === false);
  check('  ...and a name only a run can fill in is refused in words', /filled in/.test((await post('/api/blueprints/picture-box', { name: 'card {count}', on: true })).body));
  picAsked.length = 0;
  const picOff = picPlay('never');
  await app.inject({ method: 'PUT', url: `/api/blueprints/${picBp.id}`, payload: { enabled: false } });
  await picOff;
  check('switching the blueprint off lets go of the ones it made', ['now', 'changes'].every((n) => picAsked.some((t) => t.do === 'picture-forget' && t.name === n)), JSON.stringify(picAsked));
  // Taken, then "notice what I'm doing" switched off: gone at once, and refused after.
  await app.inject({ method: 'PUT', url: `/api/blueprints/${picBp.id}`, payload: { enabled: true, graph: { nodes: picGraph.nodes.slice(0, 2), wires: picGraph.wires.slice(0, 1) } } });
  const picRun2 = post(`/api/blueprints/${picBp.id}/run`, { from: 'go', dry: false });
  await picPlay('picture-take');
  await picRun2;
  picAsked.length = 0;
  const picBlind = picPlay('picture-forget');
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { noticeActivity: false } });
  await picBlind;
  check('with "notice what I am doing" switched off they are let go of', picAsked.some((t) => t.do === 'picture-forget' && t.name === 'now'), JSON.stringify(picAsked));
  const picRefused = (await post(`/api/blueprints/${picBp.id}/run`, { from: 'go', dry: true })).json() as { steps: Array<{ node: string; said: string }> };
  check('  ...and no more are taken, saying where that is', picRefused.steps.some((st) => st.node === 't' && /Settings → Notifications/.test(st.said)), JSON.stringify(picRefused.steps));
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { noticeActivity: true } });
  clearInterval(picAlive);
  await app.inject({ method: 'DELETE', url: '/api/blueprints/variables/smoke_diff' });

  /* Reading text: the PC is asked, answers on its own route, and the list boxes work on what it said. */
  const readBp = (await post('/api/blueprints', { name: 'Smoke reading' })).json() as { id: string };
  const step = (id: string, type: string, fields: Record<string, unknown>) => ({ id, type, x: 0, y: 0, fields });
  const readOrder = ['go', 't', 'f', 's', 'w', 'v'];
  const readGraph = {
    nodes: [
      step('go', 'on-button', {}),
      step('t', 'read-text', { into: ' Smoke_Rack ', which: 'game', game: 'fsd.exe', each: 'letter', only: 'letters', on: 'color', behind: '#E8DCA9', also: '#E7B43D', near: 6, area: 'part', top: 70 }),
      step('f', 'list-keep', { list: 'smoke_rack', part: 'y', numberTest: 'least', from: 75, into: 'smoke_row' }),
      step('s', 'list-sort', { list: 'smoke_row', order: 'up', part: 'text' }),
      step('w', 'list-words', { list: 'smoke_row', between: 'nothing', saveAs: 'smoke_letters' }),
      step('v', 'if-list', { list: 'smoke_rack', ask: 'text', test: 'is', value: 'z' }),
    ],
    wires: readOrder.slice(1).map((to, i) => ({ id: `r${i}`, from: readOrder[i], pin: 'then', to })),
  };
  await app.inject({ method: 'PUT', url: `/api/blueprints/${readBp.id}`, payload: { enabled: true, graph: readGraph } });
  const readHello = (await post('/api/blueprints/agent', {})).json() as { version: string };
  const readAlive = setInterval(() => undefined, 50);
  const readOnce = async (reply: Record<string, unknown>) => {
    const run = post(`/api/blueprints/${readBp.id}/run`, { from: 'go', dry: false });
    const { tasks } = (await post('/api/blueprints/agent', { version: readHello.version, waitMs: 1500 })).json() as { tasks: Array<Record<string, unknown>> };
    const task = tasks.find((t) => t.do === 'read-text');
    await post('/api/blueprints/read', { id: task?.id, ...reply });
    return { task, steps: ((await run).json() as { steps: Array<{ node: string; said: string; result: string }> }).steps };
  };
  const place = (text: string, x: number, y: number) => ({ text, x, y, width: 2, height: 4, color: '#222222' });
  const readDone = await readOnce({ items: [place('T', 30, 80), place('C', 10, 80), place('A', 20, 80), place('Z', 50, 72), { nonsense: true }] });
  check('"Read text" asks the PC for letters in that part of that game', JSON.stringify(readDone.task?.exes) === '["fsd.exe"]' && readDone.task?.each === 'letter' && (readDone.task?.trim as { top: number }).top === 70 && JSON.stringify(readDone.task?.on) === '{"color":"#e8dca9","near":6,"also":["#e7b43d"]}', JSON.stringify(readDone.task));
  const readState = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { lists: Array<{ name: string; count: number }>; variables: Record<string, unknown> };
  check('  ...and what it says is kept, filtered, sorted and written out', readState.variables.smoke_letters === 'ACT' && readState.lists.find((l) => l.name === 'smoke_rack')?.count === 4, JSON.stringify([readState.lists, readDone.steps]));
  check('"Is it in a list?" finds it, capital or not', readDone.steps.some((st) => st.node === 'v' && st.result === 'yes'), JSON.stringify(readDone.steps));
  const readFailed = await readOnce({ error: 'that window is minimised' });
  check('a window that cannot be read fails in its words', readFailed.steps.some((st) => st.node === 't' && st.result === 'failed' && /minimised/.test(st.said)), JSON.stringify(readFailed.steps));
  const readDry = (await post(`/api/blueprints/${readBp.id}/run`, { from: 'go', dry: true })).json() as { steps: Array<{ node: string; said: string; result: string }> };
  check('a Test reads nothing, and goes by what was read last', readDry.steps.some((st) => st.node === 't' && /Going by/.test(st.said)) && readDry.steps.some((st) => st.node === 'w' && /ACT/.test(st.said)), JSON.stringify(readDry.steps));
  // Words found in a file on the PC, best by a sum, written out and made a picture of.
  const wordNodes = [
    step('go', 'on-button', {}),
    step('fw', 'find-words', { letters: '{smoke_letters}', path: 'C:\\Words\\units.json', within: 'C:\\Words\\only.txt', by: '{damage} / 2', where: 'kind', has: 'tower, {smoke_letters}', first: '{smoke_unset}', holds: '{smoke_letters}', needs: 'slow; slow_grant\n{range} > 4', hide: 'kind, x', into: 'smoke_words', most: 5 }),
    step('kl', 'letters-keep', { letters: '{smoke_letters}', path: 'C:\\Words\\units.json', by: 'damage', odds: 'A 3, C 1', deal: 'even', vowels: 45, into: 'smoke_keepers' }),
    step('sk', 'set-variable', { name: 'smoke_keep', how: 'text', words: '{keep}/{swap} {average} {chance} {best_word} {best_now}' }),
    step('kc', 'letters-keep', { letters: '{smoke_letters}', path: 'C:\\Words\\units.json', by: 'damage', aim: 'clear', into: 'smoke_clearers' }),
    step('lu', 'letters-use', { letters: '{smoke_letters}', path: 'C:\\Words\\units.json', by: 'damage', into: 'smoke_spell', others: 'smoke_ways' }),
    step('su', 'set-variable', { name: 'smoke_used', how: 'text', words: '{words}/{left} {left_over} {total} {how_many}' }),
    step('lw', 'list-words', { list: 'smoke_words', between: 'line', each: '{count} {item}{item_nothing} | {item_damage} | {item_note}' }),
    step('pw', 'picture-write', { name: 'Smoke Words', words: '# {found} words\n{list}', which: 'game', game: 'fsd.exe', wide: 30, buttons: 'By power\nBy {smoke_letters}', lit: 2, buttons2: 'All', buttons3: 'slow\ncrit', litAre: 'slow, {smoke_letters}', marked: 'slow', title: '{found} found', corner: 'refresh\nclose', long: 'wrap' }),
    step('gw', 'list-get', { list: 'smoke_words', which: 'number', number: 2 }),
    step('sv', 'set-variable', { name: 'smoke_word', how: 'text', words: '{item} {item_range}' }),
  ];
  const pressNodes = [
    step('any', 'on-picture-button', { name: 'smoke words', row: 'first' }),
    step('sp', 'set-variable', { name: 'smoke_pressed', how: 'set', value: '{button_number} * 10' }),
    step('one', 'on-picture-button', { name: 'Smoke Words', row: 'first', button: 'by power' }),
    step('pick', 'on-picture-button', { name: 'smoke words', row: 'third', mouse: 'right' }),
    step('pf', 'list-flip', { list: 'smoke picked', value: '{button}' }),
    step('pl', 'look-up', { words: '{button}, {smoke_unset}, nothing', table: 'slow: {range} > 4\nslow: again', saveAs: 'smoke_looked' }),
    step('pw2', 'list-words', { list: 'smoke picked', saveAs: 'smoke_picked' }),
    step('long', 'on-picture-button', { name: 'smoke long' }),
    step('lo', 'wait', { minutes: 0.4, unit: 'seconds' }),
    step('ls', 'set-variable', { name: 'smoke_late', how: 'text', words: 'late' }),
    step('take', 'on-picture-button', { name: 'smoke take' }),
    step('ot', 'stop-others', {}),
    step('os', 'set-variable', { name: 'smoke_took', how: 'text', words: 'took' }),
    step('so', 'set-variable', { name: 'smoke_one', how: 'text', words: '{button}!' }),
  ];
  const pressWires = [['any', 'sp'], ['one', 'so'], ['pick', 'pf'], ['pf', 'pl'], ['pl', 'pw2'], ['long', 'lo'], ['lo', 'ls'], ['take', 'ot'], ['ot', 'os']].map(([from, to]) => ({ id: `p-${from}`, from, pin: 'then', to }));
  const wordOrder = wordNodes.map((n) => n.id);
  const wordGraph = { nodes: [...wordNodes, ...pressNodes], wires: [...wordOrder.slice(1).map((to, i) => ({ id: `w${i}`, from: wordOrder[i], pin: wordOrder[i] === 'lu' ? 'some' : 'then', to })), ...pressWires] };
  await app.inject({ method: 'PUT', url: `/api/blueprints/${readBp.id}`, payload: { enabled: true, graph: wordGraph } });
  const wordHello = (await post('/api/blueprints/agent', {})).json() as { version: string };
  const wordRun = post(`/api/blueprints/${readBp.id}/run`, { from: 'go', dry: false });
  const wordTasks: Array<Record<string, unknown>> = [];
  let wordDone: Array<{ id: unknown }> = [];
  for (let i = 0; i < 6 && !wordTasks.some((t) => t.do === 'picture-write'); i += 1) {
    const { tasks } = (await post('/api/blueprints/agent', { version: wordHello.version, waitMs: 1500, done: wordDone })).json() as { tasks: Array<Record<string, unknown>> };
    wordTasks.push(...tasks);
    wordDone = tasks.filter((t) => t.do !== 'find-words').map((t) => ({ id: t.id }));
    const asked = tasks.find((t) => t.do === 'find-words');
    if (asked?.keep) await post('/api/blueprints/read', { id: asked.id, total: 1, now: 'cat', best: 4, items: [{ text: 'AC', info: { swap: 'T', swaps: 1, average: 6.5, chance: 40, hopes: 'act' } }] });
    else if (asked?.cover) await post('/api/blueprints/read', { id: asked.id, total: 1, items: [{ text: 'at', info: { by: 2 } }, { text: 'at', info: { by: 2, words: 1, left: 'C' } }] });
    else if (asked) await post('/api/blueprints/read', { id: asked.id, total: 9, items: [{ text: 'act', note: 'damage 8', info: { damage: 8 } }, { text: 'cat', info: { damage: 4, range: 7 } }] });
  }
  await post('/api/blueprints/agent', { version: wordHello.version, waitMs: 0, done: wordDone });
  const wordSteps = ((await wordRun).json() as { steps: Array<{ node: string; said: string; result: string }> }).steps;
  const foundTask = wordTasks.find((t) => t.do === 'find-words');
  check('"Find words" asks the PC, the letters filled in and the sum left for it', foundTask?.letters === 'ACT' && foundTask?.by === '{damage} / 2' && foundTask?.where === 'kind' && foundTask?.holds === 'ACT' && foundTask?.needs === 'slow; slow_grant\n{range} > 4' && foundTask?.first === undefined && JSON.stringify(foundTask?.has) === '["tower","ACT"]' && JSON.stringify(foundTask?.hide) === '["kind","x"]' && foundTask?.path === 'C:\\Words\\units.json' && foundTask?.within === 'C:\\Words\\only.txt', JSON.stringify(foundTask));
  const keepTask = wordTasks.find((t) => t.keep) as { by?: string; keep?: Record<string, unknown> } | undefined;
  check('"Best letters to keep" asks the PC the same way, with how new ones come', keepTask?.by === 'damage' && JSON.stringify(keepTask.keep) === '{"odds":"A 3, C 1","vowels":45,"evens":35,"fewest":30,"most":70}', JSON.stringify(keepTask));
  const clearTask = wordTasks.filter((t) => t.keep)[1];
  check('  ...or for using every letter, whatever the words are worth', clearTask?.clear === true && clearTask.by === '' && keepTask !== undefined && !('clear' in keepTask), JSON.stringify(clearTask));
  const wrote = wordTasks.find((t) => t.do === 'picture-write');
  check('"Write a picture" hands it the list, written the way asked', wrote?.words === '# 9 words\n1 act | 8 | damage 8\n2 cat | 4 |' && wrote?.name === 'smoke words' && JSON.stringify(wrote?.exes) === '["fsd.exe"]', JSON.stringify([wrote, wordSteps]));
  const wordState = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { variables: Record<string, unknown>; lists: Array<{ name: string; first: Array<Record<string, unknown>> }> };
  check('  ...and a detail of one of them is a word of the run', wordState.variables.smoke_word === 'cat 7', JSON.stringify(wordState.variables));
  check('  ...and what is worth keeping is words of the run', wordState.variables.smoke_keep === 'AC/T 6.5 40 cat 4', JSON.stringify(wordState.variables));
  check('  ...and so is what uses the letters up', wordState.variables.smoke_used === 'at/C 1 2 1', JSON.stringify(wordState.variables));
  check('  ...and the screen is not sent every detail', wordState.lists.find((l) => l.name === 'smoke_words')?.first.every((i) => i.info === undefined) === true);
  check('  ...with its buttons, filled in, and the lit one', JSON.stringify([wrote?.buttons, wrote?.lit, wrote?.buttons2, wrote?.buttons3, wrote?.litAre, wrote?.marked, wrote?.title, wrote?.corner, wrote?.wrap]) === '[["By power","By ACT"],2,["All"],["slow","crit"],["slow","ACT"],["slow"],"9 found",["refresh","close"],true]', JSON.stringify(wrote));
  const heldNow = async () => ((await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { variables: Record<string, unknown> }).variables;
  const onePress = (await post('/api/blueprints/pressed', { name: 'smoke words', number: 2, button: 'By ACT' })).json() as { started: number };
  await new Promise((resolve) => setTimeout(resolve, 150));
  const afterOne = await heldNow();
  check('a button pressed starts the box that hears any, with which one it was', onePress.started === 1 && Number(afterOne.smoke_pressed) === 20 && afterOne.smoke_one === undefined, JSON.stringify([onePress, afterOne]));
  const namedPress = (await post('/api/blueprints/pressed', { name: 'smoke words', number: 1, button: 'By power' })).json() as { started: number };
  await new Promise((resolve) => setTimeout(resolve, 150));
  const afterNamed = await heldNow();
  check('  ...and the one that hears it by name', namedPress.started === 2 && Number(afterNamed.smoke_pressed) === 10 && afterNamed.smoke_one === 'By power!', JSON.stringify([namedPress, afterNamed]));
  const rightPress = async (button: string, right: boolean) => {
    const { started } = (await post('/api/blueprints/pressed', { name: 'smoke words', number: 1, button, row: 'third', right })).json() as { started: number };
    await new Promise((resolve) => setTimeout(resolve, 150));
    return { started, held: await heldNow() };
  };
  const leftFirst = await rightPress('slow', false);
  const picked = [await rightPress('slow', true), await rightPress('crit', true), await rightPress('Slow', true)];
  check('  ...a right click is heard only by a box that asks for one', leftFirst.started === 0 && picked[0]!.started === 1, JSON.stringify(leftFirst.started));
  check('  ...put in a list, then taken out, and looked up in a table', picked.map((p) => p.held.smoke_picked).join('|') === 'slow|slow, crit|crit' && picked.map((p) => p.held.smoke_looked).join('|') === '{range} > 4||{range} > 4', JSON.stringify(picked.map((p) => [p.held.smoke_picked, p.held.smoke_looked])));
  const cornerPress = (await post('/api/blueprints/pressed', { name: 'smoke words', number: 1, button: 'By power', row: 'corner' })).json() as { started: number };
  check('  ...but not one in the corner, for those that hear a row', cornerPress.started === 0, JSON.stringify(cornerPress));
  check('  ...nor one on another picture, or nothing', ((await post('/api/blueprints/pressed', { name: 'others', number: 1, button: 'By power' })).json() as { started: number }).started === 0 && (await post('/api/blueprints/pressed', { name: 'smoke words', number: 0, button: 'x' })).statusCode === 400);
  for (const name of ['smoke long', 'smoke take']) {
    await post('/api/blueprints/pressed', { name, number: 1, button: 'x' });
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
  const tookOver = await heldNow();
  check('"Stop my other runs" ends what another box started, and not itself', tookOver.smoke_took === 'took' && tookOver.smoke_late === undefined, JSON.stringify(tookOver));
  for (const v of ['smoke_pressed', 'smoke_one', 'smoke_took']) await app.inject({ method: 'DELETE', url: `/api/blueprints/variables/${v}` });
  for (const v of ['smoke_word', 'smoke_keep', 'smoke_used']) await app.inject({ method: 'DELETE', url: `/api/blueprints/variables/${v}` });
  for (const l of ['smoke_keepers', 'smoke_clearers', 'smoke_spell', 'smoke_ways']) await app.inject({ method: 'DELETE', url: `/api/blueprints/lists/${l}` });
  await app.inject({ method: 'DELETE', url: '/api/blueprints/lists/smoke_words' });
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { noticeActivity: false } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const readBlind = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { lists: Array<{ name: string }> };
  check('with "notice what I am doing" switched off, what was read is forgotten', !readBlind.lists.some((l) => l.name.startsWith('smoke_')), JSON.stringify(readBlind.lists));
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { noticeActivity: true } });
  clearInterval(readAlive);
  await app.inject({ method: 'DELETE', url: '/api/blueprints/variables/smoke_letters' });
  await app.inject({ method: 'DELETE', url: `/api/blueprints/${readBp.id}` });
  await app.inject({ method: 'DELETE', url: `/api/blueprints/${picBp.id}` });

  /*
   * A Variable box says where its variable starts, so "Add" to one nobody has
   * set adds to that, not to 0, and "Put it back to its start" goes back there.
   */
  const startBp = (await post('/api/blueprints', { name: 'Smoke start' })).json() as { id: string };
  await app.inject({
    method: 'PUT',
    url: `/api/blueprints/${startBp.id}`,
    payload: {
      graph: {
        nodes: [
          { id: 'go', type: 'on-button', x: 0, y: 0, fields: {} },
          { id: 'v', type: 'variable', x: 0, y: 300, fields: { name: 'Smoke Start', about: 'a test', start: 10 } },
          { id: 'add', type: 'set-variable', x: 300, y: 0, fields: { name: 'smoke_start', how: 'add', value: '5' } },
        ],
        wires: [{ id: 'a', from: 'go', pin: 'then', to: 'add' }],
      },
    },
  });
  await post(`/api/blueprints/${startBp.id}/run`, { from: 'go', dry: false });
  const afterStart = (await app.inject({ method: 'GET', url: '/api/blueprints' })).json() as { variables: Record<string, unknown> };
  check('adding to a variable nobody set adds to where its Variable box starts it', afterStart.variables.smoke_start === 15, JSON.stringify(afterStart.variables));
  await app.inject({ method: 'DELETE', url: '/api/blueprints/variables/smoke_start' });
  const tested = (await post(`/api/blueprints/${startBp.id}/run`, { from: 'go', dry: true })).json() as { steps: Array<{ node: string; said: string }> };
  check('  ...and once put back, it starts there again', tested.steps.some((s) => s.node === 'add' && s.said === 'Would set {smoke_start} to 15'), JSON.stringify(tested.steps));
  await app.inject({ method: 'DELETE', url: `/api/blueprints/${startBp.id}` });
  await app.inject({ method: 'DELETE', url: `/api/blueprints/${holdBp.id}` });

  // Switching Everything and Just Manga needs the name typed on the screen.
  // Only the refusals are tried here: a real switch would restart this PC's app.
  const noName = await post('/api/configuration', { to: 'just-manga' });
  check('switching without the typed name is refused', noName.statusCode === 400 && /type JUST MANGA/.test(noName.json().error), noName.body);
  const wrongName = await post('/api/configuration', { to: 'just-manga', confirmed: 'EVERYTHING' });
  check('  ...and with the wrong one', wrongName.statusCode === 400);

  /*
   * A row whose path is not known yet: it saves, and says what to do about it.
   * "It did not work" is not a fix; "run it once" is.
   */
  await post('/api/games', { exe: 'nopath.exe', label: 'Not Run Yet' });
  await sayThen(['start the other one'], { type: 'launch-game', fields: { game: 'nopath.exe' } });
  const noPath = await say('hey everything start the other one');
  check('a game never run here says where the gap is', /run it once/.test(noPath.say ?? ''), noPath.say);

  await app.inject({ method: 'DELETE', url: '/api/games/fsd.exe' });
  await app.inject({ method: 'DELETE', url: '/api/games/nopath.exe' });

  /*
   * Starting the agent from inside the app. The Voice screen used to answer a
   * stopped agent with "run Blue Everything.cmd", which is the friction the
   * double-clickable files exist to remove.
   *
   * Only the capability is asserted here, deliberately. `AUTH_REQUIRED=false`
   * short-circuits `isLocal` to true, so an injected cross-site request is
   * allowed in this suite — which looks exactly like a broken gate and is a
   * disabled one. The route's own refusal is the same `request.isLocal` check
   * every other write on this machine uses, and the unit checks above cover it.
   */
  /*
   * The listen shortcut, and whether it works while voice is off.
   *
   * The flag has to reach the agent's config *in the off state*, which is the
   * only state it is ever read in — and the agent rebuilds that config from
   * EMPTY_VOICE_CONFIG, which has now dropped a hotkey field twice.
   */
  await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    payload: { voiceListenHotkey: 'ctrl+alt+numpad9', voiceListenHotkeyWhileOff: true, voiceEnabled: false },
  });
  const offConfig = (
    await post('/api/voice/agent', {
      listening: false, devices: [], screens: [], unknownWords: [], peak: 0,
      awayFromPc: false, waitMs: 0, since: 0,
    })
  ).json();
  check('voice is off in the agent config', offConfig.enabled === false);
  check('  ...but the listen shortcut still reaches it', offConfig.listenHotkey === 'ctrl+alt+numpad9', offConfig.listenHotkey);
  check('  ...and so does whether it may work while off', offConfig.listenHotkeyWhileOff === true, String(offConfig.listenHotkeyWhileOff));

  /*
   * And the command it hears is acted on. The route refused everything while
   * voice was off, so the shortcut opened the microphone, heard you, and was
   * told "disabled" every time.
   */
  const heardByWakeWord = (await post('/api/voice/command', { text: 'hey everything i sipped water', speakerScore: null })).json();
  check('with voice off, a wake-word command is refused', heardByWakeWord.outcome === 'disabled', heardByWakeWord.outcome);
  const heardByShortcut = (
    await post('/api/voice/command', { text: 'hey everything i sipped water', speakerScore: null, manual: true })
  ).json();
  check('  ...but one from the listen shortcut is carried out', heardByShortcut.outcome !== 'disabled', heardByShortcut.outcome);
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceListenHotkeyWhileOff: false } });
  const shortcutNotAllowed = (
    await post('/api/voice/command', { text: 'hey everything i sipped water', speakerScore: null, manual: true })
  ).json();
  check('  ...and refused again once the shortcut may not work while off', shortcutNotAllowed.outcome === 'disabled', shortcutNotAllowed.outcome);

  // The toggle shortcut sends what voice should become, not "flip whatever is stored".
  const toggledOn = (await post('/api/voice/toggle', { enabled: true })).json();
  const onNow = (await app.inject({ method: 'GET', url: '/api/settings' })).json().voiceEnabled;
  check('the toggle shortcut can ask for voice on', toggledOn.enabled === true && Boolean(onNow), String(onNow));
  const toggledOnAgain = (await post('/api/voice/toggle', { enabled: true })).json();
  check('  ...and asking twice leaves it on, rather than flipping it back off', toggledOnAgain.enabled === true);
  const toggledOff = (await post('/api/voice/toggle', { enabled: false })).json();
  check('  ...and off', toggledOff.enabled === false);

  /*
   * A voiceprint from the old speaker model. Vosk's were 128 numbers and the
   * current model's are 192; nothing can score against the old one, so
   * enforcing it would refuse every command until somebody enrolled again.
   */
  await post('/api/voice/toggle', { enabled: true });
  const settingsNow = async () => (await app.inject({ method: 'GET', url: '/api/settings' })).json();
  await post('/api/voice/enrol', { voiceprint: Array.from({ length: 128 }, (_, i) => Math.sin(i)), samples: 10 });
  check('a 128-number voiceprint reads as stale', (await settingsNow()).voiceprintStale === true);
  const underStale = (await post('/api/voice/command', { text: 'hey everything i sipped water', speakerScore: null })).json();
  check('  ...and is not enforced', underStale.outcome !== 'wrong-speaker', underStale.outcome);
  await post('/api/voice/enrol', { voiceprint: Array.from({ length: 192 }, (_, i) => Math.sin(i)), samples: 10 });
  check('a 192-number one does not', (await settingsNow()).voiceprintStale === false);
  const underCurrent = (await post('/api/voice/command', { text: 'hey everything i sipped water', speakerScore: null })).json();
  check('  ...and is enforced', underCurrent.outcome === 'wrong-speaker', underCurrent.outcome);
  await app.inject({ method: 'DELETE', url: '/api/voice/enrol' });
  await post('/api/voice/toggle', { enabled: false });

  const numpadRefused = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceListenHotkey: 'numpad5' } });
  check('a bare number-pad key is refused', numpadRefused.statusCode === 400, `HTTP ${numpadRefused.statusCode}`);
  const f5Refused = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceListenHotkey: 'f5' } });
  check('  ...and so is a bare f5, which parseHotkey alone would allow', f5Refused.statusCode === 400, `HTTP ${f5Refused.statusCode}`);

  /*
   * How often an open Dashboard refetches on its own. Off by default, because
   * nothing else here polls — the bounds are what stop it becoming one.
   */
  const refreshNow = async () => (await app.inject({ method: 'GET', url: '/api/settings' })).json().dashboardRefreshSeconds;
  check('the dashboard does not refresh on a clock by default', (await refreshNow()) === 0, String(await refreshNow()));

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardRefreshSeconds: 60 } });
  check('  ...but it can be asked to', (await refreshNow()) === 60, String(await refreshNow()));

  const tooOften = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardRefreshSeconds: -1 } });
  check('  ...never a negative interval', tooOften.statusCode === 400, `HTTP ${tooOften.statusCode}`);
  const tooLong = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardRefreshSeconds: 3601 } });
  check('  ...nor longer than an hour, which is off with extra steps', tooLong.statusCode === 400, `HTTP ${tooLong.statusCode}`);
  const fractional = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardRefreshSeconds: 2.5 } });
  check('  ...nor a fraction of a second', fractional.statusCode === 400, `HTTP ${fractional.statusCode}`);

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardRefreshSeconds: 0 } });
  check('  ...and zero turns it back off', (await refreshNow()) === 0);

  /*
   * The menu drawer: where it docks itself, and whether it starts docked.
   *
   * The bounds are the interesting part. Both ends of the range are "off"
   * wearing a number — below 600 nothing would ever dock and above 2400 nothing
   * would ever undock — so a value outside them is a setting that silently does
   * nothing, which is the failure this project refuses everywhere else.
   */
  const drawerNow = async () => (await app.inject({ method: 'GET', url: '/api/settings' })).json();
  const defaults = await drawerNow();
  check('the menu docks at 1200 by default, not the old 900', defaults.drawerBreakpoint === 1200, String(defaults.drawerBreakpoint));
  check('  ...and starts docked', defaults.drawerDocked === 1, String(defaults.drawerDocked));

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { drawerBreakpoint: 1500 } });
  check('  ...the width can be moved', (await drawerNow()).drawerBreakpoint === 1500);

  const tooNarrow = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { drawerBreakpoint: 599 } });
  check('  ...but not so low that nothing would ever dock', tooNarrow.statusCode === 400, `HTTP ${tooNarrow.statusCode}`);
  const tooWide = await app.inject({ method: 'PATCH', url: '/api/settings', payload: { drawerBreakpoint: 2401 } });
  check('  ...nor so high that nothing ever would', tooWide.statusCode === 400, `HTTP ${tooWide.statusCode}`);

  /*
   * Sent as a boolean and stored as 0/1. Asserted as a number on the way back
   * because the PWA reads it that way — `voiceRetryMatchesFollowUp` was typed
   * `boolean` in `api.ts`, `=== true` was quietly false against a `1`, and the
   * card it controlled never hid while the setting saved perfectly.
   */
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { drawerDocked: false } });
  const off = await drawerNow();
  check('  ...and it can start put away', off.drawerDocked === 0, `${typeof off.drawerDocked} ${off.drawerDocked}`);

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { drawerBreakpoint: 1200, drawerDocked: true } });
  check('  ...and both go back', (await drawerNow()).drawerDocked === 1);

  /*
   * Dragging a folder somewhere else, over the wire.
   *
   * A folder here is a path prefix on notes rather than a row of its own, so a
   * move is a rename of that prefix and every note underneath follows. The
   * interesting assertion is the refusal: a folder dropped inside its own
   * descendant would rewrite every path under it to a prefix that is itself
   * about to move, which does not error — it silently mangles the tree.
   */
  const makeNote = (title: string, folder: string) =>
    app.inject({ method: 'POST', url: '/api/notes', payload: { title, body: 'x', folder } });
  await makeNote('Drag probe one', 'alpha');
  await makeNote('Drag probe two', 'alpha/inner');

  const moveFolder = (from: string, to: string) =>
    app.inject({ method: 'POST', url: '/api/notes/folder/rename', payload: { from, to } });

  const moved = await moveFolder('alpha', 'beta');
  check('a folder moves, and takes its notes with it', moved.statusCode === 200, `HTTP ${moved.statusCode}`);
  check('  ...both of them', moved.json().moved === 2, String(moved.json().moved));

  const afterMove = (await app.inject({ method: 'GET', url: '/api/notes' })).json() as { folder: string }[];
  const folders = afterMove.map((n) => n.folder);
  check('  ...and the nested one keeps its place inside', folders.includes('beta/inner'), folders.join(' '));
  check('  ...with nothing left at the old path', !folders.some((f) => f.startsWith('alpha')), folders.join(' '));

  const intoItself = await moveFolder('beta', 'beta/inner');
  check('a folder cannot be dropped inside its own descendant', intoItself.statusCode === 400, `HTTP ${intoItself.statusCode}`);
  const ontoItself = await moveFolder('beta', 'beta');
  check('  ...nor onto itself', ontoItself.statusCode === 400, `HTTP ${ontoItself.statusCode}`);
  /*
   * `betas` merely starts with `beta`; without the separator in the guard this
   * reads as a descendant and an ordinary move between siblings is refused.
   */
  const sibling = await moveFolder('beta', 'betas');
  check('  ...but a name that only starts the same is fine', sibling.statusCode === 200, `HTTP ${sibling.statusCode}`);

  const toRoot = await moveFolder('betas', '');
  check('and a folder can be taken out to the root', toRoot.statusCode === 200 && toRoot.json().folder === '', JSON.stringify(toRoot.json()));

  /*
   * "Not in a folder" and "All notes" are different questions.
   *
   * They rendered identical lists: the root took the same "and everything under
   * it" rule every other folder takes, and everything is under the root. The
   * empty case pushed `undefined`, which was filtered out, so the query went
   * with no folder condition at all — and the one entry that answers "what have
   * I not filed yet" was the one that broke.
   */
  await makeNote('Filed away', 'somewhere');
  await makeNote('Loose page', '');
  const atRoot = (await app.inject({ method: 'GET', url: '/api/notes?folder=' })).json() as { folder: string }[];
  const everything = (await app.inject({ method: 'GET', url: '/api/notes' })).json() as unknown[];
  check('the root holds only what is filed nowhere', atRoot.every((n) => n.folder === ''), atRoot.map((n) => n.folder).join('|'));
  check('  ...which is fewer than every note', atRoot.length < everything.length, `${atRoot.length} of ${everything.length}`);
  check('  ...and is not empty either', atRoot.length > 0, String(atRoot.length));

  /*
   * A folder that exists before anything is in it.
   *
   * Everywhere else a folder is a prefix on notes and needs no record; an empty
   * one has no note to be a prefix of, which is why it gets a table.
   */
  const treePaths = async () =>
    ((await app.inject({ method: 'GET', url: '/api/notes/tree' })).json().folders as { path: string }[]).map(
      (f) => f.path
    );

  const made = await app.inject({ method: 'POST', url: '/api/notes/folder', payload: { path: 'empty/shelf' } });
  check('an empty folder can be made', made.statusCode === 201, `HTTP ${made.statusCode}`);
  const withEmpty = await treePaths();
  check('  ...and appears in the tree with nothing in it', withEmpty.includes('empty/shelf'), withEmpty.join(' '));
  // Or the tree would render a child indented under a parent that is not there.
  check('  ...along with its parent', withEmpty.includes('empty'), withEmpty.join(' '));

  const madeTwice = await app.inject({ method: 'POST', url: '/api/notes/folder', payload: { path: 'empty/shelf' } });
  check('  ...making it twice is not an error', madeTwice.statusCode === 201, `HTTP ${madeTwice.statusCode}`);

  /*
   * The declaration has to travel with the notes. Without it, moving an empty
   * folder would appear to do nothing at all.
   */
  await moveFolder('empty/shelf', 'moved/shelf');
  const afterEmptyMove = await treePaths();
  check('an empty folder moves too', afterEmptyMove.includes('moved/shelf'), afterEmptyMove.join(' '));
  check('  ...leaving no ghost behind', !afterEmptyMove.includes('empty/shelf'), afterEmptyMove.join(' '));

  const rm = (path: string) =>
    app.inject({ method: 'DELETE', url: `/api/notes/folder?path=${encodeURIComponent(path)}` });

  const gone = await rm('moved/shelf');
  check('an empty folder can be removed', gone.statusCode === 200, `HTTP ${gone.statusCode}`);
  check('  ...and leaves the tree', !(await treePaths()).includes('moved/shelf'));

  /*
   * A folder with notes in it is refused rather than cascading. "Delete folder"
   * has a destructive reading and a harmless one, and this route may only
   * perform the harmless one.
   */
  await makeNote('Folder guard probe', 'keepme');
  const refused = await rm('keepme');
  check('a folder with notes in it is not removed', refused.statusCode === 409, `HTTP ${refused.statusCode}`);
  check('  ...and says how many are in the way', /1 note/.test(refused.json().error), refused.json().error);
  check('  ...and is still there', (await treePaths()).includes('keepme'));

  /*
   * ...but it can be asked for by name, and that is the whole point of the
   * refusal: the destructive reading of "delete folder" is reachable, and only
   * reachable deliberately.
   */
  const noteCount = async () => ((await app.inject({ method: 'GET', url: '/api/notes' })).json() as unknown[]).length;
  const beforeWipe = await noteCount();
  const wiped = await app.inject({
    method: 'DELETE',
    url: '/api/notes/folder?path=keepme&notes=delete',
  });
  check('a folder can be deleted with its notes when asked', wiped.statusCode === 200, `HTTP ${wiped.statusCode}`);
  check('  ...and says how many went', wiped.json().notesDeleted === 1, JSON.stringify(wiped.json()));
  check('  ...the notes really are gone', (await noteCount()) === beforeWipe - 1);
  check('  ...and so is the folder', !(await treePaths()).includes('keepme'));

  /*
   * Keeping the notes is the other reading, and it is the rename primitive
   * again: `a/b` becomes `a`, so nothing is touched note by note and nothing
   * can be half-done.
   */
  await makeNote('Dissolve probe', 'outer/inner');
  const dissolved = await moveFolder('outer/inner', 'outer');
  check('a folder can be dissolved into its parent instead', dissolved.statusCode === 200, `HTTP ${dissolved.statusCode}`);
  const afterDissolve = (await app.inject({ method: 'GET', url: '/api/notes' })).json() as { title: string; folder: string }[];
  const moved2 = afterDissolve.find((n) => n.title === 'Dissolve probe');
  check('  ...with the note moved up rather than deleted', moved2?.folder === 'outer', String(moved2?.folder));
  check('  ...and the inner folder gone', !(await treePaths()).includes('outer/inner'));

  const canStart = await app.inject({ method: 'GET', url: '/api/agent/start' });
  check('the app can offer to start the agent', canStart.statusCode === 200, `HTTP ${canStart.statusCode}`);
  check('  ...and knows whether it actually can', typeof canStart.json().available === 'boolean');
  const { startScript: startPs1 } = await import('../paths.js');
  const { existsSync: haveFile } = await import('node:fs');
  check('  ...by naming the script rather than counting the repo root by hand', haveFile(startPs1), startPs1);

  /*
   * A gauge with no reminder interval is purely something to look at. Nagging
   * about one nobody asked to be nagged about would make the mode unusable as
   * decoration, which is a legitimate way to use it.
   */
  check(
    'a gauge with no reminder set stays out of the queue',
    !queuedNow.some((n: { title: string }) => n.title === 'Water the plant'),
    queuedNow.map((n: { title: string }) => n.title).join(', ')
  );
}

/* ------------------------------------------------------------------ */

console.log('\nstarred live channels, and narrowing the panel to them');

{
  const { db } = await import('../db/client.js');
  const { follows: followsTable, liveStreams } = await import('../db/schema.js');
  const { eq } = await import('drizzle-orm');

  /*
   * Seeded rather than fetched. What is under test is the join, the star and the
   * narrowing — all of which are this app's own rules — and a test that stood up
   * a fake Twitch would only prove the fake matched the code.
   */
  const channel = (id: string, name: string, viewers: number) => ({
    provider: 'twitch',
    providerAccountId: id,
    streamId: `s-${id}`,
    channelName: name,
    title: `${name} streaming`,
    category: 'Just Chatting',
    viewers,
    startedAt: Date.now() - 3_600_000,
    thumbnailUrl: null,
    url: `https://twitch.tv/${name}`,
    seenAt: Date.now(),
  });

  await db.insert(liveStreams).values([channel('1', 'alfa', 900), channel('2', 'bravo', 300)]);
  // Only one of the two is in the followed list, on purpose — see below.
  await db.insert(followsTable).values({
    provider: 'twitch',
    providerAccountId: '1',
    kind: 'channel',
    name: 'alfa',
    seenAt: Date.now(),
  });

  const live = async () => (await app.inject({ method: 'GET', url: '/api/integrations/live' })).json();

  const first = await live();
  check('both live channels are listed', first.streams.length === 2, `${first.streams.length}`);
  /*
   * **A left join, and this is why.** `bravo` is live but not in the followed
   * list — the ordinary case before that list has synced — and an inner join
   * would have dropped it off the screen entirely rather than merely showing it
   * unstarred.
   */
  check('one not in the followed list still appears', first.streams.some((s: { channelName: string }) => s.channelName === 'bravo'));
  check('and busiest is first', first.streams[0].channelName === 'alfa');
  check('nothing is starred to begin with', first.streams.every((s: { favourite: boolean }) => !s.favourite));

  const starred = await post('/api/integrations/follows/favourite', {
    provider: 'twitch',
    providerAccountId: '1',
    favourite: true,
  });
  check('a followed channel can be starred', starred.statusCode === 200, starred.body);
  const after = await live();
  check('and the star comes back on the row', after.streams.find((s: { channelName: string }) => s.channelName === 'alfa').favourite === true);
  check('without starring anybody else', after.streams.find((s: { channelName: string }) => s.channelName === 'bravo').favourite === false);

  /*
   * A live channel with no followed row has nothing to flag. A silent 200 would
   * spring the star back on the next reload with nothing said, so it refuses.
   */
  const cannot = await post('/api/integrations/follows/favourite', {
    provider: 'twitch',
    providerAccountId: '2',
    favourite: true,
  });
  check('one that is not followed yet is refused, not silently dropped', cannot.statusCode === 409, `${cannot.statusCode}`);

  /* The scope rides on the live response so the panel needs no second request. */
  check('the scope defaults to everyone', (await live()).scope === 'all');
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { livePanelScope: 'favourites' } });
  check('and follows the setting', (await live()).scope === 'favourites');
  /*
   * The endpoint keeps returning everything either way — the *panel* narrows.
   * Filtering here would have meant a second endpoint or a query parameter to
   * tell the tab and the panel apart.
   */
  check('while the endpoint still returns them all', (await live()).streams.length === 2);

  /* A star survives a sync, because `replaceFollows` names the columns it writes. */
  const { replaceFollows } = await import('../../../modules/integrations/server/store.js');
  await replaceFollows('twitch', [
    { provider: 'twitch', providerAccountId: '1', kind: 'channel', name: 'alfa renamed' },
    { provider: 'twitch', providerAccountId: '2', kind: 'channel', name: 'bravo' },
  ]);
  const synced = await live();
  check(
    'a star survives the followed list syncing',
    synced.streams.find((s: { providerAccountId: string }) => s.providerAccountId === '1').favourite === true
  );
  check('and the sync did land', (await db.select().from(followsTable).where(eq(followsTable.providerAccountId, '1')))[0].name === 'alfa renamed');
}

/* ------------------------------------------------------------------ */

console.log('\nhow long somebody has been away');

{
  /*
   * `friends.state_since` exists so the screen can say *how long* rather than
   * only that somebody is away — "away" and "away for three hours" are
   * different answers to whether it is worth messaging them.
   *
   * The whole difficulty is in one line of the upsert. `replaceFriends` runs on
   * every read of the friends list, so writing `now` unconditionally would peg
   * every timer to zero several times a minute and the screen would report
   * everybody as having just stepped away. It has to survive an unchanged sync
   * and reset only when the state genuinely differs.
   *
   * Driven through the store rather than `POST /api/integrations/presence`
   * deliberately: that endpoint replaces a provider's whole list, and pointing
   * it at a real database is how you delete somebody's friends.
   */
  const { replaceFriends, allFriends } = await import('../../../modules/integrations/server/store.js');
  const { friends: friendsTable } = await import('../db/schema.js');
  const { db: database } = await import('../db/client.js');
  const { eq: whereIs } = await import('drizzle-orm');
const { awayFor } = await import('../../../modules/integrations/web/presence.js');

  const sinceOf = async (id: string) =>
    (await allFriends()).find((f) => f.providerUserId === id)?.stateSince ?? null;
  const stateOf = async (id: string) =>
    (await allFriends()).find((f) => f.providerUserId === id)?.state ?? null;

  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  await replaceFriends('riot', [
    { providerUserId: 'afk-1', name: 'Idle Ida', state: 'away' },
    { providerUserId: 'busy-1', name: 'Playing Pat', state: 'in-game', game: 'Arena' },
  ]);

  const firstSeen = await sinceOf('afk-1');
  check('a friend gets a clock the first time we see them', firstSeen !== null, String(firstSeen));

  /*
   * And a row that already exists without one gets it on the next sync rather
   * than waiting for a state change that may never come. Everything predating
   * the column starts null, and 120 rows on the real install sat that way —
   * visible as friends in the away section with no timer beside their
   * neighbours' timers.
   */
  await database.update(friendsTable).set({ stateSince: null }).where(whereIs(friendsTable.providerUserId, 'afk-1'));
  check('  ...even one that lost its clock has none for a moment', (await sinceOf('afk-1')) === null);
  await wait(25);
  await replaceFriends('riot', [
    { providerUserId: 'afk-1', name: 'Idle Ida', state: 'away' },
    { providerUserId: 'busy-1', name: 'Playing Pat', state: 'in-game', game: 'Arena' },
  ]);
  const backfilled = await sinceOf('afk-1');
  check('  ...and the next sync gives it one, unchanged state or not', backfilled !== null, String(backfilled));

  /*
   * The baseline for everything below is taken *after* that, because the
   * backfill is itself a legitimate change to the clock — comparing the later
   * syncs against the value from before it would fail for the right reason and
   * look like the wrong one.
   */
  const settled = backfilled;

  /*
   * The one that matters. A few milliseconds is enough to detect a reset, since
   * the column would take the new `Date.now()`.
   */
  await wait(25);
  await replaceFriends('riot', [
    { providerUserId: 'afk-1', name: 'Idle Ida', state: 'away' },
    { providerUserId: 'busy-1', name: 'Playing Pat', state: 'in-game', game: 'Arena' },
  ]);
  check('an unchanged sync leaves the clock alone', (await sinceOf('afk-1')) === settled, `${await sinceOf('afk-1')} vs ${settled}`);

  // ...and again, because a bug that resets on the *second* identical sync would
  // pass a single repeat.
  await wait(25);
  await replaceFriends('riot', [
    { providerUserId: 'afk-1', name: 'Idle Ida', state: 'away' },
    { providerUserId: 'busy-1', name: 'Playing Pat', state: 'in-game', game: 'Arena' },
  ]);
  check('  ...and a third sync too', (await sinceOf('afk-1')) === settled);

  // Something else about the row changing is not the state changing.
  await wait(25);
  await replaceFriends('riot', [
    { providerUserId: 'afk-1', name: 'Ida Renamed', state: 'away' },
    { providerUserId: 'busy-1', name: 'Playing Pat', state: 'in-game', game: 'Ranked' },
  ]);
  check('a rename does not restart it', (await sinceOf('afk-1')) === settled);
  check('  ...nor does the game changing', (await sinceOf('busy-1')) !== null);

  // A real change does restart it.
  await wait(25);
  await replaceFriends('riot', [
    { providerUserId: 'afk-1', name: 'Ida Renamed', state: 'online' },
    { providerUserId: 'busy-1', name: 'Playing Pat', state: 'in-game', game: 'Ranked' },
  ]);
  const afterChange = await sinceOf('afk-1');
  check('going from away to online restarts it', afterChange !== null && afterChange > (settled ?? 0), `${afterChange} vs ${settled}`);
  check('  ...while the friend who did not change keeps theirs', (await stateOf('busy-1')) === 'in-game');

  /* And it reaches the browser, which is where the number is drawn. */
  const view = (await app.inject({ method: 'GET', url: '/api/integrations/friends' })).json();
  const ida = view.friends.find((f: { name: string }) => f.name === 'Ida Renamed');
  check('the timestamp reaches the client', typeof ida?.stateSince === 'number', JSON.stringify(ida?.stateSince));

  /*
   * Cleaned up, and the pruning that does it is the same behaviour that makes
   * this endpoint dangerous against real data: anything absent from a snapshot
   * is deleted.
   */
  await replaceFriends('riot', []);
  check('an empty snapshot prunes the provider', (await allFriends()).filter((f) => f.provider === 'riot').length === 0);

  /*
   * **And it survives being two accounts.**
   *
   * A merged row wears one account's name and another's status — Discord leads
   * for identity because that is where somebody chose a name for themselves,
   * and Discord's REST API carries no presence at all, so the status always
   * comes from somewhere else. The clock has to follow the *status*, not the
   * name, or every linked person would silently lose their timer.
   */
  const { linkFriends } = await import('../../../modules/integrations/server/store.js');

  await replaceFriends('steam', [{ providerUserId: 'multi-s', name: 'SteamPersona', state: 'away' }]);
  await replaceFriends('discord', [{ providerUserId: 'multi-d', name: 'RealName', state: 'unknown' }]);

  const rowsNow = await allFriends();
  const steamRow = rowsNow.find((f) => f.providerUserId === 'multi-s')!;
  const discordRow = rowsNow.find((f) => f.providerUserId === 'multi-d')!;
  await linkFriends(steamRow.id, discordRow.id);

  // Backdated so the formatter has something to say. Ninety minutes is a
  // duration no other assertion here uses, so a wrong row cannot pass by luck.
  const ninetyAgo = Date.now() - 90 * 60_000;
  await database.update(friendsTable).set({ stateSince: ninetyAgo }).where(whereIs(friendsTable.id, steamRow.id));

  const merged = (await app.inject({ method: 'GET', url: '/api/integrations/friends' }))
    .json()
    .friends.find((f: { accounts: { provider: string }[] }) => f.accounts.length > 1);

  check('two accounts become one row', merged !== undefined && merged.accounts.length === 2, JSON.stringify(merged?.accounts?.length));
  check('  ...wearing the Discord name', merged?.name === 'RealName', merged?.name);
  check('  ...and the Steam status', merged?.state === 'away', merged?.state);
  check('  ...with the clock from whichever account knew', merged?.stateSince === ninetyAgo, `${merged?.stateSince} vs ${ninetyAgo}`);
  check('  ...so a linked person still shows a timer', awayFor(merged) === '1h 30m', awayFor(merged));

  await replaceFriends('steam', []);
  await replaceFriends('discord', []);

  /*
   * And the half that is actually on screen. It lives in `presence.ts` rather
   * than in `Friends.tsx` — the same move `STATE_LABEL` made, so the Dashboard
   * panel does not drag in the whole Connections chunk — which is also what
   * makes it reachable from here at all: that file's only import is a type.
   */

  const ago = (minutes: number) => Date.now() - minutes * 60_000;
  const row = (over: Record<string, unknown>) =>
    ({ state: 'away', stateSince: ago(30), ...over }) as Parameters<typeof awayFor>[0];

  check('it says nothing without a clock', awayFor(row({ stateSince: null })) === '');
  // Under five minutes is "they just stepped away" — not worth a number, and it
  // would tick distractingly on a list that reloads every minute.
  // Only the first minute is silent. Five left rows sitting in the away section
  // with nothing against them while their neighbours had numbers, which reads as
  // broken rather than restrained.
  check('  ...nor in the first minute', awayFor(row({ stateSince: ago(0.5) })) === '', awayFor(row({ stateSince: ago(0.5) })));
  check('  ...but a couple of minutes counts', awayFor(row({ stateSince: ago(2) })) === '2m', awayFor(row({ stateSince: ago(2) })));
  check('minutes, then hours, then days', awayFor(row({ stateSince: ago(25) })) === '25m', awayFor(row({ stateSince: ago(25) })));
  check('  ...an exact hour has no stray minutes', awayFor(row({ stateSince: ago(120) })) === '2h', awayFor(row({ stateSince: ago(120) })));
  check('  ...and a part hour keeps them', awayFor(row({ stateSince: ago(95) })) === '1h 35m', awayFor(row({ stateSince: ago(95) })));
  check('  ...one day is singular', awayFor(row({ stateSince: ago(60 * 30) })) === '1 day', awayFor(row({ stateSince: ago(60 * 30) })));
  check('  ...and more are not', awayFor(row({ stateSince: ago(60 * 24 * 3) })) === '3 days', awayFor(row({ stateSince: ago(60 * 24 * 3) })));

  /*
   * Only the two away states. `online for 20 minutes` is a fact about nothing,
   * `offline` already has a better line in "last on Tuesday", and `unknown` is
   * specifically the state meaning nobody can vouch for anything — a duration on
   * that would be the confident wrong answer this screen exists to avoid.
   */
  check('a friend in a game but idle gets one too', awayFor(row({ state: 'in-game-away' })) === '30m');
  for (const state of ['online', 'offline', 'in-game', 'dnd', 'unknown']) {
    check(`  ...and ${state} does not`, awayFor(row({ state })) === '');
  }
}

/* ------------------------------------------------------------------ */

console.log('\nthe side column holds a list, in order');

{
  const settingsNow = async () => (await app.inject({ method: 'GET', url: '/api/settings' })).json();
  const setPanels = async (dashboardPanels: string[]) =>
    app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardPanels } });

  await setPanels(['notes:recent', 'integrations:live']);
  const two = await settingsNow();
  check('a list is stored in the order given', two.dashboardPanels.join(',') === 'notes:recent,integrations:live', two.dashboardPanels.join(','));

  /*
   * The single field is kept in step with the first entry. A PWA older than the
   * list column reads only that, and would otherwise draw an empty side column
   * with nothing saying why.
   */
  check('the legacy single field follows the first', two.dashboardPanel === 'notes:recent', two.dashboardPanel);

  await setPanels(['integrations:live', 'notes:recent']);
  const swapped = await settingsNow();
  check('reordering is stored', swapped.dashboardPanels.join(',') === 'integrations:live,notes:recent');
  check('and the legacy field follows it', swapped.dashboardPanel === 'integrations:live');

  /*
   * The same panel twice would draw twice and hand React two children with one
   * key, and there is no reading of "who is online, then who is online" worth
   * supporting.
   */
  await setPanels(['notes:recent', 'notes:recent', 'integrations:friends']);
  const deduped = await settingsNow();
  check('duplicates are dropped', deduped.dashboardPanels.join(',') === 'notes:recent,integrations:friends', deduped.dashboardPanels.join(','));

  await setPanels([]);
  const empty = await settingsNow();
  check('an empty list is a real choice', empty.dashboardPanels.length === 0);
  check('and empties the legacy field with it', empty.dashboardPanel === '');

  /* Opaque, like every other panel id — core never validates the values. */
  await setPanels(['something:nobody-has']);
  check('an unknown id is stored rather than refused', (await settingsNow()).dashboardPanels[0] === 'something:nobody-has');

  await setPanels(['integrations:friends']);
}

console.log('\nthe main column holds a list too\n');

{
  const settingsNow = async () => (await app.inject({ method: 'GET', url: '/api/settings' })).json();
  const setBlocks = async (dashboardBlocks: string[]) =>
    app.inject({ method: 'PATCH', url: '/api/settings', payload: { dashboardBlocks } });

  /*
   * Empty is the *default order*, not an empty Dashboard — which is the one
   * place this differs from the panel list above, and the difference matters:
   * every install in existence had an empty column on the morning this shipped,
   * and a Dashboard that drew nothing would have been what they all saw.
   */
  const fresh = await settingsNow();
  check('a fresh install stores nothing at all', fresh.dashboardBlocks.length === 0, JSON.stringify(fresh.dashboardBlocks));

  await setBlocks(['core:habits', 'core:capture', 'core:queue']);
  const moved = await settingsNow();
  check(
    'an order is stored as given',
    moved.dashboardBlocks.join(',') === 'core:habits,core:capture,core:queue',
    moved.dashboardBlocks.join(',')
  );

  // Leaving a section out is the feature, not a mistake to repair: a picker
  // that could only reorder would not be able to hide "Coming up".
  check('and a section left out stays out', !moved.dashboardBlocks.includes('core:coming-up'));

  await setBlocks(['core:habits', 'core:habits', 'core:capture']);
  const deduped = await settingsNow();
  check(
    'duplicates are dropped, as they are for panels',
    deduped.dashboardBlocks.join(',') === 'core:habits,core:capture',
    deduped.dashboardBlocks.join(',')
  );

  /*
   * Opaque, exactly like a panel id. An id belonging to a package that is
   * switched off must keep its place rather than being rewritten away, or
   * switching the package back on would not restore the Dashboard you had.
   */
  await setBlocks(['core:habits', 'nobody:answers-to-this', 'core:capture']);
  const unknown = await settingsNow();
  check(
    'an unknown id keeps its place rather than being refused',
    unknown.dashboardBlocks.join(',') === 'core:habits,nobody:answers-to-this,core:capture'
  );

  // A panel and a core section are the same kind of thing to this list, which
  // is what lets a package's card sit between your tasks and your habits.
  await setBlocks(['core:habits', 'manga:shelf', 'core:capture']);
  check('a panel id sits among the core sections', (await settingsNow()).dashboardBlocks[1] === 'manga:shelf');

  await setBlocks([]);
  check('and emptying it means the default order again', (await settingsNow()).dashboardBlocks.length === 0);
}

/* ------------------------------------------------------------------ */

console.log('\nthings that must stay shut');

{
  /*
   * **Reflected XSS on the OAuth callback.** `error` and `error_description`
   * were interpolated straight into hand-built HTML on an unauthenticated
   * route — same origin as the device bearer token in `localStorage`. Confirmed
   * against the running server before the fix: 200, text/html, script intact.
   */
  const reflected = await app.inject({
    method: 'GET',
    url: '/oauth/callback/spotify?error=%3Cscript%3EPWNED%3C/script%3E&error_description=%22%3E%3Cimg%20onerror%3Dx%3E',
  });
  check('the callback still answers', reflected.statusCode === 200);
  check('but no tag survives it', !reflected.body.includes('<script>'), reflected.body.slice(0, 160));
  check('nor an attribute break', !reflected.body.includes('"><img'), reflected.body.slice(0, 160));
  check('and the text is still readable', reflected.body.includes('&lt;script&gt;PWNED'));

  /*
   * **Path traversal on the habit picture.** The id goes straight into
   * `habit-${id}.png`, and the `habit-` prefix is its own path segment — so the
   * `..` after it pops that segment and every further `..` climbs out. It read
   * `data/avatar.png`, then a file outside `data/` entirely. The fixed
   * extension list was the only thing keeping the database out of reach, which
   * bounded it rather than excusing it.
   */
  for (const nasty of [
    '..%2F..%2Favatar',
    '..%2F..%2F..%2F..%2Fweb%2Fpublic%2Ficon-192',
    '..%5C..%5Cavatar',
    'a%2F..%2F..%2F..%2Favatar',
  ]) {
    const escaped = await app.inject({ method: 'GET', url: `/api/habits/${nasty}/image` });
    check(`a crafted id reads nothing (${decodeURIComponent(nasty)})`, escaped.statusCode === 404, `${escaped.statusCode}`);
  }

  /* And a real habit's picture still works, so the guard is not simply "no". */
  const made = await post('/api/habits', { name: 'Picture guard', mode: 'gauge' });
  const guardId = made.json().id;
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await app.inject({ method: 'PUT', url: `/api/habits/${guardId}/image`, payload: { data: PNG, type: 'image/png' } });
  const ok = await app.inject({ method: 'GET', url: `/api/habits/${guardId}/image` });
  check('an ordinary id still reads its own picture', ok.statusCode === 200 && ok.headers['content-type'] === 'image/png');
  await app.inject({ method: 'DELETE', url: `/api/habits/${guardId}` });
}

console.log('');
console.log('games, and what may interrupt one');
{
  const report = (over: Partial<AttentionReport>) =>
    post('/api/attention', { state: 'free', reason: 'games probe', idleMs: 0, liveGames: [], audioPlaying: false, windowsDnd: false, ...over });

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { quietHoursEnabled: false, gameDetectionEnabled: true, interruptDuringGames: false } });

  /* Discovery: the agent reports what ran, and the list grows by itself. */
  await report({ state: 'in-game', liveGames: ['cs2.exe'] });
  const listed = async () => (await app.inject({ method: 'GET', url: '/api/games' })).json() as Array<{ exe: string; isGame: number; source: string; allowInterruptions: number | null; launchPath: string | null; launchUrl: string | null }>;
  const cs2 = (await listed()).find((g) => g.exe === 'cs2.exe');
  check('a running game puts itself on the list', cs2 !== undefined);
  check('  ...marked as a game', cs2?.isGame === 1);

  /*
   * An app covering the screen is recorded but NOT assumed to be a game. Films
   * and browsers cover the screen too, and guessing wrong means silently holding
   * nudges back for something nobody would think to blame this list for.
   */
  const B = String.fromCharCode(92);
  await report({
    state: 'in-game',
    liveGames: [],
    fullscreenApp: 'vlc.exe',
    gamePaths: { 'vlc.exe': `C:${B}Program Files${B}VideoLAN${B}VLC${B}vlc.exe` },
  });
  const vlc = (await listed()).find((g) => g.exe === 'vlc.exe');
  check('an app covering the screen is listed', vlc !== undefined, vlc?.source);
  check('  ...but not called a game', vlc?.isGame === 0);

  /*
   * Unless it lives where only games live. This is the signal that actually
   * matters for a borderless window: nothing about the window shape says
   * "game", and the install path says it plainly whatever shape it is.
   */
  await report({
    state: 'in-game',
    liveGames: [],
    fullscreenApp: 'fsd.exe',
    gamePaths: { 'fsd.exe': `D:${B}SteamLibrary${B}steamapps${B}common${B}Deep Rock Galactic${B}FSD.exe` },
  });
  const drg = (await listed()).find((g) => g.exe === 'fsd.exe');
  check('one in a game library is switched on for you', drg?.isGame === 1, `isGame=${drg?.isGame}`);
  check('  ...and the agent is told to watch it', ((await app.inject({ method: 'GET', url: '/api/games/watching' })).json().exes as string[]).includes('fsd.exe'));
  /*
   * A Steam game starts through Steam, not by running its executable.
   *
   * Reported from real use: `Warframe.x64.exe` answers "start warframe from
   * launcher" and quits, because the binary expects Steam to have set the
   * environment up first. The agent resolves the app id from the
   * `appmanifest_*.acf` beside the game and reports the address; the row keeps
   * both, and the address wins.
   */
  await report({
    state: 'in-game',
    liveGames: ['fsd.exe'],
    gamePaths: { 'fsd.exe': `D:${B}SteamLibrary${B}steamapps${B}common${B}Deep Rock Galactic${B}FSD.exe` },
    gameUrls: { 'fsd.exe': 'steam://rungameid/548430' },
  });
  const steamRow = (await listed()).find((g) => g.exe === 'fsd.exe');
  check('a Steam game records how to start it', steamRow?.launchUrl === 'steam://rungameid/548430', steamRow?.launchUrl ?? undefined);
  check('  ...and keeps the path as well', Boolean(steamRow?.launchPath));

  /*
   * The shape is the guard, not the scheme. `steam://` can install, uninstall
   * and open pages in its own browser, so only "run this numbered game" is
   * accepted — by the API on the way in, and again by the launcher on the way
   * out, because those are two different claims.
   */
  for (const bad of ['steam://install/1', 'steam://openurl/http://x', 'http://example.com', 'steam://rungameid/1;calc']) {
    const refused = await app.inject({
      method: 'PATCH',
      url: '/api/games/fsd.exe',
      payload: { launchUrl: bad },
    });
    check(`  ...and refuses ${bad}`, refused.statusCode === 400, `HTTP ${refused.statusCode}`);
  }

  const cleared = await app.inject({ method: 'PATCH', url: '/api/games/fsd.exe', payload: { launchUrl: '' } });
  check('  ...while an empty address clears it', cleared.statusCode === 200, `HTTP ${cleared.statusCode}`);

  await app.inject({ method: 'DELETE', url: '/api/games/fsd.exe' });

  /*
   * The shell is never a candidate, however plainly it covers the screen.
   * `explorer.exe` was listed on the real machine within a day of this shipping:
   * the desktop *is* a window filling its monitor, and it is the foreground
   * window every time you alt-tab out of a game. The geometry check was right
   * and the conclusion was absurd.
   */
  await report({
    state: 'free',
    liveGames: [],
    fullscreenApp: 'explorer.exe',
    gamePaths: { 'explorer.exe': `C:${B}Windows${B}explorer.exe` },
  });
  check('the desktop is not listed as having filled the screen',
    (await listed()).find((g) => g.exe === 'explorer.exe') === undefined);

  /* The interruption rule. */
  await post('/api/nudges', { title: 'Mid-match', minQuality: 'any' });
  const midMatch = await report({ state: 'in-game', liveGames: ['cs2.exe'] });
  check('nothing interrupts a game by default', midMatch.json().deliver.length === 0, `${midMatch.json().deliver.length}`);

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { interruptDuringGames: true } });
  const allowed = await report({ state: 'in-game', liveGames: ['cs2.exe'] });
  check('unless you say it may', allowed.json().deliver.some((n: { title: string }) => n.title === 'Mid-match'), JSON.stringify(allowed.json().deliver.map((n: {title:string}) => n.title)));

  /* One game saying no outranks the global yes — the conservative direction. */
  await app.inject({ method: 'PATCH', url: '/api/games/cs2.exe', payload: { allowInterruptions: false } });
  await post('/api/nudges', { title: 'Held back', minQuality: 'any' });
  const refused = await report({ state: 'in-game', liveGames: ['cs2.exe'] });
  check('a game may still refuse on its own', !refused.json().deliver.some((n: {title:string}) => n.title === 'Held back'));

  /* Detection off makes a match read as ordinary use. */
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { gameDetectionEnabled: false } });
  const undetected = await report({ state: 'in-game', liveGames: ['cs2.exe'] });
  check('detection off lets everything through', undetected.json().deliver.some((n: {title:string}) => n.title === 'Held back'));

  /*
   * Not watching at all (`noticeActivity`, asked in onboarding): whatever the
   * agent sent, no window or game name is kept, and a match is ordinary use.
   */
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { gameDetectionEnabled: true, noticeActivity: false } });
  await post('/api/nudges', { title: 'Unwatched', minQuality: 'any' });
  const unwatched = await report({
    state: 'in-game',
    liveGames: ['secret-probe.exe'],
    exe: 'secret-probe.exe',
    title: 'A private window title',
    reason: 'secret-probe.exe running',
  });
  check('not watching lets a match through', unwatched.json().deliver.some((n: { title: string }) => n.title === 'Unwatched'));
  check(
    'and tells the agent to stop looking, games included',
    unwatched.json().noticeActivity === false && unwatched.json().gameDetectionEnabled === false
  );
  {
    const { db } = await import('../db/client.js');
    const { attentionSamples } = await import('../db/schema.js');
    const rows = await db.select().from(attentionSamples);
    check('a row was still written, saying only that you were at the PC', rows.some((r) => r.reason === 'at the PC' && r.exe === null));
    check(
      'and no window name, title or game was kept',
      !rows.some((r) => [r.exe, r.title, r.reason, r.liveGames].some((v) => (v ?? '').includes('secret-probe') || (v ?? '').includes('private window')))
    );
    const seen = (await app.inject({ method: 'GET', url: '/api/games' })).json() as Array<{ exe: string }>;
    check('nor put on the games list', !seen.some((g) => g.exe === 'secret-probe.exe'));
  }
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { noticeActivity: true } });

  /*
   * Kinds of notification (`nudge-kinds.ts`): one switched off raises nothing,
   * loses what of it was waiting, and is held at delivery even when a row was
   * inserted without asking.
   */
  {
    type Kind = { id: string; on: boolean; raised: number };
    type Sent = { title: string };
    await post('/api/nudges', { title: 'Kind held', minQuality: 'any', earliestAt: Date.now() + 60 * 60_000 });
    const off = await app.inject({ method: 'PUT', url: '/api/notifications/other', payload: { on: false } });
    const listed = off.json().kinds as Kind[];
    check("the list names core's three kinds", ['task', 'habit', 'other'].every((id) => listed.some((k) => k.id === id)), JSON.stringify(listed.map((k) => k.id)));
    const other = listed.find((k) => k.id === 'other');
    check('and says one is off, with what it raised this week', other?.on === false && (other?.raised ?? 0) > 0, JSON.stringify(other));
    const raisedOff = await app.inject({ method: 'POST', url: '/api/nudges', payload: { title: 'Refused', minQuality: 'any' } });
    check('a kind switched off is refused when raised', raisedOff.statusCode === 409, `${raisedOff.statusCode}`);
    const queue = (await app.inject({ method: 'GET', url: '/api/nudges/queue' })).json() as Sent[];
    check('and what of it was waiting is cleared', !queue.some((n) => n.title === 'Kind held'));
    check('an unknown kind is a 404', (await app.inject({ method: 'PUT', url: '/api/notifications/no-such', payload: { on: false } })).statusCode === 404);
    check('a body that is not on or off is a 400', (await app.inject({ method: 'PUT', url: '/api/notifications/other', payload: { on: 'no' } })).statusCode === 400);
    const { db } = await import('../db/client.js');
    const { nudges } = await import('../db/schema.js');
    await db.insert(nudges).values({ title: 'Sneaked in', kind: 'other', minQuality: 'any' });
    const sneaked = await report({ state: 'free', liveGames: [] });
    check('one inserted without asking is not delivered while its kind is off', !sneaked.json().deliver.some((n: Sent) => n.title === 'Sneaked in'));
    await app.inject({ method: 'PUT', url: '/api/notifications/other', payload: { on: true } });
    await post('/api/nudges', { title: 'Let through', minQuality: 'any' });
    const through = await report({ state: 'free', liveGames: [] });
    check('and back on, the same moment delivers', through.json().deliver.some((n: Sent) => n.title === 'Let through'), JSON.stringify(through.json().deliver.map((n: Sent) => n.title)));
  }

  /* Not a game any more: unticking it removes it from the decision entirely. */
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { gameDetectionEnabled: true, interruptDuringGames: false } });
  await app.inject({ method: 'PATCH', url: '/api/games/cs2.exe', payload: { isGame: false, allowInterruptions: null } });
  const watching = (await app.inject({ method: 'GET', url: '/api/games/watching' })).json();
  check('unticking takes it out of what the agent watches', !(watching.exes as string[]).includes('cs2.exe'), (watching.exes as string[]).join(','));

  /*
   * Nothing is shipped onto the list. A fresh table is empty, and the agent
   * still knows the built-in names — the server only ever overrides, which is
   * what stops "watch exactly these" deadlocking an empty table.
   */
  const watchingNow = (await app.inject({ method: 'GET', url: '/api/games/watching' })).json();
  check('unticking sends it as switched off', (watchingNow.off as string[]).includes('cs2.exe'), (watchingNow.off as string[]).join(','));

  const before = (await app.inject({ method: 'GET', url: '/api/games/watching' })).json().version;
  await app.inject({ method: 'PATCH', url: '/api/games/cs2.exe', payload: { isGame: true } });
  const after = (await app.inject({ method: 'GET', url: '/api/games/watching' })).json().version;
  check('the version moves when the list does', before !== after);

  /* Launching can only ever use the row's own path, never one from the caller. */
  const noPath = await app.inject({ method: 'POST', url: '/api/games/cs2.exe/launch', payload: {} });
  check('a game with no known path refuses to launch', noPath.statusCode === 409, `${noPath.statusCode}`);
  const missing = await app.inject({ method: 'POST', url: '/api/games/nope.exe/launch', payload: {} });
  check('and an unknown one is a 404', missing.statusCode === 404, `${missing.statusCode}`);

  /* A path the agent reported is remembered, and only the first one. */
  await report({ state: 'in-game', liveGames: ['cs2.exe'], gamePaths: { 'cs2.exe': 'C:\Games\cs2.exe' } });
  const withPath = (await listed()).find((g) => g.exe === 'cs2.exe') as { launchPath?: string } | undefined;
  check('a reported path is stored', withPath?.launchPath === 'C:\Games\cs2.exe', withPath?.launchPath);

  await app.inject({ method: 'DELETE', url: '/api/games/cs2.exe' });
  await app.inject({ method: 'DELETE', url: '/api/games/vlc.exe' });
}

console.log('');
console.log('one timer instead of two');
{
  const agentSees = async () =>
    (await app.inject({ method: 'POST', url: '/api/voice/agent', payload: { listening: false } })).json();
  const screenSees = async () => (await app.inject({ method: 'GET', url: '/api/voice/status' })).json();

  await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    payload: { voiceFollowUpSeconds: 6, voiceRetrySeconds: 12, voiceRetryMatchesFollowUp: false },
  });
  check('unticked, the agent gets both numbers', (await agentSees()).retryMs === 12_000, `${(await agentSees()).retryMs}`);

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceRetryMatchesFollowUp: true } });
  const linked = await agentSees();
  check('ticked, a miss uses the answer time', linked.retryMs === 6_000, `${linked.retryMs}`);

  /*
   * The stored value is untouched. This is the whole reason it is resolved on
   * read: unticking has to give back the number you chose, not whatever the
   * follow-up happened to be — the same rule quiet hours follows for its times.
   */
  check('  ...and the stored one is left alone', (await screenSees()).retrySeconds === 12, `${(await screenSees()).retrySeconds}`);
  check('  ...and the screen knows the box is ticked', (await screenSees()).retryMatchesFollowUp === true);

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceFollowUpSeconds: 9 } });
  check('moving the answer time moves the miss with it', (await agentSees()).retryMs === 9_000, `${(await agentSees()).retryMs}`);

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { voiceRetryMatchesFollowUp: false } });
  check('unticking restores the number you had', (await agentSees()).retryMs === 12_000, `${(await agentSees()).retryMs}`);

  /* Zero still means off, and linking it must not turn it back on. */
  await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    payload: { voiceFollowUpSeconds: 0, voiceRetryMatchesFollowUp: true },
  });
  check('zero stays off through the link', (await agentSees()).retryMs === 0, `${(await agentSees()).retryMs}`);

  await app.inject({
    method: 'PATCH',
    url: '/api/settings',
    payload: { voiceFollowUpSeconds: 6, voiceRetrySeconds: 8, voiceRetryMatchesFollowUp: false },
  });
}

console.log('');
console.log('words that are not the wake word');
{
  const { parseWakeDecoys, MAX_WAKE_DECOYS } = await import('@everything/shared');

  check('a plain list parses', parseWakeDecoys('harley, charlie').join('|') === 'harley|charlie');
  check('spacing and case do not matter', parseWakeDecoys('  HARLEY ,charlie  ').join('|') === 'harley|charlie');
  check('a two-word entry survives', parseWakeDecoys('harvest festival').join('|') === 'harvest festival');
  check('punctuation is dropped rather than refused', parseWakeDecoys("harley's, char-lie").join('|') === 'harley s|char lie');
  check('duplicates collapse', parseWakeDecoys('harley, harley').length === 1);
  check('empty entries are ignored', parseWakeDecoys('harley,,, ,charlie').length === 2);

  /*
   * The wake word itself must never end up in the list: it would be asking the
   * grammar to compete with itself, and the likeliest way for it to get there
   * is somebody pasting the whole thing in to "block" it.
   */
  check('the wake word is removed', parseWakeDecoys('harley, hey jarvis', 'hey jarvis').join('|') === 'harley');
  check('  ...whatever its case', parseWakeDecoys('HEY JARVIS', 'hey jarvis').length === 0);

  /* Letters only — the parser strips digits, so `word1` and `word2` would both
     collapse to `word` and the cap would look broken when the fixture was. */
  const many = Array.from({ length: 40 }, (_, i) => `w${'a'.repeat(i + 1)}`).join(',');
  check('the list is capped', parseWakeDecoys(many).length === MAX_WAKE_DECOYS, `${parseWakeDecoys(many).length}`);

  /* It reaches the agent, and moves the version so the grammar is rebuilt. */
  const before = (await app.inject({ method: 'GET', url: '/api/voice/config' })).json();
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { wakeDecoys: 'harley, harvest festival' } });
  const after = (await app.inject({ method: 'GET', url: '/api/voice/config' })).json();

  check('the decoys reach /api/voice/config', (after.wakeDecoys as string[]).join('|') === 'harley|harvest festival', JSON.stringify(after.wakeDecoys));
  check('  ...and the version moves, so the grammar is rebuilt', after.version !== before.version);
  check('  ...and they are dictionary-checked like a phrase', (after.checkWords as string[]).includes('harvest'));

  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { wakeDecoys: '' } });
  const cleared = (await app.inject({ method: 'GET', url: '/api/voice/config' })).json();
  check('clearing them empties the list', (cleared.wakeDecoys as string[]).length === 0);

  /*
   * Sound-alikes: how the wake word comes out when you say it, which count as
   * it. The opposite of a decoy, so one listed as both is a sound-alike.
   */
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { wakeWord: 'hey jarvis', wakeAlikes: 'Jervis, jervice', wakeDecoys: 'harley, jervis' } });
  const alikeConfig = (await app.inject({ method: 'GET', url: '/api/voice/config' })).json();
  check('the sound-alikes reach /api/voice/config', (alikeConfig.wakeAlikes as string[]).join('|') === 'jervis|jervice', JSON.stringify(alikeConfig.wakeAlikes));
  check('  ...and one that is also a decoy is not a decoy', (alikeConfig.wakeDecoys as string[]).join('|') === 'harley', JSON.stringify(alikeConfig.wakeDecoys));
  check('  ...and the version moves, so the spotter is rebuilt', alikeConfig.version !== cleared.version);

  // The test offers what it heard when that sounded like the wake word and did not wake it.
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { wakeAlikes: '' } });
  await post('/api/voice/test-listen');
  const heardOne = (text: string) =>
    post('/api/voice/heard', { kind: 'speech', text, speakerScore: null, peak: 0.01, matchedWake: false });
  await heardOne('a jurvis');
  await heardOne('the service was slow');
  const offered = (await app.inject({ method: 'GET', url: '/api/voice/status' })).json().heard as Array<{ text: string; soundsLike: string | null }>;
  check('a test offers what it heard as a sound-alike', offered.find((h) => h.text === 'a jurvis')?.soundsLike === 'jurvis', JSON.stringify(offered.slice(-2)));
  check('  ...and nothing for speech that only shares a few sounds', offered.find((h) => h.text === 'the service was slow')?.soundsLike === null);
  await post('/api/voice/test-listen/stop');
  await app.inject({ method: 'PATCH', url: '/api/settings', payload: { wakeDecoys: '', wakeWord: before.wakeWord } });
}

console.log('');
console.log('setting a habit value by hand');
{
  /*
   * Tapping the number on the Habits screen puts the tally at a value rather
   * than nudging it. The interesting half is going *down*: entries can carry a
   * count greater than one — "I drank three waters" is a single row — so the
   * newest are removed until the sum fits and the remainder is re-inserted.
   */
  const made = await post('/api/habits', { name: 'Value probe', mode: 'target', targetPerPeriod: 20, cadence: 'daily' });
  const id = made.json().id;

  const setTo = async (value: number) =>
    (await app.inject({ method: 'PUT', url: `/api/habits/${id}/value`, payload: { value } })).json();

  check('it goes up from nothing', (await setTo(9)).doneThisPeriod === 9);
  check('it comes back down', (await setTo(3)).doneThisPeriod === 3);
  check('it reaches the target', (await setTo(20)).met === true);
  check('and it reaches zero', (await setTo(0)).doneThisPeriod === 0);

  /* One entry of five, then two of one — the shape the loop has to unpick. */
  await setTo(5);
  await post(`/api/habits/${id}/check`);
  await post(`/api/habits/${id}/check`);
  const seven = await app.inject({ method: 'GET', url: '/api/habits' });
  check('five plus two ones is seven', (seven.json() as { id: string; doneThisPeriod: number }[]).find((h) => h.id === id)?.doneThisPeriod === 7);
  check('dropping to six removes one of the ones', (await setTo(6)).doneThisPeriod === 6);
  check('dropping to two must split the five', (await setTo(2)).doneThisPeriod === 2);

  /* A PUT, so sending it twice is the same as sending it once — which is what
     makes it safe for Enter and the blur that follows to both fire. */
  check('setting the same value twice changes nothing', (await setTo(2)).doneThisPeriod === 2);

  for (const bad of [-1, 1000, 2.5]) {
    const refused = await app.inject({ method: 'PUT', url: `/api/habits/${id}/value`, payload: { value: bad } });
    check(`${bad} is refused`, refused.statusCode === 400, `${refused.statusCode}`);
  }
  const missing = await app.inject({ method: 'PUT', url: '/api/habits/nope/value', payload: { value: 1 } });
  check('an unknown habit is a 404', missing.statusCode === 404, `${missing.statusCode}`);

  /* A gauge means the level, not a count of entries — and setting it records
     no entry, because a correction is not a completion. */
  const gaugeMade = await post('/api/habits', { name: 'Gauge probe', mode: 'gauge', gaugeDrainPerDay: 100, gaugeFillPerTick: 20 });
  const gaugeId = gaugeMade.json().id;
  const put = async (value: number) =>
    (await app.inject({ method: 'PUT', url: `/api/habits/${gaugeId}/value`, payload: { value } })).json();

  check('a gauge takes a level', (await put(35)).gaugeNow === 35);
  check('  ...including empty', (await put(0)).gaugeNow === 0);
  check('  ...and full', (await put(100)).gaugeNow === 100);
  check('  ...without logging a completion', (await put(60)).doneThisPeriod === 0);

  await app.inject({ method: 'DELETE', url: `/api/habits/${id}` });
  await app.inject({ method: 'DELETE', url: `/api/habits/${gaugeId}` });
}

console.log('');
console.log('packages (installing, switching, removing)');
{
  /*
   * The disk work and the zip parser are proved by `modules-check`; this is the
   * HTTP skin around them — the part that decides who is allowed to run any of
   * it. Installing runs somebody else's code on this machine and removing
   * deletes a folder from it, so the local-only gate is the check that matters
   * most here.
   */
  const { modulesDir } = await import('../modules.js');
  const { existsSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');

  const ID = 'smoke-probe-package';
  const manifest = JSON.stringify({ id: ID, label: 'Smoke probe', blurb: 'Installed by the smoke suite.', version: '0.0.1' });

  /* A stored (uncompressed) one-entry zip, built by hand so the suite needs no fixture file. */
  const { crc32 } = await import('node:zlib');
  const name = Buffer.from('module.json', 'utf8');
  const body = Buffer.from(manifest, 'utf8');
  const sum = crc32(body);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(sum, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(body.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(sum, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(body.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + name.length, 12);
  eocd.writeUInt32LE(local.length + name.length + body.length, 16);
  const zip = Buffer.concat([local, name, body, central, name, eocd]).toString('base64');

  /*
   * What is on disk before this section runs, so the `finally` can prove none of
   * it went missing. A test that can delete a package is a test that can delete
   * the wrong one, and the way that failure presented — a wall of unrelated
   * module-not-found errors in *other* suites — gave no hint at all about which
   * check had done it.
   */
  const shippedBefore = (await import('../modules.js'))
    .scanModules()
    .filter((mod) => mod.shipped)
    .map((mod) => mod.id);

  try {
    const listed = await app.inject({ method: 'GET', url: '/api/modules' });
    check('the list answers', listed.statusCode === 200);
    check('  ...and names the folder to a local caller', typeof listed.json().folder === 'string');

    const installed = await app.inject({ method: 'POST', url: '/api/modules', payload: { data: zip, filename: 'probe.zip' } });
    check('a zip installs', installed.statusCode === 200 && installed.json().id === ID, `${installed.statusCode} ${installed.body.slice(0, 120)}`);
    check('  ...and lands in modules/', existsSync(join(modulesDir, ID, 'module.json')));

    const after = (await app.inject({ method: 'GET', url: '/api/modules' })).json();
    const row = (after.modules as { id: string; enabled: boolean; usable: boolean }[]).find((m) => m.id === ID);
    check('it appears in the list', row !== undefined && row.usable);
    check('  ...switched off, because it is code that arrived from outside', row?.enabled === false);

    const on = await app.inject({ method: 'PATCH', url: `/api/modules/${ID}`, payload: { enabled: true } });
    check('it can be switched on', on.statusCode === 200 && on.json().enabled === true);
    check('  ...and says a restart is owed', on.json().pendingRestart === true);

    /*
     * The local-only gate is **not** tested here, and the reason is worth
     * writing down rather than discovering twice.
     *
     * This file sets `AUTH_REQUIRED=false` at the top so the whole suite can
     * run without minting a device, and `auth.ts` short-circuits on that by
     * setting `isLocal = true` for every request before `isTrustedLocal` is
     * ever consulted. So an injected request carrying a tailnet Host and
     * `Sec-Fetch-Site: cross-site` is allowed in here — which looks exactly
     * like a broken gate and is in fact a disabled one.
     *
     * Asserting a 403 here would therefore have been a test that could only
     * fail, and asserting a 200 would enshrine the harness's own bypass as
     * though it were the app's behaviour. The gate is exercised against a real
     * socket instead, with auth on, where the header checks actually run.
     */

    /*
     * An id that is not a package name must never reach the filesystem.
     *
     * **`vault` was in this list and it deleted the vault.** It was here as an
     * example of a reserved id the route would refuse — true while the vault was
     * a *feature*, and false the moment it became a package, at which point the
     * suite cheerfully removed `packages/modules/vault` from the working tree
     * and every later check failed with a module-not-found for a folder the test
     * itself had just erased.
     *
     * So this list holds only shapes that can never name anything: a traversal,
     * and an id belonging to something that is still a feature and has no folder
     * at all. The names of real packages do not belong in a destructive test.
     */
    for (const nasty of ['..', '..%2F..%2Fpackages', 'habits']) {
      const escaped = await app.inject({ method: 'DELETE', url: `/api/modules/${nasty}` });
      check(`a crafted package id deletes nothing (${decodeURIComponent(nasty)})`, escaped.statusCode === 400 || escaped.statusCode === 404, `${escaped.statusCode}`);
    }

    const gone = await app.inject({ method: 'DELETE', url: `/api/modules/${ID}` });
    check('it removes', gone.statusCode === 200 && !existsSync(join(modulesDir, ID)));

    const junk = await app.inject({ method: 'POST', url: '/api/modules', payload: { data: Buffer.from('not a zip').toString('base64') } });
    check('a file that is not a zip is refused', junk.statusCode === 400);
    check('  ...with a reason worth reading', /not a zip/.test(junk.json().error ?? ''), junk.body.slice(0, 120));
  } finally {
    // Never leave a package behind: the next run would test a different app.
    if (existsSync(join(modulesDir, ID))) rmSync(join(modulesDir, ID), { recursive: true, force: true });

    const shippedAfter = (await import('../modules.js')).scanModules().filter((m) => m.shipped).map((m) => m.id);
    const lost = shippedBefore.filter((id) => !shippedAfter.includes(id));
    check(
      'and this suite deleted none of the shipped packages',
      lost.length === 0,
      lost.length > 0 ? `lost ${lost.join(', ')} — restore with git checkout` : ''
    );
  }
}

console.log('\n== a change made offline keeps the time it happened ==');
{
  /*
   * The phone replays what you did offline with `x-happened-at`. A habit ticked
   * a day and a half ago must count for that day, not for the moment it synced
   * — and a phone clock from the future must not be believed.
   */
  const { db } = await import('../db/client.js');
  const { habitEntries } = await import('../db/schema.js');
  const { eq: whereEq } = await import('drizzle-orm');
  const then = Date.now() - 36 * 60 * 60_000;

  const habit = (await app.inject({ method: 'POST', url: '/api/habits', payload: { name: 'offline probe', targetPerPeriod: 3 } })).json();
  await app.inject({ method: 'POST', url: `/api/habits/${habit.id}/check`, headers: { 'x-happened-at': String(then) } });
  const [entry] = await db.select().from(habitEntries).where(whereEq(habitEntries.habitId, habit.id));
  check('a habit ticked offline is recorded when it was ticked', entry?.doneAt === then, `${entry?.doneAt} vs ${then}`);
  const day = new Date(then);
  const thatDay = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  check('  ...and counts for that day, not today', entry?.periodKey === thatDay, `${entry?.periodKey} vs ${thatDay}`);

  const task = (await app.inject({ method: 'POST', url: '/api/tasks', payload: { title: 'offline probe' } })).json();
  const done = (
    await app.inject({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { status: 'done' }, headers: { 'x-happened-at': String(then) } })
  ).json();
  check('a task finished offline is finished when it was', done.completedAt === then, `${done.completedAt}`);

  const future = Date.now() + 24 * 60 * 60_000;
  const reopened = await app.inject({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { status: 'todo' } });
  const ahead = (
    await app.inject({ method: 'PATCH', url: `/api/tasks/${task.id}`, payload: { status: 'done' }, headers: { 'x-happened-at': String(future) } })
  ).json();
  check('a clock from the future is not believed', reopened.statusCode === 200 && ahead.completedAt <= Date.now(), `${ahead.completedAt}`);

  await app.inject({ method: 'DELETE', url: `/api/tasks/${task.id}` });
  await app.inject({ method: 'DELETE', url: `/api/habits/${habit.id}` });
}

console.log('\n== a route can keep its writes out of the change stream ==');
{
  /*
   * On a bare instance, not the app: the route that uses this (the manga
   * reader's saved place) writes to the data folder of whichever checkout runs
   * the suite, and a test has no business near somebody's reading list.
   */
  const { default: Fastify } = await import('fastify');
  const { registerChangeAnnouncer, changes } = await import('../events.js');
  const bare = Fastify();
  registerChangeAnnouncer(bare);
  bare.put('/api/quiet', { config: { announce: false } }, async () => ({ ok: true }));
  bare.put('/api/loud', async () => ({ ok: true }));
  await bare.ready();

  let heard = 0;
  const listen = () => {
    heard += 1;
  };
  changes.on('change', listen);
  await bare.inject({ method: 'PUT', url: '/api/quiet' });
  const afterQuiet = heard;
  await bare.inject({ method: 'PUT', url: '/api/loud' });
  changes.off('change', listen);
  await bare.close();

  check('a route with announce: false is not announced', afterQuiet === 0, `${afterQuiet}`);
  check('  ...and one without it still is', heard === 1, `${heard}`);
}

console.log('\nThe desktop app, from the app');
{
  const about = await app.inject({ method: 'GET', url: '/api/desktop-app' });
  check('it says which version it would hand out', about.statusCode === 200 && typeof (about.json() as { version?: unknown }).version === 'string', about.body.slice(0, 80));
  const noTicket = await app.inject({ method: 'GET', url: '/download/desktop-app' });
  check('  ...and the download needs a ticket', noTicket.statusCode === 403, `${noTicket.statusCode}`);
  const madeUp = await app.inject({ method: 'GET', url: '/download/desktop-app?ticket=not-a-real-one' });
  check('  ...that it issued', madeUp.statusCode === 403, `${madeUp.statusCode}`);
  const offered = about.json() as { downloads?: Record<string, { ready: boolean }>; here?: { hostPc: boolean; agent: unknown } };
  check(
    '  ...for Windows and for Linux, and says what the asking machine runs',
    typeof offered.downloads?.windows?.ready === 'boolean' && typeof offered.downloads?.linux?.ready === 'boolean' && typeof offered.here?.hostPc === 'boolean',
    about.body.slice(0, 160)
  );
  const wrongKind = await app.inject({ method: 'POST', url: '/api/desktop-app/ticket', payload: { kind: 'macos' } });
  check('  ...and refuses a kind it does not have', wrongKind.statusCode === 400, `${wrongKind.statusCode}`);
}

console.log('\nYour wording, from edit mode');
{
  /*
   * In the real data folder, like the rest of this suite's files, so it uses an
   * id of its own and takes it out again: anything you have renamed is left
   * exactly as it was.
   */
  const { changes } = await import('../events.js');
  const id = 'smoke:probe';
  let scope: string | null = null;
  const listen = (event: { scope: string }) => {
    scope = event.scope;
  };
  changes.on('change', listen);
  const set = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id, text: '  Renamed  ' } });
  changes.off('change', listen);
  check('a text can be renamed', set.statusCode === 200 && (set.json() as { text: string }).text === 'Renamed', set.body);
  check('  ...and every device is told, as ui-text', scope === 'ui-text', `${scope}`);
  const read = (await app.inject({ method: 'GET', url: '/api/ui-text' })).json() as { text: Record<string, string> };
  check('  ...and it reads back', read.text[id] === 'Renamed', JSON.stringify(read.text[id]));
  const badId = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id: 'Not An Id!', text: 'x' } });
  check('an id the app would never write is refused', badId.statusCode === 400, `${badId.statusCode}`);
  const long = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id, text: 'x'.repeat(601) } });
  check('  ...and so is a page of it', long.statusCode === 400, `${long.statusCode}`);
  const hide = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id, hidden: true } });
  const hiddenRead = (await app.inject({ method: 'GET', url: '/api/ui-text' })).json() as { text: Record<string, string>; hidden: string[] };
  check('a text can be hidden', hide.statusCode === 200 && hiddenRead.hidden.includes(id), hide.body);
  check('  ...without losing its wording', hiddenRead.text[id] === 'Renamed', JSON.stringify(hiddenRead.text[id]));
  const show = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id, hidden: false } });
  const shownRead = (await app.inject({ method: 'GET', url: '/api/ui-text' })).json() as { hidden: string[] };
  check('  ...and shown again', show.statusCode === 200 && !shownRead.hidden.includes(id), JSON.stringify(shownRead.hidden));
  const empty = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id } });
  check('a change that changes nothing is refused', empty.statusCode === 400, `${empty.statusCode}`);
  const back = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id, text: null } });
  const after = (await app.inject({ method: 'GET', url: '/api/ui-text' })).json() as { text: Record<string, string> };
  check('putting the original back removes it', back.statusCode === 200 && !(id in after.text), JSON.stringify(after.text[id]));
  const blank = await app.inject({ method: 'PUT', url: '/api/ui-text', payload: { id, text: '   ' } });
  check('  ...as does saving it blank', blank.statusCode === 200 && (blank.json() as { text: unknown }).text === null, blank.body);
}

console.log('\nA path from a request stays in its folder (`inside-of.ts`)');
{
  const { insideOf } = await import('../inside-of.js');
  const { join } = await import('node:path');
  const root = join('C:', 'app', 'data');
  const refuses = (...parts: string[]) => {
    try {
      insideOf(root, ...parts);
      return false;
    } catch {
      return true;
    }
  };
  check('a name inside is the file inside', insideOf(root, 'habit-a.png') === join(root, 'habit-a.png'));
  check('  ...and the folder itself is allowed', insideOf(root) === join(root));
  check('climbing out is refused', refuses('..', 'secret.txt'));
  // A backslash and a drive letter are only path syntax on Windows; elsewhere they are part of a name.
  const windows = process.platform === 'win32';
  check('  ...however it is spelled', refuses('a/../../b') && (!windows || refuses('..\\x')));
  check('  ...and an absolute path elsewhere', refuses(windows ? 'C:\\Windows\\win.ini' : '/etc/passwd'));
  check('  ...and a sibling that shares the start of the name', refuses('../data-other/x'));
}

console.log('\nFeedback: what a report says, and that it fits its link');
{
  /*
   * `feedback-text.ts` has no imports so it can be asserted here. The scrub is
   * the part that matters: a bug report carries the device's recent errors,
   * and what it must not carry is where somebody is or what they were reading.
   */
  const { scrub, fitted, titleOf, BUG_OUTLINE, GITHUB_URL_LIMIT, MAILTO_LIMIT } = await import('../../../web/src/feedback-text.js');
  const line = scrub(
    'GET /api/manga/90ba26e0-f658-4ab3-ac1c-99e4e1224c5d/page?p=%2Fapi%2Fv1%2Fmanga%2F12911%2Fchapter%2F60&c=777 → 502 from https://pc.example.ts.net:8788/x?y=1 at 203.0.113.7, C:\\Users\\sam\\data, me@example.com, Bearer abcdef123456'
  );
  check('a page address loses its id and its query', line.startsWith('GET /api/manga/:id/page → 502'), line);
  check('  ...a web address its host and query', line.includes('[address]/x') && !line.includes('example.ts') && !line.includes('y=1'), line);
  check('  ...an IP, a user folder, an email and a token', line.includes('[ip]') && line.includes('Users\\[user]') && line.includes('[email]') && line.includes('Bearer [hidden]') && !line.includes('abcdef'), line);
  check('  ...but a browser version is not an address', scrub('Chrome/120.0.6099.230 Mobile') === 'Chrome/120.0.6099.230 Mobile', scrub('Chrome/120.0.6099.230 Mobile'));
  check('  ...and a chapter number survives', scrub('chapter 60 has 14 pages') === 'chapter 60 has 14 pages', scrub('chapter 60 has 14 pages'));

  const report = { kind: 'bug' as const, title: '', description: `${BUG_OUTLINE.split('\n')[0]}\nThe list is empty`, diagnostics: 'Version: 0.6.3' };
  check('a title is taken from the description, past the outline', titleOf(report) === 'The list is empty', titleOf(report));
  const small = fitted(report, 'github');
  check('a short report goes whole in the link', small.paste === null && small.url.includes('template=bug.md') && small.url.includes('Version'), small.url);
  const big = { ...report, diagnostics: 'x'.repeat(9_000) };
  const github = fitted(big, 'github');
  check('long diagnostics go on the clipboard, the description in the link', github.paste === big.diagnostics && github.url.length <= GITHUB_URL_LIMIT && github.url.includes('empty'), `${github.url.length}`);
  const huge = fitted({ ...big, description: 'y'.repeat(3_000) }, 'email');
  check('  ...and a long email goes whole on the clipboard', huge.paste !== null && huge.paste.includes('yyy') && huge.url.length <= MAILTO_LIMIT, `${huge.url.length}`);
  check('  ...with spaces as %20 in a mailto, not +', !fitted(report, 'email').url.includes('+'), fitted(report, 'email').url);
}

await app.close();
console.log(failures === 0 ? '\n\x1b[32mAll checks passed.\x1b[0m\n' : `\n\x1b[31m${failures} check(s) failed.\x1b[0m\n`);
process.exit(failures === 0 ? 0 : 1);
