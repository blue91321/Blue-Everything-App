/**
 * Builds the Fastify instance without starting it, so tests and the smoke
 * script can drive the real API in-process via `app.inject()`.
 */
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { ZodError } from 'zod';
import { config, corsOrigins } from './config.js';
import { VERSION } from './version.js';
import { authenticate, routePath } from './auth.js';
import { client } from './db/client.js';
import { eventRoutes, registerChangeAnnouncer } from './events.js';
import { attentionRoutes } from './routes/attention.js';
import { connectRoutes } from './routes/connect.js';
import { deviceRoutes } from './routes/devices.js';
import { instanceRoutes } from './instances.js';
import { peerRoutes } from './peers.js';
import { onboardingRoutes } from './onboarding.js';
import { nameRoutes } from './names.js';
import { closingRoutes } from './closing.js';
import { uiTextRoutes } from './ui-text.js';
import { featureRoutes } from './routes/features.js';
import { moduleRoutes } from './routes/modules.js';
import { gameRoutes } from './routes/games.js';
import { restartRoutes } from './routes/restart.js';
import { updateRoutes } from './routes/update.js';
import { configurationRoutes } from './routes/configuration.js';
import { agentStartRoutes } from './routes/agent-start.js';
import { desktopAppRoutes } from './routes/desktop-app.js';
import { desktopIconRoutes } from './routes/desktop-icon.js';
import { agentAliveRoutes } from './routes/agent-alive.js';
import { habitRoutes } from './routes/habits.js';
import { noteRoutes } from './routes/notes.js';
import { nudgeRoutes } from './routes/nudges.js';
import { nudgeKindRoutes } from './nudge-kinds.js';
import { iconRoutes } from './routes/icon.js';
import { settingsRoutes } from './routes/settings.js';
import { soundRoutes } from './routes/sound.js';
import { taskRoutes } from './routes/tasks.js';
import { timeRoutes } from './routes/time.js';
import { featureNotes, isEnabled } from './features.js';
import { registerModules } from './modules.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    trustProxy: config.TRUST_PROXY,
    /*
     * Closing cuts every open connection rather than waiting for them.
     *
     * Fastify runs `onClose` hooks only once in-flight requests have finished,
     * and the event stream never finishes — every open app window holds one for
     * as long as it is open. So `app.close()` waited forever, and the hook that
     * stops Suwayomi never ran: found when the server shut itself down for a
     * missing tray icon, stopped listening, and then sat there with Suwayomi
     * still up. A request cut off on shutdown costs nothing here; the windows
     * reconnect, or show the offline screen, which is the truth.
     */
    forceCloseConnections: true,
  });

  await app.register(cors, { origin: corsOrigins });

  app.addHook('onRequest', authenticate);
  // On the root instance so it sees every route, not just this plugin's.
  registerChangeAnnouncer(app);

  // Annotated because the callback's parameter is inferred as `unknown`, so
  // reading `statusCode` off it is only legal by accident.
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ error: 'invalid request body', issues: error.issues });
    }
    request.log.error(error);
    return reply.code(error.statusCode ?? 500).send({ error: error.message ?? 'internal error' });
  });

  /** Unauthenticated on purpose — it's how you tell the box is up from a phone. */
  app.get('/health', async () => {
    await client.execute('select 1');
    return { ok: true, service: 'blue-everything', version: VERSION, at: Date.now() };
  });

  for (const note of featureNotes) app.log.warn(note);

  /* ---- core: the nudge engine and what feeds it ------------------ */
  await app.register(eventRoutes);
  await app.register(taskRoutes);
  await app.register(nudgeRoutes);
  await app.register(nudgeKindRoutes);
  await app.register(attentionRoutes);
  // Core: what counts as a game decides what may interrupt, which is the engine.
  await app.register(gameRoutes);

  await app.register(deviceRoutes);
  await app.register(instanceRoutes);
  await app.register(peerRoutes);
  await app.register(onboardingRoutes);
  await app.register(nameRoutes);
  await app.register(closingRoutes);
  // Your wording for the app's, from edit mode: core, since every screen reads it.
  await app.register(uiTextRoutes);
  await app.register(connectRoutes);
  await app.register(settingsRoutes);
  /*
   * Registered before anything optional, deliberately. Restarting is the way
   * out of a broken package, so it must not be able to be broken *by* one — see
   * the note in the route.
   */
  await app.register(restartRoutes);
  await app.register(updateRoutes);
  await app.register(configurationRoutes);
  /*
   * Beside it, for the same reason: "the agent has stopped" is a state the app
   * has to be able to fix from inside, and a package must not be able to be the
   * reason it cannot.
   */
  await app.register(agentStartRoutes);
  await app.register(desktopAppRoutes);
  await app.register(agentAliveRoutes);
  /*
   * Core, and beside those two rather than on the Settings screen's own routes:
   * this is part of "set this machine up to run the app", which has to work on
   * an install where something optional is broken — that is when somebody is
   * most likely to be looking for a reliable way back in.
   */
  await app.register(desktopIconRoutes);
  // Core: the one screen that can tell you a feature is off has to work when it is.
  await app.register(featureRoutes);
  /*
   * Core for a sharper version of the same reason: this is the screen that
   * *uninstalls* a package, so it has to work when an installed one is broken.
   * Putting it behind anything a module could break would mean a bad package
   * could stop you removing it.
   */
  await app.register(moduleRoutes);
  // Before the static handler, so the generated manifest wins over the one
  // sitting in dist/ from the build.
  await app.register(iconRoutes);
  /*
   * Core, and unauthenticated for the same reason the icons are: an <audio>
   * element sends no bearer token. The tones belong to popups, which are core —
   * an install with `features/voice` deleted still raises nudges and still makes
   * a noise doing it — so this is not part of the voice feature.
   */
  await app.register(soundRoutes);

  /*
   * Switchable, but not removable: the Dashboard renders habits inline, and the
   * `note` voice command needs somewhere to write. Off means the routes are not
   * mounted and the app hides them; there is no folder to delete.
   */
  if (isEnabled('habits')) await app.register(habitRoutes);
  if (isEnabled('notes')) await app.register(noteRoutes);
  if (isEnabled('time')) await app.register(timeRoutes);

  /*
   * Installed packages come last, after every built-in route is mounted. A
   * module that registers a conflicting path then loses to the app rather than
   * shadowing it — Fastify refuses a duplicate route, and `registerModules`
   * catches that and reports it against the package instead of failing the
   * boot.
   */
  await registerModules(app);

  await registerWebApp(app);

  return app;
}

/**
 * Serve the built PWA from the same origin as the API.
 *
 * Same-origin means no CORS, no configured API host, and a phone that reaches
 * the app and its data over Tailscale through one URL. If the app hasn't been
 * built yet the server still runs headless — the agent doesn't need it.
 */
async function registerWebApp(app: FastifyInstance): Promise<void> {
  const distPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');

  if (!existsSync(distPath)) {
    app.log.warn(`web app not built (${distPath}) — API only. Run: npm run build -w @everything/web`);
    return;
  }

  /*
   * `preCompressed`: the build writes a `.br` and a `.gz` beside each script
   * and page (`web/scripts/precompress.mjs`), and the one the browser accepts
   * is sent. Uncompressed, a phone over a Tailscale relay took about 95s to
   * open after an update (2026-12-05).
   */
  await app.register(fastifyStatic, { root: distPath, preCompressed: true });

  // Single-page app: anything that isn't an API route or a real file is a
  // client-side route, so hand back the shell and let React sort it out.
  app.setNotFoundHandler((request, reply) => {
    if (routePath(request).startsWith('/api/')) {
      return reply.code(404).send({ error: 'no such endpoint' });
    }
    /*
     * A missing *file* is a 404, never the shell. A window open across a
     * rebuild asks for the old build's scripts by name, and answering those
     * with index.html and a 200 was a white screen: the browser will not run
     * HTML as a script, so nothing failed loudly enough to be caught, and the
     * service worker saved the HTML under the script's name as well. A 404 is
     * an error the page can see and reload on. Only extensionless paths are
     * client-side routes.
     */
    const path = request.url.split(/[?#]/)[0] ?? '';
    if (path.startsWith('/assets/') || /\.[A-Za-z0-9]{1,8}$/.test(path)) {
      return reply.code(404).type('text/plain').send('not found');
    }
    return reply.sendFile('index.html');
  });
}
