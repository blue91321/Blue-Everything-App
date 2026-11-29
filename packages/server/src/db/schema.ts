/**
 * The database, defined once.
 *
 * Portability rules, because this will eventually move off this PC:
 *   - Text UUID primary keys, never autoincrement integers. Rows keep their
 *     identity across an export, a merge, or a restore.
 *   - Timestamps are integer epoch milliseconds. No SQLite date functions, no
 *     timezone ambiguity, and they survive a move to Postgres unchanged.
 *   - Booleans are integers, because SQLite has no boolean type.
 *   - No SQLite-only SQL anywhere in queries.
 */
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { randomUUID } from 'node:crypto';

const id = () => text('id').primaryKey().$defaultFn(() => randomUUID());
const now = () => integer('created_at').notNull().$defaultFn(() => Date.now());
const touched = () =>
  integer('updated_at')
    .notNull()
    .$defaultFn(() => Date.now())
    .$onUpdateFn(() => Date.now());

/* ------------------------------------------------------------------ */

export const projects = sqliteTable('projects', {
  id: id(),
  name: text('name').notNull(),
  color: text('color'),
  archived: integer('archived').notNull().default(0),
  createdAt: now(),
  updatedAt: touched(),
});

export const tasks = sqliteTable(
  'tasks',
  {
    id: id(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    /** Self-reference gives subtasks without a second table. */
    parentId: text('parent_id'),
    title: text('title').notNull(),
    notes: text('notes'),
    status: text('status').notNull().default('todo'),
    priority: integer('priority').notNull().default(0),
    dueAt: integer('due_at'),
    /**
     * The due date has no meaningful time of day.
     *
     * `dueAt` still holds an instant — the end of that day — so every query
     * that orders or compares by it keeps working. This flag only says how to
     * *talk* about it: "due Friday" rather than "due Friday at 11:59pm", and
     * eligible to nudge from the morning rather than an hour before midnight.
     */
    dueIsAllDay: integer('due_is_all_day').notNull().default(0),
    /**
     * May this one reach the phone when you are away from the PC?
     *
     * **Nullable on purpose: null means "follow `settings.push_default`".** A
     * notNull boolean would have to be stamped with the default at creation, and
     * would then stop tracking it — changing the default later would leave every
     * existing task on the old answer, silently. Three states are the honest
     * model, because "I have not decided" is genuinely not the same as "no".
     */
    pushToPhone: integer('push_to_phone'),
    scheduledAt: integer('scheduled_at'),
    estimateMinutes: integer('estimate_minutes'),
    sortOrder: integer('sort_order').notNull().default(0),
    /**
     * Where this task came from, when it was not typed here. An opaque slug.
     *
     * Core, deliberately, and deliberately *not* validated against the
     * integrations feature's provider list — that folder is deletable, and core
     * checking a value against it would be core depending on a feature. The same
     * arrangement `settings.hidden_providers` uses, for the same reason. All
     * core does with this is render it, so an id that no longer means anything
     * shows a label nobody clicks rather than failing to load.
     *
     * It exists because a task appearing on your Dashboard that you did not
     * write is confusing without a word saying who wrote it — and "can I delete
     * this, will it come back" is a fair question that the chip answers.
     */
    source: text('source'),
    /** The thing itself, at the service it came from. Rendered as a link. */
    sourceUrl: text('source_url'),
    createdAt: now(),
    updatedAt: touched(),
    completedAt: integer('completed_at'),
  },
  (t) => [
    index('tasks_status_idx').on(t.status),
    index('tasks_due_idx').on(t.dueAt),
    index('tasks_parent_idx').on(t.parentId),
  ]
);

export const habits = sqliteTable('habits', {
  id: id(),
  name: text('name').notNull(),
  notes: text('notes'),
  /**
   * `target`, `interval` or `gauge` — see `habitModes` in shared.
   *
   * They differ in exactly one thing: when the habit wants doing. Entries,
   * reminders, voice phrases and the nudge queue are identical across all
   * three, which is why this is a column rather than three tables.
   */
  mode: text('mode').notNull().default('target'),
  cadence: text('cadence').notNull().default('daily'),
  targetPerPeriod: integer('target_per_period').notNull().default(1),
  /** `interval` mode: due again this long after the last time it was done. */
  intervalMinutes: integer('interval_minutes'),
  /**
   * `gauge` mode: the level, and the moment that level was true.
   *
   * **An anchor, not a running total.** Everything between anchors is computed
   * by `gaugeLevelAt` in shared, so a draining gauge costs no timer and no
   * writes — this project requires anything that would otherwise tick to
   * justify itself, and a gauge that wrote a row a minute could not.
   *
   * Storing the level rather than deriving it from the last entry is the point:
   * derived, it could not express a gauge topped up twice in a morning, nor one
   * neglected for a fortnight and then filled halfway.
   */
  gaugeLevel: integer('gauge_level').notNull().default(100),
  gaugeLevelAt: integer('gauge_level_at').notNull().$defaultFn(() => Date.now()),
  /** How much drains away in a day, and how much one tick puts back. */
  gaugeDrainPerDay: integer('gauge_drain_per_day').notNull().default(100),
  gaugeFillPercent: integer('gauge_fill_percent').notNull().default(100),
  /**
   * The level at or below which it starts asking to be done.
   *
   * 0 means "when it is empty", which is where this started and is still the
   * default. Empty-only is the wrong moment for anything that takes a while to
   * act on — a plant that reminds you when it is dead — so this is the warning
   * line, and the Dashboard counts down to it as well as to empty.
   */
  gaugeRemindAt: integer('gauge_remind_at').notNull().default(0),
  /** A shape name or an emoji. Opaque — anything unrecognised is drawn as text. */
  gaugeShape: text('gauge_shape').notNull().default('circle'),
  active: integer('active').notNull().default(1),
  /** Hand-ordered in the Habits tab; ties fall back to name. */
  sortOrder: integer('sort_order').notNull().default(0),
  /**
   * Nag every N minutes until the target is met. Null means it only appears in
   * lists and never interrupts — the right default for most habits.
   */
  reminderEveryMinutes: integer('reminder_every_minutes'),
  /**
   * Don't start nagging until this time of day, as minutes since local
   * midnight. Null means from the moment the period begins.
   *
   * "Take a walk" wants to be raised at two in the afternoon, not at seven in
   * the morning alongside everything else — a reminder that arrives before it
   * is actionable teaches you to ignore reminders.
   */
  reminderStartMinute: integer('reminder_start_minute'),
  /** Null follows `settings.push_default` — see `tasks.push_to_phone`. */
  pushToPhone: integer('push_to_phone'),
  /**
   * JSON array of things you might say to tick this off. A JSON column rather
   * than a side table because they are only ever read and written as a whole
   * list, and there is nothing to query or join them by.
   */
  voicePhrases: text('voice_phrases').notNull().default('[]'),
  createdAt: now(),
  updatedAt: touched(),
});

/**
 * Everything a spoken phrase can do.
 *
 * Replaces `habits.voice_phrases`, which could only ever tick off a habit. That
 * column is migrated into this table and then left alone — the Voice screen is
 * the single place phrases are edited, so two sources of truth would only
 * disagree.
 */
export const voiceCommands = sqliteTable(
  'voice_commands',
  {
    id: id(),
    /** habit | note | url | hotkey | pause. */
    kind: text('kind').notNull(),
    /** JSON array of the things you might say. */
    phrases: text('phrases').notNull().default('[]'),
    /**
     * Habit id, URL, or key combo, depending on `kind`. Not a foreign key: it
     * holds three different sorts of value, and a habit that goes away should
     * leave a visibly broken command rather than silently deleting the phrase.
     */
    target: text('target'),
    /** For `pause`: minutes. Null means until switched back on by hand. */
    pauseMinutes: integer('pause_minutes'),
    label: text('label'),
    /** Whether the microphone stays open after this command fires. */
    allowFollowUp: integer('allow_follow_up').notNull().default(1),
    enabled: integer('enabled').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index('voice_commands_enabled_idx').on(t.enabled)]
);

export const habitEntries = sqliteTable(
  'habit_entries',
  {
    id: id(),
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    /**
     * `YYYY-MM-DD` for daily habits, `YYYY-Www` for weekly. Storing the period
     * as a string keeps streak queries a plain GROUP BY instead of date maths,
     * and dodges the "which timezone was that midnight in" problem entirely.
     */
    periodKey: text('period_key').notNull(),
    count: integer('count').notNull().default(1),
    doneAt: integer('done_at').notNull().$defaultFn(() => Date.now()),
  },
  (t) => [index('habit_entries_habit_period_idx').on(t.habitId, t.periodKey)]
);

export const timeEntries = sqliteTable(
  'time_entries',
  {
    id: id(),
    taskId: text('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    label: text('label'),
    startedAt: integer('started_at').notNull(),
    /** Null means still running. At most one open entry at a time. */
    endedAt: integer('ended_at'),
    source: text('source').notNull().default('manual'),
    createdAt: now(),
  },
  (t) => [index('time_entries_started_idx').on(t.startedAt)]
);

export const notes = sqliteTable(
  'notes',
  {
    id: id(),
    /**
     * What `[[wiki-links]]` point at, so it is no longer optional in practice.
     *
     * Still nullable in the column because a note written before this existed
     * has none and a `NOT NULL` would have needed a value invented for it. The
     * *route* fills it from the first meaningful line when it is blank, which is
     * what every notes app shows anyway — so "untitled" is a state the database
     * can hold and the app never creates.
     */
    title: text('title'),
    body: text('body').notNull().default(''),
    /**
     * The title reduced to the key a link matches on, stored rather than
     * computed.
     *
     * Backlinks are "every note whose links name *this* one", which is an
     * equality join against a hundred rows or ten thousand. Computing
     * `noteKey()` per row would make that a scan no index can help with, for a
     * panel that opens every time you read a note.
     */
    titleKey: text('title_key').notNull().default(''),
    /**
     * `a/b`, or the empty string for the root — never null.
     *
     * Two spellings of "no folder" is how a `WHERE folder = ''` ends up
     * silently missing half the rows, and this column is filtered on constantly
     * once there is a tree in the sidebar.
     */
    folder: text('folder').notNull().default(''),
    pinned: integer('pinned').notNull().default(0),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index('notes_title_key_idx').on(t.titleKey), index('notes_folder_idx').on(t.folder)]
);

/**
 * Which note links to which, rebuilt from the body on every write.
 *
 * ### The target is a *name*, not an id, and that is the whole design
 *
 * Obsidian's most useful behaviour is that `[[Reading List]]` written before
 * that note exists becomes a live link the moment you create it. Resolving to
 * an id at write time would lose exactly that — the link would be stored as
 * "points at nothing" forever, and creating the note later would fix nothing.
 *
 * So the target is the normalised title and resolution happens in the join.
 * Renaming a note therefore breaks links pointing at the old name, which is
 * also what Obsidian does unless it rewrites the files, and is the honest
 * consequence of names being the thing people type.
 *
 * Derived rather than authoritative: the body is the truth and this is an index
 * over it, which is why `reindexNote` rewrites the lot rather than diffing.
 */
export const noteLinks = sqliteTable(
  'note_links',
  {
    id: id(),
    fromId: text('from_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    /** `noteKey()` of the target, which is what `notes.title_key` holds. */
    target: text('target').notNull(),
    /** As written, so an unresolved link can be shown the way it was typed. */
    display: text('display').notNull().default(''),
  },
  (t) => [index('note_links_from_idx').on(t.fromId), index('note_links_target_idx').on(t.target)]
);

/** Tags found in a body, rebuilt on write beside the links. */
/**
 * Folders that exist before anything is in them.
 *
 * A folder is otherwise a path prefix on notes and nothing else, which is a
 * good model — it needs no maintenance, it cannot disagree with where the notes
 * actually are, and moving one is a single prefix rewrite. What it cannot do is
 * hold nothing, so "New folder" had nowhere to put the answer.
 *
 * This is the smallest thing that fixes that: a list of paths made by hand.
 * `folderTree` unions it with the derived ones, so a folder that appears
 * because a note is filed there still needs no row here, and the two can never
 * contradict each other — the derived side always wins on counts.
 *
 * The path is the key, so declaring one twice is not an error and the table
 * cannot hold the same folder twice.
 */
export const noteFolders = sqliteTable('note_folders', {
  path: text('path').primaryKey(),
  createdAt: integer('created_at').notNull(),
});

export const noteTags = sqliteTable(
  'note_tags',
  {
    id: id(),
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    tag: text('tag').notNull(),
  },
  (t) => [index('note_tags_note_idx').on(t.noteId), index('note_tags_tag_idx').on(t.tag)]
);

/**
 * A picture or file pasted into a note.
 *
 * The bytes live in `data/notes/` beside the database, not in it — the same
 * call the habit pictures and the app logo make, and for the same reason: a
 * notes list is fetched on every page load and has no business carrying a JPEG.
 *
 * `noteId` is nullable so an upload can be stored the instant it is dropped,
 * before the note it belongs to has been saved. An orphan is a file on disk
 * with a row pointing at it, which is recoverable; a failed upload because the
 * note did not exist yet is a paste that silently does nothing.
 */
export const noteFiles = sqliteTable(
  'note_files',
  {
    id: id(),
    noteId: text('note_id').references(() => notes.id, { onDelete: 'cascade' }),
    /** What it was called when it arrived, for the download and the alt text. */
    name: text('name').notNull(),
    /** The stored extension, which is what the served path ends in. */
    ext: text('ext').notNull(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull().default(0),
    createdAt: now(),
  },
  (t) => [index('note_files_note_idx').on(t.noteId)]
);

/**
 * The nudge queue — the part of the schema the whole app exists for.
 *
 * A nudge is not a notification. It is a *request* to interrupt, which sits
 * here until the attention model says the moment is good enough.
 */
export const nudges = sqliteTable(
  'nudges',
  {
    id: id(),
    title: text('title').notNull(),
    body: text('body'),
    taskId: text('task_id').references(() => tasks.id, { onDelete: 'cascade' }),
    habitId: text('habit_id').references(() => habits.id, { onDelete: 'cascade' }),
    earliestAt: integer('earliest_at').notNull().$defaultFn(() => Date.now()),
    deadlineAt: integer('deadline_at'),
    /**
     * Drop it unfired after this. Recurring reminders set it, because a "drink
     * water" from two hours ago is worthless — without expiry a long gaming
     * session ends in a stack of identical toasts, which is worse than silence.
     */
    expiresAt: integer('expires_at'),
    minQuality: text('min_quality').notNull().default('decent'),
    /**
     * Resolved at sweep time from the task or habit and the default, so the
     * answer is the one that applied when this was queued.
     *
     * notNull here, unlike on the rows it comes from: by the time something is
     * in the queue "undecided" has been decided. Keeping it inheritable would
     * mean re-reading the source row on every delivery pass, and a nudge whose
     * task has since been deleted would have nothing to inherit from.
     */
    pushToPhone: integer('push_to_phone').notNull().default(1),
    /** The popup title's colour, `#rrggbb`, from a blueprint's "Nudge me". Null is the app's accent. */
    accent: text('accent'),
    /**
     * Which part of the app raised it: `habit`, `task`, `other`, or a package's
     * own (`manga-release`, `calendar`…), from `raiseNudge`. Settings →
     * Notifications counts by it and switches by it. Null on older rows.
     */
    kind: text('kind'),
    state: text('state').notNull().default('pending'),
    snoozeUntil: integer('snooze_until'),
    deliveredAt: integer('delivered_at'),
    deliveredDeviceId: text('delivered_device_id'),
    /** How many times this has been shown — for spotting nudges being ignored. */
    attempts: integer('attempts').notNull().default(0),
    /** True when it fired on its deadline rather than at a good moment. */
    escalated: integer('escalated').notNull().default(0),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [index('nudges_state_earliest_idx').on(t.state, t.earliestAt)]
);

/**
 * Raw attention history. Feeds time tracking ("what was I actually doing at
 * 3pm") and, later, tuning the stopping-point heuristics against reality.
 * Expected to grow fast — prune it on a schedule rather than keeping it forever.
 */
export const attentionSamples = sqliteTable(
  'attention_samples',
  {
    id: id(),
    at: integer('at').notNull(),
    state: text('state').notNull(),
    reason: text('reason').notNull(),
    exe: text('exe'),
    title: text('title'),
    idleMs: integer('idle_ms').notNull().default(0),
    /** JSON array. Denormalised on purpose; this table is append-only log data. */
    liveGames: text('live_games').notNull().default('[]'),
    stoppingQuality: text('stopping_quality'),
    /**
     * Recorded because idle time alone can't explain why a phone nudge did or
     * didn't fire. Without it, "you were idle 52 minutes and nothing pushed" is
     * unanswerable after the fact.
     */
    audioPlaying: integer('audio_playing').notNull().default(0),
    awayFromPc: integer('away_from_pc').notNull().default(0),
    createdAt: now(),
  },
  (t) => [index('attention_samples_at_idx').on(t.at)]
);

/**
 * One row, id 'singleton'. There is one user, so preferences are columns rather
 * than a key-value bag — typed, migratable, and greppable.
 */
export const settings = sqliteTable('settings', {
  id: text('id').primaryKey().$defaultFn(() => 'singleton'),

  /**
   * Quiet hours as minutes since local midnight. Start > end wraps past
   * midnight, which is the normal case for sleep.
   *
   * `quietHoursEnabled` is a real flag rather than inferring "off" from
   * start == end. A sentinel value meant turning it off destroyed the times and
   * left nothing to turn back on.
   */
  quietHoursEnabled: integer('quiet_hours_enabled').notNull().default(0),
  quietStartMinute: integer('quiet_start_minute').notNull().default(23 * 60),
  quietEndMinute: integer('quiet_end_minute').notNull().default(7 * 60 + 30),

  /**
   * Follow Windows' own Do Not Disturb. Costs nothing — the agent already reads
   * it — and works for any sleep pattern, because it's a switch that gets
   * flipped when you actually go to bed rather than at a predicted hour.
   */
  followWindowsDnd: integer('follow_windows_dnd').notNull().default(1),

  /** Manual pause, as an absolute time. Null means not paused. */
  dndUntil: integer('dnd_until'),

  /** Master switch, so everything can be silenced without losing the settings. */
  remindersEnabled: integer('reminders_enabled').notNull().default(1),

  /**
   * Play a short tone with each popup.
   *
   * On by default, unlike voice: this is a sound attached to something you
   * already asked to be told about, not a new capability that holds a device
   * open. It is still a switch, because a noise you cannot turn off is the
   * fastest way to make someone turn the whole app off instead.
   */
  soundEnabled: integer('sound_enabled').notNull().default(1),
  /** How loud the app's tones are, 0 to 100. Half by default: they were too loud at full. */
  soundVolume: integer('sound_volume').notNull().default(50),

  /**
   * Which tone each moment gets, by name from the agent's palette.
   *
   * Four columns rather than one JSON blob, because there are exactly four
   * moments worth a sound and they are a fixed list — the same reasoning that
   * makes every other preference here a column. A blob would be one migration
   * cheaper and would give up the typing, the defaults and the greppability.
   *
   * Empty means "the agent's default for that event". Storing the default name
   * instead would freeze today's choice: change `DEFAULT_TONE` later and every
   * install that never touched the setting would keep the old sound, with
   * nothing on screen to say why.
   */
  soundWake: text('sound_wake').notNull().default(''),
  soundOk: text('sound_ok').notNull().default(''),
  soundMiss: text('sound_miss').notNull().default(''),
  soundNudge: text('sound_nudge').notNull().default(''),

  /**
   * How the app looks. Stored server-side rather than in the browser so the
   * phone and the PC agree — picking a colour on one and finding the other
   * still amber would read as the setting not having saved.
   *
   * `theme` is 'dark' | 'light' | 'system'; `accent_color` is one of
   * ACCENT_COLORS. Both are validated by the schema in `shared` rather than by
   * a database constraint, so adding a colour is a one-line change there.
   */
  theme: text('theme').notNull().default('dark'),
  accentColor: text('accent_color').notNull().default('blue'),

  /** One of LOGO_SHAPES. `image` uses the uploaded file. */
  logoShape: text('logo_shape').notNull().default('pause'),
  /**
   * Bumped on every upload, and used as a cache-busting query on the icon URLs.
   *
   * Necessary because the icons live at fixed paths that browsers, the iOS home
   * screen and the Windows shell all cache hard. Without a changing URL,
   * replacing the picture would leave the old one on screen indefinitely with
   * nothing to suggest why.
   */
  logoVersion: integer('logo_version').notNull().default(0),

  /**
   * VAPID keypair for web push, generated once on first use.
   *
   * The private key is a secret, but it lives in the same gitignored database
   * as everything else personal here, so it needs no separate handling. Only
   * the public half is ever sent to a browser.
   */
  vapidPublicKey: text('vapid_public_key'),
  vapidPrivateKey: text('vapid_private_key'),

  /** Send nudges to the phone when you are away from the PC. */
  pushEnabled: integer('push_enabled').notNull().default(1),

  /**
   * What a task or habit that hasn't said gets. The master switch above is
   * still what decides whether the phone is used at all.
   *
   * Two settings rather than one because they answer different questions.
   * `pushEnabled` is "does this install push to a phone"; this is "of the
   * things that could, which do by default". Folding them together would make
   * switching push off and setting the default to no indistinguishable, and
   * only one of those leaves per-item choices intact when you switch back.
   */
  pushDefault: integer('push_default').notNull().default(1),

  /**
   * Off by default, and deliberately so: this is the only feature in the app
   * that holds the microphone open, and that should be a thing you turn on
   * rather than a thing you discover is already running.
   */
  voiceEnabled: integer('voice_enabled').notNull().default(0),

  /** Plain text, changeable at any time. See wakeWordSchema for why. */
  wakeWord: text('wake_word').notNull().default('hey everything'),

  /**
   * Reject commands that don't sound like you. With an always-on microphone
   * this is doing real work — it is what stops the television, a video, or
   * someone else in the room from logging your habits.
   */
  /**
   * Off until a voiceprint exists, and switched on by enrolment rather than
   * defaulting to on. On by default would mean the settings screen showing
   * "only respond to my voice: on" while nothing was enrolled and nothing was
   * being checked — a switch claiming a protection it was not providing.
   */
  requireKnownSpeaker: integer('require_known_speaker').notNull().default(0),
  /**
   * Words that keep being heard *as* the wake word but are not it.
   *
   * Comma-separated, and they go into the wake grammar alongside the wake word
   * — not to be matched, but so the decoder has a better home for that sound
   * than the one real phrase it would otherwise be forced onto.
   */
  wakeDecoys: text('wake_decoys').notNull().default(''),
  /**
   * Other ways the wake word comes out when *you* say it, which count as it:
   * "jervis" for "jarvis". Comma-separated, listened for beside the wake word,
   * and the opposite of a decoy, since a hit on one wakes it. See 0053.
   */
  wakeAlikes: text('wake_alikes').notNull().default(''),
  /**
   * Cosine similarity, in percent, a speaker embedding must reach to count as
   * you. Strict on purpose: a false accept logs a habit you didn't do, which is
   * quietly wrong data, while a false reject only means saying it again.
   */
  speakerThreshold: integer('speaker_threshold_pct').notNull().default(55),

  /**
   * The enrolled voiceprint: a JSON array of floats, averaged over the
   * enrolment clips. Not a secret in the vault sense — it cannot reconstruct
   * your voice — but it is personal, so it lives here and never leaves the box.
   */
  voiceprint: text('voiceprint'),
  voiceprintSamples: integer('voiceprint_samples').notNull().default(0),

  /**
   * Which microphone to listen on, by name. Null follows the Windows default.
   * A name rather than an index because Windows renumbers inputs when devices
   * come and go, and a stale index means quietly listening to the wrong thing.
   */
  voiceInputDevice: text('voice_input_device'),

  /**
   * Listening is paused until this time. `-1` means paused until you turn it
   * back on by hand — distinct from null (not paused), so "stop listening" can
   * mean either "for a bit" or "until I say so" and the difference survives a
   * restart.
   */
  voicePausedUntil: integer('voice_paused_until'),

  /**
   * Seconds it keeps listening after answering, with no wake word needed.
   * 0 switches follow-ups off entirely — the microphone closes as soon as a
   * command is done, which is the conservative choice and a legitimate one.
   */
  voiceFollowUpSeconds: integer('voice_follow_up_seconds').notNull().default(6),
  /** The same, but after a miss — repeating yourself takes longer than adding. */
  voiceRetrySeconds: integer('voice_retry_seconds').notNull().default(8),
  /**
   * Use the follow-up time for a miss as well, and stop asking about it.
   *
   * The stored `voiceRetrySeconds` is **not** overwritten while this is on —
   * it is resolved on read, so unticking gives back the number you chose rather
   * than whatever the follow-up happened to be. Same reasoning as quiet hours
   * keeping its times when it is switched off.
   */
  voiceRetryMatchesFollowUp: integer('voice_retry_matches_follow_up').notNull().default(0),

  /**
   * A key combination that switches voice on and off, from anywhere.
   *
   * Null is unset, which is the default: this registers a *system-wide* hotkey,
   * so shipping one would take a combination away from every other program on
   * the machine for a feature you had not asked for.
   *
   * Stored as the same `ctrl+shift+m` spelling a `hotkey` voice command uses,
   * and validated by the same `parseHotkey` — which already requires a modifier,
   * and matters twice as much here: a bare letter registered globally would
   * swallow that key everywhere.
   */
  voiceToggleHotkey: text('voice_toggle_hotkey'),

  /**
   * A key combination that starts listening without the wake word.
   *
   * The wake word is for when your hands are busy; this is for when they are
   * not, and it is strictly more reliable — nothing has to be heard correctly
   * before it works.
   */
  voiceListenHotkey: text('voice_listen_hotkey'),

  /**
   * Whether that shortcut works while voice is switched *off*.
   *
   * Off by default, because the whole meaning of switching voice off is that
   * the microphone is closed — a key that quietly reopens it is not something
   * to hand somebody who has not asked for it.
   *
   * Switched on it is push-to-talk: voice stays off, the models stay unloaded,
   * and the key opens the microphone for **one exchange** before closing it
   * again. That is affordable only because the models load in about 0.2s, which
   * is exactly the trade this project's leanness note describes — the 198MB
   * resident cost is the price of an always-on wake word, not of listening.
   */
  voiceListenHotkeyWhileOff: integer('voice_listen_hotkey_while_off').notNull().default(0),

  /**
   * How often an open Dashboard refetches on its own, in seconds. 0 is off.
   *
   * **Off is the default, and it is not laziness.** Nothing in this app polls:
   * the server announces changes over `/api/events` and every reader refetches
   * the moment one lands, which is why a task ticked off on the phone appears
   * on the PC immediately without anything running on a clock.
   *
   * What that cannot cover is data that changes *at somebody else's server*
   * without anybody telling us — a friend going idle on Steam, an hour passing
   * in the weather forecast, a timer on screen counting up. Those only move
   * when something happens to trigger a read, so a Dashboard left open sits
   * still. This is the switch for that, and it is opt-in because it is the one
   * thing here that spends requests on a clock.
   */
  dashboardRefreshSeconds: integer('dashboard_refresh_seconds').notNull().default(0),

  /**
   * The width at or above which the menu docks itself beside the content.
   *
   * It was 900, hard-coded, and 900 was the answer to "is there room for a
   * drawer beside a task list" — one column of short lines. A screen that has
   * columns of its own is squeezed a long way above that, so the default is
   * 1200 and the number is a setting because the right answer depends on the
   * monitor and on which screen you spend your time in.
   */
  drawerBreakpoint: integer('drawer_breakpoint').notNull().default(1200),

  /**
   * Whether the menu starts docked on a wide screen.
   *
   * The *default*, not a live record of the toggle: collapsing the menu to read
   * something is a thing you do for a minute, and having that survive to the
   * next launch would make a temporary choice permanent by accident. Which way
   * the app opens is the decision worth storing.
   */
  drawerDocked: integer('drawer_docked').notNull().default(1),

  /**
   * Watch for games at all.
   *
   * Off means the attention monitor never reports `in-game`, so a match looks
   * like ordinary use and nudges arrive as they would at the desktop. It does
   * not stop the *list* being kept — turning it back on should not mean
   * rediscovering everything.
   */
  gameDetectionEnabled: integer('game_detection_enabled').notNull().default(1),
  /**
   * Whether the agent may look at what is on the screen: the window in front,
   * its title, and which games are running. Asked in onboarding, for everyone,
   * since a friend here for the reader may not want it.
   *
   * Off, the agent stops reading the foreground window and scanning processes,
   * and the server stores no window name or title even if an older agent sends
   * one. What is left is whether you are at the PC (idle time, sound, Windows'
   * Do Not Disturb), which is what sends a reminder to the phone when you are
   * away. Game detection is off with it, whatever its own switch says.
   */
  noticeActivity: integer('notice_activity').notNull().default(1),
  /**
   * Whether a running game blocks nudges by default.
   *
   * Off is the behaviour this app was built around: `in-game` is not a moment,
   * and only a passed deadline breaks through. A per-game `allowInterruptions`
   * overrides it either way.
   */
  interruptDuringGames: integer('interrupt_during_games').notNull().default(0),

  /** Where the popup appears, and on which screen. Null screen = the mouse's. */
  overlayPlacement: text('overlay_placement').notNull().default('cursor'),
  overlayScreen: text('overlay_screen'),
  /**
   * An emoji, the literal `file` when you uploaded a picture, or empty for
   * none. The picture itself lives beside the database rather than in it —
   * a settings row read on every page load has no business carrying an image.
   */
  overlayAvatar: text('overlay_avatar').notNull().default(''),

  /**
   * Services to leave out of the lists, as a JSON array of provider ids.
   *
   * **One switch, two effects, because each service only contributes one kind
   * of thing.** Hiding Steam, Discord or Riot drops people from Friends; hiding
   * YouTube drops its channels from Following and Spotify drops its artists.
   * Splitting it into separate friend and follow settings would have meant two
   * lists where no provider ever appeared in both.
   *
   * Here rather than in the integrations feature's own tables because there is
   * nowhere better: Riot has no account row at all — the agent finds the client
   * or it does not — so a `hidden` flag on `integration_accounts` could not
   * express the one people most want to hide. Voice keeps its settings here for
   * the same reason, and this column is a list of opaque slugs, so core still
   * knows nothing about what a provider *is*.
   *
   * Empty is the default and means the lists are whole.
   */
  hiddenProviders: text('hidden_providers').notNull().default('[]'),
  /**
   * The kinds of nudge switched off whose package has no switch of its own
   * (`nudge-kinds.ts`). A JSON array of ids, opaque to core like
   * `hidden_providers`, since most ids belong to packages.
   */
  nudgeKindsOff: text('nudge_kinds_off').notNull().default('[]'),

  /**
   * What sits in the Dashboard's side column, if anything.
   *
   * An **opaque id**, not validated against anything, for the same reason
   * `hidden_providers` is not: the interesting panels come from features that
   * can be deleted, and core checking the value against a list of them would be
   * core depending on a feature. An id nothing answers to renders no panel,
   * which is also the right behaviour when a feature is switched off — the
   * setting goes quiet and comes back when the feature does, rather than being
   * silently rewritten to empty behind your back.
   *
   * Empty is the default: the Dashboard is one column until you ask for two.
   * Server-side rather than `localStorage` like the theme and the accent, so
   * choosing a panel on the PC does not leave the phone showing the old one.
   */
  dashboardPanel: text('dashboard_panel').notNull().default(''),
  /**
   * Whether the live panel shows everyone or only the starred ones.
   *
   * `all` or `favourites`, and `all` is the default because a panel that starts
   * empty until you have gone and starred something looks broken. In core
   * `settings` for the same reason `hidden_providers` is: it is a preference
   * about a *panel*, and panels are a core concept — the feature owns what goes
   * in the column, core owns the slot and how it is filtered.
   */
  livePanelScope: text('live_panel_scope').notNull().default('all'),
  /**
   * What the Dashboard's side column holds, in order, as a JSON array.
   *
   * Stored as JSON text for the same reason `hidden_providers` is: SQLite has no
   * array type, and this is only ever read and written whole. The ids are opaque
   * — they come from features that can be deleted, so core validates the shape
   * and never the values.
   *
   * **`dashboard_panel` above is kept in step as the first entry**, and is not
   * dead weight: the PWA and the server update independently, so a browser
   * holding an older bundle still reads a single panel and shows something
   * sensible rather than an empty column. It is written by the same route and
   * never read back by anything current.
   */
  dashboardPanels: text('dashboard_panels').notNull().default('[]'),

  /**
   * What is on the Dashboard's **main** column, and in what order.
   *
   * The same shape as `dashboard_panels` and for the same reasons: opaque ids,
   * nothing validating them, so an id belonging to a package that is switched
   * off keeps its place and comes back with the package.
   *
   * **Empty means the default order, not an empty Dashboard**, which is the one
   * place this differs from the panel list. An empty side column is a real
   * choice somebody makes; an empty Dashboard is not, and it is what every
   * existing install would have had on the morning this shipped.
   */
  dashboardBlocks: text('dashboard_blocks').notNull().default('[]'),

  updatedAt: touched(),
});

export const devices = sqliteTable('devices', {
  id: id(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),
  /** SHA-256 of the bearer token. The token itself is shown once, at pairing. */
  tokenHash: text('token_hash').notNull().unique(),
  /** Web Push subscription JSON, for the phone. Null until the PWA registers. */
  pushSubscription: text('push_subscription'),
  lastSeenAt: integer('last_seen_at'),
  revokedAt: integer('revoked_at'),
  createdAt: now(),
});

/**
 * The vault's key material. One row, id 'singleton'.
 *
 * Holds no secrets in the clear: the vault key exists here only in wrapped
 * form, and each wrapping is itself authenticated, so a wrong master password
 * fails to unwrap rather than yielding a plausible-looking wrong key.
 */
export const vault = sqliteTable('vault', {
  id: text('id').primaryKey().$defaultFn(() => 'singleton'),

  /** Argon2id salt and cost, stored so parameters can be raised later without
   *  locking you out of a vault created under the old ones. */
  kdfSalt: text('kdf_salt').notNull(),
  kdfVersion: integer('kdf_version').notNull().default(1),
  kdfMemoryKiB: integer('kdf_memory_kib').notNull(),
  kdfPasses: integer('kdf_passes').notNull(),
  kdfParallelism: integer('kdf_parallelism').notNull(),

  /** vaultKey sealed under the key derived from the master password. */
  wrappedByPassword: text('wrapped_by_password').notNull(),
  /** vaultKey sealed under the recovery code. Null if recovery was declined. */
  wrappedByRecovery: text('wrapped_by_recovery'),

  createdAt: now(),
  updatedAt: touched(),
});

/**
 * One encrypted entry per row, and *everything* is inside the blob — title,
 * username, URL, password, notes.
 *
 * No plaintext label column. This database syncs to OneDrive, and a list of
 * which services you have accounts with is worth protecting even when the
 * passwords themselves are safe. The cost is that the item list can't render
 * until the vault is unlocked, which is the correct trade.
 */
export const vaultEntries = sqliteTable('vault_entries', {
  id: id(),
  /** Base64 of nonce ‖ ciphertext ‖ GCM tag. */
  sealed: text('sealed').notNull(),
  createdAt: now(),
  updatedAt: touched(),
});

/* ------------------------------------------------------------------ */
/* App integrations                                                    */
/* ------------------------------------------------------------------ */

/**
 * One row per connected outside service. Holds the credentials.
 *
 * **These are live bearer tokens to your Spotify and Google accounts, and they
 * are not under the vault key.** That is a deliberate choice and worth stating
 * where the columns are: the vault is unlocked by typing a master password, and
 * a library sync that runs while you are out cannot type one. Putting these
 * behind it would mean the feature only worked while you were sitting there
 * having just unlocked the vault, which is not a feature.
 *
 * So they live here, in the same gitignored database as everything else
 * personal, and the mitigation is the same one the rest of the app relies on:
 * `npm run publish-check` refuses to pass on a tracked database. Every scope
 * requested is read-only, so the worst a leaked token does is read a playlist.
 */
export const integrationAccounts = sqliteTable('integration_accounts', {
  /** The provider id itself — there is one of you, so one account per service. */
  id: text('id').primaryKey(),
  /** Whatever the service calls you. Shown so you can tell which account it is. */
  accountName: text('account_name'),
  /** The service's own id for you, which display names are not a substitute for. */
  accountId: text('account_id'),

  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  /** Absolute, not a duration — a duration is only meaningful next to the
   *  moment it was issued, and that moment is exactly what a restart forgets. */
  expiresAt: integer('expires_at'),
  /**
   * What was actually granted, which is not what was asked for. Discord will
   * hand back a token with `identify` and quietly drop the presence scope; the
   * screen has to be able to say so rather than showing an empty friends list.
   */
  scopes: text('scopes').notNull().default('[]'),

  /** For `api-key` providers: the key, and whatever identifies you to them. */
  apiKey: text('api_key'),
  externalId: text('external_id'),

  /**
   * Which installation of the service to talk to, for the ones that are not a
   * single address.
   *
   * Every provider here but Canvas has exactly one host, hard-coded beside the
   * fetch where it belongs. Canvas is per-school, so the address is half the
   * credential — and it is a *column* rather than being folded into
   * `external_id` because that field means "who you are to them" and a hostname
   * is not that. Storing it there would have worked and read as a mistake
   * forever after.
   *
   * Generic on purpose: anything self-hosted joins by filling this in.
   */
  baseUrl: text('base_url'),

  /**
   * The OAuth application's own id and secret, when they were typed into the
   * app rather than left in the environment.
   *
   * On this row, next to the token, because they belong to the same connection
   * and go away with it. The env var is read only when the column is null, so
   * pasting a value here always wins — an env var that silently took precedence
   * would make re-pasting a client id appear to work and change nothing.
   *
   * A row can exist with these set and no token at all: that is "configured but
   * not connected", which is why `connected` is decided by the presence of a
   * token rather than by the row existing.
   */
  clientId: text('client_id'),
  clientSecret: text('client_secret'),

  /**
   * The provider refused this application's optional scopes, so stop asking.
   *
   * Set when the authorize page answers `invalid_scope`. That happens *before*
   * any token exists, so without remembering it the next Connect asks for the
   * same refused scope and fails identically — the account is simply
   * unconnectable, with no way out from inside the app.
   *
   * Cleared by the button on the card, for once the gated feature has been
   * enabled at the provider's end.
   */
  optionalScopesRefused: integer('optional_scopes_refused').notNull().default(0),

  /**
   * Per-provider switches that change what a sync does, as JSON.
   *
   * JSON rather than a column each, because these are provider-specific and a
   * `youtube_skip_liked` column on a table shared by five services describes the
   * wrong thing. Read whole, written whole, and validated by
   * `providerOptionsSchema` on the way in.
   */
  options: text('options').notNull().default('{}'),

  /** Per-capability sync clock, as JSON: { playlists: 1786…, follows: 1786… }. */
  syncedAt: text('synced_at').notNull().default('{}'),
  /** Last failure, kept until the next success. A connection that stopped
   *  working must say why on the screen, not just stop producing rows. */
  lastError: text('last_error'),

  createdAt: now(),
  updatedAt: touched(),
});

/**
 * A track or a video, deduplicated across every playlist it appears in.
 *
 * Keyed by (provider, provider_id) rather than by title: the same song appears
 * in six playlists with one row, so a category assigned once is a category
 * assigned everywhere. That is the whole reason this is a table and not a JSON
 * blob hanging off each playlist.
 */
export const mediaItems = sqliteTable(
  'media_items',
  {
    id: id(),
    provider: text('provider').notNull(),
    /** Spotify track id, YouTube video id. */
    providerItemId: text('provider_item_id').notNull(),
    kind: text('kind').notNull(),

    title: text('title').notNull(),
    /** Artist, or channel. One field because it answers one question. */
    creator: text('creator'),
    /**
     * The provider's ids for those artists or that channel, as a JSON array.
     *
     * `creator` is a display name — "Bicep", or "A$AP Rocky, Skepta" for a
     * collaboration — and matching a followed artist to their tracks by name
     * gets both halves wrong: a joint track does not equal either artist's
     * name, and a short name is a substring of longer ones. These are the same
     * ids `follows.provider_account_id` holds, so the join is exact.
     *
     * An array because a track genuinely has several artists and each of them
     * should count it. JSON rather than a join table because it is only ever
     * read whole, and a two-row side table per track is a lot of rows to carry
     * for a number on one screen.
     */
    creatorIds: text('creator_ids').notNull().default('[]'),
    album: text('album'),
    durationMs: integer('duration_ms'),
    url: text('url'),
    artUrl: text('art_url'),

    /** JSON array of the provider's own genre strings, kept verbatim. */
    genres: text('genres').notNull().default('[]'),
    /**
     * The family `categoriseGenres` folded those into, stored rather than
     * derived on read so the library can be grouped and counted in SQL.
     *
     * Recomputed on every sync, which makes it a cache rather than data: when
     * the keyword table gets better, the next sync fixes every row, and nothing
     * has to migrate.
     */
    category: text('category').notNull().default('unknown'),
    /** Which genre string decided it. Null means nothing did — see `unknown`. */
    categoryBecause: text('category_because'),

    releasedAt: integer('released_at'),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [
    // Unique, and that is the deduplication: a track in six playlists is one
    // row, so the category assigned to it is assigned once.
    uniqueIndex('media_items_provider_idx').on(t.provider, t.providerItemId),
    index('media_items_category_idx').on(t.category),
  ]
);

export const mediaCollections = sqliteTable(
  'media_collections',
  {
    id: id(),
    provider: text('provider').notNull(),
    /**
     * notNull, and the pseudo-playlists get a literal — `saved`, `subscriptions`
     * — rather than a null.
     *
     * SQLite treats every NULL as distinct in a unique index, so a nullable
     * column here would let "Liked Songs" be inserted afresh on every sync while
     * the index that was supposed to prevent exactly that reported no conflict.
     */
    providerCollectionId: text('provider_collection_id').notNull(),
    /** playlist | saved | subscriptions. */
    kind: text('kind').notNull().default('playlist'),
    name: text('name').notNull(),
    description: text('description'),
    artUrl: text('art_url'),
    /** What the provider claims, which can exceed what we managed to fetch. */
    itemCount: integer('item_count').notNull().default(0),
    /** The provider's own version marker, so an unchanged playlist is skipped. */
    snapshotId: text('snapshot_id'),
    /**
     * Leave this one out of syncs, and out of the "in my playlists" counts.
     *
     * Per playlist rather than a provider-wide switch, which is what this
     * started as ("skip Liked Videos"): the reason to skip one is that it is
     * enormous and drowns everything else, and that is a property of the
     * playlist and not of YouTube.
     *
     * Set on *insert* only for the ones ignored by default, so unticking a box
     * is not quietly undone by the next sync.
     */
    ignored: integer('ignored').notNull().default(0),
    syncedAt: integer('synced_at'),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [uniqueIndex('media_collections_provider_idx').on(t.provider, t.providerCollectionId)]
);

export const mediaCollectionItems = sqliteTable(
  'media_collection_items',
  {
    id: id(),
    collectionId: text('collection_id')
      .notNull()
      .references(() => mediaCollections.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => mediaItems.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    addedAt: integer('added_at'),
  },
  (t) => [index('media_collection_items_collection_idx').on(t.collectionId, t.position)]
);

/**
 * Who is online, as a current snapshot rather than a log.
 *
 * Upserted in place and never appended to, which is what keeps this feature
 * inside the leanness budget: forty friends is forty rows forever, however long
 * the app runs. A presence *history* would be the interesting thing to have and
 * is exactly what turns a cheap feature into an attention sampler for other
 * people's evenings, so it is not kept.
 */
export const friends = sqliteTable(
  'friends',
  {
    id: id(),
    provider: text('provider').notNull(),
    providerUserId: text('provider_user_id').notNull(),
    name: text('name').notNull(),
    avatarUrl: text('avatar_url'),
    /** offline | online | away | in-game. */
    state: text('state').notNull().default('offline'),
    game: text('game'),
    detail: text('detail'),
    lastOnlineAt: integer('last_online_at'),
    /**
     * When this account was *first seen in the state it is in now*.
     *
     * The column exists so the screen can say how long somebody has been away
     * rather than only that they are — "away" and "away for three hours" are
     * different answers to "should I bother them", and only the second one is
     * useful.
     *
     * Kept across an unchanged sync and reset the moment the state differs,
     * which is the whole trick: `replaceFriends` runs every time the list is
     * read, so writing `now` unconditionally would peg every timer to zero
     * forever.
     *
     * **Null means "we have not seen it change yet"**, and the screen shows no
     * timer for it rather than guessing. Every value is really a lower bound —
     * it is measured from when this app first noticed, not from when the person
     * actually walked away — and pretending otherwise would be the confident
     * kind of wrong this screen exists to avoid.
     */
    stateSince: integer('state_since'),
    /**
     * Which real person this account belongs to, when you have said.
     *
     * Two rows sharing one of these are the same human on two services — a
     * Discord handle and a Steam profile — and the friends list shows them as
     * one entry. Null means unlinked, which is most of them.
     *
     * A shared id rather than a `links` table because the relation is a
     * grouping, not a pair: a third service joins by taking the same id, and
     * unlinking is setting one back to null. There is no join to write and no
     * pair to keep symmetrical.
     *
     * It survives a sync because `replaceFriends` upserts and never touches
     * this column — losing your linking every time Steam refreshed would make
     * the feature pointless.
     */
    personId: text('person_id'),
    /** When we last heard anything about this person, fresh or not. */
    seenAt: integer('seen_at').notNull().$defaultFn(() => Date.now()),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [
    uniqueIndex('friends_provider_user_idx').on(t.provider, t.providerUserId),
    index('friends_person_idx').on(t.personId),
  ]
);

/**
 * Accounts you follow or subscribe to — YouTube channels, Spotify artists.
 *
 * Its own table rather than a collection of channels, which is what this was
 * first. That shape stored a channel as a `media_item` of kind `video`, so every
 * subscription landed in the library with no duration, no album and no play, and
 * was counted in the Music tab's category breakdown as though it were a track.
 *
 * A followed account is a third kind of thing here: not a friend, because it has
 * no presence and never will, and not a track, because it has none of a track's
 * fields. Filing it as either is what put "Spotify — friends: not possible" on a
 * screen about who is online.
 *
 * Snapshot-shaped like `friends`, for the same reasons: upserted in place so ids
 * stay stable, pruned by `seenAt` so an unsubscribe actually disappears.
 */
export const follows = sqliteTable(
  'follows',
  {
    id: id(),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    /** channel | artist. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    url: text('url'),
    avatarUrl: text('avatar_url'),
    /** JSON array of the provider's genre strings. Artists only. */
    genres: text('genres').notNull().default('[]'),
    /** Folded from `genres`, so the list groups without re-deriving on read. */
    category: text('category').notNull().default('unknown'),
    categoryBecause: text('category_because'),
    followerCount: integer('follower_count'),
    /**
     * Starred, so the Dashboard panel can be narrowed to the handful you care
     * about rather than everyone you have ever followed.
     *
     * **On `follows` rather than in its own table**, and it survives a sync
     * because `replaceFollows` lists the columns it overwrites explicitly — the
     * same protection `group_id` and `is_primary` already rely on. What does
     * take it away is unfollowing: the prune-by-`seen_at` at the end of that
     * function removes the row, which is the right answer rather than keeping a
     * favourite for somebody you no longer follow.
     *
     * Generic on purpose. The Live tab is the only place that stars anything
     * today, but a favourite artist or subscription is the same idea and needs
     * no second column.
     */
    favourite: integer('favourite').notNull().default(0),
    /**
     * Accounts that are the same creator, the way `friends.person_id` groups
     * accounts that are the same person. Null means it stands alone.
     *
     * **Unlike friends, two of these may be on the same service.** A creator
     * routinely runs a main channel and a clips channel, and refusing to join
     * them would rule out the commonest reason to want this at all. Friends
     * keeps the opposite rule because one person has one Discord.
     */
    groupId: text('group_id'),
    /**
     * The one whose name, picture and link the merged row wears.
     *
     * Chosen by hand rather than by a preference order like
     * `IDENTITY_PREFERENCE` does for friends. There is no honest ranking here:
     * which of two YouTube channels is "the main one" is a fact about the
     * creator that no rule can derive, and picking the bigger or the older one
     * would be wrong often enough to be annoying.
     *
     * Exactly one row per group carries it. Meaningless without a `group_id`,
     * and the unlink path promotes another rather than leaving a group headless.
     */
    isPrimary: integer('is_primary').notNull().default(0),
    seenAt: integer('seen_at').notNull().$defaultFn(() => Date.now()),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [
    uniqueIndex('follows_provider_account_idx').on(t.provider, t.providerAccountId),
    index('follows_group_idx').on(t.groupId),
  ]
);

/**
 * "This item from a service has already been turned into a task."
 *
 * A separate table rather than a `(source, source_id)` pair on `tasks`, and the
 * reason is the row that has to survive its task: **deleting a synced task must
 * be permanent.** Dedupe by looking for the task itself would recreate it on the
 * next sync — you throw away an assignment you have already dealt with, and it
 * is back within the minute with nothing on screen to explain why. Whichever way
 * that argument is had, the user loses it.
 *
 * So the link is the memory. `task_id` goes null when the task goes, and a null
 * one means "we made this once and it is gone" — which is a decision, not a gap,
 * and is never acted on again. It is also what lets an assignment you had
 * already submitted before connecting be recorded without making a task at all.
 *
 * Lives with the integrations feature. Like `vault_entries` and
 * `voice_commands`, the table is created whatever is switched on — migrations
 * are a linear journal and skipping one breaks every later hash — and simply
 * sits empty when nothing is writing to it.
 */
export const integrationTaskLinks = sqliteTable(
  'integration_task_links',
  {
    id: id(),
    provider: text('provider').notNull(),
    /** The service's own id for the thing: a Canvas assignment id, say. */
    externalId: text('external_id').notNull(),
    /**
     * Null once the task is gone — see above. Not a foreign key with a cascade,
     * because a cascade would delete the row that has to outlive the task.
     */
    taskId: text('task_id'),
    /** What the service last said the deadline was, so a change is detectable. */
    lastDueAt: integer('last_due_at'),
    /** Set when the service reported it handed in, so it is only ticked once. */
    completedAt: integer('completed_at'),
    createdAt: now(),
    updatedAt: touched(),
  },
  (t) => [
    uniqueIndex('integration_task_links_idx').on(t.provider, t.externalId),
    index('integration_task_links_task_idx').on(t.taskId),
  ]
);

/**
 * Channels that are on air right now.
 *
 * A table rather than a cache in memory, for the reason the friends list is one:
 * the phone and the PC both read it, and a process restart should not blank a
 * screen. It is nonetheless **entirely disposable** — every sync replaces the
 * provider's rows wholesale, because "live" is not a fact that accumulates.
 *
 * Keyed by `(provider, provider_account_id)`: a channel is live once or not at
 * all, so the channel is the natural identity. `stream_id` changes each time
 * they go live and is kept for the thumbnail URL and for telling a new broadcast
 * from a continuing one, not for finding the row.
 */
export const liveStreams = sqliteTable(
  'live_streams',
  {
    id: id(),
    provider: text('provider').notNull(),
    /** The channel, which is what joins this up with `follows`. */
    providerAccountId: text('provider_account_id').notNull(),
    /** The broadcast. New every time they go live. */
    streamId: text('stream_id').notNull(),
    channelName: text('channel_name').notNull(),
    title: text('title').notNull(),
    /** Game, or whatever the service calls the category. */
    category: text('category'),
    viewers: integer('viewers'),
    /** When the broadcast started, so the row can say how long they have been on. */
    startedAt: integer('started_at'),
    thumbnailUrl: text('thumbnail_url'),
    url: text('url').notNull(),
    seenAt: integer('seen_at').notNull().$defaultFn(() => Date.now()),
  },
  (t) => [uniqueIndex('live_streams_channel_idx').on(t.provider, t.providerAccountId)]
);

export const schema = {
  projects,
  tasks,
  habits,
  habitEntries,
  timeEntries,
  notes,
  nudges,
  attentionSamples,
  settings,
  devices,
  vault,
  vaultEntries,
  integrationAccounts,
  mediaItems,
  mediaCollections,
  mediaCollectionItems,
  friends,
  follows,
  integrationTaskLinks,
  liveStreams,
};

/**
 * Games this machine has seen, and what to do about each.
 *
 * A record of what actually ran rather than a list to keep up to date: rows are
 * created by the agent reporting what it saw, so the screen can only ever offer
 * choices about things that genuinely happened here.
 *
 * The executable is the key. It is what the monitor has in hand — a window title
 * changes with the map you are on, and a display name is something a person
 * types afterwards.
 */
export const games = sqliteTable('games', {
  /** Lowercase executable name, e.g. `cs2.exe`. */
  exe: text('exe').primaryKey(),
  label: text('label').notNull(),
  /** Treat it as a game at all. Off makes it an ordinary app again. */
  isGame: integer('is_game').notNull().default(1),
  /**
   * Let nudges through while it runs. **Null follows the global setting**, and
   * the null is the design rather than laziness about a boolean: stamping every
   * row with today's default would make changing that default later leave every
   * game already on the list answering the old question, silently. The same
   * three states `push_to_phone` has, for the same reason.
   */
  allowInterruptions: integer('allow_interruptions'),
  /** Where to launch it, when known. */
  launchPath: text('launch_path'),
  /**
   * How to *start* it, when that is not the same as running the executable.
   *
   * A Steam game is usually a thin binary behind a launcher: running
   * `Warframe.x64.exe` directly answers "start warframe from launcher" and
   * quits. `steam://rungameid/230410` is what the desktop shortcut holds and
   * what actually works, so it wins over the path whenever it is known.
   *
   * Filled in by the agent, which can read `appmanifest_*.acf` beside the game
   * — and editable by hand, since the address is sitting in the properties of a
   * shortcut you already have.
   */
  launchUrl: text('launch_url'),
  /** `builtin`, `seen`, `fullscreen` or `manual` — how it got here. */
  source: text('source').notNull().default('seen'),
  firstSeenAt: integer('first_seen_at').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
});
