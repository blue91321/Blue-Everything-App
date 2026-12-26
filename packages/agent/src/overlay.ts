/**
 * A small window that appears over everything, for talking back.
 *
 * ### It is core, not part of voice
 *
 * It was built for voice and lived inside that feature, which made it deletable
 * along with the microphone — and meant nudges could not use the one surface in
 * this app that reliably appears **above an exclusive-fullscreen game**. That is
 * exactly backwards for an app whose entire premise is interrupting well: a
 * Windows toast raised the moment a match ends is a toast you may never see.
 *
 * So it moved up here. Voice imports it like anything else in core; deleting
 * `features/voice/` now takes the microphone and leaves the popup, which is the
 * right way round. `popup.ts` owns the single instance and the show/hide
 * timing, so callers never touch this directly.
 *
 * ### Why this is hand-rolled Win32 and not a UI framework
 *
 * The project rejected Electron at 150-250MB to draw a tray icon; it is not
 * going to accept it now to draw four lines of text. A borderless browser
 * window was the other candidate and fails the case that matters most — it
 * takes most of a second to appear and will not float above an exclusive
 * fullscreen game, which is exactly when you are talking rather than typing.
 *
 * So: `CreateWindowExW` and GDI through koffi, the same trick `audio.ts` uses
 * for WASAPI and `mic.ts` for waveIn. It costs a few MB, appears in about a
 * millisecond, and sits above everything. The price is that the UI is drawn by
 * hand, so it stays deliberately plain — a title, a couple of lines, and
 * buttons when there is a choice to make.
 *
 * ### The message pump
 *
 * Windows expects a thread that loops on `GetMessage`. Node already owns this
 * thread and its own loop, so instead the queue is *polled* with `PeekMessageW`
 * on a timer — 16ms while the window is up, 200ms while it is hidden simply to
 * drain strays. `DispatchMessageW` calls the window procedure synchronously on
 * this same thread, which is what makes a koffi callback safe here: nothing is
 * ever invoked from a thread V8 has not heard of.
 */
import koffi from 'koffi';
import { getNotificationState, NotificationState } from './win32.js';
import { OVERLAY_GRID, placementCell } from '@everything/shared';

const user32 = koffi.load('user32.dll');
const gdi32 = koffi.load('gdi32.dll');
const kernel32 = koffi.load('kernel32.dll');

/**
 * GDI+, purely to decode an image file.
 *
 * `LoadImageW` only understands BMP, and you will pick a PNG or a JPG. The
 * alternative was decoding PNG in JavaScript — feasible, since node:zlib has
 * the inflate half, but it would be a hundred lines that only ever handle one
 * format. Eight GDI+ calls handle every format Windows knows.
 */
const gdiplus = koffi.load('gdiplus.dll');

/* ------------------------------------------------------------------ */
/* Structs                                                             */
/* ------------------------------------------------------------------ */

/* Names are prefixed because koffi's type registry is process-wide and
 * `win32.ts` already owns the unprefixed ones. A collision throws at import,
 * which takes the whole agent down before it starts. */
const POINT = koffi.struct('OverlayPOINT', { x: 'int32_t', y: 'int32_t' });
const RECT = koffi.struct('OverlayRECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });

const MSG = koffi.struct('OverlayMSG', {
  hwnd: 'void *',
  message: 'uint32_t',
  wParam: 'uintptr_t',
  lParam: 'intptr_t',
  time: 'uint32_t',
  pt: POINT,
});

const WNDCLASSEXW = koffi.struct('OverlayWNDCLASSEXW', {
  cbSize: 'uint32_t',
  style: 'uint32_t',
  lpfnWndProc: 'void *',
  cbClsExtra: 'int32_t',
  cbWndExtra: 'int32_t',
  hInstance: 'void *',
  hIcon: 'void *',
  hCursor: 'void *',
  hbrBackground: 'void *',
  lpszMenuName: 'void *',
  lpszClassName: 'const char16_t *',
  hIconSm: 'void *',
});

const PAINTSTRUCT = koffi.struct('OverlayPAINTSTRUCT', {
  hdc: 'void *',
  fErase: 'int32_t',
  rcPaint: RECT,
  fRestore: 'int32_t',
  fIncUpdate: 'int32_t',
  rgbReserved: koffi.array('uint8_t', 32),
});

const MONITORINFO = koffi.struct('OverlayMONITORINFO', {
  cbSize: 'uint32_t',
  rcMonitor: RECT,
  rcWork: RECT,
  dwFlags: 'uint32_t',
});

/**
 * The EX form, which carries `szDevice` — the `\.\DISPLAY1` name.
 *
 * A chosen screen is stored by that name rather than by index, for the same
 * reason a microphone is: unplugging one renumbers the rest, and an index saved
 * today quietly means a different monitor tomorrow.
 */
const MONITORINFOEXW = koffi.struct('OverlayMONITORINFOEXW', {
  cbSize: 'uint32_t',
  rcMonitor: RECT,
  rcWork: RECT,
  dwFlags: 'uint32_t',
  szDevice: koffi.array('uint16_t', 32),
});

const MonitorEnumProto = koffi.proto(
  'int __stdcall MonitorEnumProc(void *monitor, void *hdc, void *rect, intptr_t data)'
);

/* ------------------------------------------------------------------ */
/* Functions                                                           */
/* ------------------------------------------------------------------ */

const WndProcProto = koffi.proto(
  'intptr_t __stdcall WndProc(void *hwnd, uint32_t msg, uintptr_t wparam, intptr_t lparam)'
);

const GetModuleHandleW = kernel32.func('void * __stdcall GetModuleHandleW(const char16_t *name)');
const RegisterClassExW = user32.func('uint16_t __stdcall RegisterClassExW(const void *wc)');
// A system cursor by its number (MAKEINTRESOURCE), so the name is an integer.
const LoadCursorW = user32.func('void * __stdcall LoadCursorW(void *instance, uintptr_t name)');
const IDC_HAND = 32649;
const CreateWindowExW = user32.func(
  'void * __stdcall CreateWindowExW(uint32_t exStyle, const char16_t *className, const char16_t *windowName, uint32_t style, int x, int y, int w, int h, void *parent, void *menu, void *instance, void *param)'
);
const DestroyWindow = user32.func('int __stdcall DestroyWindow(void *hwnd)');
const DefWindowProcW = user32.func(
  'intptr_t __stdcall DefWindowProcW(void *hwnd, uint32_t msg, uintptr_t wparam, intptr_t lparam)'
);
const ShowWindow = user32.func('int __stdcall ShowWindow(void *hwnd, int cmd)');
const SetWindowPos = user32.func(
  'int __stdcall SetWindowPos(void *hwnd, intptr_t after, int x, int y, int w, int h, uint32_t flags)'
);
const InvalidateRect = user32.func('int __stdcall InvalidateRect(void *hwnd, const void *rect, int erase)');
const PeekMessageW = user32.func(
  'int __stdcall PeekMessageW(_Out_ void *msg, void *hwnd, uint32_t min, uint32_t max, uint32_t remove)'
);
const TranslateMessage = user32.func('int __stdcall TranslateMessage(const void *msg)');
const DispatchMessageW = user32.func('intptr_t __stdcall DispatchMessageW(const void *msg)');
const GetCursorPos = user32.func('int __stdcall GetCursorPos(_Out_ void *point)');
const GetClientRect = user32.func('int __stdcall GetClientRect(void *hwnd, _Out_ void *rect)');
const BeginPaint = user32.func('void * __stdcall BeginPaint(void *hwnd, _Out_ void *ps)');
const EndPaint = user32.func('int __stdcall EndPaint(void *hwnd, const void *ps)');
const FillRect = user32.func('int __stdcall FillRect(void *hdc, const void *rect, void *brush)');
const MonitorFromPoint = user32.func('void * __stdcall MonitorFromPoint(int64_t pt, uint32_t flags)');
const GetMonitorInfoW = user32.func('int __stdcall GetMonitorInfoW(void *monitor, _Out_ void *info)');
const EnumDisplayMonitors = user32.func(
  'int __stdcall EnumDisplayMonitors(void *hdc, const void *clip, void *callback, intptr_t data)'
);
const MonitorFromWindow = user32.func('void * __stdcall MonitorFromWindow(void *hwnd, uint32_t flags)');
const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
/*
 * For a box to type in (2026-11-04). The window refuses focus however it is
 * shown or clicked, which is what keeps a game playing under it; taking the
 * keyboard is something done on purpose, only when the box is clicked, and
 * handing it back to the window that had it is done the same way.
 */
const SetForegroundWindow = user32.func('int __stdcall SetForegroundWindow(void *hwnd)');
const SetFocus = user32.func('void * __stdcall SetFocus(void *hwnd)');
const IsWindow = user32.func('int __stdcall IsWindow(void *hwnd)');
const SetCursor = user32.func('void * __stdcall SetCursor(void *cursor)');
const ScreenToClient = user32.func('int __stdcall ScreenToClient(void *hwnd, _Inout_ void *point)');
const OpenClipboard = user32.func('int __stdcall OpenClipboard(void *hwnd)');
const CloseClipboard = user32.func('int __stdcall CloseClipboard()');
const GetClipboardData = user32.func('void * __stdcall GetClipboardData(uint32_t format)');
const GlobalLock = kernel32.func('void * __stdcall GlobalLock(void *mem)');
const GlobalUnlock = kernel32.func('int __stdcall GlobalUnlock(void *mem)');
const lstrlenW = kernel32.func('int __stdcall lstrlenW(void *text)');
const IDC_IBEAM = 32513;
const CF_UNICODETEXT = 13;

// DrawText lives in user32, not gdi32 — it is a layout helper built on top of
// GDI rather than a GDI primitive, and looking for it in the obvious library
// fails at load time with "cannot find function".
const DrawTextW = user32.func(
  'int __stdcall DrawTextW(void *hdc, const char16_t *text, int count, void *rect, uint32_t format)'
);

const CreateSolidBrush = gdi32.func('void * __stdcall CreateSolidBrush(uint32_t color)');
const DeleteObject = gdi32.func('int __stdcall DeleteObject(void *object)');
const SelectObject = gdi32.func('void * __stdcall SelectObject(void *hdc, void *object)');
const SetTextColor = gdi32.func('uint32_t __stdcall SetTextColor(void *hdc, uint32_t color)');
const SetBkMode = gdi32.func('int __stdcall SetBkMode(void *hdc, int mode)');
const CreateCompatibleDC = gdi32.func('void * __stdcall CreateCompatibleDC(void *hdc)');
const DeleteDC = gdi32.func('int __stdcall DeleteDC(void *hdc)');
const SetStretchBltMode = gdi32.func('int __stdcall SetStretchBltMode(void *hdc, int mode)');
const StretchBlt = gdi32.func(
  'int __stdcall StretchBlt(void *dst, int x, int y, int w, int h, void *src, int sx, int sy, int sw, int sh, uint32_t rop)'
);

const GdiplusStartupInput = koffi.struct('OverlayGdiplusStartupInput', {
  GdiplusVersion: 'uint32_t',
  DebugEventCallback: 'void *',
  SuppressBackgroundThread: 'int32_t',
  SuppressExternalCodecs: 'int32_t',
});

const GdiplusStartup = gdiplus.func(
  'int __stdcall GdiplusStartup(_Out_ uintptr_t *token, const void *input, void *output)'
);
const GdipCreateBitmapFromFile = gdiplus.func(
  'int __stdcall GdipCreateBitmapFromFile(const char16_t *file, _Out_ void **bitmap)'
);
const GdipCreateHBITMAPFromBitmap = gdiplus.func(
  'int __stdcall GdipCreateHBITMAPFromBitmap(void *bitmap, _Out_ void **hbitmap, uint32_t background)'
);
const GdipGetImageWidth = gdiplus.func('int __stdcall GdipGetImageWidth(void *image, _Out_ uint32_t *width)');
const GdipGetImageHeight = gdiplus.func('int __stdcall GdipGetImageHeight(void *image, _Out_ uint32_t *height)');
const GdipDisposeImage = gdiplus.func('int __stdcall GdipDisposeImage(void *image)');

const CreateFontW = gdi32.func(
  'void * __stdcall CreateFontW(int h, int w, int esc, int orient, int weight, uint32_t italic, uint32_t underline, uint32_t strikeout, uint32_t charset, uint32_t outPrec, uint32_t clipPrec, uint32_t quality, uint32_t pitch, const char16_t *face)'
);

/* Constants, named rather than inlined so the calls below read as Win32. */
const WS_POPUP = 0x80000000;
const WS_EX_TOPMOST = 0x00000008;
const WS_EX_TOOLWINDOW = 0x00000080;
/** Keeps focus where it is — the overlay must never steal it from a game. */
const WS_EX_NOACTIVATE = 0x08000000;
const SW_HIDE = 0;
const SW_SHOWNOACTIVATE = 4;
const HWND_TOPMOST = -1;
const SWP_NOACTIVATE = 0x0010;
const SWP_SHOWWINDOW = 0x0040;
const WM_PAINT = 0x000f;
const WM_LBUTTONDOWN = 0x0201;
const WM_KEYDOWN = 0x0100;
const WM_CHAR = 0x0102;
const WM_ACTIVATE = 0x0006;
const WM_KILLFOCUS = 0x0008;
const WM_SETCURSOR = 0x0020;
const WM_DESTROY = 0x0002;
const PM_REMOVE = 0x0001;
const TRANSPARENT = 1;
const DT_LEFT = 0x0000;
const DT_WORDBREAK = 0x0010;
const DT_END_ELLIPSIS = 0x8000;
const DT_SINGLELINE = 0x0020;
const DT_VCENTER = 0x0004;
const DT_CENTER = 0x0001;
/** What makes a `you` line hug the right edge, and the exchange read as a chat. */
const DT_RIGHT = 0x0002;
const MONITOR_DEFAULTTONEAREST = 0x00000002;
const HALFTONE = 4;
const SRCCOPY = 0x00cc0020;
const VK_ESCAPE = 0x1b;

/** GDI wants 0x00BBGGRR, which is the reverse of how anyone writes a colour. */
const rgb = (r: number, g: number, b: number): number => r | (g << 8) | (b << 16);

/** Matches the PWA's dark theme, so the two don't look like different apps. */
const COLOR = {
  background: rgb(0x1c, 0x1f, 0x27),
  border: rgb(0x2b, 0x30, 0x3c),
  text: rgb(0xe8, 0xe9, 0xed),
  muted: rgb(0x8b, 0x90, 0xa0),
  /**
   * The accent, which **follows the app's** rather than being a colour of its
   * own.
   *
   * It was `#ffb454` hard-coded — amber, the default — so every popup title
   * came up orange whatever you had chosen on the Settings screen, and the one
   * window that appears over a fullscreen game was the one place the app did
   * not look like itself.
   *
   * Mutable rather than a constant because the agent learns the accent from the
   * heartbeat, which arrives after this module loads. It starts on the default
   * so a popup raised before the first heartbeat is not black-on-black.
   */
  accent: rgb(0xff, 0xb4, 0x54),
  good: rgb(0x5f, 0xd1, 0x8c),
  bad: rgb(0xff, 0x6b, 0x6b),
  button: rgb(0x23, 0x27, 0x34),
  /** The box to type in: a shade darker than the window, as a field is. */
  field: rgb(0x14, 0x16, 0x1c),
};

/**
 * Point the overlay at the app's accent colour.
 *
 * Takes the `#rrggbb` the rest of the app uses and converts once, rather than
 * asking every caller to know that GDI wants its bytes the other way round.
 * An unparseable value is ignored, because a popup in the wrong colour is a far
 * better outcome than one that throws while a nudge is being delivered.
 */
export function setAccent(hex: string): void {
  const packed = accentFromHex(hex);
  if (packed !== null) COLOR.accent = packed;
}

/**
 * `#rrggbb` to what GDI wants, which is the bytes the other way round.
 *
 * Split out from `setAccent` so it can be asserted: a byte-order mistake here
 * does not throw, it just draws blue as orange — which is the bug this whole
 * change is fixing, so getting it wrong in the fix would be a poor joke. Null
 * for anything unparseable, and the caller then leaves the colour alone rather
 * than drawing in black.
 */
export function accentFromHex(hex: string): number | null {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) return null;
  return rgb(parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16));
}

const WIDTH = 380;
const PADDING = 14;
const LINE_HEIGHT = 22;

/** The ✕ in the top corner. Square, and big enough to hit without aiming. */
const CLOSE_SIZE = 22;
const BUTTON_HEIGHT = 30;
const INPUT_HEIGHT = 32;
/** The line under the box saying how it works. */
const INPUT_HINT = 18;
/** What the box holds at most; a question's answer, not an essay. */
const INPUT_MAX = 500;

const wide = (value: string): string => value;

export interface Screen {
  /** `\\.\DISPLAY1`. Stable across restarts in a way an index is not. */
  id: string;
  /** What to call it on screen — "Screen 1 (2560×1440, primary)". */
  label: string;
  primary: boolean;
  work: { left: number; top: number; right: number; bottom: number };
}

/** Anchors, plus `cursor` for the original behaviour. */
/**
 * `cursor`, one of the nine original anchor names, or a `grid-RC` cell.
 *
 * A plain string rather than a union, because `placementCell` in `shared` is
 * the one thing that decides what a placement means — re-declaring the values
 * here would be a second list to keep in step, and the failure mode is a
 * position the settings screen offers and the agent silently ignores.
 */
export type Placement = string;

const MONITOR_PRIMARY = 0x1;

/**
 * Every screen Windows currently has, with its work area.
 *
 * The work area rather than the full bounds, so an anchored overlay sits above
 * the taskbar instead of under it.
 */
export function listScreens(): Screen[] {
  const screens: Screen[] = [];

  const onMonitor = (monitor: unknown): number => {
    const info = koffi.alloc(MONITORINFOEXW, 1);
    koffi.encode(info, MONITORINFOEXW, {
      cbSize: koffi.sizeof(MONITORINFOEXW),
      rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
      rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
      dwFlags: 0,
      szDevice: new Array(32).fill(0),
    });

    if (GetMonitorInfoW(monitor, info)) {
      const decoded = koffi.decode(info, MONITORINFOEXW) as {
        rcWork: Screen['work'];
        rcMonitor: Screen['work'];
        dwFlags: number;
        szDevice: number[];
      };
      const end = decoded.szDevice.indexOf(0);
      const id = String.fromCharCode(...decoded.szDevice.slice(0, end === -1 ? 32 : end));
      const width = decoded.rcMonitor.right - decoded.rcMonitor.left;
      const height = decoded.rcMonitor.bottom - decoded.rcMonitor.top;
      const primary = (decoded.dwFlags & MONITOR_PRIMARY) !== 0;

      screens.push({
        id,
        label: `Screen ${screens.length + 1} (${width}×${height}${primary ? ', primary' : ''})`,
        primary,
        work: decoded.rcWork,
      });
    }
    return 1; // keep enumerating
  };

  // Registered and released per call: this runs when the settings screen asks,
  // not on any hot path, and a permanently registered callback is one more
  // thing to keep alive for no gain.
  const callback = koffi.register(onMonitor, koffi.pointer(MonitorEnumProto));
  try {
    EnumDisplayMonitors(null, null, callback, 0);
  } finally {
    koffi.unregister(callback);
  }

  return screens;
}

export type Tone = 'normal' | 'muted' | 'good' | 'bad' | 'accent';

export interface OverlayLine {
  text: string;
  tone?: Tone;
  /**
   * Who said it, which decides which edge it sits against.
   *
   * `you` is right-aligned and `app` left-aligned, so an exchange reads as a
   * conversation rather than as a log — the same convention every messaging
   * app uses, and the reason a transcript is scannable at a glance instead of
   * needing to be read line by line.
   *
   * Undefined is neither, and stays left: most of what this window shows is a
   * single status line with no speaker at all.
   */
  from?: 'you' | 'app';
}

export interface OverlayChoice {
  id: string;
  label: string;
}

export interface OverlayContent {
  title: string;
  lines?: OverlayLine[];
  choices?: OverlayChoice[];
  /** A colour of its own for the title, `#rrggbb`. Without one, the app's accent. */
  accent?: string;
  /**
   * A box to type in. **It takes the keyboard only once it is clicked**, so a
   * question that comes up mid-game is something to answer when you choose,
   * and pressing keys meant for the game never lands in it.
   */
  input?: { placeholder?: string; text?: string };
}

/**
 * The face on the left of the popup.
 *
 * Either a short run of text — an emoji, which Windows draws in colour from
 * Segoe UI Emoji and which needs no file at all — or an image on disk. Built-in
 * options are emoji for exactly that reason: no binaries in the repo, matching
 * how the app icons are generated rather than checked in.
 */
export interface Avatar {
  kind: 'none' | 'emoji' | 'image';
  /** The emoji itself, or an absolute path to the image. */
  value: string;
}

const AVATAR_SIZE = 44;

/** Loaded once per path and kept; decoding a PNG per popup would be silly. */
let gdiplusToken: unknown = null;
const imageCache = new Map<string, { bitmap: unknown; width: number; height: number } | null>();

function startGdiplus(): boolean {
  if (gdiplusToken) return true;
  try {
    const input = koffi.alloc(GdiplusStartupInput, 1);
    koffi.encode(input, GdiplusStartupInput, {
      GdiplusVersion: 1,
      DebugEventCallback: null,
      SuppressBackgroundThread: 0,
      SuppressExternalCodecs: 0,
    });
    const token: unknown[] = [null];
    if (GdiplusStartup(token, input, null) !== 0) return false;
    gdiplusToken = token[0];
    return true;
  } catch {
    return false;
  }
}

/**
 * Decode an image to an HBITMAP, or null if it cannot be read.
 *
 * A failure is cached too: a path that is gone should cost one failed decode,
 * not one per popup forever.
 */
function loadImage(path: string): { bitmap: unknown; width: number; height: number } | null {
  if (imageCache.has(path)) return imageCache.get(path) ?? null;

  let result: { bitmap: unknown; width: number; height: number } | null = null;

  if (startGdiplus()) {
    const out: unknown[] = [null];
    if (GdipCreateBitmapFromFile(path, out) === 0 && out[0]) {
      const image = out[0];
      const width: number[] = [0];
      const height: number[] = [0];
      GdipGetImageWidth(image, width);
      GdipGetImageHeight(image, height);

      const hbitmap: unknown[] = [null];
      // The background is what shows through transparency; matching the popup
      // means a PNG with an alpha channel does not come out on a white square.
      if (GdipCreateHBITMAPFromBitmap(image, hbitmap, 0xff1c1f27) === 0 && hbitmap[0]) {
        result = { bitmap: hbitmap[0], width: width[0], height: height[0] };
      }
      GdipDisposeImage(image);
    }
  }

  imageCache.set(path, result);
  return result;
}

/** Drop a cached image so a replaced file is picked up rather than remembered. */
export function forgetAvatar(path: string): void {
  const cached = imageCache.get(path);
  if (cached) DeleteObject(cached.bitmap);
  imageCache.delete(path);
}

export interface OverlayPlacement {
  mode: Placement;
  /** Device name of the screen to anchor to; null follows the mouse. */
  screen: string | null;
}

export interface Overlay {
  show(content: OverlayContent): void;
  hide(): void;
  /** The box has the keyboard: it was clicked, and nothing has been sent or clicked away from since. */
  readonly typing: boolean;
  /** What is typed in the box so far. */
  inputText(): string;
  /** Where to appear, and what face to wear. Applied on the next `show`. */
  configure(next: { placement?: OverlayPlacement; avatar?: Avatar }): void;
  readonly visible: boolean;
  /**
   * Whether anything shown would reach a screen. Absent means yes: a window this
   * file made is drawn. Linux's notifications answer it (`overlay-linux.ts`).
   */
  available?(): boolean;
  destroy(): void;
}

export class OverlayUnavailable extends Error {}

/**
 * One window, created once and shown or hidden.
 *
 * Recreating it per utterance would be simpler to reason about but wastes the
 * registration and creation each time, and this is meant to appear the instant
 * the wake word lands.
 */
export function createOverlay(handlers: {
  onChoice: (id: string) => void;
  onDismiss: () => void;
  /** Enter in the box. The keyboard has already gone back to whatever had it. */
  onSubmit?: (text: string) => void;
  /** Escape in the box: giving up on the question. */
  onCancel?: () => void;
}): Overlay {
  const instance = GetModuleHandleW(null);
  const className = 'EverythingOverlay';

  let content: OverlayContent = { title: '' };

  /**
   * Where the ✕ sits, in client coordinates.
   *
   * Fixed rather than recomputed per paint: the window is a constant width and
   * the button is pinned to the top-right, so the box is the same whatever is
   * inside. Shared by the painter and the hit test so the two cannot disagree
   * about where it is — a close button that is drawn a few pixels from where it
   * can be clicked is worse than none.
   */
  const closeBox = {
    left: WIDTH - PADDING - CLOSE_SIZE,
    top: PADDING - 2,
    right: WIDTH - PADDING,
    bottom: PADDING - 2 + CLOSE_SIZE,
  };
  let placement: OverlayPlacement = { mode: 'cursor', screen: null };
  let avatar: Avatar = { kind: 'none', value: '' };
  let buttons: { id: string; top: number; bottom: number }[] = [];
  let shown = false;
  let destroyed = false;

  /* --- the box to type in ---------------------------------------- */

  let inputBox: { top: number; bottom: number } | null = null;
  let typed = '';
  let typing = false;
  /** The window that had the keyboard before the box took it, to give it back to. */
  let before: unknown = null;

  const same = (a: unknown, b: unknown) => !!a && !!b && koffi.address(a) === koffi.address(b);

  /** Take the keyboard, because the box was clicked. Allowed: the click was this window's input. */
  function startTyping(): void {
    if (typing) return;
    const front = GetForegroundWindow();
    before = front && !same(front, hwnd) ? front : null;
    SetForegroundWindow(hwnd);
    SetFocus(hwnd);
    typing = true;
    InvalidateRect(hwnd, null, 1);
  }

  /** Give the keyboard back to the game, or whatever had it. */
  function stopTyping(giveBack: boolean): void {
    if (!typing) return;
    typing = false;
    const back = before;
    before = null;
    if (giveBack && back && IsWindow(back)) SetForegroundWindow(back);
    if (shown) InvalidateRect(hwnd, null, 1);
  }

  /** What is on the clipboard as text, for Ctrl+V. Nothing if it holds no text. */
  function clipboardText(): string {
    if (!OpenClipboard(hwnd)) return '';
    try {
      const handle = GetClipboardData(CF_UNICODETEXT);
      if (!handle) return '';
      const pointer = GlobalLock(handle);
      if (!pointer) return '';
      try {
        const length = Math.min(lstrlenW(pointer), INPUT_MAX);
        const decoded = koffi.decode(pointer, 'char16_t', length) as unknown;
        return typeof decoded === 'string' ? decoded : Array.isArray(decoded) ? String.fromCharCode(...(decoded as number[])) : '';
      } finally {
        GlobalUnlock(handle);
      }
    } catch {
      return '';
    } finally {
      CloseClipboard();
    }
  }

  function onChar(code: number): void {
    if (code === 13) {
      const text = typed;
      stopTyping(true);
      handlers.onSubmit?.(text);
      return;
    }
    if (code === 27) {
      stopTyping(true);
      handlers.onCancel?.();
      return;
    }
    if (code === 8) typed = Array.from(typed).slice(0, -1).join('');
    // Ctrl+Backspace: the last word.
    else if (code === 127) typed = typed.replace(/\S*\s*$/, '');
    // Ctrl+V. One line: a newline would read as Enter in the typed answer.
    else if (code === 22) typed = (typed + clipboardText().replace(/[\r\n\t]+/g, ' ')).slice(0, INPUT_MAX);
    else if (code >= 32 && typed.length < INPUT_MAX) typed += String.fromCharCode(code);
    else return;
    InvalidateRect(hwnd, null, 1);
  }

  /** Whether a point in the window is on the box. */
  const onInput = (y: number) => !!inputBox && y >= inputBox.top && y <= inputBox.bottom;

  /* --- the window procedure ------------------------------------- */

  const onMessage = (hwnd: unknown, msg: number, wparam: number, lparam: number): number => {
    if (msg === WM_PAINT) {
      paint(hwnd);
      return 0;
    }

    if (msg === WM_LBUTTONDOWN) {
      // lParam packs the click as two signed 16-bit values.
      const x = lparam & 0xffff;
      const y = (lparam >> 16) & 0xffff;

      // The close button is the one thing here that needs an *x* as well as a
      // y: the choice rows span the full width, so testing height alone was
      // enough until a control appeared in a corner.
      if (x >= closeBox.left && x <= closeBox.right && y >= closeBox.top && y <= closeBox.bottom) {
        handlers.onDismiss();
        return 0;
      }

      const hit = buttons.find((button) => y >= button.top && y <= button.bottom);
      if (hit) handlers.onChoice(hit.id);
      // With a box, a click anywhere else on it is the click that means "let me type".
      else if (inputBox) startTyping();
      else handlers.onDismiss();
      return 0;
    }

    if (msg === WM_CHAR) {
      if (typing) onChar(Number(wparam));
      return 0;
    }

    // Typing, Escape arrives as a character too, and is handled there.
    if (msg === WM_KEYDOWN && wparam === VK_ESCAPE) {
      if (!typing) handlers.onDismiss();
      return 0;
    }

    // Clicked away, to the game or anywhere: the box lets go, keeping what is typed.
    if (msg === WM_KILLFOCUS || (msg === WM_ACTIVATE && (Number(wparam) & 0xffff) === 0)) {
      if (typing) {
        typing = false;
        before = null;
        InvalidateRect(hwnd, null, 1);
      }
      return Number(DefWindowProcW(hwnd, msg, wparam, lparam));
    }

    // An I-beam over the box, so it reads as somewhere to type before it is clicked.
    if (msg === WM_SETCURSOR && inputBox) {
      const point = koffi.alloc(POINT, 1);
      GetCursorPos(point);
      ScreenToClient(hwnd, point);
      const at = koffi.decode(point, POINT) as { x: number; y: number };
      if (onInput(at.y)) {
        SetCursor(LoadCursorW(null, IDC_IBEAM));
        return 1;
      }
    }

    if (msg === WM_DESTROY) return 0;

    return Number(DefWindowProcW(hwnd, msg, wparam, lparam));
  };

  // Held in a variable so it is never garbage collected while Windows holds
  // the pointer — the callback outliving its JS reference is a hard crash.
  const wndProc = koffi.register(onMessage, koffi.pointer(WndProcProto));

  const wc = koffi.alloc(WNDCLASSEXW, 1);
  koffi.encode(wc, WNDCLASSEXW, {
    cbSize: koffi.sizeof(WNDCLASSEXW),
    style: 0,
    lpfnWndProc: wndProc,
    cbClsExtra: 0,
    cbWndExtra: 0,
    hInstance: instance,
    hIcon: null,
    /*
     * The hand, because a click anywhere on it does something: picks a choice
     * or closes it. It was null, which tells Windows nothing, so the pointer
     * kept the "starting up" spinner from when the agent was launched (this
     * thread polls with PeekMessage and never calls GetMessage, which is what
     * ends that feedback), and the popup looked like it was still loading.
     */
    hCursor: LoadCursorW(null, IDC_HAND),
    hbrBackground: null,
    lpszMenuName: null,
    lpszClassName: wide(className),
    hIconSm: null,
  });

  // A non-zero atom, or ERROR_CLASS_ALREADY_EXISTS from a previous run in the
  // same process — both fine. Only a genuine failure to create the window is.
  RegisterClassExW(wc);

  const hwnd = CreateWindowExW(
    WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
    wide(className),
    wide('Blue Everything'),
    WS_POPUP,
    0,
    0,
    WIDTH,
    120,
    null,
    null,
    instance,
    null
  );

  if (!hwnd) {
    koffi.unregister(wndProc);
    throw new OverlayUnavailable('could not create the overlay window');
  }

  /* --- painting -------------------------------------------------- */

  const background = CreateSolidBrush(COLOR.background);
  const borderBrush = CreateSolidBrush(COLOR.border);
  const buttonBrush = CreateSolidBrush(COLOR.button);

  const font = (size: number, weight: number) =>
    CreateFontW(-size, 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 5 /* CLEARTYPE */, 0, wide('Segoe UI'));

  const titleFont = font(16, 600);
  const bodyFont = font(15, 400);
  const hintFont = font(12, 400);
  const fieldBrush = CreateSolidBrush(COLOR.field);
  // Segoe UI Emoji is what makes a built-in avatar a colour glyph rather than
  // an outline, and it costs nothing to ship.
  const avatarFont = CreateFontW(-32, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, wide('Segoe UI Emoji'));

  const rectAt = (left: number, top: number, right: number, bottom: number): unknown => {
    const r = koffi.alloc(RECT, 1);
    koffi.encode(r, RECT, { left, top, right, bottom });
    return r;
  };

  const colorFor = (tone: Tone | undefined): number => {
    switch (tone) {
      case 'muted':
        return COLOR.muted;
      case 'good':
        return COLOR.good;
      case 'bad':
        return COLOR.bad;
      case 'accent':
        return COLOR.accent;
      default:
        return COLOR.text;
    }
  };

  function paint(target: unknown): void {
    const ps = koffi.alloc(PAINTSTRUCT, 1);
    const hdc = BeginPaint(target, ps);

    const clientRect = koffi.alloc(RECT, 1);
    GetClientRect(target, clientRect);
    const client = koffi.decode(clientRect, RECT) as { right: number; bottom: number };

    // Border first, then the background inset by one pixel. Cheaper than
    // stroking a rectangle and it cannot be off by a pixel.
    FillRect(hdc, rectAt(0, 0, client.right, client.bottom), borderBrush);
    FillRect(hdc, rectAt(1, 1, client.right - 1, client.bottom - 1), background);

    SetBkMode(hdc, TRANSPARENT);

    // The avatar sits in the left gutter; everything else shifts right by its
    // width so the two never overlap on a long title.
    const gutter = avatar.kind === 'none' ? 0 : AVATAR_SIZE + 12;
    if (gutter > 0) drawAvatar(hdc, PADDING, PADDING);
    const textLeft = PADDING + gutter;

    let y = PADDING;

    // A popup can bring its own colour: a blueprint's "Show a popup" picks one.
    const own = content.accent ? accentFromHex(content.accent) : null;
    const accent = own ?? COLOR.accent;

    SelectObject(hdc, titleFont);
    SetTextColor(hdc, accent);
    DrawTextW(
      hdc,
      wide(content.title),
      -1,
      // Stops short of the close button, or a long title would run underneath
      // the one control on the window.
      rectAt(textLeft, y, client.right - PADDING - CLOSE_SIZE, y + LINE_HEIGHT),
      DT_LEFT | DT_SINGLELINE | DT_END_ELLIPSIS
    );

    /*
     * The close button.
     *
     * Every other way out of this window is a timer or a keystroke: it hides
     * itself after a few seconds, or Escape dismisses it, or clicking anywhere
     * that is not a choice does. None of those is *visible*, so a popup that
     * had stayed up looked like something you had to wait out.
     *
     * Drawn as a glyph rather than a framed button — it is a dismissal, not a
     * choice, and framing it would give it the same weight as the answers
     * underneath.
     */
    SelectObject(hdc, bodyFont);
    SetTextColor(hdc, COLOR.muted);
    DrawTextW(
      hdc,
      wide('✕'),
      -1,
      rectAt(closeBox.left, closeBox.top, closeBox.right, closeBox.bottom),
      DT_CENTER | DT_SINGLELINE | DT_VCENTER
    );

    y += LINE_HEIGHT + 4;

    for (const line of content.lines ?? []) {
      SetTextColor(hdc, colorFor(line.tone));
      const tall = line.text.length > 44;
      /*
       * `you` hugs the right edge, everything else the left.
       *
       * Alignment alone carries the speaker, so no line needs a "you said"
       * prefix eating the width — which matters on a 380px window where the
       * transcript is the content.
       */
      DrawTextW(
        hdc,
        wide(line.text),
        -1,
        rectAt(textLeft, y, client.right - PADDING, y + LINE_HEIGHT * 2),
        (line.from === 'you' ? DT_RIGHT : DT_LEFT) | DT_WORDBREAK | DT_END_ELLIPSIS
      );
      y += LINE_HEIGHT * (tall ? 2 : 1);
    }

    if (inputBox) {
      // A frame in the accent while it has the keyboard, so which is listening is plain.
      const frame = typing ? CreateSolidBrush(accent) : null;
      FillRect(hdc, rectAt(PADDING, inputBox.top, client.right - PADDING, inputBox.bottom), frame ?? borderBrush);
      if (frame) DeleteObject(frame);
      FillRect(hdc, rectAt(PADDING + 1, inputBox.top + 1, client.right - PADDING - 1, inputBox.bottom - 1), fieldBrush);
      SelectObject(hdc, bodyFont);
      const placeholder = content.input?.placeholder || (typing ? 'Type here' : 'Click here to type');
      // The end of a long answer is the part being typed, so that is what shows.
      const tail = typed.length > 38 ? `…${typed.slice(-37)}` : typed;
      SetTextColor(hdc, typed ? COLOR.text : COLOR.muted);
      DrawTextW(
        hdc,
        wide(typed ? `${tail}${typing ? '|' : ''}` : typing ? `|  ${placeholder}` : placeholder),
        -1,
        rectAt(PADDING + 8, inputBox.top, client.right - PADDING - 8, inputBox.bottom),
        DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS
      );
      SelectObject(hdc, hintFont);
      SetTextColor(hdc, COLOR.muted);
      DrawTextW(
        hdc,
        wide(typing ? 'Enter sends it · Esc gives up · click away to come back to it' : 'Your game keeps the keyboard until you click the box'),
        -1,
        rectAt(PADDING, inputBox.bottom + 2, client.right - PADDING, inputBox.bottom + 2 + INPUT_HINT),
        DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS
      );
    }

    for (const button of buttons) {
      FillRect(hdc, rectAt(PADDING, button.top, client.right - PADDING, button.bottom), buttonBrush);
      SetTextColor(hdc, COLOR.text);
      DrawTextW(
        hdc,
        wide(content.choices?.find((c) => c.id === button.id)?.label ?? ''),
        -1,
        rectAt(PADDING, button.top, client.right - PADDING, button.bottom),
        DT_CENTER | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS
      );
    }

    EndPaint(target, ps);
  }

  /* --- layout and placement -------------------------------------- */

  function heightFor(next: OverlayContent): number {
    const lines = (next.lines ?? []).reduce((total, line) => total + (line.text.length > 44 ? 2 : 1), 0);
    const choices = (next.choices ?? []).length;
    const input = next.input ? INPUT_HEIGHT + INPUT_HINT + 10 : 0;
    const text = PADDING * 2 + LINE_HEIGHT + 4 + lines * LINE_HEIGHT + input + choices * (BUTTON_HEIGHT + 6);
    // A one-line result beside a 44px face would otherwise clip the face.
    return avatar.kind === 'none' ? text : Math.max(text, PADDING * 2 + AVATAR_SIZE);
  }

  /** Where the mouse is, and which work area it falls in. */
  function cursorScreen(): { cursor: { x: number; y: number }; work: Screen['work'] | null } {
    const point = koffi.alloc(POINT, 1);
    GetCursorPos(point);
    const cursor = koffi.decode(point, POINT) as { x: number; y: number };

    const packed = BigInt(cursor.x & 0xffffffff) | (BigInt(cursor.y & 0xffffffff) << 32n);
    const monitor = MonitorFromPoint(packed, MONITOR_DEFAULTTONEAREST);
    if (!monitor) return { cursor, work: null };

    const info = koffi.alloc(MONITORINFO, 1);
    koffi.encode(info, MONITORINFO, {
      cbSize: koffi.sizeof(MONITORINFO),
      rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
      rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
      dwFlags: 0,
    });
    if (!GetMonitorInfoW(monitor, info)) return { cursor, work: null };

    return { cursor, work: (koffi.decode(info, MONITORINFO) as { rcWork: Screen['work'] }).rcWork };
  }

  const MARGIN = 24;

  /**
   * The screen a game currently owns outright, or null.
   *
   * ### Why this is not a focus problem
   *
   * The window already refuses focus every way Windows offers —
   * `WS_EX_NOACTIVATE` at creation, `SW_SHOWNOACTIVATE` to show,
   * `SWP_NOACTIVATE` to move — so it never takes the foreground from anything.
   * A game losing focus when a popup appears is a different mechanism.
   *
   * **Exclusive fullscreen owns the display, not merely the screen.** A game in
   * true D3D fullscreen has the output to itself, and for Windows to draw
   * *anything* above it the exclusive mode has to break so the desktop compositor
   * can take over. Many games treat that mode change as losing the display and
   * minimise. No window style prevents it, because the cost is in compositing at
   * all rather than in who has focus.
   *
   * So the only thing that actually works is to put the popup somewhere the game
   * is not. With one monitor there is nowhere to go and this returns null; with
   * more, the popup moves aside and the game is never touched.
   *
   * **Only for `RUNNING_D3D_FULL_SCREEN`, never for borderless.** Borderless is
   * already composited, so a popup over it costs nothing and moving the window
   * to another screen would be a change of behaviour bought for no reason. That
   * is the whole reason the shell's own state is asked rather than the geometry
   * check the games list uses: those two questions look identical and are not.
   */
  function screenOwnedByGame(): Screen | null {
    if (getNotificationState() !== NotificationState.RUNNING_D3D_FULL_SCREEN) return null;

    const hwnd = GetForegroundWindow();
    if (!hwnd) return null;

    const monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    if (!monitor) return null;

    const info = koffi.alloc(MONITORINFO, 1);
    koffi.encode(info, MONITORINFO, {
      cbSize: koffi.sizeof(MONITORINFO),
      rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
      rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
      dwFlags: 0,
    });
    if (!GetMonitorInfoW(monitor, info)) return null;

    const work = (koffi.decode(info, MONITORINFO) as { rcWork: Screen['work'] }).rcWork;
    /*
     * Matched by position rather than by handle, because `listScreens` builds
     * its own list and the two are only guaranteed to agree about where the
     * monitors are — which is all this needs. The work area rather than the
     * full bounds, because that is the rectangle `Screen` already carries.
     */
    return (
      listScreens().find(
        (screen) =>
          screen.work.left === work.left &&
          screen.work.top === work.top &&
          screen.work.right === work.right &&
          screen.work.bottom === work.bottom
      ) ?? null
    );
  }

  /**
   * Put the window where you asked for it.
   *
   * `cursor` keeps the original behaviour — beside the pointer, flipped back
   * on-screen rather than clipped at an edge. Everything else anchors to a work
   * area: either a named screen, or whichever one the mouse is on, which is the
   * useful default for more than one monitor because it follows attention
   * without following the pointer around.
   */
  function place(height: number): void {
    const { cursor, work: cursorWork } = cursorScreen();

    // A named screen that has been unplugged falls back to the mouse's, rather
    // than putting the window somewhere that no longer exists.
    const named = placement.screen ? listScreens().find((s) => s.id === placement.screen) : undefined;

    /*
     * Step out of the way of a game that owns its display.
     *
     * Skipped entirely when a screen was named: that is an explicit choice about
     * where popups go, and quietly overriding it would be worse than the flicker
     * this avoids. Skipped too when there is nowhere else to be.
     */
    let dodged: Screen | undefined;
    if (!named) {
      const owned = screenOwnedByGame();
      if (owned) {
        const others = listScreens().filter((screen) => screen.id !== owned.id);
        // The primary if it is free, since that is where somebody is most likely
        // to be looking; otherwise whichever is left.
        dodged = others.find((screen) => screen.primary) ?? others[0];
      }
    }

    const work = named?.work ?? dodged?.work ?? cursorWork;

    const cell = placementCell(placement.mode);

    let x: number;
    let y: number;

    if (!cell || !work) {
      x = cursor.x + 16;
      y = cursor.y + 18;
      if (work) {
        if (x + WIDTH > work.right) x = cursor.x - WIDTH - 16;
        if (y + height > work.bottom) y = cursor.y - height - 18;
      }
    } else {
      /*
       * Interpolate across the work area rather than branching on names.
       *
       * The anchors used to be nine cases of left/middle/right; as a grid they
       * are one fraction per axis, which is both shorter and the reason a finer
       * grid cost nothing to add — 5×5 and 3×3 are the same arithmetic with a
       * different divisor.
       */
      const fx = (cell.col - 1) / (OVERLAY_GRID - 1);
      const fy = (cell.row - 1) / (OVERLAY_GRID - 1);

      const left = work.left + MARGIN;
      const top = work.top + MARGIN;
      // The span the window's top-left corner can occupy without any of it
      // leaving the margin — zero on a screen too small to hold it, which the
      // clamp below then resolves.
      const spanX = Math.max(0, work.right - MARGIN - WIDTH - left);
      const spanY = Math.max(0, work.bottom - MARGIN - height - top);

      x = Math.round(left + fx * spanX);
      y = Math.round(top + fy * spanY);
    }

    if (work) {
      x = Math.min(Math.max(work.left, x), Math.max(work.left, work.right - WIDTH));
      y = Math.min(Math.max(work.top, y), Math.max(work.top, work.bottom - height));
    }

    SetWindowPos(hwnd, HWND_TOPMOST, x, y, WIDTH, height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }

  /* --- the pump -------------------------------------------------- */

  const msg = koffi.alloc(MSG, 1);

  function pump(): void {
    if (destroyed) return;
    // Bounded so a flood can never starve the event loop this shares.
    for (let i = 0; i < 32; i++) {
      if (!PeekMessageW(msg, null, 0, 0, PM_REMOVE)) break;
      TranslateMessage(msg);
      DispatchMessageW(msg);
    }
  }

  let timer: NodeJS.Timeout = setInterval(pump, 200);
  timer.unref();

  function setRate(ms: number): void {
    clearInterval(timer);
    timer = setInterval(pump, ms);
    timer.unref();
  }

  /** Emoji as text, or an image blitted into a square. */
  function drawAvatar(hdc: unknown, x: number, y: number): void {
    if (avatar.kind === 'emoji') {
      SelectObject(hdc, avatarFont);
      SetTextColor(hdc, COLOR.text);
      DrawTextW(hdc, wide(avatar.value), -1, rectAt(x, y, x + AVATAR_SIZE, y + AVATAR_SIZE), DT_CENTER | DT_SINGLELINE | DT_VCENTER);
      return;
    }

    if (avatar.kind !== 'image') return;
    const image = loadImage(avatar.value);
    if (!image) return;

    const memory = CreateCompatibleDC(hdc);
    const previous = SelectObject(memory, image.bitmap);
    // HALFTONE, so a large photo scaled into 44px does not come out jagged.
    SetStretchBltMode(hdc, HALFTONE);
    StretchBlt(hdc, x, y, AVATAR_SIZE, AVATAR_SIZE, memory, 0, 0, image.width, image.height, SRCCOPY);
    SelectObject(memory, previous);
    DeleteDC(memory);
  }

  return {
    get visible() {
      return shown;
    },

    get typing() {
      return typing;
    },

    inputText(): string {
      return typed;
    },

    configure(next): void {
      if (next.placement) placement = next.placement;
      if (next.avatar) avatar = next.avatar;
    },

    show(next: OverlayContent): void {
      if (destroyed) return;
      content = next;

      const height = heightFor(next);
      let top = PADDING + LINE_HEIGHT + 4 + (next.lines ?? []).reduce((t, l) => t + (l.text.length > 44 ? 2 : 1), 0) * LINE_HEIGHT;
      if (next.input) {
        inputBox = { top: top + 2, bottom: top + 2 + INPUT_HEIGHT };
        typed = (next.input.text ?? '').slice(0, INPUT_MAX);
        top += INPUT_HEIGHT + INPUT_HINT + 10;
      } else {
        // Something without a box replacing one that had the keyboard hands it back.
        stopTyping(true);
        inputBox = null;
        typed = '';
      }
      buttons = (next.choices ?? []).map((choice) => {
        const button = { id: choice.id, top, bottom: top + BUTTON_HEIGHT };
        top += BUTTON_HEIGHT + 6;
        return button;
      });

      place(height);
      if (!shown) {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        shown = true;
        setRate(16);
      }
      InvalidateRect(hwnd, null, 1);
      pump();
    },

    hide(): void {
      if (destroyed || !shown) return;
      // Going while it has the keyboard: back to the game, not to nowhere.
      stopTyping(true);
      ShowWindow(hwnd, SW_HIDE);
      shown = false;
      buttons = [];
      inputBox = null;
      setRate(200);
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      clearInterval(timer);
      DestroyWindow(hwnd);
      // Fonts and brushes are GDI handles, and leaking them across a long-lived
      // process is exactly the sort of thing that has no symptom until it does.
      for (const handle of [titleFont, bodyFont, hintFont, avatarFont, background, borderBrush, buttonBrush, fieldBrush]) DeleteObject(handle);
      for (const cached of imageCache.values()) if (cached) DeleteObject(cached.bitmap);
      imageCache.clear();
      koffi.unregister(wndProc);
    },
  };
}
