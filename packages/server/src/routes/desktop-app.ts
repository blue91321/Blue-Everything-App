/**
 * Blue Everything Desktop, and Blue Everything for Linux, downloaded from the
 * app itself.
 *
 * Each is a file beside each release on GitHub (`scripts/package-desktop.mjs`,
 * `--linux` for the second). This serves the same file from the server, so a
 * friend on another PC, or your own headset, gets it from Settings → Devices
 * rather than from a page they have never heard of. Two places it can come
 * from, in order:
 *
 *   1. **Built here**: `dist/release/BlueEverything-Desktop-<version>.zip` or
 *      `BlueEverything-Linux-<version>.tar.gz`, which `npm run desktop-zip`
 *      and `npm run linux-zip` write. How a git clone has one before any
 *      release does.
 *   2. **The release on GitHub** for this version, fetched once, checked
 *      against the release's SHA256SUMS.txt, and kept in the same place.
 *      Asked for only when somebody presses Download.
 *
 * Fetching is the server's own HTTP, not a shell, so it is the same in Docker.
 *
 * **The file goes out through a ticket.** A browser download is a navigation,
 * which sends no bearer token, and the API needs one. So a signed-in device
 * asks for a ticket (`POST /api/desktop-app/ticket`) and the browser then
 * downloads `/download/desktop-app?ticket=…`, outside `/api/` like the icons.
 * A ticket lasts two minutes and names which file. Nothing in either is
 * private (it is the public release), but an open route would hand 60MB to
 * anything on the tailnet that asked.
 *
 * **Which to offer is the browser's to say** (by its own platform) and **this
 * route says whether that machine already has it** (`here`): the agent on the
 * machine the request came from, and its version (`agent-versions.ts`), or
 * that this is the PC running the server, which has the full app.
 */
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { repoRoot } from '../paths.js';
import { VERSION } from '../version.js';
import { agentOnMachineOf } from '../agent-versions.js';

const RELEASES = 'https://github.com/blue91321/Blue-Everything-App/releases';
const folder = resolve(repoRoot, 'dist', 'release');
const TICKET_MS = 2 * 60_000;

type Kind = 'windows' | 'linux';

const KINDS: Record<Kind, { fileName: string; contentType: string; looksRight: (body: Buffer) => boolean; name: string }> = {
  windows: {
    fileName: `BlueEverything-Desktop-${VERSION}.zip`,
    contentType: 'application/zip',
    // A zip starts PK; anything else is an error page, not something to hand out.
    looksRight: (body) => body[0] === 0x50 && body[1] === 0x4b,
    name: 'desktop app',
  },
  linux: {
    fileName: `BlueEverything-Linux-${VERSION}.tar.gz`,
    contentType: 'application/gzip',
    // gzip's magic number.
    looksRight: (body) => body[0] === 0x1f && body[1] === 0x8b,
    name: 'Linux app',
  },
};

const isKind = (value: unknown): value is Kind => value === 'windows' || value === 'linux';
const pathOf = (kind: Kind) => resolve(folder, KINDS[kind].fileName);

const tickets = new Map<string, { until: number; kind: Kind }>();

function have(kind: Kind): { bytes: number } | null {
  try {
    const path = pathOf(kind);
    return existsSync(path) ? { bytes: statSync(path).size } : null;
  } catch {
    return null;
  }
}

/** This version's file from its GitHub release, into `dist/release`. One at a time per kind. */
const fetching = new Map<Kind, Promise<void>>();
function fetchFromRelease(kind: Kind): Promise<void> {
  const already = fetching.get(kind);
  if (already) return already;
  const { fileName, looksRight, name } = KINDS[kind];
  const path = pathOf(kind);
  const job = (async () => {
    const url = `${RELEASES}/download/v${VERSION}/${fileName}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
    if (response.status === 404) {
      throw new Error(`Version ${VERSION} has no ${name} on GitHub yet. It is added to each release from now on.`);
    }
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length < 1024 || !looksRight(body)) throw new Error(`GitHub sent something that is not the ${name}`);
    /*
     * And it must be the file the release says it is: its SHA256SUMS.txt, the
     * file `update.ps1` checks an update against. This is code somebody's
     * machine will run, so a download that does not match is never handed out.
     */
    const sums = await fetch(`${RELEASES}/download/v${VERSION}/SHA256SUMS.txt`, { signal: AbortSignal.timeout(60_000) });
    if (!sums.ok) throw new Error(`Version ${VERSION}'s release has no checksums to check the ${name} against (${sums.status})`);
    const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const want = new RegExp(`^([0-9a-f]{64})\\s+\\*?${escaped}\\s*$`, 'im').exec(await sums.text())?.[1]?.toLowerCase();
    if (!want || createHash('sha256').update(body).digest('hex') !== want) {
      throw new Error(`The ${name} from GitHub did not match its release's checksum, so it was not kept`);
    }
    mkdirSync(folder, { recursive: true });
    await writeFile(`${path}.part`, body);
    renameSync(`${path}.part`, path);
  })().finally(() => {
    fetching.delete(kind);
    rmSync(`${path}.part`, { force: true });
  });
  fetching.set(kind, job);
  return job;
}

export async function desktopAppRoutes(app: FastifyInstance): Promise<void> {
  /**
   * What can be downloaded from here now and how big, and what the machine
   * asking already runs: the PC with the server on it (`hostPc`), or an agent
   * and its version, or nothing.
   */
  app.get('/api/desktop-app', async (request) => {
    const downloads = Object.fromEntries(
      (Object.keys(KINDS) as Kind[]).map((kind) => {
        const file = have(kind);
        return [kind, { ready: file !== null, bytes: file?.bytes ?? null }];
      })
    ) as Record<Kind, { ready: boolean; bytes: number | null }>;
    return {
      version: VERSION,
      releases: `${RELEASES}/latest`,
      downloads,
      // Kept for a PWA older than this server: the Windows file's.
      ready: downloads.windows.ready,
      bytes: downloads.windows.bytes,
      here: { hostPc: request.isLocal, agent: agentOnMachineOf(request) },
    };
  });

  /** A short-lived link for the browser to download one with, fetching it first if need be. */
  app.post('/api/desktop-app/ticket', async (request, reply) => {
    if (request.deviceKind === 'instance') return reply.code(403).send({ error: 'not for a copy' });
    const asked = (request.body as { kind?: unknown } | undefined)?.kind;
    if (asked !== undefined && !isKind(asked)) return reply.code(400).send({ error: 'kind is windows or linux' });
    // No kind is an older PWA, which only ever offered Windows'.
    const kind: Kind = isKind(asked) ? asked : 'windows';
    if (!have(kind)) {
      try {
        await fetchFromRelease(kind);
      } catch (error) {
        return reply.code(502).send({ error: error instanceof Error ? error.message : 'could not get it', releases: `${RELEASES}/latest` });
      }
    }
    const now = Date.now();
    for (const [key, ticket] of tickets) if (ticket.until < now) tickets.delete(key);
    const ticket = randomBytes(18).toString('base64url');
    tickets.set(ticket, { until: now + TICKET_MS, kind });
    return { url: `/download/desktop-app?ticket=${ticket}`, bytes: have(kind)?.bytes ?? null };
  });

  app.get('/download/desktop-app', async (request, reply) => {
    const { ticket } = request.query as { ticket?: string };
    const held = ticket ? tickets.get(ticket) : undefined;
    if (!held || held.until < Date.now()) return reply.code(403).type('text/plain').send('This download link has expired. Press Download in the app again.');
    const file = have(held.kind);
    if (!file) return reply.code(404).type('text/plain').send('It is not here any more. Press Download in the app again.');
    const { fileName, contentType } = KINDS[held.kind];
    return reply
      .header('content-type', contentType)
      .header('content-length', String(file.bytes))
      .header('content-disposition', `attachment; filename="${fileName}"`)
      .send(createReadStream(pathOf(held.kind)));
  });
}
