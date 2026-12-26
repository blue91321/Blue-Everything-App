/**
 * Restarting the app on the PC, from anywhere in it: the button at the foot of
 * Settings → General, and the banner a changed package owes one to.
 *
 * It says when the app last started, and watches for that to change, because
 * "did it restart?" had no answer on screen (2026-12-24): a restart that never
 * ran looked the same as one that had, until something new did not work.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { serverPc, ThePc } from '../../device';
import { useAsync } from '../../useAsync';

/** Asked this often while waiting. */
const EVERY_MS = 2000;
/** Still answering, and never gone, after this long: nothing stopped it. */
const NOT_STOPPED_MS = 60_000;
/** Gone this long: a rebuild and a start take a minute at most, and twice that is not a wait any more. */
const GONE_MS = 4 * 60_000;

type Stage = 'idle' | 'waiting' | 'back' | 'same' | 'gone';

export function useRestart() {
  const status = useAsync(() => api.restart.status(), [], []);
  const [stage, setStage] = useState<Stage>('idle');
  const [problem, setProblem] = useState('');
  /** The start being replaced, and when the restart was asked for. */
  const asked = useRef<{ was: number | undefined; at: number; wentAway: boolean } | null>(null);
  const reload = status.reload;

  const watching = stage === 'waiting' || stage === 'gone';
  useEffect(() => {
    if (!watching) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const run = asked.current;
      if (!run) return;
      let startedAt: number | undefined;
      let answered = true;
      try {
        startedAt = (await api.restart.status()).startedAt;
      } catch {
        answered = false;
      }
      if (over) return;
      const waited = Date.now() - run.at;
      if (!answered) run.wentAway = true;
      if (answered && startedAt !== undefined && startedAt !== run.was) {
        setStage('back');
        reload();
        return;
      }
      if (answered && !run.wentAway && waited > NOT_STOPPED_MS) {
        setStage('same');
        return;
      }
      // Said, and still watched: a slow PC may yet answer.
      if (!answered && waited > GONE_MS) setStage('gone');
      timer = setTimeout(() => void look(), EVERY_MS);
    };
    timer = setTimeout(() => void look(), EVERY_MS);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [watching, reload]);

  function restart() {
    setProblem('');
    asked.current = { was: status.data?.startedAt, at: Date.now(), wentAway: false };
    setStage('waiting');
    /*
     * A dropped connection is no failure: the process answering this is one of
     * the things being stopped. Whether it worked is what the watching finds out.
     */
    api.restart.now().catch((error: Error) => {
      if (error.name === 'ServerUnreachable') return;
      setStage('idle');
      setProblem(error.message);
    });
  }

  return {
    can: status.data?.available === true,
    /** Why not, once the server has answered. */
    cannot: status.data && !status.data.available ? (status.data.reason ?? `Only ${serverPc()} can restart it.`) : null,
    startedAt: status.data?.startedAt,
    busy: watching,
    stage,
    restart,
    /** What to say about it, or nothing. */
    said:
      problem ||
      {
        idle: '',
        waiting: 'Restarting… this takes up to a minute, and this screen notices when it is back.',
        back: 'Restarted.',
        same: `It did not restart. logs\\restart.log on ${serverPc()} says why.`,
        gone: `${ThePc()} has not answered for a few minutes. If this device still has a connection, the app needs starting there by hand: logs\\restart.log says why.`,
      }[stage],
  };
}

const when = (at: number): string =>
  new Date(at).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Always there, at the foot of Settings → General, on the phone as on the PC. Not on a friend's copy. */
export function RestartCard() {
  const { can, cannot, startedAt, busy, said, restart } = useRestart();
  return (
    <div className="card" id="restart-app">
      <div className="row between" style={{ alignItems: 'center', gap: '.6rem' }}>
        <div className="grow">
          <div className="title">Restart the app</div>
          <div className="meta">
            {startedAt ? `Running since ${when(startedAt)}. ` : ''}Stops the app on the PC and starts it again, for when
            something is stuck or has just been updated.
          </div>
        </div>
        <button
          className="btn"
          style={{ flex: 'none' }}
          disabled={!can || busy}
          title={cannot ?? undefined}
          onClick={() => {
            if (confirm('Restart Blue Everything on the PC? It is away for up to a minute, on every device.')) restart();
          }}
        >
          {busy ? 'Restarting…' : 'Restart'}
        </button>
      </div>
      {(said || cannot) && (
        <div className="meta" role="status" style={{ marginTop: 6 }}>
          {said || cannot}
        </div>
      )}
    </div>
  );
}

/**
 * The way out of anything that needs a boot.
 *
 * Its own component with its own request, so that a failure anywhere else on
 * the screen cannot stop it rendering: that is the whole point of the button.
 * It asks the server whether it *can* restart before offering to, because a
 * button that fails when pressed is worse than one that explains why it cannot.
 */
export function RestartBanner({ why }: { why: string }) {
  const { can, cannot, busy, said, restart } = useRestart();
  return (
    <div className="banner">
      <div className="row between" style={{ alignItems: 'center', gap: '.6rem' }}>
        <div className="grow">
          <strong>Restart to apply.</strong> {why}
          {(said || cannot) && (
            <div className="meta" role="status" style={{ marginTop: 4 }}>
              {said || cannot}
            </div>
          )}
        </div>
        <button className="btn primary" style={{ flex: 'none' }} disabled={!can || busy} onClick={restart}>
          {busy ? 'Restarting…' : 'Restart now'}
        </button>
      </div>
    </div>
  );
}
