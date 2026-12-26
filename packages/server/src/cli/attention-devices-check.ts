/**
 * Prove that several agents add up to one person (`attention-devices.ts`).
 *
 *   npm run attention-devices-check -w @everything/server
 *
 * The cases that matter are the ones where getting it wrong lands a nudge
 * mid-match or buzzes the phone while you are sitting in the headset. Runs in
 * memory: no database, no server.
 */
import { attentionReportSchema, isAwayFromPc, type AttentionReport } from '@everything/shared';
import type { FastifyRequest } from 'fastify';
import { combine, echoTo, forgetDevices, FRESH_MS, takeEchoes, type DeviceReport } from '../attention-devices.js';
import { agentOnMachineOf, machineAddress, noteAgent } from '../agent-versions.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
}

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const report = (fields: Partial<AttentionReport> & Pick<AttentionReport, 'state'>): AttentionReport =>
  attentionReportSchema.parse({ reason: fields.state, ...fields });

const pc = (fields: Partial<AttentionReport> & Pick<AttentionReport, 'state'>, ago = 0): DeviceReport => ({
  device: 'pc',
  report: report(fields),
  receivedAt: NOW - ago,
});
const frame = (fields: Partial<AttentionReport> & Pick<AttentionReport, 'state'>, ago = 0): DeviceReport => ({
  device: 'frame',
  report: report({ idleUnknown: true, ...fields }),
  receivedAt: NOW - ago,
});

/* ---- one agent behaves exactly as before ---- */

{
  const only = pc({ state: 'free', idleMs: 20 * MIN });
  const out = combine([only], 'pc', NOW);
  check('one device: its report comes back untouched', out.report === only.report);
  check('one device: nobody else to show a nudge on', out.alsoPresent.length === 0);
  const stale = frame({ state: 'in-game', liveGames: ['game.exe'] }, FRESH_MS + 1000);
  check(
    'a device not heard from in 90s does not count',
    combine([only, stale], 'pc', NOW).report === only.report
  );
}

/* ---- a game anywhere holds nudges ---- */

{
  const entries = [pc({ state: 'in-game', liveGames: ['warframe.x64.exe'], reason: 'warframe.x64.exe running' }), frame({ state: 'free' })];
  const fromFrame = combine(entries, 'frame', NOW).report;
  check('the PC in a game, reported by the idle headset: in-game', fromFrame.state === 'in-game', fromFrame.state);
  check('  and says which game', fromFrame.liveGames.includes('warframe.x64.exe') && fromFrame.reason.includes('warframe'));
  const fromPc = combine(entries, 'pc', NOW).report;
  check('the same moment reported by the PC: in-game', fromPc.state === 'in-game');
}

{
  const entries = [pc({ state: 'free', idleMs: 5000 }), frame({ state: 'in-game', liveGames: ['beatgame.exe'] })];
  check('a game on the headset holds nudges at the PC too', combine(entries, 'pc', NOW).report.state === 'in-game');
}

/* ---- stopping points count where you are ---- */

{
  const ended = frame({ state: 'free', stoppingPoint: { quality: 'prime', reason: 'beatgame.exe just ended' } });
  const out = combine([pc({ state: 'free', idleMs: 4000 }), ended], 'frame', NOW).report;
  check('the headset\'s match ending while the PC idles is a break', out.stoppingPoint?.quality === 'prime');

  const whilePcPlays = combine([pc({ state: 'in-game', liveGames: ['warframe.x64.exe'] }), ended], 'frame', NOW).report;
  check('but not while a game runs on the PC', whilePcPlays.state === 'in-game' && !whilePcPlays.stoppingPoint);

  const videoDone = pc({ state: 'free', stoppingPoint: { quality: 'decent', reason: 'done with vlc.exe' } });
  const laptopWatching = { device: 'laptop', report: report({ state: 'focused', idleMs: 1000 }), receivedAt: NOW };
  const out2 = combine([{ ...videoDone, report: { ...videoDone.report, idleMs: 30_000 } }, laptopWatching], 'pc', NOW).report;
  check(
    'a video ending on one screen is no break while you watch on another',
    out2.state === 'focused' && !out2.stoppingPoint,
    `${out2.state} ${JSON.stringify(out2.stoppingPoint)}`
  );
}

/* ---- away only when every device says so ---- */

{
  const leftPc = pc({ state: 'away', idleMs: 20 * MIN });
  const out = combine([leftPc, frame({ state: 'free' })], 'pc', NOW).report;
  check('away from the PC but in the headset: not away, so no phone', !isAwayFromPc(out), `idle ${out.idleMs}`);
  check('  and the headset says what you are doing', out.state === 'free', out.state);

  const asleep = frame({ state: 'free' }, 3 * MIN);
  check('the headset asleep (not reporting): away, as before', isAwayFromPc(combine([leftPc, asleep], 'pc', NOW).report));

  const both = combine([leftPc, { device: 'laptop', report: report({ state: 'away', idleMs: 16 * MIN }), receivedAt: NOW }], 'pc', NOW).report;
  check('two PCs both left: away', isAwayFromPc(both));
}

/* ---- the device you are at says what you are doing, whoever reports ---- */

{
  const entries = [pc({ state: 'focused', idleMs: 30_000, reason: 'vlc.exe is fullscreen' }), frame({ state: 'free' })];
  const a = combine(entries, 'pc', NOW).report.state;
  const b = combine(entries, 'frame', NOW).report.state;
  check('the same moment reads the same from either device', a === b, `${a} / ${b}`);
  check('  and a device that can say it was touched leads one that cannot', a === 'focused', a);

  const laptop = { device: 'laptop', report: report({ state: 'free', idleMs: 2000 }), receivedAt: NOW };
  const out = combine([pc({ state: 'focused', idleMs: 10 * MIN }), laptop], 'pc', NOW).report;
  check('of two you are at, the one touched last leads', out.state === 'free', out.state);

  const aged = combine([pc({ state: 'free', idleMs: 14 * MIN }, 80_000), frame({ state: 'free' })], 'frame', NOW);
  check('idle time grows with the age of the report', !aged.alsoPresent.includes('pc'), aged.alsoPresent.join());
}

/* ---- shown on every device you are at ---- */

{
  const out = combine([pc({ state: 'free', idleMs: 1000 }), frame({ state: 'free' })], 'pc', NOW);
  check('a nudge the PC is handed is also shown in the headset', out.alsoPresent.join() === 'frame', out.alsoPresent.join());
  const away = combine([pc({ state: 'away', idleMs: 20 * MIN }), frame({ state: 'free' })], 'frame', NOW);
  check('but not on a PC you have left', away.alsoPresent.length === 0, away.alsoPresent.join());

  const gameMode = frame({ state: 'free', cannotShow: true });
  const pcHere = combine([pc({ state: 'free', idleMs: 1000 }), gameMode], 'pc', NOW);
  check('a headset that cannot show a popup is not echoed to', pcHere.alsoPresent.length === 0, pcHere.alsoPresent.join());
  check('  and you are still reachable at the PC', pcHere.reachable);
  const onlyFrame = combine([pc({ state: 'away', idleMs: 20 * MIN }), gameMode], 'frame', NOW);
  check('in the headset in game mode, PC left: unreachable, so the phone', !onlyFrame.reachable && !isAwayFromPc(onlyFrame.report));
  check('one device that cannot show: unreachable', !combine([pc({ state: 'free', cannotShow: true })], 'pc', NOW).reachable);
  check('one device that can: reachable', combine([pc({ state: 'free' })], 'pc', NOW).reachable);

  forgetDevices();
  echoTo(['frame'], ['n1', 'n2'], NOW);
  echoTo(['frame'], ['n2', 'n3'], NOW + 1000);
  check('echoes gather without repeats', takeEchoes('frame', NOW + 2000).join() === 'n1,n2,n3');
  check('and are shown once', takeEchoes('frame', NOW + 3000).length === 0);
  echoTo(['frame'], ['n4'], NOW);
  check('an echo older than two minutes is old news', takeEchoes('frame', NOW + 3 * MIN).length === 0);
}

/* ---- which machine runs which agent, for the download card ---- */

{
  const req = (socket: string, headers: Record<string, string> = {}) =>
    ({ socket: { remoteAddress: socket }, headers }) as unknown as FastifyRequest;
  check('a direct request is known by its address', machineAddress(req('100.64.0.7')) === '100.64.0.7');
  check(
    'one through tailscale serve by the address it forwarded',
    machineAddress(req('127.0.0.1', { 'x-forwarded-for': '100.64.0.9, 10.0.0.1' })) === '100.64.0.9'
  );
  check('the PC itself is loopback', machineAddress(req('::1')) === 'loopback');

  noteAgent(req('127.0.0.1', { 'x-forwarded-for': '100.64.0.9', 'x-everything-agent': '0.6.6; linux' }), NOW);
  const frameBrowser = req('127.0.0.1', { 'x-forwarded-for': '100.64.0.9' });
  const there = agentOnMachineOf(frameBrowser, NOW + 1000);
  check(
    'the browser on the headset sees the agent there, and its version',
    there?.version === '0.6.6' && there.platform === 'linux',
    JSON.stringify(there)
  );
  check('a browser on another machine sees none', agentOnMachineOf(req('100.64.0.3'), NOW + 1000) === null);
  check('an agent not heard from in three minutes is not running', agentOnMachineOf(frameBrowser, NOW + 4 * MIN) === null);
  noteAgent(req('100.64.0.4'), NOW);
  const old = agentOnMachineOf(req('100.64.0.4'), NOW);
  check('an agent from before the header is there, version unknown', old !== null && old.version === null);
}

console.log(failures ? `\n${failures} failed` : '\nAll attention-device checks passed.');
process.exit(failures ? 1 : 0);
