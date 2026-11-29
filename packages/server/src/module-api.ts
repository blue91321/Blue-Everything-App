/**
 * What a server-side package is allowed to reach into.
 *
 * The browser half of a package is handed React and the API client through
 * `register(host)`; this is the same idea on the server, and it exists for the
 * same reason. A package that lives in its own folder cannot say
 * `import { db } from '../../db/client.js'` — the relative path is a fact about
 * where the *server's* source happens to sit, and moving a feature into a folder
 * of its own breaks every one of them.
 *
 * So a package imports `@everything/server/module-api` instead, which resolves
 * from the repo's `node_modules` whether the package ships in
 * `packages/modules/` or was unzipped into `modules/`.
 *
 * ### This is a promise, not a convenience
 *
 * Everything re-exported here is something a package may depend on across
 * versions of the app. That is a real cost — it is the difference between an
 * internal that can be renamed on a whim and one that cannot — so the surface is
 * deliberately the ten things the four built-in features actually use, arrived
 * at by counting rather than by guessing at what somebody might want.
 *
 * ### It is not a sandbox and does not pretend to be
 *
 * A package is imported into this process. It could reach past this file with a
 * relative path, `process`, or `node:fs` any time it liked. The point of the
 * surface is to give honest code a stable thing to build against, not to contain
 * dishonest code — which is why the Packages screen says plainly that installing
 * one runs a program.
 */

/** The database handle. */
export { db } from './db/client.js';

/**
 * Every table, both as a namespace and by name.
 *
 * The whole schema, deliberately, rather than the tables a package "owns" —
 * because a package does not own any. Migrations are a linear journal and
 * skipping one breaks every later hash, so `vault_entries`, `voice_commands`
 * and the integration tables are created whatever is switched on. That was
 * already the honest boundary of "removable" here; this just makes the code
 * match it.
 *
 * Both shapes because both are already in use: the moved features import tables
 * by name, and `schema.settings` reads better in code that touches several.
 */
export * from './db/schema.js';
export * as schema from './db/schema.js';

/**
 * Somewhere on disk to keep things, beside the database.
 *
 * A package **cannot add a table.** Migrations are a linear journal and skipping
 * one breaks every later hash, so the schema is core's whatever is installed —
 * which means a package with state of its own has nowhere in the database to put
 * it. A file here is the honest answer, and it is the same arrangement the app
 * logo and the habit pictures already use for the same reason: a settings row
 * read on every page load has no business carrying a blob.
 *
 * Name the file after the package. Nothing enforces that, and nothing can, but
 * two packages picking `cache.json` would find each other's.
 */
export { dataDir } from './paths.js';

/**
 * How a package writes a file under `dataDir`: whole or not at all, and tried
 * again when OneDrive or a scanner holds the file for a moment.
 */
export { writeFileAtomic } from './atomic-write.js';

/**
 * The checkout itself, for the one package whose subject is the app's own
 * source (Code). Anything else wanting a path should want `dataDir`.
 */
export { repoRoot } from './paths.js';

/**
 * Reading a zip somebody hands a package — an export from another app.
 *
 * The reader the package installer uses, with its guards: zip slip, sizes
 * checked before inflating, the CRC. The manga package reads an iMazing app
 * backup with it; a copy of its own would be a second hand-rolled parser in
 * the path of untrusted input, which is the thing `zip.ts` exists to be once.
 */
export { readZip, ZipError, type ZipEntry, type ZipLimits } from './zip.js';

/**
 * Environment, already parsed and validated.
 *
 * `config.ts` is the only file allowed to read `process.env`, and that rule
 * holds for packages too — which it can only do if they are given this.
 */
export { config, isGuest, instanceRoot } from './config.js';

/** Whether a request is from this PC and not a proxy or a web page: the test every local-only route uses. For a package's route outside `/api/`, where no token is asked for. */
export { isTrustedLocal, routePath } from './auth.js';

/**
 * For a package that fetches an address somebody else chose (a pasted link, a
 * page another program asks for): whether it points inside this PC or its
 * networks. See `private-address.ts` for how to use the pair safely.
 */
export { isPrivateAddress, isPrivateHostName } from './private-address.js';

/** A guest copy's key to the host, for what copies share. See `instances.ts`. */
export { copyOfDevice, readHostKey } from './instances.js';
export { nameFor, ownName } from './names.js';

/**
 * Linked servers: another person's own server, linked on purpose, over
 * Tailscale. A package shares under `/api/peer/<package>/`, checks
 * `sharesWith(request, …)` on every such route, and asks a linked server with
 * `peerFetch` / `peerJson`. See `peers.ts`.
 */
export {
  freshPeer,
  linkedPeers,
  peerById,
  peerFetch,
  peerJson,
  peerOf,
  sharesWith,
  type PeerLink,
  type PeerShare,
} from './peers.js';

/**
 * Announcing a change, so every open client refetches.
 *
 * A package that writes something and does not announce it leaves the phone and
 * the desktop disagreeing until something unrelated happens, which is the exact
 * failure the live stream exists to prevent.
 */
export { changes, type ChangeScope } from './events.js';

/**
 * What happened, with what it was about: a match ended, a habit was ticked, a
 * task was finished. `changes` above says only which part moved; blueprints
 * need to know what.
 */
export { happenings, type Happenings } from './happenings.js';

/** Settings as the nudge engine reads them, resolved and typed. */
export { getSettings } from './nudge-engine.js';

/**
 * The port a push implementation registers itself through.
 *
 * Core holds a no-op that the push package replaces when it loads — the reason
 * this is a port at all is that "push is not installed" and "no phone is
 * subscribed" are the same situation, and the engine already handled the second
 * one correctly.
 */
export { providePush } from './push-port.js';

/**
 * Whether another package is loaded this boot, by id. For saying what a
 * package's own feature depends on ("voice is off"), never for importing it.
 */
export { moduleIsRunning } from './modules.js';

/**
 * Spoken commands: blueprints provide them, voice matches against them. Two
 * packages that may not import each other meet here.
 */
export {
  onSpokenChange,
  provideSpokenCommands,
  spokenChanged,
  spokenCommands,
  spokenProvided,
  type SpokenCommand,
  type SpokenCommands,
  type SpokenHeard,
  type SpokenResult,
} from './spoken-port.js';

/**
 * The only two functions that write a habit entry.
 *
 * Exported because the voice package needs them and there must not be a second
 * copy: there was one once, it was identical to the HTTP route right up until
 * gauge mode arrived, and then saying "I drank water" logged an entry and left
 * the gauge exactly where it was.
 */
export { habitProgress, recordHabitDone, undoHabitDone } from './routes/habits.js';
/**
 * The one write that creates a note.
 *
 * Here for the same reason `recordHabitDone` is: a package inserting the row
 * itself gets a note with no title key, no tags and no links — which looks like
 * a wiki-link pointing straight at it being broken, rather than like the write
 * having been half done. The voice package's "make a note" command is the
 * caller this exists for.
 */
export { saveNote } from './routes/notes.js';

/**
 * Reading the two opaque-slug settings columns.
 *
 * `hidden_providers` and `dashboard_panels` are stored as JSON arrays of
 * strings that core deliberately never validates — the ids belong to packages,
 * and core checking them against a package's list would be core depending on a
 * package. Which means core owns the *parsing* and a package owns the meaning,
 * so the parser has to be reachable from both.
 */
export { parseHiddenProviders, parsePanelList } from './routes/settings.js';

/**
 * Why nudges are held right now (reminders off, paused, quiet hours, Windows
 * Do Not Disturb), or null. A package that writes a nudge asks it so it can
 * say the nudge will not show, rather than claiming it was sent.
 */
export { currentQuietReason } from './routes/settings.js';

/**
 * Raising a nudge, and the kinds Settings → Notifications lists. A package
 * registers each kind it raises as it loads (`provideNudgeKind`, handing over
 * its own switch if it has one) and raises through `raiseNudge`, which sets
 * the kind and refuses while it is switched off. See `nudge-kinds.ts`.
 */
export { nudgeKindIsOn, provideNudgeKind, raiseNudge, type NudgeKind } from './nudge-kinds.js';
