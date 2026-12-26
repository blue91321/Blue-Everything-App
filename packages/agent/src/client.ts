/**
 * The agent's only link to the server: HTTP with a bearer token.
 *
 * Deliberately has no access to the database. The agent is a network client
 * exactly like the phone will be, which is what keeps the server free to move
 * to another machine later.
 */
import type { AttentionReport, DeliverableNudge, VoiceAgentReport, VoiceHeard } from '@everything/shared';
import { readFileSync } from 'node:fs';
import { agentConfig } from './config.js';

/**
 * Sent on every request as `x-everything-agent: <version>; <platform>`, so
 * the server knows which machine already runs which version, and the app
 * offers the desktop download only to a machine that lacks it or has an older
 * one (server: `agent-versions.ts`). Read from the package, as `version.ts` is.
 */
const AGENT_HEADER = `${(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version}; ${
  process.platform === 'win32' ? 'windows' : process.platform
}`;
/**
 * The shape of `/api/voice/config`.
 *
 * Declared here, in core, rather than in the voice feature that consumes it —
 * this is the client that fetches it, and `features/voice/` can be deleted.
 * Core must not reach into a folder that may be absent, even for a type.
 */
/** The executables the server says are games. */
export interface WatchedGames {
  version: string;
  /** Names the agent would not otherwise know. */
  exes: string[];
  /** Names it knows and must stop treating as games. Absent on an older server. */
  off?: string[];
}

export interface VoiceConfig {
  enabled: boolean;
  wakeWord: string;
  requireKnownSpeaker: boolean;
  speakerThreshold: number;
  voiceprint: number[] | null;
  vocabulary: string[];
  /**
   * Words that keep being heard as the wake word but are not it.
   *
   * Optional so an older server — which sends no such field — is read as "none"
   * rather than crashing the agent, the same treatment every other field added
   * to this payload has had.
   */
  wakeDecoys?: string[];
  /** Other ways the wake word comes out when you say it, which count as it. */
  wakeAlikes?: string[];
  /** The literal phrase words, for the can-this-be-heard check. */
  checkWords?: string[];
  version: string;
  /** Device name to listen on; null follows the Windows default. */
  inputDevice?: string | null;
  /** Where the popup goes, and what face it wears. Passed straight through. */
  overlayPlacement?: string;
  overlayScreen?: string | null;
  overlayAvatar?: string;
  avatarVersion?: number;
  /** While in the future, report what is heard instead of acting on it. */
  testUntil?: number;
  /** While in the future, collect wake-word samples instead of obeying them. */
  enrolUntil?: number;
  /** How long to reopen after a miss. Read by the voice feature, not used here. */
  retryMs?: number;
  /**
   * System-wide key combinations, or null for unset.
   *
   * Sent whether or not voice is switched on, because one of them is how you
   * switch it on — the agent registers them from the same config either way.
   */
  toggleHotkey?: string | null;
  listenHotkey?: string | null;
  /**
   * Whether the listen shortcut works while voice is off.
   *
   * Sent whatever `enabled` says, for the same reason the combinations
   * themselves are: the whole point is the case where voice is off.
   */
  listenHotkeyWhileOff?: boolean;
  /** How long to keep listening after answering. 0 switches follow-ups off. */
  followUpMs?: number;
}

export interface AttentionResponse {
  moment: string | null;
  deliver: DeliverableNudge[];
  /**
   * Whether popups should make a noise.
   *
   * Rides on the heartbeat rather than the voice config because popups are core
   * — an install with `features/voice` deleted still raises nudges, and this is
   * the only request the agent always makes. Optional, because a server older
   * than the column sends nothing and silence-by-accident would be the wrong
   * default for a setting that is on.
   */
  soundEnabled?: boolean;
  /** How loud the app's tones are, 0 to 100. Absent from an older server. */
  soundVolume?: number;
  /**
   * The app's accent colour, as `#rrggbb`.
   *
   * On the heartbeat rather than the voice config because the popup is core:
   * an install with the voice package deleted still raises nudges through it,
   * and this is the only request the agent always makes — the same reasoning
   * `soundEnabled` rides on.
   *
   * Optional, so a server older than this leaves the overlay on the default
   * rather than being handed nothing and drawing in black.
   */
  accentHex?: string;
  /**
   * Whether to watch for games at all, and a hash of which ones.
   *
   * Optional: a server older than the Games screen sends neither, and the agent
   * must then behave exactly as it did — detecting, with the shipped list.
   */
  gameDetectionEnabled?: boolean;
  /**
   * Whether to look at the screen at all: the window in front and the process
   * list. Absent from an older server, which means yes, as it always did.
   */
  noticeActivity?: boolean;
  gamesVersion?: string;
  /**
   * Which tone each moment gets, by name. Empty or absent means the default.
   *
   * Sent as names rather than resolved definitions because the palette lives
   * here, in the only process that can make a noise — the server storing tone
   * *shapes* would be a second copy of something that is already arithmetic.
   */
  tones?: Partial<Record<string, string>>;
}

/**
 * What voice asks of the microphone. Everything a command does on the PC (keys,
 * a website, a media key, a game) is a blueprint's, done by the blueprints half
 * of the agent before the answer comes back.
 */
export type VoiceAction = { do: 'pause'; untilMs: number | null } | { do: 'cancel' };

/** What the server did with something it was told was said. */
export interface VoiceOutcome {
  outcome:
    /** A blueprint ran; `say` is what it did. */
    | 'ran'
    /** A blueprint matched and could not do it; `say` is why. */
    | 'failed'
    | 'paused'
    | 'cancelled'
    | 'ambiguous'
    /** Several commands in one sentence, joined by "and". See `steps`. */
    | 'chained'
    | 'no-match'
    | 'wrong-speaker'
    | 'disabled';
  text: string;
  /** Human-readable summary — what the overlay will show. */
  say?: string;
  action?: VoiceAction;
  /**
   * The parts of a `chained` outcome, in the order they were said.
   *
   * Each is an ordinary outcome and may carry its own `action`, so the agent
   * runs them in turn rather than looking for a flattened list of instructions.
   * Absent on everything else.
   */
  steps?: VoiceOutcome[];
  choices?: { id: string; label: string }[];
  /** Whether this command lets the microphone stay open afterwards. */
  allowFollowUp?: boolean;
}

export class ServerUnreachable extends Error {}

export class ServerClient {
  // Plain fields, not constructor parameter properties: plain Node strips
  // types but cannot rewrite those, and the Linux app runs on plain Node.
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(baseUrl = agentConfig.serverUrl, token = agentConfig.token) {
    this.baseUrl = baseUrl;
    this.token = token;
  }

  private async request<T>(path: string, init: RequestInit = {}, timeoutMs = 5000): Promise<T> {
    const method = init.method ?? 'GET';

    // Fastify rejects a request that declares JSON but sends nothing (415), so
    // action endpoints that take no payload still need an empty object.
    const body = init.body ?? (method === 'GET' ? undefined : '{}');

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        body,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          // Omitted entirely when empty: a local server trusts loopback, and an
          // empty `Bearer ` would be treated as a bad token rather than none.
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
          'x-everything-agent': AGENT_HEADER,
          ...init.headers,
        },
        // The PC sleeps and the server restarts; a hung socket must not wedge
        // the poll loop. Long-polling endpoints pass their own, longer budget.
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      throw new ServerUnreachable(cause instanceof Error ? cause.message : 'network error');
    }

    if (response.status === 401) {
      throw new Error('server rejected the token — pair this device again');
    }
    if (!response.ok) {
      throw new Error(`${init.method ?? 'GET'} ${path} failed: ${response.status} ${await response.text()}`);
    }

    return (await response.json()) as T;
  }

  /**
   * A request to a package's own route, for a package's agent half.
   *
   * The blueprints half asks for its hotkeys and key presses this way. Methods
   * named for each feature (`postPresence`, `voiceAgentReport`) are older; a
   * package that is deletable has no business adding one to core each time.
   */
  send<T>(path: string, init: RequestInit = {}, timeoutMs = 5000): Promise<T> {
    return this.request<T>(path, init, timeoutMs);
  }

  report(payload: AttentionReport): Promise<AttentionResponse> {
    return this.request<AttentionResponse>('/api/attention', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** What closing the app's window should do, and what needs the background. See `closing.ts`. */
  closing(side: 'host' | 'desktop'): Promise<{ mode: 'keep' | 'quit'; noticeShown: boolean; keeps: string[] }> {
    return this.request(`/api/closing?side=${side}`, {}, 5000);
  }

  /** Friends' copies on this PC, for the tray's menu. Only the host answers; see `instances.ts`. */
  people(): Promise<{ people: Array<{ name: string; displayName: string | null; running: boolean }> }> {
    return this.request('/api/people', {}, 4000);
  }

  startCopy(name: string): Promise<unknown> {
    return this.request(`/api/people/${encodeURIComponent(name)}/start`, { method: 'POST' }, 60_000);
  }

  stopCopy(name: string): Promise<unknown> {
    return this.request(`/api/people/${encodeURIComponent(name)}/stop`, { method: 'POST' }, 30_000);
  }

  /** Still here, with the tray icon — see `agent-watch.ts` on the server. */
  alive(): Promise<unknown> {
    return this.request('/api/agent/alive', { method: 'POST' });
  }

  acknowledge(nudgeId: string): Promise<unknown> {
    return this.request(`/api/nudges/${nudgeId}/ack`, { method: 'POST' });
  }

  /**
   * A friends snapshot for a provider only this PC can see.
   *
   * Lives on the core client rather than inside the integrations feature for
   * the same reason `voiceAgentReport` does: this class owns the token, the
   * base URL and the unreachable-server handling, and a feature opening its own
   * connection would have to reimplement all three slightly differently.
   */
  postPresence(report: {
    provider: string;
    clientRunning: boolean;
    friends: unknown[];
    error?: string;
  }): Promise<unknown> {
    return this.request('/api/integrations/presence', {
      method: 'POST',
      body: JSON.stringify(report),
    });
  }

  /** Wake word, phrase vocabulary and the enrolled voiceprint. */
  voiceConfig(): Promise<VoiceConfig> {
    return this.request<VoiceConfig>('/api/voice/config');
  }

  /**
   * The executables the server counts as games.
   *
   * Fetched only when the version on the heartbeat has moved, so the ordinary
   * cost of this is nothing at all.
   */
  watchedGames(): Promise<WatchedGames> {
    return this.request<WatchedGames>('/api/games/watching');
  }

  /**
   * Flip voice on or off, for the hotkey.
   *
   * The server owns the flip rather than this reading the value and writing the
   * opposite back: two presses in quick succession would otherwise both read
   * the same "before", and the second would undo nothing.
   */
  voiceToggle(enabled?: boolean): Promise<{ enabled: boolean }> {
    // A target rather than a flip when the agent knows what you can see — see the route.
    return this.request('/api/voice/toggle', {
      method: 'POST',
      body: JSON.stringify(enabled === undefined ? {} : { enabled }),
    });
  }

  /**
   * Say what the microphone is doing, and get back what to do next — wake word,
   * chosen device, and whether a listening test is running. One round trip
   * rather than a status POST plus a config GET.
   */
  voiceAgentReport(status: VoiceAgentReport): Promise<Partial<VoiceConfig> & { testUntil: number; version: number }> {
    // The server may hold this open for `waitMs`, so the socket budget has to
    // exceed it or every long poll would abort as a timeout.
    return this.request(
      '/api/voice/agent',
      { method: 'POST', body: JSON.stringify(status) },
      (status.waitMs ?? 0) + 5000
    );
  }

  /** Report something heard during a test. Never acted on — see the route. */
  voiceHeard(event: VoiceHeard): Promise<unknown> {
    return this.request('/api/voice/heard', { method: 'POST', body: JSON.stringify(event) });
  }

  /** Only used by `voice-try`, to report which habit a phrase would reach. */
  habits(): Promise<{ id: string; name: string; active: number; voicePhrases: string[] }[]> {
    return this.request('/api/habits');
  }

  /**
   * A transcript, never audio. The recording is destroyed in the agent as soon
   * as it has been turned into text — there is deliberately no endpoint that
   * would accept it.
   */
  voiceCommand(payload: { text: string; speakerScore: number | null; manual?: boolean }): Promise<VoiceOutcome> {
    return this.request<VoiceOutcome>('/api/voice/command', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Run a specific command, after the overlay resolved a disambiguation. */
  runVoiceCommand(id: string, text = ''): Promise<VoiceOutcome> {
    return this.request<VoiceOutcome>(`/api/voice/command/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  }

  /** Live voice state, as the Voice screen sees it. Used by the CLIs. */
  voiceStatus(): Promise<{
    enabled: boolean;
    agentRunning: boolean;
    listening: boolean;
    enrolling: boolean;
    enrolSamples: number;
    enrolAgreement: number | null;
  }> {
    return this.request('/api/voice/status');
  }

  startEnrol(): Promise<{ enrolUntil: number }> {
    return this.request('/api/voice/enrol/start', { method: 'POST' });
  }

  stopEnrol(): Promise<unknown> {
    return this.request('/api/voice/enrol/stop', { method: 'POST' });
  }

  /** The avatar picture. Bytes, not JSON — the only such call here. */
  async avatarImage(): Promise<Buffer> {
    const response = await fetch(`${this.baseUrl}/api/voice/avatar`, {
      headers: this.token ? { authorization: `Bearer ${this.token}` } : {},
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`avatar fetch failed: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  enrolVoice(voiceprint: number[], samples: number): Promise<{ ok: boolean; dimensions: number }> {
    return this.request('/api/voice/enrol', {
      method: 'POST',
      body: JSON.stringify({ voiceprint, samples }),
    });
  }

  health(): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('/health');
  }
}
