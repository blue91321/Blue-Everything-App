/**
 * Single-user auth: this machine is trusted, everything else needs a token.
 *
 * There are no accounts and no login flow, because there is exactly one person.
 * What this protects against is everything *else* on the tailnet — a tailnet is
 * a private network, not a trusted one, and the moment this server moves to a
 * VPS the distinction stops being academic.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { eq, isNull, and } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db } from './db/client.js';
import { devices } from './db/schema.js';
import { config, isGuest } from './config.js';
import { noteAgent } from './agent-versions.js';

/** The only routes an `instance` key opens: what one copy asks of the host. */
export const INSTANCE_PREFIXES = ['/api/manga/host/', '/api/host/'];
/** The only routes a linked server's key opens, and how often. Kept here rather than imported from `peers.ts`, which imports this file. */
export const PEER_PREFIX = '/api/peer/';
export const PEER_LINK_PATH = '/api/peer/link';
export const PEER_PER_MINUTE = 300;

/** Requests this minute, per linked server's key. */
const peerBudget = new Map<string, { at: number; count: number }>();
function peerWithinBudget(deviceId: string): boolean {
  const now = Date.now();
  const window = peerBudget.get(deviceId);
  if (!window || now - window.at > 60_000) {
    peerBudget.set(deviceId, { at: now, count: 1 });
    return true;
  }
  window.count += 1;
  return window.count <= PEER_PER_MINUTE;
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

declare module 'fastify' {
  interface FastifyRequest {
    deviceId: string | null;
    deviceKind: string | null;
    /** True when the caller is a browser on this very machine. */
    isLocal: boolean;
  }
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Headers any reverse proxy adds. Their presence means this is not a direct call. */
const FORWARDED_HEADERS = ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'forwarded'] as const;

/**
 * Was this request addressed to loopback, or to a public name?
 *
 * `tailscale serve` terminates TLS and proxies to 127.0.0.1, so a request from
 * anywhere on the tailnet arrives on a loopback socket. The socket address
 * alone would therefore hand full access to the whole tailnet. What it cannot
 * fake is the Host header: a proxied request still carries the name the caller
 * asked for, `desktop-xxx.ts.net`, not `127.0.0.1`.
 */
function addressedToLoopback(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  // Strip the port; keep IPv6 brackets, which are part of the host form.
  const host = hostHeader.trim().toLowerCase().replace(/:\d+$/, '');
  return LOOPBACK_HOSTS.has(host);
}

/**
 * Is this request from a browser or process on this same PC?
 *
 * Deliberately reads the raw socket address, never `request.ip`, because
 * `request.ip` honours X-Forwarded-For when trustProxy is on — and a header
 * anyone can set must never grant trust.
 *
 * The Origin check is what stops a malicious web page from quietly POSTing to
 * http://127.0.0.1:8787 in the background while you read it. Such a request
 * carries `Origin: https://evil.example`, which will not match this server's
 * own host, so it is refused. That also covers DNS rebinding, where the
 * attacker's name resolves to 127.0.0.1 but the Origin still gives it away.
 */
export function isTrustedLocal(request: FastifyRequest): boolean {
  // Behind a reverse proxy every request arrives from loopback, so the whole
  // signal is meaningless and local trust has to be off.
  if (config.TRUST_PROXY) return false;

  // A guest copy is somebody else's, so being on this PC proves nothing to it:
  // every request shows a token, yours included. Plan A, "Blue Everything for
  // friends". It also keeps every local-only route, which is every one that
  // runs something on this machine, out of a guest's reach.
  if (isGuest) return false;

  const address = request.socket.remoteAddress ?? '';
  if (!LOOPBACK.has(address)) return false;

  // A proxy in front of us — `tailscale serve` above all — makes every caller
  // look local. Both of these must hold, or the entire tailnet gets in without
  // a token.
  if (FORWARDED_HEADERS.some((header) => request.headers[header])) return false;
  if (!addressedToLoopback(request.headers.host)) return false;

  // Browsers send this on cross-site requests; if it's there, believe it.
  const site = request.headers['sec-fetch-site'];
  if (typeof site === 'string' && site !== 'same-origin' && site !== 'none') return false;

  const origin = request.headers.origin;
  if (!origin) return true; // curl, the agent, a same-origin navigation

  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

/**
 * The path a request is *for*: the pattern of the route the router matched
 * (`/api/tasks/:id`), or for no route the path decoded as the router decodes it.
 * **Every decision about which routes a rule covers is made on this, never on
 * `request.url`.**
 *
 * `request.url` is the path as sent, and the router decodes it before matching:
 * `/%61pi/tasks` is routed to `/api/tasks`, while `'/%61pi/tasks'.startsWith('/api/')`
 * is false. Deciding on the raw URL let any caller on the tailnet read and write
 * the whole API with no token at all, the vault's extension-only rule with it.
 * Found on 2026-11-11 by sending the spellings a router might normalise
 * (`smoke` sends them still). The matched pattern cannot be spelled two ways.
 */
export function routePath(request: FastifyRequest): string {
  const matched = request.routeOptions?.url;
  if (matched) return matched;
  const raw = request.url.split(/[?#]/)[0] ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  request.deviceId = null;
  request.deviceKind = null;
  request.isLocal = false;

  // Only the API is protected. The PWA's shell — HTML, JS, icons — has to load
  // before there's anywhere to type a token, and it carries no data of its own;
  // everything it displays comes from an authenticated /api call.
  const path = routePath(request);
  if (!path.startsWith('/api/')) return;
  // A sign-in link's code, or a hand-off code typed into a new device: the code
  // is the credential, swapped for a token once (`instances.ts`). The only
  // route that answers without a token, on every copy.
  if (request.method === 'POST' && path === '/api/invite/redeem') return;
  // A link code from another person's server: the code is the credential, and
  // the route is held to a few tries a minute (`peers.ts`).
  if (request.method === 'POST' && path === PEER_LINK_PATH) return;
  if (!config.AUTH_REQUIRED) {
    request.isLocal = true;
    return;
  }

  const header = request.headers.authorization;

  if (!header?.startsWith('Bearer ')) {
    // No token offered. On this machine that's fine — requiring you to paste
    // a token into a browser on the same PC that's running the server protects
    // nothing and is the single biggest piece of friction in the app.
    if (isTrustedLocal(request)) {
      request.isLocal = true;
      request.deviceKind = 'local';
      return;
    }
    return reply.code(401).send({ error: 'missing bearer token' });
  }

  const presented = hashToken(header.slice('Bearer '.length).trim());
  const candidates = await db.select().from(devices).where(isNull(devices.revokedAt));
  const device = candidates.find((d) => constantTimeEquals(d.tokenHash, presented));

  if (!device) {
    return reply.code(401).send({ error: 'unknown or revoked device' });
  }

  /*
   * A guest copy's key to the host: it may ask the host's Suwayomi to wake
   * and pass on a request for a source, and reach nothing else. Without this
   * it would be a full device token for your copy held in a folder another
   * copy can read.
   */
  if (device.kind === 'instance' && !INSTANCE_PREFIXES.some((p) => path.startsWith(p))) {
    return reply.code(403).send({ error: "a copy's key reaches only what copies share" });
  }

  /*
   * Another person's server, linked on purpose (`peers.ts`): its key reaches
   * what servers share and nothing else, at a bounded rate. Never local, even
   * when `peer-check` runs both servers on one PC.
   */
  if (device.kind === 'peer') {
    if (!path.startsWith(PEER_PREFIX)) return reply.code(403).send({ error: "a linked server's key reaches only what servers share" });
    if (!peerWithinBudget(device.id)) return reply.code(429).send({ error: 'too many requests; slow down' });
    request.deviceId = device.id;
    request.deviceKind = device.kind;
    request.isLocal = false;
    db.update(devices).set({ lastSeenAt: Date.now() }).where(eq(devices.id, device.id)).catch(() => {});
    return;
  }

  request.deviceId = device.id;
  request.deviceKind = device.kind;
  request.isLocal = isTrustedLocal(request);
  // Which machine runs which agent, for the download card and nothing else.
  if (device.kind === 'windows-agent') noteAgent(request);

  // Fire-and-forget: a failed heartbeat write must never fail the request.
  db.update(devices)
    .set({ lastSeenAt: Date.now() })
    .where(and(eq(devices.id, device.id)))
    .catch(() => {});
}
