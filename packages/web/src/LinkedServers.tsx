/**
 * Linked servers: another person's own Blue Everything, on their PC, linked
 * with this one on purpose over Tailscale. The server side is `peers.ts`; what
 * is shared is the manga package's (its Local collection, chapter catalogue
 * and ratings), read on Manga → Browse.
 *
 * One component for both places it appears (2026-11-29), as `NotifyKinds` is,
 * so the two cannot disagree: Settings → People shows it compact, and Manga →
 * More → Sharing shows it `guided`, as numbered steps, because everything
 * shared today is manga's and that is where somebody goes looking. The steps
 * are mostly about Tailscale, which is the hard part and which the app cannot
 * do for anyone: each side shares its PC with the other's tailnet in the admin
 * console. What the app can tell, it ticks by itself: whether this server is
 * published, whether it reaches theirs (`problem`, `theirs`), and whether
 * theirs has reached it (`seenAt`, its key's last use).
 *
 * One side makes a link code and sends it; the other pastes it into this same
 * card on their own server. Each side then chooses what it shares, and either
 * can unlink.
 */
import { Fragment, useState, type ReactNode } from 'react';
import { api, type PeerLink, type PeerShare } from './api';
import { Toggle } from './controls';
import { useAsync } from './useAsync';

const SHARES: Array<{ key: keyof PeerShare; label: string; theirs: string; hint: string }> = [
  {
    key: 'collection',
    label: 'My Local collection, to read',
    theirs: 'their Local collection',
    hint: 'The series kept in your Local collection, and their pages. They read them on Browse, as a preview: nothing is marked read.',
  },
  { key: 'copy', label: 'Copying from it', theirs: 'copying from it', hint: 'They may keep a copy of a series in their own Local collection, so it reads when your PC is off.' },
  {
    key: 'catalogue',
    label: 'The chapter catalogue',
    theirs: 'their chapter catalogue',
    hint: 'Which sources have which series, and how many chapters each copy has. Spares both of you asking the sites.',
  },
  { key: 'ratings', label: 'My ratings', theirs: 'their ratings', hint: "What you rated each series, shown on a series' page. Off unless you choose." },
];

const when = (at: number) => new Date(at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const LOOKS_LIKE_CODE = (text: string) => /^https:\/\/[^\s#]+\/?#link=[A-Za-z0-9_-]{20,}$/.test(text) || /^http:\/\/127\.0\.0\.1:\d+\/?#link=/.test(text);
const MACHINES = 'https://login.tailscale.com/admin/machines';

export function LinkedServers({
  manga,
  guided = false,
  onRead,
  hidden,
}: {
  /** The manga package is running, so there is something to share. */
  manga: boolean;
  /** As numbered steps, for Manga → More → Sharing. */
  guided?: boolean;
  /** Open a linked server's Local collection in Browse. Only where Browse is a tap away. */
  onRead?: (linkId: string) => void;
  /**
   * Manga's switches for series on hidden shelves, each drawn under what it
   * qualifies, and only while that is shared. The collection's covers the
   * chapter catalogue too, so it moves there when the collection is not shared.
   */
  hidden?: { collection: ReactNode; ratings: ReactNode };
}) {
  const peers = useAsync(() => api.peers.list(), [], ['all']);
  const [pasted, setPasted] = useState('');
  const [code, setCode] = useState<{ link: string; expiresAt: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  /** Which half of step 3 is open: making the code or pasting one. */
  const [way, setWay] = useState<'make' | 'paste' | null>(null);
  /** The guide under existing links, folded until wanted. */
  const [another, setAnother] = useState(false);

  async function run(key: string, what: () => Promise<unknown>) {
    setProblem('');
    setBusy(key);
    try {
      await what();
      peers.reload();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (peers.loading) return guided ? <p className="empty">loading…</p> : null;
  if (peers.error) {
    // A friend's copy on somebody else's PC: links are the host's (`isOwner` in `peers.ts`).
    if (/only your own devices/.test(peers.error.message)) {
      return guided ? (
        <div className="card">
          <h3>Sharing with another server</h3>
          <p className="meta">
            This Blue Everything is a copy on somebody else's PC, so it cannot be linked with another server. Whoever runs the PC links theirs.
          </p>
        </div>
      ) : null;
    }
    return <div className="banner">Could not list linked servers: {peers.error.message}. A server older than this screen needs a restart.</div>;
  }
  const data = peers.data!;
  const looksLikeCode = LOOKS_LIKE_CODE(pasted.trim());

  const makeCode = () =>
    void run('code', async () => {
      setCode(await api.peers.code());
      setCopied(false);
    });

  const link = () =>
    void run('link', async () => {
      await api.peers.link(pasted.trim());
      setPasted('');
      setWay(null);
      setAnother(false);
    });

  /* ---- the pieces both layouts use ---- */

  const maker = (
    <>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={busy !== null || !data.own} onClick={makeCode}>
          {busy === 'code' ? '…' : code ? 'Make another code' : 'Make a link code'}
        </button>
        {data.codes > 0 && (
          <button className="btn subtle" disabled={busy !== null} onClick={() => void run('forget', async () => (await api.peers.forgetCodes(), setCode(null)))}>
            Cancel {data.codes === 1 ? 'the unused code' : `${data.codes} unused codes`}
          </button>
        )}
      </div>
      {code && (
        <div className="card flash" style={{ marginTop: 8 }}>
          <p className="meta" style={{ wordBreak: 'break-all' }}>
            {code.link}
          </p>
          <div className="row" style={{ gap: 8 }}>
            <button
              className="btn primary"
              onClick={() =>
                navigator.clipboard
                  ?.writeText(code.link)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="meta">
            Send it to them (a message on Discord is fine: it works once, and only for a server their PC can reach). They paste it into Manga → More →
            Sharing, or Settings → People, on <em>their</em> Blue Everything. It works until {when(code.expiresAt)}.
          </p>
        </div>
      )}
    </>
  );

  const paster = (
    <>
      <form
        className="row"
        style={{ gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (looksLikeCode) link();
        }}
      >
        <input
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder="paste a link code from their server"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="A link code from another server"
          style={{ flex: 1, minWidth: 0 }}
        />
        <button className="btn primary" disabled={busy !== null || !looksLikeCode || !data.own}>
          {busy === 'link' ? 'Linking…' : 'Link'}
        </button>
      </form>
      {pasted.trim() !== '' && !looksLikeCode && <p className="meta urgent">A link code starts https:// and has #link= in it.</p>}
    </>
  );

  /** Whether this server reaches theirs, and theirs this one: what step 2 was for. */
  const reach = (l: PeerLink) => {
    const youOk = l.theirs !== null && !l.problem;
    const theyOk = typeof l.seenAt === 'number';
    return (
      <div className="link-reach">
        <div className={`link-check${youOk ? ' ok' : l.problem ? ' bad' : ''}`}>
          <span className="link-check-mark" aria-hidden>
            {youOk ? '✓' : l.problem ? '✕' : '…'}
          </span>
          <div>
            <div>Your server can reach theirs</div>
            <div className="meta">
              {youOk
                ? `Last asked ${when(l.theirs!.at)}.`
                : l.problem
                  ? `Asking it: ${l.problem}. Usually their PC is not shared with your tailnet yet: they share it with you in Tailscale (Machines, ⋯, Share).`
                  : 'Not asked yet. Press Ask it again.'}
            </div>
          </div>
        </div>
        {l.seenAt !== undefined && (
          <div className={`link-check${theyOk ? ' ok' : ''}`}>
            <span className="link-check-mark" aria-hidden>
              {theyOk ? '✓' : '…'}
            </span>
            <div>
              <div>Their server can reach yours</div>
              <div className="meta">
                {theyOk
                  ? `It last asked ${when(l.seenAt!)}.`
                  : 'Not yet. Their server asks once it is linked, and again whenever their screen is open. If it stays like this, your PC is not shared with their tailnet: share it with them in Tailscale (Machines, ⋯, Share).'}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const row = (l: PeerLink) => {
    const theirs = l.theirs ? SHARES.filter((s) => l.theirs!.share[s.key]) : [];
    return (
      <div className="card" key={l.id}>
        <div className="row between" style={{ alignItems: 'baseline', gap: 8 }}>
          <strong>{l.name}</strong>
          <span className={l.problem ? 'meta urgent' : 'meta'}>{l.problem ? 'not answering' : l.theirs ? 'linked' : 'linked, not reached yet'}</span>
        </div>
        <p className="meta" style={{ wordBreak: 'break-all' }}>
          {l.url} · linked {when(l.linkedAt)}
        </p>
        {reach(l)}
        {manga && (
          <>
            <div className="link-shares">
              <div className="link-shares-head">What you share with {l.name}</div>
              {SHARES.map((s) => {
                const needsReading = s.key === 'copy' && !l.share.collection;
                const row = (
                  <div key={s.key} className={`link-share${l.share[s.key] ? '' : ' off'}`}>
                    <div className="grow">
                      <div>{s.label}</div>
                      <div className="meta">
                        {needsReading ? 'Needs your Local collection shared to read first.' : s.hint}
                        {!hidden && s.key !== 'copy' && ' Hidden shelves stay out unless you include them, on Manga → More → Sharing.'}
                      </div>
                    </div>
                    <Toggle
                      on={l.share[s.key]}
                      disabled={busy !== null || needsReading}
                      label={`${s.label}, with ${l.name}`}
                      onChange={(on) => void run(`s:${l.id}`, () => api.peers.share(l.id, { [s.key]: on }))}
                    />
                  </div>
                );
                const under =
                  s.key === 'ratings' && l.share.ratings
                    ? hidden?.ratings
                    : l.share[s.key] && (s.key === 'collection' || (s.key === 'catalogue' && !l.share.collection))
                      ? hidden?.collection
                      : null;
                return under ? [row, <Fragment key={`${s.key}-hidden`}>{under}</Fragment>] : row;
              })}
            </div>
            <p className="meta" style={{ marginTop: 8 }}>
              <strong>What {l.name} shares with you</strong>:{' '}
              {l.theirs ? theirs.map((s) => s.theirs).join(', ') || 'nothing yet' : 'not known until your server reaches theirs'}.
              {l.theirs?.share.ratings && " Their ratings show on a series' page, beside your friends'."}
            </p>
          </>
        )}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {manga && l.theirs?.share.collection && (
            onRead ? (
              <button className="btn primary" onClick={() => onRead(l.id)}>
                Read their Local collection
              </button>
            ) : (
              <span className="meta" style={{ alignSelf: 'center' }}>
                Read it on Manga → Browse → Browse from.
              </span>
            )
          )}
          <button className="btn" disabled={busy !== null} onClick={() => void run(`c:${l.id}`, () => api.peers.check(l.id))}>
            {busy === `c:${l.id}` ? 'Asking…' : 'Ask it again'}
          </button>
          <button
            className="btn danger"
            disabled={busy !== null}
            onClick={() => {
              if (!window.confirm(`Unlink ${l.name}'s server? Its key here stops working at once, and theirs is told to forget this one. Linking again takes a new code.`)) return;
              void run(`u:${l.id}`, () => api.peers.unlink(l.id));
            }}
          >
            {busy === `u:${l.id}` ? 'Unlinking…' : 'Unlink'}
          </button>
        </div>
      </div>
    );
  };

  const never = (
    <p className="meta">
      A linked server's key reaches only what servers share, read-only, and only what you switch on. Never your tasks, notes, vault, settings or Suwayomi.
      Either of you can unlink at any time.
    </p>
  );

  /* ---- Settings → People: compact ---- */

  if (!guided) {
    return (
      <>
        <div className="card">
          <h3>Linked servers</h3>
          <p className="meta">
            For a friend who runs their own Blue Everything on their own PC. Linking lets the two servers read each other's Local collection, and share the
            chapter catalogue and, if you choose, ratings. Only over Tailscale: each of you shares your machine with the other's tailnet, and nothing is
            opened to the internet.{manga && ' Manga → More → Sharing walks through it a step at a time.'}
          </p>
          {never}
          {!data.own && (
            <p className="banner">
              Tailscale is not publishing this server, so no other server could reach it. Turn on <code>tailscale serve</code> first (Devices → Add a
              device says how).
            </p>
          )}
          <div style={{ marginTop: 8 }}>{maker}</div>
          <div style={{ marginTop: 12 }}>{paster}</div>
          {problem && <p className="banner">{problem}</p>}
        </div>
        {data.links.length === 0 ? <p className="empty">No linked servers.</p> : data.links.map(row)}
      </>
    );
  }

  /* ---- Manga → More → Sharing: the steps ---- */

  const steps = (
    <ol className="link-steps">
      <li className={`link-step${data.own ? ' done' : ''}`}>
        <span className="link-step-mark" aria-hidden>
          {data.own ? '✓' : '1'}
        </span>
        <div>
          <h4>Put this server on Tailscale</h4>
          {data.own ? (
            <p className="meta" style={{ wordBreak: 'break-all' }}>
              Done: it is at {data.own}.
            </p>
          ) : (
            <p className="meta">
              Tailscale is not publishing this server yet, so no other server could reach it. On the PC, Settings → Devices → Add a device says how to turn
              on <code>tailscale serve</code>. Your friend does the same on theirs.
            </p>
          )}
        </div>
      </li>

      <li className="link-step">
        <span className="link-step-mark" aria-hidden>
          2
        </span>
        <div>
          <h4>Share your PCs with each other in Tailscale</h4>
          <p className="meta">
            Each of you, in Tailscale's admin console:{' '}
            <a href={MACHINES} target="_blank" rel="noreferrer">
              Machines
            </a>
            , the ⋯ beside the PC that runs Blue Everything, <strong>Share</strong>, then send the invite to the other, who accepts it. Your PC then shows
            in their list of machines.
          </p>
          <p className="meta">
            Both ways matters: your share lets their server reach yours, theirs lets yours reach theirs. Sharing one machine shares nothing else on your
            tailnet, and nothing is opened to the internet. The app cannot do this part for you; it checks it once you are linked.
          </p>
        </div>
      </li>

      <li className="link-step">
        <span className="link-step-mark" aria-hidden>
          3
        </span>
        <div>
          <h4>One of you makes a code, the other pastes it</h4>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className={`btn${way === 'make' ? ' primary' : ''}`} aria-pressed={way === 'make'} onClick={() => setWay(way === 'make' ? null : 'make')}>
              I'll make the code
            </button>
            <button className={`btn${way === 'paste' ? ' primary' : ''}`} aria-pressed={way === 'paste'} onClick={() => setWay(way === 'paste' ? null : 'paste')}>
              They sent me a code
            </button>
          </div>
          {way === 'make' && (
            <div className="link-way">
              <p className="meta">Make one and send it to them. It works once, for a day.</p>
              {maker}
            </div>
          )}
          {way === 'paste' && (
            <div className="link-way">
              <p className="meta">
                Paste it here, not into a browser. Not sure step 2 worked? Open the code in a browser first: if any Blue Everything page loads at all,
                your PC can reach theirs.
              </p>
              {paster}
            </div>
          )}
          {!data.own && way !== null && <p className="meta urgent">Step 1 first: without it, neither half works.</p>}
        </div>
      </li>

      <li className="link-step">
        <span className="link-step-mark" aria-hidden>
          4
        </span>
        <div>
          <h4>Check it works both ways, and choose what you share</h4>
          <p className="meta">
            Once linked, the server shows up here with two checks, which tick by themselves, and a switch for each thing you share. Your Local collection,
            copying and the chapter catalogue start on; your ratings start off.
          </p>
        </div>
      </li>
    </ol>
  );

  return (
    <>
      <div className="card">
        <h3>Sharing with a friend's server</h3>
        <p className="meta">
          For a friend who runs their own Blue Everything on their own PC. Linked, you can read each other's Local collection, copy series from it, share
          the chapter catalogue and, if you choose, ratings.
        </p>
        {never}
        {data.links.length === 0 && steps}
        {problem && <p className="banner">{problem}</p>}
      </div>

      {data.links.length > 0 && (
        <>
          <h3 className="link-list-head">Linked servers</h3>
          {data.links.map(row)}
          <details className="group" open={another} onToggle={(e) => setAnother((e.currentTarget as HTMLDetailsElement).open)}>
            <summary>Link another server</summary>
            <div className="card">{steps}</div>
          </details>
        </>
      )}
    </>
  );
}
