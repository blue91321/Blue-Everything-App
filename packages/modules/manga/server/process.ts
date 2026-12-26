/**
 * Running Suwayomi so you do not have to.
 *
 * ### Why it is still a separate process, and always will be
 *
 * Tachiyomi extensions are **Android APKs** — compiled bytecode against the
 * Android framework — and Suwayomi runs them through an Android compatibility
 * layer it implements on the JVM. Reimplementing that in Node is the hardest
 * part of Suwayomi, not a detail. And the artifact is 166MB for the bare jar,
 * 320MB with a bundled JRE, against a repo whose own rule keeps 150MB of voice
 * models out of git.
 *
 * So it cannot live *inside* the package. What it can do is stop being
 * something you launch by hand, which is what this file is for.
 *
 * ### On demand by default, and that default is argued for
 *
 * A JVM running Suwayomi sits in the 150–250MB range this repo rejected
 * Electron over, and voice's 198MB is described here as "uncomfortable". Paying
 * that all day for something used in bursts is not a trade this app makes
 * anywhere else — so `on-demand` starts it when something needs a source and
 * stops it after `IDLE_STOP_MS` unused. The sweep already falls back to
 * MangaUpdates when no source answers, so a stopped Suwayomi degrades to the old
 * behaviour rather than to an error.
 *
 * `always` is offered beside it because the trade genuinely goes the other way
 * for somebody who reads every day: it starts shortly after the app and never
 * idle-stops, so opening a chapter costs nothing instead of six seconds. The
 * setting exists because neither answer is right for everybody, not because the
 * default was a guess.
 *
 * **The honest cost is the startup.** A JVM plus extension loading is seconds,
 * not milliseconds — nothing like the 0.2s that made push-to-talk affordable for
 * voice. So this never pretends to be instant: `ensureRunning` reports that it
 * is starting, and the screen says so.
 *
 * ### Spawning is the opposite of the tray's case, deliberately
 *
 * `tray.ts` goes out of its way to make its children *outlive* the agent, via
 * `cmd /c start /b`, because `stop.ps1` kills the process that launched them.
 * Here the requirement is reversed: Suwayomi must die with the app. A child that
 * survived would leave an orphaned JVM holding port 4567, and the next start
 * would fail against a server nobody owns.
 *
 * So it is a plain `spawn` with this process as the parent, plus an `onClose`
 * hook and `stop()` on the way down.
 *
 * **`onClose` only covers a clean shutdown, and Stop is not one.** `stop.ps1`
 * force-kills the server, so no hook runs and the JVM carried on with nothing
 * on screen saying so — the tray icon gone, Suwayomi still live. `stop.ps1`
 * therefore stops it too, by command line: a Java or CEF helper process naming
 * this checkout and "suwayomi", which is the JVM (its `rootDir` is under our data folder) and its
 * CEF helpers, and never a Suwayomi somebody runs themselves from elsewhere.
 * `restart.ps1` passes `-KeepSuwayomi`, since the icon is back within seconds
 * and the server adopts the JVM rather than paying most of a minute to start
 * another.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, createWriteStream, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { config, dataDir, isGuest, readHostKey } from '@everything/server/module-api';
import { SuwayomiAdapter } from './suwayomi.js';
import type { SuwayomiMode } from './sources.js';

/** Stop it after this long with nothing asking it anything. */
export const IDLE_STOP_MS = 15 * 60_000;

/** How long to wait for the JVM and its extensions before giving up. */
export const START_TIMEOUT_MS = 90_000;

/**
 * Where "Set up manga" puts Java and Suwayomi — inside the install, so nothing
 * lands anywhere else on the machine. See `setup.ts`.
 */
export const RUNTIME_DIR = join(dataDir, 'suwayomi-runtime');

/** The Java runtime setup downloaded, if this install has one. */
export function bundledJava(): string | null {
  // `java`, never `jre`: a java.home ending in `jre` makes Suwayomi skip its own classes — see setup.ts.
  const exe = join(RUNTIME_DIR, 'java', 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  return existsSync(exe) ? exe : null;
}

/**
 * What to start Suwayomi with: the bundled Java's labeled copy when the
 * launcher made one (`Blue Everything Manga.exe`, so Task Manager says whose
 * 700MB it is: see `node-runtime.ps1`), else the bundled Java, else one on PATH.
 * The copy sits in the same folder, so it is the same Java.
 */
export function javaToStart(): string {
  const java = bundledJava();
  if (!java) return 'java';
  const labeled = join(dirname(java), 'Blue Everything Manga.exe');
  return process.platform === 'win32' && existsSync(labeled) ? labeled : java;
}

/**
 * Suwayomi's temporary files, inside the app's data rather than the system's,
 * with the parts that only grow cleared each time the app starts it.
 *
 * Nothing ever cleared them, and on this PC they had reached 6.5GB: 6.2GB of
 * it `Tachidesk/manga-cache`, its own copy of every chapter page it had
 * served (25,283 files), which the app's page cache already keeps the useful
 * part of; the rest a `tachidesk_network_cache…` folder per launch, never
 * reused. Those go. `thumbnails` stays: it is the covers, and clearing it
 * would fetch nine hundred of them from the sites again after every start.
 *
 * Only here, when the app is about to launch its own Suwayomi — nothing is
 * answering on the port, so nothing is using them, and an adopted Suwayomi is
 * never launched, so its files are never touched. **Each entry on its own:**
 * deleting the folder in one go stopped at the first locked file and removed
 * nothing at all.
 */
function suwayomiTemp(): string {
  const dir = join(dataDir, 'suwayomi', 'tmp');
  mkdirSync(dir, { recursive: true });
  const doomed = [
    join(dir, 'Tachidesk', 'manga-cache'),
    ...readdirSync(dir)
      .filter((name) => ['tachidesk_network_cache', 'jna-', 'zstd-kmp'].some((prefix) => name.startsWith(prefix)))
      .map((name) => join(dir, name)),
  ];
  for (const path of doomed) {
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 2 });
    } catch {
      // Something still holds a file in it: left for the next start.
    }
  }
  return dir;
}

/** Everything Suwayomi printed, launch by launch. The card shows its end. */
export function suwayomiLogPath(): string {
  const dir = join(dataDir, 'logs');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'suwayomi.log');
}

/** Past this the log is put aside at the next start (`suwayomi.prev.log`), as the app's own is. It had reached 68MB. */
export const LOG_KEEP_BYTES = 10 * 1024 * 1024;

/** Puts a log that has grown past `limit` aside, keeping one. One still in use is left for next time. */
export function rollLog(path: string, limit = LOG_KEEP_BYTES): boolean {
  try {
    if (!existsSync(path) || statSync(path).size <= limit) return false;
    renameSync(path, path.replace(/\.log$/, '.prev.log'));
    return true;
  } catch {
    return false;
  }
}

/** The last lines of a log, reading only its end: the whole of it was read, with the server waiting. */
export function lastLines(path: string, count: number, bytes = 256 * 1024): string[] {
  const size = statSync(path).size;
  const from = Math.max(0, size - bytes);
  const body = Buffer.alloc(size - from);
  const file = openSync(path, 'r');
  let got = 0;
  try {
    got = readSync(file, body, 0, body.length, from);
  } finally {
    closeSync(file);
  }
  const lines = body.subarray(0, got).toString('utf8').split(/\r?\n/);
  // Started partway through a line.
  if (from > 0) lines.shift();
  return lines.slice(-count);
}

/**
 * What went wrong, in words that say what to do.
 *
 * "Suwayomi exited (1)" sent somebody to a log to find a Java class-file
 * version number. The failures that happen in practice are few and each has
 * one fix, so they are recognised here and the rest falls back to the exit
 * code — with the log a click away on the card either way.
 */
export function explainFailure(said: string, code: number | null): string {
  if (/UnsupportedClassVersionError/.test(said)) {
    const has = /recognizes class file versions up to (\d+)/.exec(said);
    const java = has ? ` (the one installed is Java ${Number(has[1]) - 44})` : '';
    return `The Java on this PC is too old for Suwayomi, which needs Java 21${java}. Press "Set up manga" and the app downloads its own copy into its folder — nothing else on the PC changes.`;
  }
  if (/Invalid or corrupt jarfile|Unable to access jarfile/.test(said)) {
    return 'That file is not the Suwayomi program. The .msi and .zip downloads are installers — press "Set up manga" instead, and the app fetches the right one.';
  }
  if (/Address already in use|BindException/.test(said)) {
    return 'Something else is using Suwayomi\'s port (4567). Close the other copy of Suwayomi, then press Start now.';
  }
  if (/OutOfMemoryError/.test(said)) {
    return 'Suwayomi ran out of memory. Close some programs and press Start now.';
  }
  return `Suwayomi stopped as it started (exit code ${code ?? 'unknown'}). The log below says why.`;
}

/** How often to ask whether it has finished starting. */
const POLL_MS = 1_000;

/**
 * How long a `running` claim is believed without asking again.
 *
 * `ensureRunning` is called by every route that needs a source, so verifying on
 * each one would put a round trip in front of every chapter list. A few seconds
 * is short enough that a dead JVM is noticed on the next thing you tap, and
 * long enough that a burst of requests costs one check.
 */
const TRUST_MS = 5_000;

/* ------------------------------------------------------------------ *
 * Who owns the JVM
 * ------------------------------------------------------------------ *
 *
 * More than one server can be running against this checkout at a time, and that
 * is ordinary rather than exotic: `npm run smoke` builds a whole app, the dev
 * server is a second one, and any diagnostic that boots the server is a third.
 * Each of them loads this package, finds Suwayomi already answering on 4567 and
 * adopts it — which is right, since spawning a second JVM into an occupied port
 * only produces one that cannot bind.
 *
 * What was wrong is what happened next. `onClose` stops Suwayomi so a surviving
 * child cannot hold the port with nobody owning it, and an adopted process was
 * stopped by that rule exactly like a spawned one. So **running the test suite
 * killed the running app's Suwayomi**, mid-use, and the app went on reporting it
 * as running. That is not hypothetical: it is how this was found.
 *
 * Ownership is therefore written down rather than assumed. The server that
 * started it — or adopted it while nobody else had a claim — records itself
 * here, and everyone else may *use* that JVM and must not stop it.
 *
 * On disk rather than in memory because the whole point is that the other
 * claimant is a different process. A claim whose pid is gone is stale and free
 * to take, which is what makes this survive a force-killed restart: the old
 * server's claim dies with it, and the new one adopts and takes over.
 */
interface Claim {
  pid: number;
  port: number;
  at: number;
}

function claimFile(): string {
  const dir = join(dataDir, 'suwayomi');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'owner.json');
}

/** Whether a process is still there. Signal 0 tests without sending anything. */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means it exists and belongs to somebody else, which is still alive.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readClaim(): Claim | null {
  try {
    const raw = JSON.parse(readFileSync(claimFile(), 'utf8')) as Partial<Claim>;
    if (typeof raw.pid !== 'number' || typeof raw.port !== 'number') return null;
    return { pid: raw.pid, port: raw.port, at: typeof raw.at === 'number' ? raw.at : 0 };
  } catch {
    // No file, or one written by a half-finished write. Either way: unclaimed.
    return null;
  }
}

/**
 * Take the claim if it is free, and say whether we hold it.
 *
 * Free means nobody has claimed it, the claimant is gone, or the claimant is
 * us. Anything else and another live server is managing that JVM.
 */
function claimOwnership(port: number): boolean {
  const held = readClaim();
  if (held && held.pid !== process.pid && pidAlive(held.pid)) return false;
  try {
    writeFileSync(claimFile(), JSON.stringify({ pid: process.pid, port, at: Date.now() } satisfies Claim));
    return true;
  } catch {
    // An unwritable data folder should not stop manga working; it only means
    // this server cannot prove ownership, so it will not stop the JVM either.
    return false;
  }
}

/** Do we hold the claim right now? */
function ownsSuwayomi(): boolean {
  const held = readClaim();
  return held !== null && held.pid === process.pid;
}

/** Give it up, so the next server may take it. Only ever our own. */
function releaseOwnership(): void {
  if (!ownsSuwayomi()) return;
  try {
    rmSync(claimFile(), { force: true });
  } catch {
    // A stale file is harmless: the pid in it is about to stop being alive.
  }
}

export type ManagedState =
  | { state: 'off' }
  | { state: 'starting'; since: number }
  | { state: 'running'; since: number; pid: number | null }
  | { state: 'failed'; problem: string };

/**
 * What to do each time the managed Suwayomi comes up (started or adopted): tell
 * it where its FlareSolverr is, which changes each time this server starts.
 * Hooks rather than an import, since `flaresolverr.ts` needs this file.
 */
const upHooks: Array<() => void | Promise<void>> = [];
export function whenSuwayomiUp(hook: () => void | Promise<void>): void {
  upHooks.push(hook);
}

/**
 * One manager for the process, like `popup.ts` owning the one overlay.
 *
 * Two owners would eventually both spawn, and the second would fail against the
 * first's port with an error that names neither.
 */
class SuwayomiProcess {
  private child: ChildProcess | null = null;
  private status: ManagedState = { state: 'off' };
  private idleTimer: NodeJS.Timeout | null = null;
  /** The port last used, so `stop()` can find an adopted process by it. */
  private lastPort: number | null = null;
  /** The in-flight start, so five requests at once wait on one JVM. */
  private starting: Promise<ManagedState> | null = null;
  /** When `running` was last confirmed by something actually answering. */
  private verifiedAt = 0;

  get state(): ManagedState {
    return this.status;
  }

  /** The log, because a failed launch and an unclicked button look identical. */
  private logPath(): string {
    return suwayomiLogPath();
  }

  /**
   * Start it if it is not up, and wait until it answers.
   *
   * Idempotent and safe to call from every route that needs a source: a second
   * caller during startup joins the first rather than spawning a second JVM.
   */
  async ensureRunning(jarPath: string, baseUrl: string, mode: SuwayomiMode = 'on-demand'): Promise<ManagedState> {

    this.touch(mode);

    /*
     * A `running` claim is checked before it is believed.
     *
     * It used to be trusted outright, and that is the second half of the bug
     * above: once the suite had killed the JVM this process had adopted, there
     * was no child handle and so no `exit` event, and the status stayed
     * `running` for ever. `/api/manga/source` then answered
     * `state: running, pid: 16308` and `reachable: false` in the same breath,
     * and — far worse — **Start did nothing**, because this line saw `running`
     * and returned the dead pid. The only way out was Stop and then Start,
     * which nobody should have to guess.
     */
    if (this.status.state === 'running') {
      if (Date.now() - this.verifiedAt < TRUST_MS) return this.status;
      if (await this.answering(baseUrl)) return this.status;
      this.status = { state: 'off' };
    }
    if (this.starting) return this.starting;

    /*
     * The whole of what follows is one shared start, looking for one to adopt
     * included. `starting` was set only once the launch began, after the
     * `describe` below had been awaited — so every request arriving in that
     * moment passed the check above, each found nothing answering yet, and
     * each spawned a JVM. Seen after a restart with the Browse tab open: half a
     * dozen Suwayomis in one second, every one but the first quitting because
     * the port was taken.
     */
    this.starting = this.adoptOrLaunch(jarPath, baseUrl, mode)
      .then((state) => {
        if (state.state === 'running') for (const hook of upHooks) void Promise.resolve(hook()).catch(() => undefined);
        return state;
      })
      .finally(() => {
        this.starting = null;
      });
    return this.starting;
  }

  private async adoptOrLaunch(jarPath: string, baseUrl: string, mode: SuwayomiMode): Promise<ManagedState> {
    /*
     * Something is already answering there — adopt it rather than spawn.
     *
     * Two ways this happens and both are ordinary: you run Suwayomi yourself and
     * switch management on afterwards, or a previous stop left part of its tree
     * behind. Spawning into an occupied port produces a JVM that cannot bind and
     * dies, reported as a start failure while a perfectly good server sits there
     * answering — the most confusing outcome available.
     *
     * **Its pid is looked up rather than left null**, and that is the whole
     * difference between adopting and merely tolerating. The first version
     * recorded `pid: null` and called that honest — but `stop()` can only kill
     * what it has a pid for, so the app reported a JVM as running and had no way
     * to stop it. Found exactly that way: `restart.ps1` force-kills the server,
     * so `onClose` never fires, the new process has no child handle, and the
     * JVM from before the restart was adopted and then unstoppable.
     */
    this.lastPort = portOf(baseUrl);
    const existing = await new SuwayomiAdapter(baseUrl).describe();
    if (existing.reachable) {
      /*
       * Adopted. The claim is only taken if it is going spare — if another live
       * server started this JVM, it stays theirs to stop, and we simply use it.
       */
      claimOwnership(this.lastPort);
      this.status = { state: 'running', since: Date.now(), pid: pidListeningOn(portOf(baseUrl)) };
      this.verifiedAt = Date.now();
      return this.status;
    }

    if (!existsSync(jarPath)) {
      // Named rather than a generic failure: "you have not downloaded it" and
      // "it will not start" are different problems with different fixes.
      this.status = { state: 'failed', problem: `no Suwayomi jar at ${jarPath}` };
      return this.status;
    }

    return this.launch(jarPath, baseUrl, mode);
  }

  private async launch(jarPath: string, baseUrl: string, mode: SuwayomiMode): Promise<ManagedState> {
    const begunAt = Date.now();
    this.status = { state: 'starting', since: begunAt };

    const port = portOf(baseUrl);
    // Remembered so `stop()` can still find it if this process loses its handle
    // — which is what a force-killed restart does.
    this.lastPort = port;
    rollLog(this.logPath());
    const log = createWriteStream(this.logPath(), { flags: 'a' });
    log.write(`\n--- starting ${new Date(begunAt).toISOString()} ${jarPath} (port ${port}) ---\n`);

    // What it printed this launch, so a failure can be put in words — see `explainFailure`.
    let said = '';
    /*
     * When it last printed anything. The first start of a fresh Suwayomi
     * downloads its web interface and a 260MB browser component before it
     * answers, and on an ordinary connection that is well past 90 seconds —
     * the launcher killed it mid-download. So the limit is 90 seconds of
     * *silence*: a start that is visibly busy is left to finish.
     */
    let lastOutputAt = begunAt;

    try {
      this.child = spawn(
        // The Java that setup downloaded into the app's folder, when there is
        // one: a PC with an older Java installed must never be asked to run a
        // jar that needs 21, which is exactly how the first other PC failed.
        javaToStart(),
        [
          `-Dsuwayomi.tachidesk.config.server.port=${port}`,
          /*
           * This PC only. Suwayomi's default is every network interface, with
           * no login, so anything on the Wi-Fi or the tailnet that reached port
           * 4567 had all of it, including installing extensions, which is code
           * that runs here. Found in an audit with the firewall allowing the
           * app's Java on Private networks, which home Wi-Fi and Tailscale both
           * are. The app only ever talks to it from this machine, and the phone
           * reaches its web interface through `/manga/ui`, which checks who is
           * asking. A property rather than an edit to its server.conf, so it
           * holds on a fresh data folder and over a hand-edited one.
           */
          '-Dsuwayomi.tachidesk.config.server.ip=127.0.0.1',
          // Its own folder under ours, so it never writes into the app's data
          // root beside the database.
          `-Dsuwayomi.tachidesk.config.server.rootDir=${join(dataDir, 'suwayomi')}`,
          // Its temporary files too: it unpacks its web interface into the
          // system temp folder otherwise, and nothing here should live outside
          // the app's own folder.
          `-Djava.io.tmpdir=${suwayomiTemp()}`,
          // Suwayomi opens its web UI in the default browser every time it
          // starts, which here means a tab appearing on the PC whenever the
          // app wakes it for a chapter list — often mid-game, the one moment
          // this app exists to leave alone. Its UI is reachable from Manga →
          // More when it is actually wanted. A property rather than an edit
          // to its server.conf, so it holds on a fresh data folder too.
          '-Dsuwayomi.tachidesk.config.server.initialOpenInBrowserEnabled=false',
          // And no tray icon of its own. The app's icon is the one that says
          // Blue Everything is running, and Suwayomi now lives and dies with it
          // (see `stop.ps1`), so a second icon would only be a second thing
          // claiming to be a running app.
          '-Dsuwayomi.tachidesk.config.server.systemTrayEnabled=false',
          '-jar',
          jarPath,
        ],
        {
          cwd: dirname(jarPath),
          // Piped, never 'ignore'. The tray shipped with `stdio: 'ignore'` and
          // no logging, and the first failed launch left nothing written
          // anywhere — which is written down in this repo as a mistake to not
          // repeat.
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
    } catch (error) {
      this.status = { state: 'failed', problem: error instanceof Error ? error.message : 'could not start java' };
      return this.status;
    }

    /*
     * `end: false`, and the log is closed only on `close` below. A pipe ends its
     * destination when its source ends, so Suwayomi's output ending closed the
     * log — and the exit handler then wrote "exited" into a closed file. That
     * is an `error` event with nobody listening, which Node turns into a crash:
     * **Suwayomi stopping took the whole server down.** It stops by itself after
     * fifteen idle minutes in on-demand mode, so an app left alone went offline
     * for no visible reason. Found in `server.err.log` after a restart.
     *
     * The listener is the second guard: whatever goes wrong writing Suwayomi's
     * log, losing a line of it is no reason to stop the app.
     */
    log.on('error', () => undefined);
    this.child.stdout?.pipe(log, { end: false });
    this.child.stderr?.pipe(log, { end: false });
    const listen = (chunk: Buffer) => {
      said = (said + chunk.toString()).slice(-8000);
      lastOutputAt = Date.now();
    };
    this.child.stdout?.on('data', listen);
    this.child.stderr?.on('data', listen);

    this.child.on('error', (error) => {
      // The commonest one by far: no `java` on PATH. Said as itself rather than
      // as "Suwayomi failed to start", because the fix is completely different.
      this.status = {
        state: 'failed',
        problem:
          (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'Java is not installed. Press "Set up manga" and the app downloads everything it needs into its own folder.'
            : error.message,
      };
      this.child = null;
    });

    // After both outputs have closed, so nothing it printed lands after the file is shut.
    this.child.on('close', (code) => {
      log.end(`--- exited ${code} ---\n`);
    });

    this.child.on('exit', (code) => {
      this.child = null;
      // An exit during normal running is a crash; after `stop()` the state is
      // already 'off' and must not be overwritten with a failure.
      if (this.status.state === 'running' || this.status.state === 'starting') {
        this.status = { state: 'failed', problem: explainFailure(said, code) };
      }
    });

    const adapter = new SuwayomiAdapter(baseUrl);
    while (Date.now() - lastOutputAt < START_TIMEOUT_MS) {
      const failed = this.failure();
      if (failed !== null) return { state: 'failed', problem: failed };
      const health = await adapter.describe();
      if (health.reachable) {
        // Ours: we spawned it, so we are the one that must stop it.
        claimOwnership(port);
        this.status = { state: 'running', since: Date.now(), pid: this.child?.pid ?? null };
        this.verifiedAt = Date.now();
        this.touch(mode);
        return this.status;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }

    this.stop();
    this.status = {
      state: 'failed',
      problem: `Suwayomi went quiet for ${Math.round(START_TIMEOUT_MS / 1000)}s without answering. The log below says where it stopped.`,
    };
    return this.status;
  }

  /**
   * The failure the `error` or `exit` handler recorded, if either has fired.
   *
   * Read through a method rather than touching `this.status` directly, and that
   * is not style. Inside `launch` TypeScript has narrowed the field to
   * `'starting'` from the assignment at the top and cannot see that the async
   * handlers reassign it — so a direct `this.status.state === 'failed'` is
   * reported as a comparison that can never be true. Crossing a method boundary
   * discards the narrowing, which is the honest fix; casting it away would
   * silence the same complaint while hiding the next real one.
   */
  private failure(): string | null {
    return this.status.state === 'failed' ? this.status.problem : null;
  }

  /** Is anything actually there? One request, used to check a stale claim. */
  private async answering(baseUrl: string): Promise<boolean> {
    const health = await new SuwayomiAdapter(baseUrl).describe();
    this.noteReachable(health.reachable);
    return health.reachable;
  }

  /**
   * Told what something just found, so the reported state cannot contradict it.
   *
   * `/api/manga/source` asks Suwayomi directly and then reports `managed`
   * alongside the answer. Those two came from different places and disagreed:
   * "running, pid 16308" next to "could not reach Suwayomi". A status that
   * argues with the evidence printed beside it is worse than no status.
   *
   * Unreachable becomes `off` rather than `failed`, because `off` is what is
   * true — it is not running — and the screen draws a Start button against it.
   * A failure card would be a claim about *why*, which this does not know.
   */
  noteReachable(reachable: boolean): void {
    if (reachable) {
      this.verifiedAt = Date.now();
      return;
    }
    this.verifiedAt = 0;
    if (this.status.state === 'running') this.status = { state: 'off' };
  }

  /**
   * Push the idle deadline out. Called whenever anything asks the source
   * something.
   *
   * In `always` mode there is no deadline to push — and any existing one is
   * cleared, so switching the mode while it is running takes effect at once
   * rather than at the next timer that was already armed.
   */
  touch(mode: SuwayomiMode = 'on-demand'): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (mode === 'always') return;

    // Not `force`: an idle timer is this server deciding nobody needs it, which
    // is not a thing it may decide about another server's JVM.
    this.idleTimer = setTimeout(() => this.stop(), IDLE_STOP_MS);
    // Must never hold the process open, or `smoke` and `features-check` hang on
    // an app that will not close.
    this.idleTimer.unref();
  }

  /**
   * Stop it, and everything it started.
   *
   * **`child.kill()` is not enough, and finding that out cost a real orphan.**
   * Suwayomi's launcher forks a *second* JVM and execs the server in it, so the
   * process we spawn is a parent that exits leaving its child running — which
   * then kept port 4567 answering HTTP 200 after `stop()` had reported `off`.
   * That child had three of its own (CEF's renderers), so this is a tree rather
   * than a pair.
   *
   * The consequence is the one this file's header warns about: an orphaned JVM
   * nobody owns, holding the port, with the next start unable to bind and unable
   * to stop it from inside the app.
   *
   * `taskkill /T /F` walks the tree. There is no portable Node equivalent —
   * `child.kill()` signals one process, and a detached process group is not a
   * thing Windows has in the POSIX sense — so this is platform-specific on
   * purpose, with a plain `kill` everywhere else.
   */
  stop(port?: number, options: { force?: boolean } = {}): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    // Set before killing, so the `exit` handler does not report a deliberate
    // stop as a crash.
    this.status = { state: 'off' };
    this.verifiedAt = 0;

    /*
     * A JVM somebody else is managing is not ours to kill.
     *
     * This is the guard the smoke suite needed. It boots a whole app, adopts
     * the Suwayomi the real one is using, asserts, and closes cleanly — and
     * that clean close is exactly what runs this. Without the claim it walked
     * the process tree of a JVM it had never started, and manga stopped working
     * in the app the person was actually using, with nothing anywhere saying
     * why.
     *
     * `force` is the one press that means it regardless: **Stop**, on the
     * Manga → More card. Somebody who asks for that has asked about the thing
     * on the port rather than about our claim to it, which is also what makes
     * it the way out of a JVM left behind by a server that never released one.
     */
    if (!options.force && !ownsSuwayomi()) {
      this.child = null;
      return;
    }

    /*
     * The pid we spawned, or whatever is holding the port.
     *
     * The fallback is not defensive padding — it is the only thing that can stop
     * a JVM adopted after a restart, where this process never had a handle to
     * it. `stop()` is only reachable while the app has been told it may start
     * and stop Suwayomi, so killing what is on that port is inside the
     * permission already given.
     */
    // `port` is the caller's knowledge when this process has none: a server
    // that adopted a JVM after a restart but has not yet asked it anything.
    const knownPort = this.lastPort ?? port ?? null;
    const spawned = this.child?.pid ?? null;
    const holder = knownPort !== null ? pidListeningOn(knownPort) : null;
    this.child = null;
    // Before the kill, not after: on the way out of the process there may be no
    // "after", and a claim left behind would make the next server think a live
    // owner still had it.
    releaseOwnership();

    if (process.platform === 'win32') {
      /*
       * Both, and waited for — and each of those was learned the hard way.
       *
       * **Both**: what holds the port is the server JVM itself, while what we
       * spawned is the launcher above it. Killing the launcher's tree reaches
       * the server only while the launcher is alive to be its parent.
       *
       * **Waited for**: this was fire-and-forget, which was fine until it ran on
       * the way out. When the app closed for a missing tray icon it spawned
       * `taskkill` and exited on the next line; the launcher died with our pipes
       * before `taskkill` had walked its tree, and a dead pid has no tree — so
       * the real server carried on, with no icon, which is what the whole
       * change was for. A second of blocking on a stop is nothing.
       */
      for (const pid of new Set([holder, spawned])) {
        if (pid === null) continue;
        try {
          spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 10_000 });
        } catch {
          // Nothing left to try. The next `ensureRunning` will adopt whatever is
          // still on the port rather than spawning a second one that cannot bind.
        }
      }
      return;
    }

    const pid = spawned ?? holder;
    if (pid === null) return;

    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    }
  }
}

/**
 * The host's Suwayomi, as a guest copy sees it (plan A, "Blue Everything for
 * friends").
 *
 * One Suwayomi serves every copy on this PC, and only the host starts, stops
 * and updates it. So on a guest this stands where `SuwayomiProcess` does, with
 * the same five members every route already calls: `ensureRunning` asks the
 * host to wake it (`POST /api/manga/host/wake`, with this copy's key), `touch`
 * asks again at most once a minute so the host's idle timer counts a guest
 * reading as someone using it, and `stop` does nothing, since it is not this
 * copy's to stop. The nineteen routes that call `ensureRunning` then work on a
 * guest unchanged.
 */
class HostSuwayomi {
  private status: ManagedState = { state: 'off' };
  private askedAt = 0;
  private asking: Promise<ManagedState> | null = null;

  get state(): ManagedState {
    return this.status;
  }

  async ensureRunning(_jarPath?: string, _baseUrl?: string, _mode?: SuwayomiMode): Promise<ManagedState> {
    // Five requests at once ask the host once.
    this.asking ??= this.ask().finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  private async ask(): Promise<ManagedState> {
    const key = readHostKey();
    if (!key) {
      this.status = {
        state: 'failed',
        problem:
          "Manga runs on the host's Suwayomi, and this copy has no key to ask it with yet. Restarting the host's Blue Everything gives it one.",
      };
      return this.status;
    }
    try {
      const response = await fetch(`${config.EVERYTHING_HOST_URL.replace(/\/$/, '')}/api/manga/host/wake`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}` },
        // The host may be starting the JVM for us, which it waits on.
        signal: AbortSignal.timeout(START_TIMEOUT_MS + 15_000),
      });
      const body = (await response.json().catch(() => null)) as { state?: ManagedState; error?: string } | null;
      this.askedAt = Date.now();
      if (!response.ok || !body?.state) {
        this.status = {
          state: 'failed',
          problem: `The host would not wake its Suwayomi: ${body?.error ?? `it answered ${response.status}`}`,
        };
      } else {
        this.status = body.state;
      }
    } catch {
      this.status = {
        state: 'failed',
        problem: "The host's Blue Everything isn't answering, and manga runs on its Suwayomi. It may be stopped.",
      };
    }
    return this.status;
  }

  noteReachable(reachable: boolean): void {
    if (!reachable && this.status.state === 'running') this.status = { state: 'off' };
  }

  touch(_mode?: SuwayomiMode): void {
    if (Date.now() - this.askedAt < 60_000) return;
    void this.ensureRunning();
  }

  stop(_port?: number, _options?: { force?: boolean }): void {
    // The host's to stop, not ours.
  }
}

/** What every route calls: this copy's own Suwayomi on the host, the host's on a guest. */
export type SuwayomiManager = Pick<SuwayomiProcess, 'state' | 'ensureRunning' | 'noteReachable' | 'touch' | 'stop'>;

export const suwayomiProcess: SuwayomiManager = isGuest ? new HostSuwayomi() : new SuwayomiProcess();

/**
 * Which process is listening on a port, when the platform can say.
 *
 * Windows only, via `Get-NetTCPConnection` — the one place this file asks the
 * operating system a question rather than tracking its own child. It exists for
 * the adopted case: a JVM left behind by a force-killed server has no parent to
 * ask, and without this the app can see it running and never stop it.
 *
 * Synchronous on purpose. It runs on the stop path, which has no await to hang
 * a promise off and must not leave a half-stopped state if something throws.
 * Elsewhere it returns null, and the POSIX branch of `stop()` signals the
 * process group instead.
 */
export function pidListeningOn(port: number): number | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`,
      ],
      { encoding: 'utf8', timeout: 10_000 }
    );
    const pid = Number.parseInt((out.stdout ?? '').trim(), 10);
    return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

/** The port out of a base URL, defaulting to Suwayomi's own. */
export function portOf(baseUrl: string): number {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.port) return Number.parseInt(parsed.port, 10);
    return parsed.protocol === 'https:' ? 443 : 80;
  } catch {
    return 4567;
  }
}

/**
 * Jars that look like Suwayomi, in the places one usually lands.
 *
 * Only ever *offered*, never chosen automatically — the same rule the source
 * matcher follows, for the same reason: a guessed path that happens to be wrong
 * would start something nobody asked for.
 *
 * The name is matched with a prefix because releases are versioned
 * (`Suwayomi-Server-v2.3.2243.jar`), so an exact filename would find nothing on
 * the commonest case of all — a fresh download sitting in Downloads.
 */
/**
 * Suwayomi jars inside this install — never the rest of the machine. It used
 * to look in Downloads and the home folder too, and offer what it found there,
 * which is exactly how the first other PC was offered an installer `.msi` from
 * its Downloads. Only the app's own folders now.
 */
export function findJars(_home?: string): string[] {
  const dirs = [RUNTIME_DIR, join(dataDir, 'suwayomi')];
  const found: string[] = [];

  for (const dir of dirs) {
    try {
      for (const name of readdirSync(dir)) {
        if (/^Suwayomi-Server.*\.jar$/i.test(name)) found.push(join(dir, name));
      }
    } catch {
      // A directory that does not exist is the ordinary case, not a problem.
    }
  }

  return [...new Set(found)];
}
