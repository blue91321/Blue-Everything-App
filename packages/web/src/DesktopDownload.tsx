/**
 * Download Blue Everything Desktop (Windows) or Blue Everything for Linux from
 * this server, offered only where it means something (2026-11-29):
 *
 * - **to a machine that can run it**, as this browser says it is: Windows, or
 *   Linux (a Steam Frame or Deck too). A phone, an iPad, a Mac or a
 *   Chromebook is offered nothing, since there is nothing for it to run;
 * - **that does not already run this version.** The server says what runs on
 *   the machine this browser is on (`here`, from the agent's own requests;
 *   `agent-versions.ts`): nothing, an older version, which is offered as an
 *   update, or this one, which is offered nothing. The PC running the server
 *   has the full app and is never offered it.
 *
 * See `routes/desktop-app.ts` for where the file comes from and why the
 * download goes through a ticket. Falls back to the GitHub releases page when
 * this server cannot get it.
 */
import { useState, type ReactNode } from 'react';
import { api } from './api';
import { useAsync } from './useAsync';
import { DESKTOP_APP_URL } from './desktop-app';

type Kind = 'windows' | 'linux';

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`;

const NAME: Record<Kind, string> = { windows: 'Blue Everything Desktop', linux: 'Blue Everything for Linux' };

/**
 * Which download this browser's machine can run, or null. Client hints first
 * (Chromium says its platform outright), then the user agent: a phone or a
 * Chromebook says Linux in it too, so those are ruled out before Linux is
 * believed.
 */
export function downloadableHere(): Kind | null {
  const hints = (navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }).userAgentData;
  if (hints?.mobile) return null;
  const platform = hints?.platform?.toLowerCase();
  if (platform) return platform === 'windows' ? 'windows' : platform === 'linux' ? 'linux' : null;
  const agent = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|CrOS|Mobile/i.test(agent)) return null;
  if (/Windows NT/i.test(agent)) return 'windows';
  if (/Linux|X11/i.test(agent)) return 'linux';
  return null;
}

export function DesktopDownload({
  label,
  only,
  lead,
  card = false,
}: {
  /** The button's words, when not "Download …". */
  label?: string;
  /** Offer it only for this platform: voice's screen, since voice is Windows-only. */
  only?: Kind;
  /** Drawn before the button, and only with it, so a sentence leading into it never dangles. */
  lead?: ReactNode;
  /** As Settings → Devices shows it: its own section, saying what it is for. */
  card?: boolean;
}) {
  const info = useAsync(() => api.desktopApp.get(), [], ['devices']);
  const [state, setState] = useState<'idle' | 'getting' | 'started'>('idle');
  const [problem, setProblem] = useState('');

  const kind = downloadableHere();
  const data = info.data;
  if (!data || !kind || (only && kind !== only)) return null;
  // A server older than the Linux download can hand out only Windows'.
  if (kind === 'linux' && !data.downloads) return null;
  // A server too old to say what this machine runs: the card, which claims to know, stays away.
  if (card && !data.here) return null;
  if (data.here?.hostPc) return null;
  const running = data.here?.agent ?? null;
  if (running && running.version === data.version) return null;
  const update = running !== null;
  const file = data.downloads?.[kind] ?? { ready: data.ready, bytes: data.bytes };

  const download = async () => {
    setProblem('');
    setState('getting');
    try {
      const { url } = await api.desktopApp.ticket(kind);
      // A navigation to an attachment downloads it and leaves this page where it is.
      window.location.href = url;
      setState('started');
      info.reload();
    } catch (error) {
      setProblem((error as Error).message);
      setState('idle');
    }
  };

  const button = (
    <span className="desktop-download">
      {lead}
      <button className="btn" disabled={state === 'getting'} onClick={() => void download()}>
        {state === 'getting'
          ? file.ready
            ? 'Starting…'
            : 'Getting it from GitHub…'
          : `${update ? `Update ${NAME[kind]} to ${data.version}` : (label ?? `Download ${NAME[kind]}`)}${file.bytes ? ` (${mb(file.bytes)})` : ''}`}
      </button>
      {state === 'started' && (
        <span className="meta">
          {' '}
          {kind === 'windows'
            ? update
              ? 'Downloading. Stop the one running (its tray icon, Stop), unzip this over it, and open Blue Everything Desktop.cmd.'
              : 'Downloading. Unzip it and open Blue Everything Desktop.cmd.'
            : update
              ? 'Downloading. Run sh blue-everything.sh stop, unpack this over the old folder, and run sh blue-everything.sh.'
              : 'Downloading. Unpack it and run sh blue-everything.sh in a terminal there.'}
        </span>
      )}
      {problem && (
        <span className="meta warn">
          {' '}
          {problem}{' '}
          <a href={data.releases ?? DESKTOP_APP_URL} target="_blank" rel="noreferrer">
            Releases on GitHub
          </a>
        </span>
      )}
    </span>
  );

  if (!card) return button;

  return (
    <section>
      <h2>
        {NAME[kind]}
        {kind === 'linux' && ' (experimental)'}
      </h2>
      <div className="card">
        {kind === 'linux' && <div className="meta">New, and not yet tried on many machines, so some of it may not work.</div>}
        <div className="meta">
          {update ? (
            <>
              This device runs {NAME[kind]} {running.version ?? 'from an older release'}, and this is {data.version}.
            </>
          ) : kind === 'windows' ? (
            <>
              Optional: the app works in a browser and on a phone without it. On this PC it adds popups over games,
              noticing when a match ends, and voice, which need it running in the background. Unzip it, open{' '}
              <code>Blue Everything Desktop.cmd</code>, and sign it in with a code from <strong>Sign in another device</strong>{' '}
              below.
            </>
          ) : (
            <>
              Optional: the app works in this browser without it. On this machine (a Steam Frame or Deck too) it
              notices the games played here, so reminders wait for the end of a match, and shows them as desktop
              notifications. Unpack it, run <code>sh blue-everything.sh</code> in a terminal there, and sign it in with
              a code from <strong>Sign in another device</strong> below. Voice is Windows-only for now.
            </>
          )}
        </div>
        <div style={{ marginTop: 8 }}>{button}</div>
      </div>
    </section>
  );
}
