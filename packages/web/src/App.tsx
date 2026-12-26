import { rememberCopy } from './device';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { ServerUnreachable, api, clearToken, redeemInviteInUrl, setToken, type Session } from './api';
import { Onboarding, redeemTypedCode } from './Onboarding';
import { NewScreens } from './NewScreens';
import { DRAWER_WIDTH, useEdgeDrawer, useMediaQuery } from './useEdgeDrawer';
import { prepareOffline, setEnabledFeatures, webFeatures } from './features';
import { installedPackages, packageScreen, setInstalledPackages } from './packages';
import {
  applyFavicon,
  applyLook,
  watchSystemTheme,
  DEFAULT_ACCENT,
  DEFAULT_THEME,
  type Accent,
  type AppTheme,
} from './theme';
import { Logo, type LogoShape } from './Logo';
import { Offline } from './Offline';
import { ConnectivityBanner } from './ConnectivityBanner';
import { Home } from './Home';
import { Editable, TextEditorHost } from './ui-text';
import { setEditMode, useEditMode } from './edit-mode';
import { EditBar } from './EditBar';
import { tapWordmark, useWordmark } from './wordmark';
import { onDataChange } from './live';
import { onNavigate, onSectionShown } from './nav';
import { onPopView, pushView, startHistory, viewFromUrl } from './view-history';
import { homeTiles, inMenu, publishEntries, useMenuEntries, type MenuEntry } from './menu-prefs';
import { groupMenu, readToggled, saveToggled, type MenuRow } from './menu-groups';
import { folderFor, foldersFrom, makeFolder, putInFolder, removeFolder, shownFolded, startsOpen, useFolderPrefs } from './menu-folders';
import { Glyph } from './Glyph';
import { Dashboard } from './views/Dashboard';
import { Tasks } from './views/Tasks';
import { Habits } from './views/Habits';
import { Settings } from './views/Settings';
import { Feedback } from './views/Feedback';
import { noteScreen } from './recent-errors';

/*
 * The one core screen that is fetched rather than bundled.
 *
 * Every other view here is a few kilobytes of form controls. Notes carries a
 * Markdown parser, a renderer, a force-directed graph and fourteen importers'
 * worth of transfer UI, and it put **8KB gzipped into the eager bundle** — on a
 * 92KB bundle whose whole argument is that it is almost entirely React. That is
 * the 9.5KB the friends panel nearly cost, arriving by a different door.
 *
 * So it takes the same shape a feature's screen already has: its own chunk, its
 * own Suspense boundary, fetched the first time the tab is opened. A named
 * export needs the `default` shim; `lazy` wants a module with one.
 */
const Notes = lazy(() => import('./views/Notes').then((m) => ({ default: m.Notes })));

/**
 * The screens that are always here. Dashboard and Tasks are the nudge engine's
 * own face and cannot be switched off; Habits and Notes can be, which the
 * server reports, but they are not separable folders — the Dashboard renders
 * habits inline.
 *
 * `order` interleaves these with the discovered features in `./features`, so a
 * feature decides where its own tab sits rather than the drawer knowing about
 * every feature that might ever exist.
 */
interface NavItem {
  id: string;
  label: string;
  glyph: string;
  order: number;
  always: boolean;
  /** Sits at the foot of the drawer rather than in the flow of the list. */
  pinned?: boolean;
}

const CORE_NAV: NavItem[] = [
  // The launcher — every other item as a tile. See `Home.tsx`.
  { id: 'home', label: 'Home', glyph: '⌂', order: 5, always: true },
  { id: 'dashboard', label: 'Dashboard', glyph: '◒', order: 10, always: true },
  { id: 'tasks', label: 'Tasks', glyph: '☑', order: 20, always: true },
  { id: 'habits', label: 'Habits', glyph: '↻', order: 30, always: false },
  { id: 'notes', label: 'Notes', glyph: '✎', order: 40, always: false },
  // `pinned` puts it at the foot of the drawer rather than merely last in the
  // list — features add tabs above it, and it should stay where it was.
  // Above Settings at the foot, for the same reason: always there, and found in one place.
  { id: 'feedback', label: 'Feedback', glyph: '✉', order: 99, always: true, pinned: true },
  { id: 'settings', label: 'Settings', glyph: '⚙', order: 100, always: true, pinned: true },
];

type NavId = string;

/**
 * Below this the drawer slides over the content; at or above it, it docks.
 *
 * It was 900 and hard-coded, and 900 answered "is there room for a drawer
 * beside a *task list*" — one column of short lines. A screen with columns of
 * its own is squeezed a long way above that: at 900 with the drawer showing,
 * the content is left about 640px. So the default is 1200 and the number is a
 * setting, because the right answer depends on the monitor and on which screen
 * you actually live in.
 *
 * Used until the real setting arrives, and as the fallback if it never does.
 */
const DEFAULT_DRAWER_BREAKPOINT = 1200;

export function App() {

  /* ==== 1. Who is signed in, and which screen is showing ===================================== */

  const [session, setSession] = useState<Session | null>(null);
  /** Why a sign-in link to a person's copy did not work, for the pairing screen. */
  const [inviteProblem, setInviteProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  /** The last session check failed because nothing answered, not because of a 401. */
  const [unreachable, setUnreachable] = useState(false);
  /**
   * The same value, readable without making `checkSession` depend on it.
   *
   * A `useCallback` that closed over `session` would get a new identity on every
   * session change, and it is the dependency of the mount effect — so the app
   * would re-check itself in a loop.
   */
  const sessionRef = useRef<Session | null>(null);
  /*
   * A phone opens on the launcher; anything wider on the Dashboard, as it
   * always has. Decided once, at load — rotating the phone or widening the
   * window later is not a reason to throw you back to a different screen.
   *
   * **The URL wins when it names a screen**, which is what makes a refresh land
   * you where you were rather than back at the default. That is the ordinary
   * case on Android, where pulling down to reload is a gesture rather than a
   * decision, and being moved for it reads as the app losing your place.
   */
  const [view, setView] = useState<NavId>(
    () =>
      viewFromUrl() ??
      (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches ? 'home' : 'dashboard')
  );
  /**
   * The row a screen should open for editing when it arrives, from the
   * right-click menu.
   *
   * Held here because `App` is the only thing that can change the view, and
   * cleared by the screen once it has acted — see `onFocused`. Keeping it until
   * then rather than clearing on the same tick matters: the target screen has to
   * load its list before it can find the row, so the request has to survive a
   * render or two.
   */
  const [focus, setFocus] = useState<string | null>(null);
  /*
   * Which section of the current screen was opened from the menu, so it can be
   * marked there. Separate from `focus`, which the screen clears once it has
   * acted on it.
   */
  const [section, setSection] = useState<string | null>(null);
  /*
   * Whether each section that asks is set up — what decides a tile appearing on
   * Home by default. Asked of every feature's sections up front, here above the
   * early returns, and again whenever anything changes. Only of what is running
   * here: Just Manga has no Connections, and asked it about Spotify each time.
   */
  const [sectionsReady, setSectionsReady] = useState<Record<string, boolean>>({});
  // Which sections are doing something now — a dot beside them. See `SectionMeta.live`.
  const [sectionsLive, setSectionsLive] = useState<Record<string, boolean>>({});
  // Menu groups folded or opened by hand this visit; otherwise each starts as Settings says. See `menu-groups.ts`.
  const [toggledGroups, setToggledGroups] = useState<Record<string, boolean>>(readToggled);
  // An older server does not say what runs, so all of them are asked.
  const running = session ? (session.features ?? webFeatures.map((f) => f.id)).join(',') : undefined;
  useEffect(() => {
    if (running === undefined) return;
    const on = running.split(',');
    const asked = webFeatures.filter((f) => on.includes(f.id));
    let alive = true;
    const ask = async () => {
      const pairs = await Promise.all(
        asked.flatMap((f) =>
          (f.sections ?? [])
            .filter((s) => s.ready)
            .map(async (s) => [`${f.id}#${s.id}`, await s.ready!().catch(() => false)] as const)
        )
      );
      const live = await Promise.all(
        asked.flatMap((f) =>
          (f.sections ?? [])
            .filter((s) => s.live)
            .map(async (s) => [`${f.id}#${s.id}`, await s.live!().catch(() => false)] as const)
        )
      );
      if (alive) {
        setSectionsReady(Object.fromEntries(pairs));
        setSectionsLive(Object.fromEntries(live));
      }
    };
    void ask();
    /*
     * Asked again on the changes the sections say they care about. A section
     * that names none is asked on every change; `all` (the server saying it
     * does not know what changed) reaches every listener regardless.
     */
    const sections = asked.flatMap((f) => f.sections ?? []).filter((s) => s.ready || s.live);
    if (sections.length === 0) return;
    const watch = sections.every((s) => s.watch)
      ? [...new Set(sections.flatMap((s) => s.watch ?? []))]
      : undefined;
    const off = onDataChange(() => void ask(), watch as Parameters<typeof onDataChange>[1]);
    return () => {
      alive = false;
      off();
    };
  }, [running]);

  /* ==== 2. The menu: edit mode, folders, the logo, the drawer and its width ================== */

  // Re-render when the choices in Settings change.
  useMenuEntries();
  // Edit mode: outlined text renames, ⠿ moves. See edit-mode.ts.
  const editing = useEditMode();
  /*
   * The menu's folders, as the packages declare them and as you rearranged
   * them (`menu-folders.ts`), and a screen being dragged into one in edit
   * mode: which screen, and which folder it is over ('' for the top).
   */
  const folderPrefs = useFolderPrefs();
  // Choosing in Settings how a folder starts applies at once, over folding it by hand earlier in this visit.
  const startedOpen = useRef(folderPrefs.open);
  useEffect(() => {
    const before = startedOpen.current;
    startedOpen.current = folderPrefs.open;
    const changed = Object.keys({ ...before, ...folderPrefs.open }).filter((id) => before[id] !== folderPrefs.open[id]);
    if (!changed.length) return;
    setToggledGroups((now) => {
      const next = { ...now };
      for (const id of changed) delete next[id];
      saveToggled(next);
      return next;
    });
  }, [folderPrefs.open]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  /** Text for the destination's search box — see `NavRequest.search`. */
  const [search, setSearch] = useState<string | null>(null);
  /**
   * The mark, held here so the drawer can draw it.
   *
   * Kept in state rather than read from the settings call each render because
   * the drawer is on screen before any authenticated call returns; the default
   * is the same one the stylesheet and the server fall back to, so the worst
   * case is the right shape arriving a moment later rather than a gap.
   */
  const [logo, setLogo] = useState<{ shape: LogoShape; version: number }>({ shape: 'pause', version: 0 });

  /**
   * The two drawer settings, held here because the shell is what reads them.
   *
   * Defaults until the fetch lands, so the first paint has a drawer in the
   * right place rather than one that jumps once settings arrive.
   */
  const [drawerPrefs, setDrawerPrefs] = useState({
    breakpoint: DEFAULT_DRAWER_BREAKPOINT,
    docked: true,
  });

  /** Is there room to dock it? */
  const wide = useMediaQuery(`(min-width: ${drawerPrefs.breakpoint}px)`);

  /**
   * Collapsed by hand, on a screen wide enough to dock.
   *
   * Session state rather than a write back to the setting: collapsing the menu
   * to read something is a thing you do for a minute, and persisting it would
   * turn a temporary choice into a permanent one. The *setting* says how the
   * app opens; this says what you have done since.
   */
  const [collapsed, setCollapsed] = useState(false);
  const wordmark = useWordmark();

  /*
   * Follow the stored default when it changes, without stomping a live toggle.
   *
   * The effect must not simply write `docked` on every settings change, or any
   * unrelated save — a habit ticked off on the phone announces itself down the
   * same SSE stream — would snap the menu back open under your hands. Only an
   * actual change to *this* preference re-applies it.
   */
  const appliedDock = useRef<boolean | null>(null);
  useEffect(() => {
    if (appliedDock.current === drawerPrefs.docked) return;
    appliedDock.current = drawerPrefs.docked;
    setCollapsed(!drawerPrefs.docked);
  }, [drawerPrefs.docked]);

  /** Docked open beside the content, as opposed to overlaying or hidden. */
  const isDesktop = wide && !collapsed;
  const drawer = useEdgeDrawer(!isDesktop);

  /* ==== 3. Checking the session, and what follows from it ==================================== */

  /**
   * Re-check who we are, **without taking the app off the screen**.
   *
   * `checking` renders a "Connecting…" card *instead of* the whole shell, so
   * setting it on every re-check unmounted every screen and rebuilt it — which
   * is a scroll position lost, a form field blanked, and a visible flash. It
   * looked exactly like a page reload, and got reported as one.
   *
   * A first check has nothing to show and must block. A later one is a refresh
   * of something already on screen: the answer almost never changes, and when
   * it does the shell re-renders in place with the new tabs.
   */
  const checkSession = useCallback(async () => {
    setChecking((wasChecking) => wasChecking || sessionRef.current === null);
    try {
      // A sign-in link to a person's copy is spent first, so the session below
      // is already this device's. Only the first check finds one.
      const inviteProblem = await redeemInviteInUrl();
      if (inviteProblem) setInviteProblem(inviteProblem);
      const next = await api.session();
      sessionRef.current = next;
      setSession(next);
      setUnreachable(false);
      // Reachable now: make sure the offline screens of this version are saved.
      prepareOffline();
    } catch (error) {
      sessionRef.current = null;
      setSession(null);
      /*
       * Which kind of failure this was decides which screen you get.
       *
       * Both end with no session, and both used to show the pairing form — so
       * "the server is not running" was reported as "this device is not
       * paired", which sends you looking for a token that was never the
       * problem. The shell is cached by the service worker, so being here with
       * nothing listening is an ordinary situation rather than an odd one.
       */
      setUnreachable(error instanceof ServerUnreachable);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearToken();
      sessionRef.current = null;
      setSession(null);
    };
    window.addEventListener('everything:unauthorized', onUnauthorized);
    // Settings → General's "Go through setup again": the session now says onboarding is not done.
    const onSessionChanged = () => void checkSession();
    window.addEventListener('everything:session-changed', onSessionChanged);
    return () => {
      window.removeEventListener('everything:unauthorized', onUnauthorized);
      window.removeEventListener('everything:session-changed', onSessionChanged);
    };
  }, []);

  /*
   * Pull the stored look down once the session exists.
   *
   * Separate from the inline script in index.html, which applies a *cached*
   * answer instantly. This is the authoritative one, and it also updates that
   * cache — so changing the accent on the phone shows up on the PC on its next
   * load rather than never.
   *
   * Re-run on every server change via `onDataChange` — the same SSE stream
   * every list already listens to — so saving the accent on the phone repaints
   * the PC without a refresh, and without this needing its own transport.
   */
  useEffect(() => {
    if (!session) return;

    let cancelled = false;
    const load = async () => {
      try {
        const settings = await api.settings.get();
        if (cancelled) return;
        const theme = (settings.theme ?? DEFAULT_THEME) as AppTheme;
        const accent = (settings.accentColor ?? DEFAULT_ACCENT) as Accent;
        const shape = (settings.logoShape ?? 'pause') as LogoShape;
        const version = settings.logoVersion ?? 0;

        applyLook(theme, accent);
        watchSystemTheme(theme, accent);
        setLogo({ shape, version });
        setDrawerPrefs({
          breakpoint: settings.drawerBreakpoint ?? DEFAULT_DRAWER_BREAKPOINT,
          // `!== 0`, not `=== true`: the row returns 0 or 1. See `api.ts`.
          docked: (settings.drawerDocked ?? 1) !== 0,
        });
        // The tab icon is a real file, so it needs a URL that changes when the
        // mark does — the accent and the shape are both part of the answer.
        applyFavicon(`${accent}-${shape}-${version}`);
      } catch {
        // A failed settings fetch must not blank the app; the cached look from
        // index.html is already on screen and is almost certainly still right.
      }
    };

    void load();
    const unsubscribe = onDataChange(load);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [session]);

  /* ==== 4. Being sent somewhere (nav.ts), and which section is marked ======================== */

  /**
   * "Take me to that thing" — the right-click menu's half of the navigation.
   *
   * **Above the early returns**, with every other hook, because the three below
   * it are not: React counts hooks per render, and a `useEffect` after
   * `if (checking) return …` is called on some renders and not others. It was
   * written down here first and it took the app down with error #310 on the
   * pairing screen, which is exactly the render where the returns fire.
   *
   * A ref rather than dependencies: `nav`, `isDesktop` and the drawer are all
   * recomputed every render, so depending on them would tear the subscription
   * down and rebuild it constantly. Fed further down, where they exist.
   */
  const latest = useRef<{
    nav: NavItem[];
    isDesktop: boolean;
    setDrawerOpen: (open: boolean) => void;
    /** Overlaid and showing — the only state in which back should close it. */
    drawerOpen: boolean;
  }>({ nav: [], isDesktop: true, setDrawerOpen: () => {}, drawerOpen: false });

  /**
   * The current view, readable from a listener registered once at mount.
   *
   * Same split, same reason: the popstate and navigation handlers are
   * subscribed with an empty dependency list, so `view` inside them would be
   * whatever it was on the first render for the life of the app.
   */
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(
    () =>
      onNavigate(({ view: wanted, focus: wantedFocus, search: wantedSearch }) => {
        const { nav: items, isDesktop: wide, setDrawerOpen } = latest.current;
        // An unknown view is ignored rather than switched to: the caller is a
        // menu item, and a typo should leave you where you are rather than on a
        // blank screen.
        if (!items.some((item) => item.id === wanted)) return;
        const same = wanted === viewRef.current;
        setView(wanted as NavId);
        pushView(wanted);
        setSection((was) => (same && !wantedFocus ? was : null));
        setFocus(wantedFocus ?? null);
        setSearch(wantedSearch ?? null);
        if (!wide) setDrawerOpen(false);
      }),
    []
  );

  // A screen with tabs says which is showing, so the menu marks the tab you are on.
  useEffect(() => onSectionShown(setSection), []);

  /*
   * Tell the browser where we started, once.
   *
   * With the launcher seeded underneath, going back from any screen reaches the
   * launcher instead of leaving the app — see `view-history.ts`. Run from an
   * effect rather than during render because it touches `window.history`, which
   * is not something to do while React is deciding what to draw.
   *
   * Above the early returns with every other hook: React counts hooks per
   * render, and this file has already taken the whole app down with error #310
   * once for putting one below them.
   */
  useEffect(() => {
    startHistory(viewRef.current);
    // Deliberately once, at mount. Every later entry is pushed at the moment
    // somebody navigates, which is the only place that knows a *new* screen was
    // asked for rather than one being restored by a back press.
  }, []);

  /*
   * Back, or forward.
   *
   * **An open menu is closed and the navigation still happens**, which is one
   * step short of what Android does elsewhere — there, back with a drawer open
   * closes the drawer and goes nowhere. That version was built and taken out
   * again, because the only way to express it is to push the entry back on
   * during `popstate`, and Chrome's installed-app host does not count a
   * re-pushed entry as somewhere it can go back to: the *next* back press shut
   * the whole app. Measured on an Android 16 emulator — the history said
   * `length: 2` at `#/tasks`, and back closed it anyway.
   *
   * A menu that closes and takes you back one screen is a small surprise. An
   * app that quits a press early is the bug this whole file exists to fix, so
   * the simple version wins until the other can be built without touching the
   * stack from inside a pop.
   *
   * Everything here is read from a ref rather than from state. A handler
   * registered once at mount closes over the first render's values forever, and
   * "is the menu open" answered from a stale render is exactly the trap
   * `useEdgeDrawer` and the notes drag-and-drop both document.
   */
  useEffect(
    () =>
      onPopView((wanted) => {
        const { drawerOpen, setDrawerOpen } = latest.current;
        // Left open, it would hang over whichever screen back just reached.
        if (drawerOpen) setDrawerOpen(false);
        if (wanted === null) return;
        setView(wanted as NavId);
        setFocus(null);
        setSearch(null);
        // Back is not a section: leaving it marked would highlight Music while
        // Connections showed whatever tab it was on.
        setSection(null);
      }),
    []
  );

  /*
   * Stable, so the effect in the target screen does not re-run on every render
   * of this one while a focus request is outstanding.
   */
  const clearFocus = useCallback(() => {
    setFocus(null);
    setSearch(null);
  }, []);

  /* ==== 5. Not signed in yet: connecting, offline, or pairing ================================ */

  if (checking) {
    return (
      <div className="pair">
        <p>Connecting…</p>
      </div>
    );
  }
  if (!session && unreachable) return <Offline onBack={() => setUnreachable(false)} />;
  if (!session) return <Pairing onPaired={checkSession} note={inviteProblem} />;

  /* ==== 6. What this install has: the list of screens and menu entries ======================= */

  /*
   * A tab appears only when both halves agree it exists: the server has the
   * feature switched on *and* this build contains its screen. They are updated
   * independently — the PWA is rebuilt from source, the server reads
   * features.json — so either can be ahead of the other, and showing a tab on
   * one side's say-so alone is how you get a menu item that 404s or throws.
   *
   * An older server that predates all this sends no `features` at all, so an
   * absent list means "everything", not "nothing".
   */
  const enabled = session.features;
  const isOn = (id: string) => enabled === undefined || enabled.includes(id);

  // Published before anything renders, for the screens too deep to be given it
  // as a prop — see the note in ./features.
  setEnabledFeatures(enabled);
  /*
   * Published the same way and at the same moment, for the same reason: the
   * drawer and the panel picker are built during this render, and a package
   * list arriving a round trip later would draw the menu twice.
   */
  setInstalledPackages(session.packages, { version: session.version ?? '', local: session.local });

  // Widened to NavItem so a discovered feature and a core screen are the same
  // shape here; features never pin, but the drawer should not have to care.
  const nav: NavItem[] = [
    ...CORE_NAV.filter((item) => item.always || isOn(item.id)),
    ...webFeatures.filter((f) => isOn(f.id)).map((f) => ({ ...f, always: false })),
    /*
     * Installed packages sit in the same list, sorted by the same `order`, so a
     * package chooses where its tab goes exactly as a built-in feature does.
     * The server only lists the ones actually running, so there is no filter to
     * apply here — being switched off means never reaching this list at all.
     */
    ...installedPackages()
      .filter((pkg) => pkg.tab !== null)
      .map((pkg) => ({
        id: `package:${pkg.id}`,
        label: pkg.tab!.label,
        glyph: pkg.tab!.glyph,
        order: pkg.tab!.order,
        always: false,
      })),
  ].sort((a, b) => a.order - b.order);

  /*
   * What this copy shows, chosen in onboarding (`onboarding.ts`): Settings
   * always, and with a list chosen, only what is on it. "Just the manga" is
   * Manga and Settings, and opens on Manga, the first screen left.
   */
  // For the wording that says where the server is: see `thePc` in device.ts.
  rememberCopy(session.copy !== null && session.copy !== undefined);
  const shownList = session.onboarding?.shown ?? null;
  const everyScreen = nav;
  if (shownList) {
    const keep = new Set(shownList);
    nav.splice(0, nav.length, ...everyScreen.filter((item) => item.id === 'settings' || item.id === 'feedback' || keep.has(item.id)));
  }

  /*
   * The menu's and Home's entries: every screen, and under each feature its
   * sections. Published for Settings, which lists them with a switch each.
   */
  const entries: MenuEntry[] = nav.flatMap((item) => {
    // Feedback is in the menu, and on Home only if you put it there: a launcher's first screen is for what you use.
    const own: MenuEntry = { id: item.id, label: item.label, glyph: item.glyph, defaultMenu: true, defaultHome: item.id !== 'home' && item.id !== 'feedback' };
    const f = webFeatures.find((w) => w.id === item.id);
    const sections: MenuEntry[] = (f?.sections ?? []).map((s) => ({
      id: `${item.id}#${s.id}`,
      label: s.label,
      glyph: s.glyph,
      parent: item.id,
      defaultMenu: s.inMenu ?? false,
      defaultHome: s.onHome ?? false,
    }));
    return [own, ...sections];
  });
  publishEntries(entries, sectionsReady);

  // Whatever was open may have just been switched off from another device —
  // the SSE stream reloads every client, so this can change under a live page.
  const current = nav.find((n) => n.id === view) ?? nav[0];
  // Which screen a bug report is most likely about (`recent-errors.ts`). Not a hook: a plain note, safe after the early returns.
  noteScreen(current.id);
  const feature = webFeatures.find((f) => f.id === current.id);
  /*
   * Namespaced so a package can never take over a core tab by choosing the id
   * `settings`. The prefix is added here rather than by the server, because it
   * is a fact about this app's navigation rather than about the package.
   */
  const packageId = current.id.startsWith('package:') ? current.id.slice('package:'.length) : null;

  /*
   * Every screen this copy has, before the choice above narrows them, but Home
   * and Settings, which are always there: what onboarding offers, and what an
   * update is compared against (`NewScreens`).
   */
  const offered = [
    ...CORE_NAV.filter((item) => item.always || isOn(item.id)),
    ...webFeatures.filter((f) => isOn(f.id)),
    ...installedPackages()
      .filter((pkg) => pkg.tab !== null)
      .map((pkg) => ({ id: `package:${pkg.id}`, label: pkg.tab!.label, glyph: pkg.tab!.glyph, order: pkg.tab!.order })),
  ]
    .filter((item) => item.id !== 'home' && item.id !== 'settings' && item.id !== 'feedback')
    .sort((a, b) => a.order - b.order)
    .map((item) => ({ id: item.id, label: item.label, glyph: item.glyph }));

  /* A new person's first run, over everything until finished. */
  if (session.onboarding && !session.onboarding.done) {
    return (
      <Onboarding
        screens={offered}
        shown={session.onboarding.shown}
        justManga={session.onboarding.justManga === true}
        name={session.displayName ?? null}
        defaultName={session.defaultName ?? 'user'}
        local={session.local}
        onDone={(chosen) => {
          if (chosen && chosen.length > 0) setView(chosen[0]!);
          void checkSession();
        }}
      />
    );
  }

  /* ==== 7. Where the drawer is, moving between screens, and menu folders ===================== */

  const shown = isDesktop || drawer.open || drawer.dragX !== null;
  const offset = drawer.dragX ?? (drawer.open ? DRAWER_WIDTH : 0);

  // While a finger is down the drawer tracks it exactly, so transitions are
  // suppressed — animating toward a position that changes every frame is what
  // makes a drag feel laggy.
  // Not a hook: the ref is created above, with the others, and only fed here
  // where the values it carries actually exist.
  latest.current = { nav, isDesktop, setDrawerOpen: drawer.setOpen, drawerOpen: !isDesktop && drawer.open };

  const drawerStyle = isDesktop
    ? undefined
    : {
        transform: `translateX(${offset - DRAWER_WIDTH}px)`,
        transition: drawer.dragX === null ? undefined : 'none',
      };

  function go(target: NavId) {
    // A section is its screen opened with the section as `focus`.
    const [id, part] = target.split('#') as [string, string | undefined];
    // The screen itself, while already on it, leaves its tab where it is, so the
    // tab's mark stays too. Another screen says which tab it opens on (`showingSection`).
    setSection((was) => part ?? (id === view ? was : null));
    if (part) setFocus(part);
    setView(id);
    // One entry per screen you actually asked for. `pushView` ignores a repeat
    // of the screen already showing, so tapping the current tab does not leave
    // a back press that appears to do nothing.
    pushView(id);
    if (!isDesktop) drawer.setOpen(false);
  }

  /**
   * Show or hide the menu, whichever kind of menu is on screen.
   *
   * Docked, hiding means undocking and giving the width back; overlaid, it
   * means closing. One function so the button inside the drawer and the handle
   * on the edge are the same control in two places rather than two controls
   * with two behaviours to keep in step.
   */
  /*
   * Which folder a screen is in: where you put it, else where its package
   * says (`menu-folders.ts`). And what a dragged screen is over: a folder (its
   * heading or anything in it), the top of the menu (anywhere else in it), or
   * nowhere (outside the menu).
   */
  const folders = foldersFrom(webFeatures.map((w) => w.group), folderPrefs);
  const groupOf = (id: string) => folderFor(id, webFeatures.find((w) => w.id === id)?.group, folders, folderPrefs);
  const groupOpen = (id: string) => toggledGroups[id] ?? startsOpen(id, folderPrefs);
  const setGroupOpen = (id: string, open: boolean) => {
    const next = { ...toggledGroups, [id]: open };
    setToggledGroups(next);
    saveToggled(next);
  };
  const folderAt = (x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const folder = el?.closest<HTMLElement>('[data-folder]');
    if (folder) return folder.dataset.folder ?? '';
    return el?.closest('.drawer nav') ? '' : null;
  };

  const setMenuShown = (next: boolean) => {
    if (wide) setCollapsed(!next);
    else drawer.setOpen(next);
  };

  /* ==== 8. Drawing: the menu, the page heading and the screen ================================ */

  /*
   * Nothing else in the app navigates itself, so this is the whole of the port.
   * An unknown view is ignored rather than switched to: the caller is a menu
   * item and a typo there should leave you where you are, not on a blank screen.
   */
  return (
    <div className={isDesktop ? 'shell desktop' : 'shell'}>
      <aside className="drawer" style={drawerStyle} aria-hidden={!shown && !isDesktop}>
        <div className="drawer-head">
          <Logo shape={logo.shape} size={26} version={logo.version} />
          <span className="wordmark" onClick={tapWordmark}>
            {wordmark}
          </span>
        </div>
        <nav className={dragging !== null && dropOn === '' ? 'drop-target' : undefined}>
          {(() => {
            const rows = groupMenu(entries.filter(inMenu), groupOf);
            const pinnedRow = (r: MenuRow) => r.kind === 'entry' && !!nav.find((n) => n.id === r.entry.id)?.pinned;
            // In edit mode a folder with nothing in it is still drawn, so there is somewhere to drop a screen.
            const drawn = new Set(rows.flatMap((r) => (r.kind === 'group' ? [r.group.id] : [])));
            const empty: MenuRow[] = editing
              ? folders.filter((f) => !drawn.has(f.id)).map((group) => ({ kind: 'group', group, members: [] }))
              : [];
            const draw = (row: MenuRow) => {
              if (row.kind === 'group') {
                const open = groupOpen(row.group.id);
                return (
                  <div
                    key={`group:${row.group.id}`}
                    className={`group-row${dragging !== null && dropOn === row.group.id ? ' drop-target' : ''}`}
                    data-folder={row.group.id}
                  >
                    <button
                      className="group-head"
                      aria-expanded={open}
                      onClick={() => setGroupOpen(row.group.id, !open)}
                    >
                      <span className="glyph" aria-hidden="true">
                        <Glyph glyph={row.group.glyph} />
                      </span>
                      <Editable id={`group:${row.group.id}`} fallback={row.group.label} inButton />
                      {row.members.length === 0 && <span className="group-empty">empty</span>}
                      <span className="group-twist" aria-hidden="true">
                        {open ? '▾' : '▸'}
                      </span>
                    </button>
                    {editing && (
                      <button
                        className="group-remove"
                        data-ui-fixed
                        title="Remove this folder. What is in it moves to the top of the menu."
                        aria-label="Remove this folder"
                        onClick={() => removeFolder(row.group.id)}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                );
              }
              const e = row.entry;
              const screen = e.parent ?? e.id;
              const folder = row.inGroup ? groupOf(screen)?.id : undefined;
              /*
               * A folded group still shows the screen you are on, so the mark
               * saying where you are is never folded away, and anything you
               * chose in Settings to show while it is folded.
               */
              if (folder && !groupOpen(folder) && current.id !== screen && !shownFolded(e.id, folderPrefs)) return null;
              const pinned = nav.find((n) => n.id === e.id)?.pinned;
              const here = e.parent
                ? current.id === e.parent && section === e.id.split('#')[1]
                : current.id === e.id && !(section && entries.some((x) => x.parent === e.id && inMenu(x) && x.id.endsWith(`#${section}`)));
              return (
                <button
                  key={e.id}
                  className={[pinned ? 'pinned' : '', e.parent ? 'sub' : '', row.inGroup ? 'in-group' : '', dragging === e.id ? 'dragging' : '']
                    .filter(Boolean)
                    .join(' ') || undefined}
                  data-folder={folder}
                  aria-current={here}
                  onClick={() => go(e.id)}
                >
                  <span className="glyph" aria-hidden="true">
                    <Glyph glyph={e.glyph} />
                  </span>
                  <Editable id={`screen:${e.id}`} fallback={e.label} inButton />
                  {sectionsLive[e.id] && <span className="live-dot" title="On now" aria-label="on now" />}
                  {/* A screen's grip, to drag it into a folder or out to the top. A section goes with its screen. */}
                  {editing && !e.parent && !pinned && (
                    <span
                      className="menu-grip"
                      data-ui-fixed
                      aria-hidden="true"
                      title="Drag into a folder, or out to the top of the menu"
                      onPointerDown={(ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        ev.currentTarget.setPointerCapture(ev.pointerId);
                        setDragging(e.id);
                        setDropOn(null);
                      }}
                      onPointerMove={(ev) => {
                        if (dragging === e.id) setDropOn(folderAt(ev.clientX, ev.clientY));
                      }}
                      onPointerUp={(ev) => {
                        if (dragging === e.id) {
                          const to = folderAt(ev.clientX, ev.clientY);
                          if (to !== null && to !== (groupOf(e.id)?.id ?? '')) {
                            putInFolder(e.id, to);
                            if (to && !groupOpen(to)) setGroupOpen(to, true);
                          }
                        }
                        setDragging(null);
                        setDropOn(null);
                      }}
                      onPointerCancel={() => {
                        setDragging(null);
                        setDropOn(null);
                      }}
                      // Letting go is not also a press of the screen it is on.
                      onClick={(ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                      }}
                    >
                      ⠿
                    </span>
                  )}
                </button>
              );
            };
            return (
              <>
                {rows.filter((r) => !pinnedRow(r)).map(draw)}
                {empty.map(draw)}
                {editing && (
                  <button
                    className="menu-new-folder"
                    data-ui-fixed
                    onClick={() => {
                      const id = makeFolder('New folder');
                      setGroupOpen(id, true);
                    }}
                  >
                    ＋ New folder
                  </button>
                )}
                {rows.filter(pinnedRow).map(draw)}
              </>
            );
          })()}
        </nav>
        {/*
          Edit mode's way in, here because the menu is on every screen and on the
          phone too. Its way out is the bar it puts at the top of the screen.
          `data-ui-fixed` keeps its own words from being renamed or hidden.
        */}
        <button className="btn subtle drawer-edit" data-ui-fixed aria-pressed={editing} onClick={() => setEditMode(!editing)}>
          ✎ {editing ? 'Done editing' : 'Edit screens'}
        </button>
        <div className="drawer-foot">{session.local ? 'This PC' : 'Connected device'}</div>
      </aside>

      {!isDesktop && (
        <div
          className="backdrop"
          hidden={!shown}
          style={{ opacity: (offset / DRAWER_WIDTH) * 0.6, transition: drawer.dragX === null ? undefined : 'none' }}
          onClick={() => drawer.setOpen(false)}
        />
      )}

      {/*
        One ☰, pinned to the top-left of the *screen*, never moving.

        That fixed position is the whole feature, and it took two goes to get
        right. In the page header the button moved with the content: docked, the
        header starts 260px in and the column is centred in what is left, so
        toggling the menu slid the button up to 260px sideways — you had to go
        and find it again each time, which is exactly what makes a control feel
        unreliable. Putting it inside the drawer was worse: it went away with
        the thing it opens.

        So it is `position: fixed` above the drawer, outside both, and it is in
        the same place whatever the menu is doing — the thing every browser and
        YouTube get right and the reason anybody can hit it without looking.

        Top-left, never vertically centred: that is where a menu button is, and
        a hit target you have to search for costs more than the pixels it saves.
      */}
      <button
        className="menu"
        onClick={() => setMenuShown(!shown)}
        aria-label={shown ? 'Hide menu' : 'Show menu'}
        aria-expanded={shown}
      >
        ☰
      </button>

      <div className="app">
        <header className="top">
          <h1>
            <Editable id={`screen:${current.id}`} fallback={current.label} />
          </h1>
        </header>

        <ConnectivityBanner />

        {current.id === 'home' && (
          <Home
            items={homeTiles(entries.filter((e) => e.id !== 'home')).map((e) => ({ ...e, live: sectionsLive[e.id] === true }))}
            everything={entries.filter((e) => e.id !== 'home')}
            onOpen={(id) => go(id)}
            logo={logo}
          />
        )}
        {current.id === 'dashboard' && <Dashboard />}
        {current.id === 'tasks' && <Tasks focus={focus} onFocused={clearFocus} />}
        {current.id === 'habits' && <Habits focus={focus} onFocused={clearFocus} />}
        {current.id === 'notes' && (
          <Suspense fallback={<div className="empty">loading…</div>}>
            <Notes session={session} />
          </Suspense>
        )}
        {current.id === 'settings' && (
          <Settings session={session} onChanged={checkSession} focus={focus} onFocused={clearFocus} />
        )}
        {current.id === 'feedback' && <Feedback session={session} />}

        {/*
          Each feature is its own chunk, fetched the first time its tab is
          opened. The fallback is deliberately plain: on this network the chunk
          arrives in a few milliseconds, and a spinner that flashes is worse
          than a line of text that does not.
        */}
        {feature && (
          <Suspense fallback={<div className="empty">loading…</div>}>
            <feature.View local={session.local} search={search} focus={focus} onFocused={clearFocus} />
          </Suspense>
        )}

        {/*
          A package's screen, fetched the first time its tab is opened — same
          shape as a feature's, one level more indirect. `key` matters: without
          it, switching between two package tabs would reuse the component
          instance and show the previous package's state under the new name.
        */}
        {packageId && (
          <Suspense fallback={<div className="empty">loading…</div>}>
            {(() => {
              const Screen = packageScreen(packageId);
              return <Screen key={packageId} local={session.local} search={search} focus={focus} onFocused={clearFocus} />;
            })()}
          </Suspense>
        )}
      </div>
      {/* After an update, for a hand-picked list only: see NewScreens.tsx. */}
      {session.onboarding?.preset === 'custom' && session.onboarding.shown && (
        <NewScreens
          every={offered}
          shown={session.onboarding.shown}
          known={session.onboarding.known ?? null}
          onDone={() => void checkSession()}
        />
      )}
      <TextEditorHost />
      {editing && <EditBar />}
    </div>
  );
}

/**
 * Only ever seen on a device that isn't the server's own PC — normally the
 * phone. The token is created in the app on the PC, under Settings.
 */
function Pairing({ onPaired, note }: { onPaired: () => void; note: string | null }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    /*
     * A short code (ABCD-2345) is a hand-off code from a device already signed
     * in, as onboarding shows for an app just added to the Home Screen. A long
     * one is a device token, pasted as before.
     */
    if (value.replace(/[\s-]/g, '').length <= 12) {
      const problem = await redeemTypedCode(value);
      setBusy(false);
      if (problem) setError(problem);
      else onPaired();
      return;
    }
    setToken(value);

    try {
      await api.session();
      onPaired();
    } catch {
      clearToken();
      setError('That code was not accepted.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pair" onSubmit={submit}>
      <h1>Connect this device</h1>
      {note && <p className="banner">{note}</p>}
      {/*
        A link code (`…/#link=…`, `LinkedServers.tsx`) opened in a browser
        rather than pasted: it is the address of the server that made it, so
        it lands here. Said plainly, and as the test it is: this page opening
        means the PC that opened it reaches that server over Tailscale.
      */}
      {/(?:^#|&)link=/.test(location.hash) && (
        <p className="banner">
          This is a link code for linking two Blue Everything servers, not a sign-in link. Paste the whole address into Manga → More → Sharing on your
          own Blue Everything. That this page opened at all means your PC can reach theirs over Tailscale.
        </p>
      )}
      <p>
        Opened a sign-in link someone sent you? It signs you in by itself; if it did not, ask them for a new one.
      </p>
      <p>
        On a device that's already signed in, open <strong>Settings → Devices</strong> and choose{' '}
        <strong>Sign in another device</strong> (on the PC running Blue Everything, <strong>Add your phone</strong>). Type
        the code it gives you.
      </p>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="paste the code"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      {error && <div className="banner">{error}</div>}
      <p style={{ marginTop: 16 }}>
        <button className="btn primary" type="submit" disabled={!value.trim() || busy}>
          {busy ? 'checking…' : 'Connect'}
        </button>
      </p>
    </form>
  );
}
