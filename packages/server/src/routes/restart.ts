/**
 * Restarting the app from inside the app.
 *
 * Switching a package on or off, installing one, deleting one — all of them are
 * resolved once at boot, so all of them owe a restart. Until now the only way to
 * take one was the tray icon, which means the answer to "I just deleted
 * something, now what" was "go and find an icon under the `^` arrow".
 *
 * ### This is meant to work when nothing else does
 *
 * The whole point of the button is the case where a package has broken
 * something: the screen it lives on may be the only working part of the app.
 * So this route is deliberately the least clever thing here —
 *
 *   - **registered in core, before any package loads**, so a package that
 *     throws on import cannot take it down with it;
 *   - it reads no database, no settings and no manifest, so nothing it depends
 *     on can be the thing that is broken;
 *   - it answers *before* the restart happens rather than trying to report the
 *     outcome, because the process it is reporting on is about to be killed.
 *
 * It hands off to `scripts/restart.ps1`, which already exists for the tray and
 * already handles the part that matters: the sequencing has to outlive the
 * process that asked for it, since stopping the server means stopping whoever
 * is running this line.
 */
import { existsSync } from 'node:fs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isGuest } from '../config.js';
import { launchScript } from '../launch-script.js';
import { restartScript } from '../paths.js';

/** When this process began. A different one is the only proof a restart happened. */
const startedAt = Date.now();

/**
 * This PC, or any device signed in to your copy (2026-12-24), as managing
 * people is (`instances.ts`). It was this PC only, which left somebody away from
 * it opening its desktop over remote control to right-click a tray icon.
 *
 * It takes no path, parameter or code from the request: what it can do is what
 * the tray's Restart does, and the worst of it is a minute away. Updating and
 * switching packages stay this PC's. Never a friend's copy, whose restart
 * would be the host's; nor a copy's key, a linked server's, or the browser
 * extension's token, which are not a person at a screen.
 */
export function mayRestart(request: Pick<FastifyRequest, 'isLocal' | 'deviceId' | 'deviceKind'>, guest = isGuest): boolean {
  if (guest) return false;
  if (request.isLocal) return true;
  return request.deviceId !== null && !['instance', 'peer', 'extension'].includes(request.deviceKind ?? 'instance');
}

/** Why it cannot be done here, or null. */
function refusal(request: FastifyRequest): string | null {
  if (!mayRestart(request)) return 'the app can only be restarted from its own PC or a device signed in to it';
  if (process.platform !== 'win32') return 'restarting from the app is for Windows; restart it the way it was started';
  if (!existsSync(restartScript)) return 'scripts/restart.ps1 is missing: use the tray icon instead';
  return null;
}

export async function restartRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Can this install restart itself, and does it owe one?
   *
   * Answered separately from doing it so the button can be *absent* rather than
   * failing when pressed — the same reasoning that disables "Check for updates"
   * with a reason instead of offering one that cannot work.
   */
  app.get('/api/restart', async (request) => ({
    available: refusal(request) === null,
    reason: refusal(request),
    startedAt,
    local: request.isLocal,
    /** Named so the screen can tell you what to run if the script is missing. */
    script: request.isLocal ? restartScript : null,
  }));

  app.post('/api/restart', async (request, reply) => {
    const no = refusal(request);
    if (no) return reply.code(mayRestart(request) ? 500 : 403).send({ error: no });

    /*
     * `cmd /c start /b`, and that form is not optional — it is the one arrangement
     * that satisfies both requirements here, measured when the tray menu shipped
     * doing nothing at all:
     *
     *   spawn('powershell.exe')                  runs, dies with its parent
     *   ...plus detached: true                   never runs at all
     *   cmd /c start /b "" powershell.exe ...    runs, and outlives us
     *
     * The child *must* outlive its parent, because restarting stops this very
     * process. But `detached: true` on Windows means DETACHED_PROCESS, and
     * powershell needs a console host — with none it exits instantly without
     * running a line. `start` has the command processor create the process and
     * cmd then exits, so what runs belongs to nobody and has a console of its own.
     */
    /*
     * The output goes to a log, through **PowerShell's own `*>>`** rather than a
     * `>>` on the cmd line. `start /b` hands the new process cmd's handles, and
     * cmd's are `ignore` here — so a shell redirect there creates the file and
     * captures nothing. This is written down in CLAUDE.md about the tray menu,
     * and this route shipped with `stdio: 'ignore'` and no logging anyway: the
     * first restart failed, left the app stopped, and produced not one line
     * anywhere. A broken launch and an unpressed button looked identical.
     */
    // The recipe, and how the paths reach PowerShell, are `launch-script.ts`.
    launchScript(restartScript, {}, 'restart.log', (error) => app.log.error(error, 'restart failed to launch'));

    app.log.info(`restart requested from the app (${request.isLocal ? 'this PC' : `device ${request.deviceId}`})`);

    /*
     * Answered immediately. The restart takes a few seconds and this process is
     * one of the things being stopped, so waiting to confirm would mean the
     * connection dying mid-reply — which the browser reports as a failed request
     * and reads as the button not having worked.
     */
    return { ok: true, restarting: true };
  });
}
