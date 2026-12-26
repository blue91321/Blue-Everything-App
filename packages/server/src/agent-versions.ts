/**
 * Which machine runs which agent, at which version (2026-11-29).
 *
 * For one thing only: whether Settings → Devices offers the desktop download
 * to the browser looking at it. A machine that already runs this version of
 * Blue Everything Desktop (or for Linux) is not offered it again; one running
 * an older version is offered the update.
 *
 * A browser and an agent are known to be on one machine by the address their
 * requests come from: a tailnet address, which is one per machine. Through
 * `tailscale serve` every request arrives on loopback, so the address is the
 * first `X-Forwarded-For`, which Tailscale's proxy sets. **A header anyone can
 * set, and that is acceptable here only because all it decides is whether a
 * download button is drawn.** It must never decide anything that grants or
 * refuses: trust is `isTrustedLocal`'s, which never reads it.
 *
 * Kept in memory, from the agent's own header (`x-everything-agent:
 * <version>; <platform>`, `client.ts`). An agent from before the header sends
 * none, which reads as "an older version".
 */
import type { FastifyRequest } from 'fastify';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** The machine a request came from, as well as can be told. Display only; see above. */
export function machineAddress(request: FastifyRequest): string {
  const socket = request.socket.remoteAddress ?? '';
  if (!LOOPBACK.has(socket)) return socket.replace(/^::ffff:/, '');
  const forwarded = request.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first ? first.replace(/^::ffff:/, '') : 'loopback';
}

interface SeenAgent {
  version: string | null;
  platform: string | null;
  at: number;
}

const seen = new Map<string, SeenAgent>();

/** An agent's request, from `authenticate`: where it is, and what it says it is. */
export function noteAgent(request: FastifyRequest, now = Date.now()): void {
  const header = request.headers['x-everything-agent'];
  const said = /^(\d+\.\d+\.\d+)(?:;\s*([a-z0-9]+))?/i.exec(typeof header === 'string' ? header : '');
  seen.set(machineAddress(request), { version: said?.[1] ?? null, platform: said?.[2]?.toLowerCase() ?? null, at: now });
}

/** How recently an agent must have asked anything to count as running: past its slowest beat (30s) and the 20s check-in. */
const RUNNING_MS = 3 * 60_000;

/** The agent running on the machine this request came from, if one is. */
export function agentOnMachineOf(request: FastifyRequest, now = Date.now()): { version: string | null; platform: string | null } | null {
  const agent = seen.get(machineAddress(request));
  return agent && now - agent.at <= RUNNING_MS ? { version: agent.version, platform: agent.platform } : null;
}
