/**
 * Pictures of windows, on the PC: taking them, keeping them by name, saying how
 * two differ (`web/pictures.ts`), and drawing one on the screen: where it was
 * taken, with clicks going straight through it, or in a box to move and resize.
 *
 * **This is the one thing in the agent that looks at what a window shows**, so
 * it is kept narrow:
 *
 *  - only because a blueprint's box asked, and only one window: the one in
 *    front, or the game the box names. Never the whole screen, so nothing lying
 *    over the window is in the picture, this app's own drawing included;
 *  - **the pictures never leave this PC's memory.** None is written to disk and
 *    none is sent to the server, which is told how much differs. One can be
 *    read (`reading.ts`), and then the server is told what it says;
 *  - they are let go of when a box says so, when their window closes, when the
 *    blueprint that took them is switched off, and after half an hour unused.
 *
 * It reads and draws. It presses nothing, and touches nothing inside the window:
 * `PrintWindow` asks Windows for the window's picture, as its own thumbnails
 * do. Measured on IdleOn at 3440x1392: 18 to 26ms a picture.
 *
 * Drawn with a layered window (`UpdateLayeredWindow`), which Windows keeps its
 * own copy of, so showing one costs nothing between changes. `WS_EX_TRANSPARENT`
 * is what lets clicks through and `WS_EX_NOACTIVATE` what leaves the keyboard
 * with the game, as the popup does. The class is Windows' own "Static", so
 * there is no window procedure of ours to keep alive.
 *
 * **The box takes clicks and still never takes the keyboard**, so the game stays
 * the window in front while it is dragged. It has a window procedure for that
 * (`onBox`), called as the hotkeys' pump drains this thread's messages; while it
 * is being dragged a quicker pump of its own runs, and stops on letting go.
 */
import koffi from 'koffi';
import { exePathForPid } from '../../../agent/src/win32.js';
import {
  addDifferent,
  areaOf,
  boxBetween,
  chipAt,
  CORNER_SIGNS,
  countDifferent,
  draggedBox,
  FIRST_PLACE,
  framed,
  gripAt,
  heldStill,
  isBlank,
  laidOver,
  layButtons,
  mixed,
  placeOf,
  shrink,
  solid,
  standIn,
  startWatching,
  stretched,
  takeOutSame,
  trimOfBox,
  watchNormal,
  wrapped,
  type Area,
  type Box,
  type ButtonRow,
  type Chip,
  type Grip,
  type Place,
  type Trim,
  type Watching,
} from '../web/pictures.js';

const user32 = koffi.load('user32.dll');
const gdi32 = koffi.load('gdi32.dll');
const kernel32 = koffi.load('kernel32.dll');

// Prefixed: koffi's type names are shared by the whole process (see `overlay.ts`). Registered for the prototypes below, which name them as text.
koffi.struct('PictureRECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
koffi.struct('PicturePOINT', { x: 'int32_t', y: 'int32_t' });
koffi.struct('PictureSIZE', { cx: 'int32_t', cy: 'int32_t' });
koffi.struct('PictureBLEND', { op: 'uint8_t', flags: 'uint8_t', alpha: 'uint8_t', format: 'uint8_t' });
koffi.struct('PictureMSG', { hwnd: 'void *', message: 'uint32_t', wParam: 'uintptr_t', lParam: 'intptr_t', time: 'uint32_t', pt: 'PicturePOINT' });
koffi.proto('int __stdcall PictureEnumProc(void *hwnd, intptr_t data)');
const PictureWNDCLASS = koffi.struct('PictureWNDCLASS', {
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
const PictureWndProc = koffi.proto('intptr_t __stdcall PictureWndProc(void *hwnd, uint32_t msg, uintptr_t wparam, intptr_t lparam)');

const EnumWindows = user32.func('int __stdcall EnumWindows(PictureEnumProc *callback, intptr_t data)');
const IsWindow = user32.func('int __stdcall IsWindow(void *hwnd)');
const IsWindowVisible = user32.func('int __stdcall IsWindowVisible(void *hwnd)');
const IsIconic = user32.func('int __stdcall IsIconic(void *hwnd)');
const IsHungAppWindow = user32.func('int __stdcall IsHungAppWindow(void *hwnd)');
const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32_t *pid)');
const GetClientRect = user32.func('int __stdcall GetClientRect(void *hwnd, _Out_ PictureRECT *rect)');
const ClientToScreen = user32.func('int __stdcall ClientToScreen(void *hwnd, _Inout_ PicturePOINT *point)');
const PrintWindow = user32.func('int __stdcall PrintWindow(void *hwnd, void *hdc, uint32_t flags)');
const GetDC = user32.func('void * __stdcall GetDC(void *hwnd)');
const ReleaseDC = user32.func('int __stdcall ReleaseDC(void *hwnd, void *hdc)');
const SetThreadDpiAwarenessContext = user32.func('intptr_t __stdcall SetThreadDpiAwarenessContext(intptr_t context)');
const CreateWindowExW = user32.func(
  'void * __stdcall CreateWindowExW(uint32_t exStyle, const char16_t *className, const char16_t *windowName, uint32_t style, int x, int y, int w, int h, void *parent, void *menu, void *instance, void *param)'
);
const DestroyWindow = user32.func('int __stdcall DestroyWindow(void *hwnd)');
const ShowWindow = user32.func('int __stdcall ShowWindow(void *hwnd, int cmd)');
const SetWindowPos = user32.func('int __stdcall SetWindowPos(void *hwnd, intptr_t after, int x, int y, int w, int h, uint32_t flags)');
const UpdateLayeredWindow = user32.func(
  'int __stdcall UpdateLayeredWindow(void *hwnd, void *dst, PicturePOINT *at, PictureSIZE *size, void *src, PicturePOINT *from, uint32_t key, PictureBLEND *blend, uint32_t flags)'
);
const GetWindow = user32.func('void * __stdcall GetWindow(void *hwnd, uint32_t which)');
const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int which)');
const MonitorFromRect = user32.func('void * __stdcall MonitorFromRect(PictureRECT *rect, uint32_t flags)');
const RegisterClassExW = user32.func('uint16_t __stdcall RegisterClassExW(const PictureWNDCLASS *wc)');
const DefWindowProcW = user32.func('intptr_t __stdcall DefWindowProcW(void *hwnd, uint32_t msg, uintptr_t wparam, intptr_t lparam)');
const PeekMessageW = user32.func('int __stdcall PeekMessageW(_Out_ PictureMSG *msg, void *hwnd, uint32_t min, uint32_t max, uint32_t remove)');
const DispatchMessageW = user32.func('intptr_t __stdcall DispatchMessageW(const PictureMSG *msg)');
const SetCapture = user32.func('void * __stdcall SetCapture(void *hwnd)');
const ReleaseCapture = user32.func('int __stdcall ReleaseCapture()');
const GetCursorPos = user32.func('int __stdcall GetCursorPos(_Out_ PicturePOINT *point)');
const ScreenToClient = user32.func('int __stdcall ScreenToClient(void *hwnd, _Inout_ PicturePOINT *point)');
const LoadCursorW = user32.func('void * __stdcall LoadCursorW(void *instance, uintptr_t name)');
const SetCursor = user32.func('void * __stdcall SetCursor(void *cursor)');
const GetModuleHandleW = kernel32.func('void * __stdcall GetModuleHandleW(const char16_t *name)');
const CreateCompatibleDC = gdi32.func('void * __stdcall CreateCompatibleDC(void *hdc)');
const CreateCompatibleBitmap = gdi32.func('void * __stdcall CreateCompatibleBitmap(void *hdc, int w, int h)');
const CreateDIBSection = gdi32.func('void * __stdcall CreateDIBSection(void *hdc, const uint8_t *info, uint32_t usage, _Out_ void **bits, void *section, uint32_t offset)');
const SelectObject = gdi32.func('void * __stdcall SelectObject(void *hdc, void *object)');
const DeleteObject = gdi32.func('int __stdcall DeleteObject(void *object)');
const DeleteDC = gdi32.func('int __stdcall DeleteDC(void *hdc)');
const BitBlt = gdi32.func('int __stdcall BitBlt(void *dst, int x, int y, int w, int h, void *src, int sx, int sy, uint32_t rop)');
const GetDIBits = gdi32.func('int __stdcall GetDIBits(void *hdc, void *bitmap, uint32_t start, uint32_t lines, _Out_ uint32_t *bits, _Inout_ uint8_t *info, uint32_t usage)');
const SetDIBits = gdi32.func('int __stdcall SetDIBits(void *hdc, void *bitmap, uint32_t start, uint32_t lines, const uint32_t *bits, const uint8_t *info, uint32_t usage)');

const CreateFontW = gdi32.func(
  'void * __stdcall CreateFontW(int h, int w, int esc, int orient, int weight, uint32_t italic, uint32_t underline, uint32_t strikeout, uint32_t charset, uint32_t outPrec, uint32_t clipPrec, uint32_t quality, uint32_t pitch, const char16_t *face)'
);
const SetTextColor = gdi32.func('uint32_t __stdcall SetTextColor(void *hdc, uint32_t color)');
const SetBkMode = gdi32.func('int __stdcall SetBkMode(void *hdc, int mode)');
const GetTextExtentPoint32W = gdi32.func('int __stdcall GetTextExtentPoint32W(void *hdc, const char16_t *text, int count, _Out_ PictureSIZE *size)');
// In user32, not gdi32.
const DrawTextW = user32.func('int __stdcall DrawTextW(void *hdc, const char16_t *text, int count, _Inout_ PictureRECT *rect, uint32_t format)');
/** One line, up the middle, cut short with …, and no & read as an underline. */
const WRITE_FLAGS = 0x0020 | 0x0004 | 0x8000 | 0x0800;

const PW_CLIENTONLY = 1;
/** Without it a game drawn by the graphics card comes back black. */
const PW_RENDERFULLCONTENT = 2;
const SRCCOPY = 0x00cc0020;
const ULW_ALPHA = 2;
const WS_POPUP = 0x80000000;
const BOX_STYLE = 0x00000008 | 0x00000080 | 0x00080000 | 0x08000000; // topmost, tool window, layered, no activate
const EX_STYLE = BOX_STYLE | 0x00000020; // and clicks go through
const BOX_CLASS = 'BlueEverythingPictureBox';
const GW_HWNDPREV = 3;
const WM_SETCURSOR = 0x0020;
const WM_MOUSEACTIVATE = 0x0021;
const WM_MOUSEMOVE = 0x0200;
const WM_LBUTTONDOWN = 0x0201;
const WM_LBUTTONUP = 0x0202;
const WM_RBUTTONDOWN = 0x0204;
const WM_RBUTTONUP = 0x0205;
const WM_CAPTURECHANGED = 0x0215;
const MA_NOACTIVATE = 3;
const MK_LBUTTON = 1;
/** Windows' arrows, by what they say can be done. */
const CURSORS: Record<Grip, number> = { move: 32646, n: 32645, s: 32645, e: 32644, w: 32644, nw: 32642, se: 32642, ne: 32643, sw: 32643 };
const HAND = 32649;
/** How far a press on a button can wander and still be one: a hand is never quite still. */
const STEADY = 5;
const SW_HIDE = 0;
const SW_SHOWNOACTIVATE = 4;
const HWND_TOPMOST = -1;
const SWP_NOSIZE_NOACTIVATE = 0x0001 | 0x0010;
const PER_MONITOR_V2 = -4;

/** While one is shown or watched: to follow its window, and to look at it. */
const TICK_MS = 200;
/** Otherwise, only to let go of them in the end. */
const IDLE_TICK_MS = 60_000;
/** Nothing asked of any of them for this long: let go. */
const FORGET_MS = 30 * 60_000;
/** How long "once it holds still" waits for it. */
const STILL_MS = 2000;
/** One of a large window is about 19MB. */
const MOST = 8;
/** A box put up to be placed goes by itself this long after it was last touched, if nobody says it is done. */
const PLACING_MS = 5 * 60_000;
/** How near a side of the box takes hold of that side. */
const EDGE = 14;
/** No narrower than this, or there is nothing left to take hold of. */
const LEAST_BOX = 120;
/** Between looks at the pointer while the box is dragged. */
const DRAG_MS = 8;

export interface TakeOptions {
  name: string;
  /** The window of one of these programs, or whichever is in front for none. */
  exes?: string[];
  /** Not until the window holds still, for a couple of seconds at most. */
  still: boolean;
  /** How it normally looks: taken again if this was too soon (`watchNormal`). */
  normal: boolean;
  trim: Trim;
}

/** Words to be a picture. */
export interface WriteOptions extends Written {
  name: string;
  /** The window it is shown on: of one of these programs, or whichever is in front for none. */
  exes?: string[];
}

export interface Written {
  words: string;
  /** How many ordinary letters wide. */
  wide: number;
  /** `#rrggbb`, or nothing for its own. */
  color: string;
  behind: string;
  /** The rest are absent from a server older than them. A title keeps its place at the top, with the corner's buttons across from it. */
  title?: string;
  corner?: string[];
  /** Buttons above the words, to press where it is shown in a box, and the one that is lit, from 1. */
  buttons?: string[];
  lit?: number;
  buttons2?: string[];
  lit2?: number;
  buttons3?: string[];
  /** Those in any row that are lit as well, and those with a ▼, by what they say. */
  litAre?: string[];
  marked?: string[];
  /** Carry a long line on underneath, instead of cutting it off. */
  wrap?: boolean;
}

export interface ShowOptions {
  name: string;
  /** Where it was taken, or in a box to move and resize. */
  show: 'over' | 'box';
  /** How solid, 1 to 100. */
  opacity: number;
  /** Where its box was left, if it has had one. */
  place?: unknown;
}

/** A box put up from the Blueprints screen, to say where it goes before there is a picture for it. */
export interface PlaceOptions {
  name: string;
  on: boolean;
  opacity: number;
  place?: unknown;
  /** The game it will be a picture of, when that may be looked at. */
  exes?: string[];
  trim: Trim;
  /** For one of words: some to stand in for them. */
  write?: Written;
}

interface Picture {
  /** None for a stand-in with no window to go by, which is as if it filled the main screen. */
  hwnd: unknown;
  /** Only there so that its box can be placed: no box of a blueprint made it. */
  standIn?: boolean;
  client: { width: number; height: number };
  area: Area;
  pixels: Uint32Array;
  /** For one of what differed: the picture it differed from. */
  from?: string;
  /** Until it is known to be how the window normally looks. */
  watching?: Watching;
  /** For one of words: drawn afresh at the size of its box, so they are sharp however large it is. */
  written?: Written;
  /** Where everything in it goes. */
  laid?: Laid;
}

/** One picture on the screen. */
interface Pane {
  options: ShowOptions;
  window: unknown;
  shown: boolean;
  at: { x: number; y: number };
  /** Where it sits in the picture's window. */
  dx: number;
  dy: number;
  /** Its own size, for a box. */
  width: number;
  height: number;
  /** Being placed, until then: shown whatever is in front. */
  placing?: number;
}

/** A box being moved or resized. */
interface Drag {
  name: string;
  grip: Grip;
  /** Where the pointer took hold, on the screen. */
  x: number;
  y: number;
  from: Box;
  /** The picture at its full size, made once when it is first resized. */
  whole: Uint32Array | null;
  moved: boolean;
  /** The button it took hold of: pressed if it lets go without going anywhere. */
  button: Chip | undefined;
}

const pictures = new Map<string, Picture>();
const panes = new Map<string, Pane>();
/** Where each box was left, by its picture's name. Kept after the picture is forgotten, so the next round's box is where this one's was. */
const places = new Map<string, Place>();
let drag: Drag | null = null;
let dragTimer: NodeJS.Timeout | null = null;
let placed: (name: string, place: Place) => void = () => undefined;
let pressed: (name: string, button: Chip, right: boolean) => void = () => undefined;
/** The button the right one went down on: a press if it comes up on it too. */
let rightOn: { name: string; row: ButtonRow; number: number } | null = null;
let used = 0;
let timer: NodeJS.Timeout | null = null;

const same = (a: unknown, b: unknown) => !!a && !!b && koffi.address(a) === koffi.address(b);

/** Real pixels, whatever the screen's scaling: this process is not told of it otherwise. Put back after. */
function inPixels<T>(work: () => T): T {
  const was = Number(SetThreadDpiAwarenessContext(PER_MONITOR_V2));
  try {
    return work();
  } finally {
    if (was) SetThreadDpiAwarenessContext(was);
  }
}

function exeOf(hwnd: unknown): string {
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  return exePathForPid(pid[0]!).split('\\').pop()?.toLowerCase() ?? '';
}

function clientSize(hwnd: unknown): { width: number; height: number } {
  const rect = {} as { right: number; bottom: number };
  GetClientRect(hwnd, rect);
  return { width: rect.right ?? 0, height: rect.bottom ?? 0 };
}

/** The window in front, if it is one that will do; else the largest open one of the game named. */
function findWindow(exes?: string[]): unknown {
  const front = GetForegroundWindow();
  if (!exes?.length) {
    if (!front) throw new Error('there is no window in front to remember');
    return front;
  }
  if (front && exes.includes(exeOf(front))) return front;
  let best: unknown = null;
  let most = 0;
  EnumWindows((hwnd: unknown) => {
    if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return 1;
    const { width, height } = clientSize(hwnd);
    if (width * height > most && exes.includes(exeOf(hwnd))) {
      best = hwnd;
      most = width * height;
    }
    return 1;
  }, 0);
  if (!best) throw new Error('that game has no window open on this PC');
  return best;
}

/** A BITMAPINFOHEADER for 32-bit pixels, top row first. */
function header(width: number, height: number): Buffer {
  const info = Buffer.alloc(44);
  info.writeUInt32LE(40, 0);
  info.writeInt32LE(width, 4);
  info.writeInt32LE(-height, 8);
  info.writeUInt16LE(1, 12);
  info.writeUInt16LE(32, 14);
  return info;
}

/** The window's own picture, of the part asked for. */
function takePicture(hwnd: unknown, client: { width: number; height: number }, area: Area): Uint32Array {
  // PrintWindow waits for the window to answer, and this is the agent's only thread.
  if (IsHungAppWindow(hwnd)) throw new Error('the game is not answering right now');
  const screen = GetDC(null);
  const whole = CreateCompatibleDC(screen);
  const wholeBitmap = CreateCompatibleBitmap(screen, client.width, client.height);
  const wholeWas = SelectObject(whole, wholeBitmap);
  const part = CreateCompatibleDC(screen);
  const partBitmap = CreateCompatibleBitmap(screen, area.width, area.height);
  const partWas = SelectObject(part, partBitmap);
  try {
    if (!PrintWindow(hwnd, whole, PW_CLIENTONLY | PW_RENDERFULLCONTENT)) throw new Error('Windows would not give a picture of that window');
    BitBlt(part, 0, 0, area.width, area.height, whole, area.x, area.y, SRCCOPY);
    SelectObject(part, partWas);
    const pixels = new Uint32Array(area.width * area.height);
    if (GetDIBits(part, partBitmap, 0, area.height, pixels, header(area.width, area.height), 0) !== area.height) {
      throw new Error('Windows would not give a picture of that window');
    }
    return pixels;
  } finally {
    SelectObject(whole, wholeWas);
    DeleteDC(part);
    DeleteDC(whole);
    DeleteObject(partBitmap);
    DeleteObject(wholeBitmap);
    ReleaseDC(null, screen);
  }
}

/** Hand Windows a new picture for a pane, which it keeps. */
function draw(pane: Pane, pixels: Uint32Array, width: number, height: number): void {
  if (!pane.window) {
    const box = pane.options.show === 'box';
    if (box) registerBox();
    pane.window = CreateWindowExW(box ? BOX_STYLE : EX_STYLE, box ? BOX_CLASS : 'Static', 'Blue Everything: picture', WS_POPUP, 0, 0, width, height, null, null, null, null);
    if (!pane.window) throw new Error('Windows would not make a window to show it in');
  }
  const screen = GetDC(null);
  const dc = CreateCompatibleDC(screen);
  const bits = [null];
  const info = header(width, height);
  const bitmap = CreateDIBSection(screen, info, 0, bits, null, 0);
  if (!bitmap) {
    DeleteDC(dc);
    ReleaseDC(null, screen);
    throw new Error('there was not enough memory to show it');
  }
  try {
    SetDIBits(dc, bitmap, 0, height, pixels, info, 0);
    const was = SelectObject(dc, bitmap);
    const alpha = Math.round((Math.min(100, Math.max(1, pane.options.opacity)) / 100) * 255);
    const ok = UpdateLayeredWindow(pane.window, screen, pane.at, { cx: width, cy: height }, dc, { x: 0, y: 0 }, 0, { op: 0, flags: 0, alpha, format: 1 }, ULW_ALPHA);
    SelectObject(dc, was);
    if (!ok) throw new Error('Windows would not draw it');
  } finally {
    DeleteObject(bitmap);
    DeleteDC(dc);
    ReleaseDC(null, screen);
  }
}

/** What a box shows: a picture, or what differs laid on what it differed from, or nothing would say where it was. */
function wholeOf(picture: Picture): Uint32Array {
  const { pixels, from } = picture;
  const under = from === undefined ? pixels : pictures.get(from)?.pixels;
  return under && under.length === pixels.length ? laidOver(pixels, under) : pixels;
}

const mostBox = (picture: Picture) => Math.max(LEAST_BOX, picture.client.width);

/** The top left of its window, on the screen. Of the main screen, for one minimised or a stand-in without one. */
function originOf(picture: Picture): { x: number; y: number } {
  const at = { x: 0, y: 0 };
  if (picture.hwnd && !IsIconic(picture.hwnd)) ClientToScreen(picture.hwnd, at);
  return at;
}

/** Where a box goes: where it was left, unless that is off every screen now. */
function boxOf(name: string, picture: Picture): Box {
  const { client, area } = picture;
  const at = originOf(picture);
  const lay = (place: Place): Box => {
    const width = Math.round(Math.min(mostBox(picture), Math.max(LEAST_BOX, place.width * client.width)));
    return { x: Math.round(place.x * client.width), y: Math.round(place.y * client.height), width, height: Math.max(1, Math.round((width * area.height) / area.width)) };
  };
  const box = lay(places.get(name) ?? FIRST_PLACE);
  // Enough of it to take hold of, not a sliver at the edge.
  const inset = 20;
  const seen = { left: at.x + box.x + inset, top: at.y + box.y + inset, right: at.x + box.x + box.width - inset, bottom: at.y + box.y + Math.max(inset + 1, box.height - inset) };
  return MonitorFromRect(seen, 0) ? box : lay(FIRST_PLACE);
}

function drawBox(pane: Pane, picture: Picture, box: Box, whole: Uint32Array, rough: boolean): void {
  const { area } = picture;
  pane.dx = box.x;
  pane.dy = box.y;
  pane.width = box.width;
  pane.height = box.height;
  // Settled first: it is drawn where `pane.at` says.
  settle(pane, picture);
  // In the hand it is stretched, being drawn many times a second.
  if (picture.written && !rough) {
    draw(pane, framed(writeOut(picture.written, box.width, box.height, picture.laid), box.width, box.height), box.width, box.height);
    return;
  }
  const small = !rough && box.width <= area.width ? shrink(whole, area.width, area.height, box.width) : null;
  const exact = small && small.width === box.width && small.height === box.height;
  draw(pane, framed(exact ? small.pixels : stretched(whole, area.width, area.height, box.width, box.height), box.width, box.height), box.width, box.height);
}

/** Put a picture's pane on the screen, or bring it up to date with the picture. */
function redraw(name: string): void {
  const pane = panes.get(name);
  const picture = pictures.get(name);
  if (!pane || !picture) return;
  const { area, pixels } = picture;
  if (pane.options.show === 'box') {
    // In the hand, it stays where the hand has it.
    const held = drag?.name === name && pane.width > 0;
    if (held) drag!.whole = null;
    const box = held ? { x: pane.dx, y: pane.dy, width: pane.width, height: pane.height } : boxOf(name, picture);
    drawBox(pane, picture, box, wholeOf(picture), false);
  } else {
    pane.dx = area.x;
    pane.dy = area.y;
    settle(pane, picture);
    // A whole picture's alpha is whatever the window handed over, so it is made solid.
    draw(pane, picture.from === undefined ? solid(pixels) : pixels, area.width, area.height);
  }
  settle(pane, picture);
}

/* ---- The box in the hand ---- */

let boxClass: unknown = null;

/** The box's kind of window, made once and kept: Windows holds the procedure for as long as the class is there. */
function registerBox(): void {
  if (boxClass) return;
  boxClass = koffi.register(onBox, koffi.pointer(PictureWndProc));
  RegisterClassExW({
    cbSize: koffi.sizeof(PictureWNDCLASS),
    style: 0,
    lpfnWndProc: boxClass,
    cbClsExtra: 0,
    cbWndExtra: 0,
    hInstance: GetModuleHandleW(null),
    hIcon: null,
    hCursor: LoadCursorW(null, CURSORS.move),
    hbrBackground: null,
    lpszMenuName: null,
    lpszClassName: BOX_CLASS,
    hIconSm: null,
  });
}

/** The two signed halves a mouse message carries its point in. */
const pointOf = (lparam: number) => ({ x: (Number(lparam) << 16) >> 16, y: Number(lparam) >> 16 });

function onBox(hwnd: unknown, msg: number, wparam: number, lparam: number): number {
  try {
    // A press on it never makes it the window in front: the game keeps the keyboard, and the box stays up.
    if (msg === WM_MOUSEACTIVATE) return MA_NOACTIVATE;
    const name = [...panes].find(([, pane]) => same(pane.window, hwnd))?.[0];
    const pane = name === undefined ? undefined : panes.get(name);
    if (name !== undefined && pane) {
      if (msg === WM_SETCURSOR) {
        const at = { x: 0, y: 0 };
        GetCursorPos(at);
        ScreenToClient(hwnd, at);
        const button = drag ? drag.button && !drag.moved : buttonAt(name, pane, at);
        SetCursor(LoadCursorW(null, button ? HAND : CURSORS[drag?.grip ?? gripAt(at.x, at.y, pane.width, pane.height, EDGE)]));
        return 1;
      }
      if (msg === WM_LBUTTONDOWN) {
        const at = pointOf(lparam);
        const button = buttonAt(name, pane, at);
        const grip = button ? 'move' : gripAt(at.x, at.y, pane.width, pane.height, EDGE);
        ClientToScreen(hwnd, at);
        drag = { name, grip, ...at, from: { x: pane.dx, y: pane.dy, width: pane.width, height: pane.height }, whole: null, moved: false, button };
        SetCapture(hwnd);
        dragTimer ??= setInterval(pumpBox, DRAG_MS);
        return 0;
      }
      if (msg === WM_RBUTTONDOWN || msg === WM_RBUTTONUP) {
        const at = pointOf(lparam);
        const button = drag ? undefined : buttonAt(name, pane, at);
        const was = rightOn;
        rightOn = msg === WM_RBUTTONDOWN && button ? { name, row: button.row, number: button.number } : null;
        if (msg === WM_RBUTTONUP && button && was?.name === name && was.row === button.row && was.number === button.number) {
          use();
          pressed(name, button, true);
        }
        return 0;
      }
      if (msg === WM_MOUSEMOVE && drag?.name === name) {
        // Let go before this was heard, so there will be no letting go to hear.
        if (!(Number(wparam) & MK_LBUTTON)) letGo();
        else {
          const at = pointOf(lparam);
          ClientToScreen(hwnd, at);
          pull(pane, at.x - drag.x, at.y - drag.y);
        }
        return 0;
      }
      if ((msg === WM_LBUTTONUP || msg === WM_CAPTURECHANGED) && drag?.name === name) {
        const { button, moved } = drag;
        letGo();
        // Taken away rather than let go of is not a press.
        if (button && !moved && msg === WM_LBUTTONUP) {
          use();
          pressed(name, button, false);
        }
        return 0;
      }
    }
  } catch {
    // Nothing may be thrown into Windows. The box is left as it is.
  }
  return Number(DefWindowProcW(hwnd, msg, wparam, lparam));
}

/** The button at a place in a box. None on one put up only to be placed. */
function buttonAt(name: string, pane: Pane, at: { x: number; y: number }): Chip | undefined {
  const picture = pictures.get(name);
  return picture?.laid && !picture.standIn ? chipAt(picture.laid.chips, at.x, at.y, pane.width, pane.height) : undefined;
}

function pull(pane: Pane, dx: number, dy: number): void {
  const picture = drag && pictures.get(drag.name);
  if (!drag || !picture || (!drag.moved && dx === 0 && dy === 0)) return;
  if (!drag.moved && drag.button && Math.hypot(dx, dy) < STEADY) return;
  drag.moved = true;
  const { area } = picture;
  const box = draggedBox(drag.from, drag.grip, dx, dy, area.width / area.height, LEAST_BOX, mostBox(picture));
  if (drag.grip === 'move') {
    pane.dx = box.x;
    pane.dy = box.y;
    settle(pane, picture);
  } else {
    drag.whole ??= wholeOf(picture);
    drawBox(pane, picture, box, drag.whole, true);
  }
}

function letGo(): void {
  const was = drag;
  drag = null;
  if (dragTimer) clearInterval(dragTimer);
  dragTimer = null;
  ReleaseCapture();
  const pane = was && panes.get(was.name);
  const picture = was && pictures.get(was.name);
  if (!was?.moved || !pane || !picture) return;
  const place = placeOf({ x: pane.dx / picture.client.width, y: pane.dy / picture.client.height, width: pane.width / picture.client.width });
  if (!place) return;
  places.set(was.name, place);
  if (was.grip !== 'move') drawBox(pane, picture, { x: pane.dx, y: pane.dy, width: pane.width, height: pane.height }, wholeOf(picture), false);
  placed(was.name, place);
  if (pane.placing) pane.placing = Date.now() + PLACING_MS;
  use();
}

/** Only while it is in the hand: the hotkeys' pump is every 60ms, which would drag it in jumps. */
function pumpBox(): void {
  const window = drag && panes.get(drag.name)?.window;
  if (!window) return letGo();
  const msg = {};
  for (let i = 0; i < 32 && drag; i++) {
    if (!PeekMessageW(msg, window, 0, 0, 1)) break;
    DispatchMessageW(msg);
  }
}

/** Hear where a box was left, to keep it for after the app restarts. */
export function whenPlaced(tell: (name: string, place: Place) => void): void {
  placed = tell;
}

/** Hear a button on a box being pressed. */
export function whenPressed(tell: (name: string, button: Chip, right: boolean) => void): void {
  pressed = tell;
}

const inFront = (picture: Picture) => same(GetForegroundWindow(), picture.hwnd) && !IsIconic(picture.hwnd);

/** Whether its window has got above it: one that is always on top itself does, on a click. */
function buried(pane: Pane, picture: Picture): boolean {
  if (!picture.hwnd) return false;
  let above = GetWindow(pane.window, GW_HWNDPREV);
  for (let i = 0; above && i < 500; i++) {
    if (same(above, picture.hwnd)) return true;
    above = GetWindow(above, GW_HWNDPREV);
  }
  return false;
}

/** Over its window wherever that is now; hidden while anything else is in front. */
function settle(pane: Pane, picture: Picture): void {
  const at = originOf(picture);
  const to = { x: at.x + pane.dx, y: at.y + pane.dy };
  const moved = to.x !== pane.at.x || to.y !== pane.at.y;
  pane.at = to;
  if (!pane.window) return;
  const show = !!pane.placing || inFront(picture);
  if (moved || (show && (!pane.shown || buried(pane, picture)))) SetWindowPos(pane.window, HWND_TOPMOST, to.x, to.y, 0, 0, SWP_NOSIZE_NOACTIVATE);
  if (show !== pane.shown) {
    ShowWindow(pane.window, show ? SW_SHOWNOACTIVATE : SW_HIDE);
    pane.shown = show;
  }
}

/** Look at a window whose normal look is not settled yet, and put right whatever was worked out from a wrong one. */
function watch(name: string, picture: Picture): void {
  const client = clientSize(picture.hwnd);
  if (!picture.watching || client.width !== picture.client.width || client.height !== picture.client.height) return;
  const now = takePicture(picture.hwnd, client, picture.area);
  const seen = watchNormal(picture.pixels, picture.area.width, picture.area.height, picture.watching, now, client.width * client.height);
  if (seen === 'right') picture.watching = undefined;
  if (seen !== 'soon' && seen !== 'returned') return;
  redraw(name);
  for (const [other, made] of pictures) {
    if (made.from !== name || made.pixels.length !== picture.pixels.length) continue;
    takeOutSame(made.pixels, picture.pixels);
    redraw(other);
  }
}

function tick(): void {
  timer = null;
  inPixels(() => {
    const old = Date.now() - used > FORGET_MS;
    for (const [name, picture] of [...pictures]) {
      if (old || (picture.hwnd && !IsWindow(picture.hwnd))) {
        forgetPicture(name);
        continue;
      }
      const pane = panes.get(name);
      if (pane?.placing && Date.now() > pane.placing) {
        donePlacing(name);
        continue;
      }
      if (pane) settle(pane, picture);
      if (!picture.watching || !inFront(picture)) continue;
      try {
        watch(name, picture);
      } catch {
        // Busy for a moment. A box that asks is told why; this looks again next time.
      }
    }
  });
  again();
}

/** The one timer: quick while something is shown or watched, rare while they are only kept, none without any. */
function again(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (pictures.size === 0) return;
  const busy = panes.size > 0 || [...pictures.values()].some((p) => p.watching);
  timer = setTimeout(tick, busy ? TICK_MS : IDLE_TICK_MS);
}

function use(): void {
  used = Date.now();
  again();
}

function find(name: string): Picture {
  const picture = pictures.get(name);
  if (!picture || picture.standIn || !IsWindow(picture.hwnd)) throw new Error(`there is no picture called "${name}" yet: "Take a picture" makes one`);
  return picture;
}

function alike(a: string, b: string): { a: Picture; b: Picture } {
  const one = find(a);
  const two = find(b);
  if (one.area.width !== two.area.width || one.area.height !== two.area.height) {
    throw new Error(`"${a}" and "${b}" are not the same size, so they cannot be compared: if the window was resized, take both again`);
  }
  // From here on, what happens is what is being looked for, not the screen being put up.
  if (two.watching) two.watching.fresh = false;
  return { a: one, b: two };
}

function keep(name: string, picture: Picture): void {
  if (!pictures.has(name) && pictures.size >= MOST) throw new Error(`there are ${MOST} pictures already, which is as many as it keeps: "Forget a picture" makes room`);
  pictures.set(name, picture);
  redraw(name);
}

const percent = (count: number, of: number) => Math.round((count / of) * 10_000) / 100;

/* ---- Pictures of words ---- */

/** The height of its letters when it is first drawn. A box draws it again at its own size. */
const WRITE_SIZE = 28;
const WRITE_LINES = 60;
/** How tall a line is, and the space round them all, for how tall its letters are. */
const LINE = 1.4;
const ROUND = 0.6;
/** How wide an ordinary letter is, for how tall. */
const LETTER = 0.52;
/** A button's height, the space between two, and what is either side of its words, for how tall the letters are. */
const BUTTON = 1.5;
const GAP = 0.35;
const CHEEK = 0.55;
const MARK = ' ▼';
/** The bar a title is in, and between two columns. */
const BAR = 2;
const BETWEEN = 0.8;

const linesIn = ({ words }: Written) => words.replace(/\s+$/, '').split(/\r?\n/).slice(0, WRITE_LINES);
/** `#rrggbb` as GDI has it, which is the other way round, or the one given for none. */
const gdiColor = (hex: string, none: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt((/^#[0-9a-f]{6}$/i.test(hex) ? hex : none).slice(at, at + 2), 16)) as [number, number, number];
  return r | (g << 8) | (b << 16);
};

/** GDI's color as a pixel's, or back: they have red and blue the other way round. */
const turned = (color: number) => ((color & 255) << 16) | (color & 0xff00) | (color >>> 16);

const fontOf = (size: number, weight: number, face = 'Segoe UI') =>
  CreateFontW(-Math.max(6, Math.round(size)), 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 4 /* smoothed in grey: it is shown see-through */, 0, face);

/** Hand over a way to ask how wide some words are, for how tall the letters are. */
function measuring<T>(work: (wide: (text: string, bold?: boolean) => number) => T): T {
  const screen = GetDC(null);
  const dc = CreateCompatibleDC(screen);
  const fonts = [fontOf(WRITE_SIZE, 400), fontOf(WRITE_SIZE, 700)];
  const was = SelectObject(dc, fonts[0]);
  try {
    return work((text, bold = false) => {
      SelectObject(dc, fonts[bold ? 1 : 0]);
      const to = { cx: 0, cy: 0 };
      GetTextExtentPoint32W(dc, text, text.length, to);
      return to.cx / WRITE_SIZE;
    });
  } finally {
    SelectObject(dc, was);
    DeleteDC(dc);
    for (const font of fonts) DeleteObject(font);
    ReleaseDC(null, screen);
  }
}

/** Where everything in a picture of words goes, for letters 1 tall. Worked out once, so it is laid out the same at every size. */
interface Laid {
  wide: number;
  high: number;
  chips: Chip[];
  /** How tall the title's bar is, or 0 for none, and how far across the title can go. */
  bar: number;
  title: number;
  /** Where the words start, and each line of them. */
  top: number;
  lines: Array<Array<{ text: string; left: number; right: number; bold: boolean }>>;
}

export function layOut(written: Written): Laid {
  const wide = Math.min(200, Math.max(10, written.wide)) * LETTER + 2 * ROUND;
  return measuring((width) => {
    const placed: Array<Omit<Chip, 'left' | 'top'> & { x: number; y: number }> = [];
    const corner = written.corner ?? [];
    const bar = written.title || corner.length ? BAR : 0;
    let title = wide - ROUND;
    // The last one is in the corner itself, as a window's ✕ is.
    for (const [i, text] of [...corner.entries()].reverse()) {
      const across = CORNER_SIGNS[text.toLowerCase()] ? BUTTON : width(text) + 2 * CHEEK;
      const x = (i === corner.length - 1 ? wide - (BAR - BUTTON) / 2 : title) - across;
      placed.push({ text, row: 'corner', number: i + 1, lit: false, mark: false, x, y: (BAR - BUTTON) / 2, width: across, height: BUTTON });
      title = x - GAP / 2;
    }
    let y = bar;
    const rows: Array<[ButtonRow, string[], number | undefined]> = [
      ['first', written.buttons ?? [], written.lit],
      ['second', written.buttons2 ?? [], written.lit2],
      ['third', written.buttons3 ?? [], undefined],
    ];
    const [litAre, marked] = [written.litAre, written.marked].map((names) => new Set((names ?? []).map((name) => name.toLowerCase()))) as [Set<string>, Set<string>];
    const hasMark = (text: string) => marked.has(text.toLowerCase());
    for (const [row, texts, lit] of rows) {
      if (texts.length === 0) continue;
      y += ROUND;
      const { at, tall } = layButtons(texts.map((text) => width(hasMark(text) ? text + MARK : text) + 2 * CHEEK), wide - 2 * ROUND, BUTTON, GAP);
      for (const [i, b] of at.entries()) placed.push({ text: texts[i]!, row, number: i + 1, lit: lit === i + 1 || litAre.has(texts[i]!.toLowerCase()), mark: hasMark(texts[i]!), x: ROUND + b.x, y: y + b.y, width: b.width, height: BUTTON });
      y += tall;
    }

    const heading = (line: string) => /^#+\s/.test(line);
    const cells = linesIn(written).map((line) => (heading(line) ? [line.replace(/^#+\s+/, '')] : line.split(' | ').map((c) => c.trim())));
    const said = linesIn(written).map(heading);
    const bold = (line: number, column: number) => said[line]! || (column === 0 && cells[line]!.length > 1);
    // Each column as wide as the longest thing in it that has another beside it.
    const starts = [ROUND];
    for (let column = 0; column < 11; column++) {
      const beside = cells.flatMap((row, i) => (row.length > column + 1 ? [width(row[column]!, bold(i, column))] : []));
      if (beside.length === 0) break;
      starts.push(starts[column]! + Math.max(...beside) + BETWEEN);
    }
    const end = wide - ROUND;
    const lines: Laid['lines'] = [];
    for (const [i, row] of cells.entries()) {
      const line: Laid['lines'][number] = [];
      const under: Laid['lines'] = [];
      for (const [column, text] of row.entries()) {
        const left = starts[column] ?? wide;
        const last = column === row.length - 1;
        const cell = { left, right: last ? end : Math.min(end, starts[column + 1]!), bold: bold(i, column) };
        if (!text || left >= end) continue;
        // A little short of the end: smaller letters come out a hair wider than their share.
        const parts = written.wrap && last && end - left > 4 ? wrapped(text, (end - left) * 0.97, (t) => width(t, cell.bold)) : [text];
        line.push({ ...cell, text: parts[0] ?? '' });
        under.push(...parts.slice(1).map((part) => [{ ...cell, text: part }]));
      }
      lines.push(line, ...under);
    }
    lines.splice(WRITE_LINES);
    const high = y + 2 * ROUND + lines.length * LINE;
    return { wide, high, bar, title, top: y + ROUND, lines, chips: placed.map(({ x, y: down, width: w, height: h, ...chip }) => ({ ...chip, left: x / wide, top: down / high, width: w / wide, height: h / high })) };
  });
}

/** A button's own color, to go under its words, with its corners rounded off. */
function fillChip(pixels: Uint32Array, width: number, box: { left: number; top: number; right: number; bottom: number }, color: number): void {
  const round = (box.bottom - box.top) * 0.22;
  for (let y = box.top; y < box.bottom; y++) {
    const up = Math.max(box.top + round - y - 0.5, y + 0.5 - (box.bottom - round), 0);
    const short = Math.round(round - Math.sqrt(Math.max(0, round * round - up * up)));
    pixels.fill((0xff000000 | color) >>> 0, y * width + box.left + short, y * width + box.right - short);
  }
}

/** Words drawn at a size: a heading for a line starting with #, and columns lined up where it has " | ". */
export function writeOut(written: Written, width: number, height: number, laid = layOut(written)): Uint32Array {
  const size = height / laid.high;
  const behind = gdiColor(written.behind, '#14171f');
  const color = gdiColor(written.color, '#f2f4f8');
  const pixels = new Uint32Array(width * height).fill((0xff000000 | turned(behind)) >>> 0);
  if (laid.bar) pixels.fill((0xff000000 | mixed(turned(behind), turned(color), 0.1)) >>> 0, 0, Math.round(laid.bar * size) * width);
  // The lit one has the two colors the other way round, so it stands out whatever they are.
  const buttons = laid.chips.map((chip) => {
    const box = { left: Math.round(chip.left * width), top: Math.round(chip.top * height), right: Math.round((chip.left + chip.width) * width), bottom: Math.round((chip.top + chip.height) * height) };
    fillChip(pixels, width, box, mixed(turned(behind), turned(color), chip.lit ? 0.92 : 0.17));
    const sign = chip.row === 'corner' ? CORNER_SIGNS[chip.text.toLowerCase()] : undefined;
    return { text: sign ?? (chip.mark ? chip.text + MARK : chip.text), box, sign: !!sign, color: chip.lit ? behind : color };
  });
  const screen = GetDC(null);
  const dc = CreateCompatibleDC(screen);
  const bitmap = CreateCompatibleBitmap(screen, width, height);
  const [plain, bold, signs] = [fontOf(size, 400), fontOf(size, 700), fontOf(size, 400, 'Segoe UI Symbol')];
  SetDIBits(dc, bitmap, 0, height, pixels, header(width, height), 0);
  const bitmapWas = SelectObject(dc, bitmap);
  const fontWas = SelectObject(dc, plain);
  try {
    SetBkMode(dc, 1);
    for (const button of buttons) {
      SelectObject(dc, button.sign ? signs : plain);
      SetTextColor(dc, button.color);
      DrawTextW(dc, button.text, button.text.length, button.box, WRITE_FLAGS | 1 /* centered */);
    }
    SetTextColor(dc, color);
    const write = (text: string, left: number, right: number, top: number, tall: number) =>
      DrawTextW(dc, text, text.length, { left: Math.round(left * size), top: Math.round(top * size), right: Math.round(right * size), bottom: Math.round((top + tall) * size) }, WRITE_FLAGS);
    if (written.title) {
      SelectObject(dc, bold);
      write(written.title, ROUND, laid.title, 0, laid.bar);
    }
    for (const [i, line] of laid.lines.entries())
      for (const cell of line) {
        SelectObject(dc, cell.bold ? bold : plain);
        write(cell.text, cell.left, cell.right, laid.top + i * LINE, LINE);
      }
    SelectObject(dc, bitmapWas);
    GetDIBits(dc, bitmap, 0, height, pixels, header(width, height), 0);
    return solid(pixels);
  } finally {
    SelectObject(dc, fontWas);
    DeleteDC(dc);
    for (const object of [bitmap, plain, bold, signs]) DeleteObject(object);
    ReleaseDC(null, screen);
  }
}

/** A picture of words, belonging to a window, which is only asked where it is. */
function wordPicture(hwnd: unknown, client: { width: number; height: number }, written: Written): Picture {
  const laid = layOut(written);
  const width = Math.round(laid.wide * WRITE_SIZE);
  const height = Math.round(laid.high * WRITE_SIZE);
  return { hwnd, client, area: { x: 0, y: 0, width, height }, pixels: writeOut(written, width, height, laid), written, laid };
}

export function writePicture({ name, exes, ...written }: WriteOptions): void {
  inPixels(() => {
    const hwnd = findWindow(exes);
    if (IsIconic(hwnd)) throw new Error('that window is minimised');
    keep(name, wordPicture(hwnd, clientSize(hwnd), written));
  });
  use();
}

/** Take a picture of a window and keep it under a name, in place of one already there. */
export async function takeNamed(options: TakeOptions): Promise<void> {
  const first = inPixels(() => {
    const hwnd = findWindow(options.exes);
    if (IsIconic(hwnd)) throw new Error('that window is minimised');
    const client = clientSize(hwnd);
    if (client.width < 50 || client.height < 50) throw new Error('that window is too small to take a picture of');
    const area = areaOf(client.width, client.height, options.trim);
    return { hwnd, client, area, pixels: takePicture(hwnd, client, area) };
  });
  const until = Date.now() + STILL_MS;
  while (options.still && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const next = inPixels(() => (IsWindow(first.hwnd) ? takePicture(first.hwnd, first.client, first.area) : null));
    if (!next) throw new Error('that window closed');
    const still = heldStill(first.pixels, next, first.area.width, first.area.height);
    first.pixels = next;
    if (still) break;
  }
  if (isBlank(first.pixels)) throw new Error('that window will not have its picture taken: it came back black');
  inPixels(() => keep(options.name, { ...first, watching: options.normal ? startWatching(first.pixels) : undefined }));
  use();
}

/** What a window shows now, or a picture already taken, for `reading.ts`. Nothing is kept of it. */
export function pixelsOf(options: { exes?: string[]; picture?: string; trim: Trim }): { pixels: Uint32Array; area: Area; client: { width: number; height: number } } {
  let seen: { pixels: Uint32Array; area: Area; client: { width: number; height: number } };
  if (options.picture) {
    const { pixels, area: taken, client } = find(options.picture);
    use();
    const part = areaOf(taken.width, taken.height, options.trim);
    const cut = new Uint32Array(part.width * part.height);
    for (let y = 0; y < part.height; y++) cut.set(pixels.subarray((part.y + y) * taken.width + part.x, (part.y + y) * taken.width + part.x + part.width), y * part.width);
    seen = { pixels: cut, area: { ...part, x: taken.x + part.x, y: taken.y + part.y }, client };
  } else {
    seen = inPixels(() => {
      const hwnd = findWindow(options.exes);
      if (IsIconic(hwnd)) throw new Error('that window is minimised');
      const client = clientSize(hwnd);
      if (client.width < 50 || client.height < 50) throw new Error('that window is too small to read');
      const area = areaOf(client.width, client.height, options.trim);
      return { pixels: takePicture(hwnd, client, area), area, client };
    });
    if (isBlank(seen.pixels)) throw new Error('that window will not have its picture taken: it came back black');
  }
  // A copy, so it does not change while it waits its turn to be read.
  return { ...seen, pixels: solid(seen.pixels) };
}

/** How much of `a` differs from `b`, in percent. */
export function differenceOf(a: string, b: string): number {
  const two = alike(a, b);
  use();
  return percent(countDifferent(two.a.pixels, two.b.pixels), two.a.pixels.length);
}

/** Keep what differs in `a` from `b` as a picture of its own, added to it or instead of it. How much did, in percent. */
export function keepDifferent(task: { a: string; b: string; into: string; add: boolean }): number {
  const { a, b } = alike(task.a, task.b);
  const was = task.add ? pictures.get(task.into) : undefined;
  const pixels = was && was.from !== undefined && was.pixels.length === a.pixels.length ? was.pixels : new Uint32Array(a.pixels.length);
  const count = addDifferent(pixels, a.pixels, b.pixels);
  inPixels(() => keep(task.into, { hwnd: a.hwnd, client: a.client, area: a.area, pixels, from: task.b }));
  use();
  return percent(count, a.pixels.length);
}

/** Show a picture over its window, until it is forgotten. It follows the picture as that changes. */
export function showPicture(options: ShowOptions): void {
  find(options.name);
  putUp(options);
}

function putUp(options: ShowOptions): void {
  // Moved since the server last heard, if at all, so what is known here comes first.
  const place = places.has(options.name) ? null : placeOf(options.place);
  if (place) places.set(options.name, place);
  const pane = panes.get(options.name);
  // The two are different kinds of window.
  if (pane && pane.options.show !== options.show) takeDown(options.name);
  if (panes.has(options.name)) pane!.options = options;
  else panes.set(options.name, { options, window: null, shown: false, at: { x: 0, y: 0 }, dx: 0, dy: 0, width: 0, height: 0 });
  inPixels(() => redraw(options.name));
  use();
}

/**
 * Put a picture's box up so it can be placed, or say that is done. With no
 * picture yet, what stands in is the game as it looks now, which is the shape
 * it will be; or, with the game not open, a plain panel the shape of the main
 * screen. Says whether it had a window to go by.
 */
export function placeBox(options: PlaceOptions): boolean {
  const { name } = options;
  if (!options.on) {
    donePlacing(name);
    return true;
  }
  const there = pictures.get(name);
  if (!there || (there.hwnd && !IsWindow(there.hwnd)) || (there.standIn && !there.hwnd)) {
    forgetPicture(name);
    pictures.set(name, inPixels(() => makeStandIn(options)));
  }
  putUp({ name, show: 'box', opacity: options.opacity, place: options.place });
  panes.get(name)!.placing = Date.now() + PLACING_MS;
  inPixels(() => settle(panes.get(name)!, pictures.get(name)!));
  return !!pictures.get(name)!.hwnd;
}

function makeStandIn({ exes, trim, write }: PlaceOptions): Picture {
  let hwnd: unknown = null;
  try {
    if (exes?.length) hwnd = findWindow(exes);
  } catch {
    // Not open.
  }
  const size = hwnd && !IsIconic(hwnd) ? clientSize(hwnd) : null;
  if (!size || size.width < 50 || size.height < 50) hwnd = null;
  const client = hwnd ? size! : { width: GetSystemMetrics(0), height: GetSystemMetrics(1) };
  if (write) return { ...wordPicture(hwnd, client, write), standIn: true };
  const area = areaOf(client.width, client.height, trim);
  let pixels: Uint32Array | null = null;
  try {
    if (hwnd) pixels = takePicture(hwnd, client, area);
  } catch {
    // Busy: the panel will do.
  }
  return { hwnd, client, area, standIn: true, pixels: pixels && !isBlank(pixels) ? pixels : standIn(area.width, area.height) };
}

function donePlacing(name: string): void {
  const pane = panes.get(name);
  const picture = pictures.get(name);
  if (!pane?.placing || !picture) return;
  if (drag?.name === name) letGo();
  pane.placing = undefined;
  if (picture.standIn) forgetPicture(name);
  else inPixels(() => settle(pane, picture));
}

function takeDown(name: string): void {
  if (drag?.name === name) letGo();
  const pane = panes.get(name);
  panes.delete(name);
  if (pane?.window) DestroyWindow(pane.window);
}

/** Take a picture off the screen and let go of it, or of all of them for no name. Fine to ask twice. */
export function forgetPicture(name = ''): void {
  for (const each of name ? [name] : [...pictures.keys()]) {
    takeDown(each);
    pictures.delete(each);
  }
  again();
}

/* ---- Drawing the part of a window a box is to look at ---- */

export interface DrawOptions {
  /** The window it is over: a game's, or a picture's by name. With neither, or neither there, the main screen. */
  exes?: string[];
  picture?: string;
  /** What is left out now, drawn as the box to start from. */
  trim: Trim;
}

/** What was drawn, and whether it had a window to go by. Nothing if it was given up. */
export type Drawn = { trim: Trim; byWindow: boolean } | null;

interface Drawing {
  window: unknown;
  width: number;
  height: number;
  byWindow: boolean;
  /** The box as it stands, and the one before a drag, for a click that drew nothing. */
  box: Box;
  kept: Box;
  from: { x: number; y: number } | null;
  /** Everything dimmed, with the words saying what to do, made once. */
  dim: Uint32Array;
  done: (drawn: Drawn) => void;
  pump: NodeJS.Timeout;
  giveUp: NodeJS.Timeout;
}

const DRAW_CLASS = 'BlueEverythingDrawArea';
/** Long enough to find the window and think; a box left up for longer has been forgotten. */
const DRAW_MS = 3 * 60_000;
const CROSS = 32515;
const DIM = 0x90000000;
/** Not quite clear, or the clicks inside it would go through to the window under it. */
const CLEAR = 0x01000000;
const EDGE_COLOR = 0xff4ea1ff;

let drawing: Drawing | null = null;
let drawClass: unknown = null;

/**
 * Put a dimmed sheet over the window a box looks at, to drag out the part it
 * is to keep, as a screen snip is drawn. Letting go of the button keeps it, a
 * right click gives up, and so do another call and three minutes untouched.
 * It never becomes the window in front, so a game keeps the keyboard.
 */
export function drawArea(options: DrawOptions): Promise<Drawn> {
  stopDrawing();
  return new Promise((resolve, reject) => {
    try {
      inPixels(() => {
        let hwnd: unknown = null;
        try {
          if (options.picture) {
            const picture = pictures.get(options.picture);
            hwnd = picture?.hwnd && IsWindow(picture.hwnd) ? picture.hwnd : null;
          } else if (options.exes?.length) hwnd = findWindow(options.exes);
        } catch {
          hwnd = null;
        }
        if (hwnd && IsIconic(hwnd)) hwnd = null;
        const size = hwnd ? clientSize(hwnd) : null;
        if (!size || size.width < 50 || size.height < 50) hwnd = null;
        const { width, height } = hwnd ? size! : { width: GetSystemMetrics(0), height: GetSystemMetrics(1) };
        const at = { x: 0, y: 0 };
        if (hwnd) ClientToScreen(hwnd, at);
        registerDraw();
        const window = CreateWindowExW(BOX_STYLE, DRAW_CLASS, 'Blue Everything: draw the part to look at', WS_POPUP, at.x, at.y, width, height, null, null, null, null);
        if (!window) throw new Error('Windows would not make a window to draw on');
        const box = areaOf(width, height, options.trim);
        drawing = {
          window,
          width,
          height,
          byWindow: !!hwnd,
          box,
          kept: box,
          from: null,
          dim: dimmed(width, height),
          done: resolve,
          pump: setInterval(pumpDraw, 15),
          giveUp: setTimeout(() => endDrawing(null), DRAW_MS),
        };
        paintDrawing(at);
        SetWindowPos(window, HWND_TOPMOST, at.x, at.y, 0, 0, SWP_NOSIZE_NOACTIVATE);
        ShowWindow(window, SW_SHOWNOACTIVATE);
      });
    } catch (error) {
      reject(error);
    }
  });
}

/** Give up a drawing that is up, as a right click on it does. Fine to call with none. */
export function stopDrawing(): void {
  endDrawing(null);
}

function endDrawing(box: Box | null): void {
  const was = drawing;
  if (!was) return;
  drawing = null;
  clearInterval(was.pump);
  clearTimeout(was.giveUp);
  ReleaseCapture();
  DestroyWindow(was.window);
  was.done(box ? { trim: trimOfBox(box, was.width, was.height), byWindow: was.byWindow } : null);
}

/** The sheet with nothing drawn on it, and what to do written at its top. */
function dimmed(width: number, height: number): Uint32Array {
  const pixels = new Uint32Array(width * height).fill(DIM);
  try {
    const words: Written = { words: 'Drag over the part it is to look at. Right click to give up.', wide: 54, color: '', behind: '' };
    const laid = layOut(words);
    const size = Math.max(16, Math.min(WRITE_SIZE, Math.floor(width / (laid.wide + 2))));
    const w = Math.min(width, Math.round(laid.wide * size));
    const h = Math.min(height, Math.round(laid.high * size));
    const label = writeOut(words, w, h, laid);
    const left = Math.max(0, Math.round((width - w) / 2));
    const top = Math.min(16, height - h);
    for (let y = 0; y < h; y++) pixels.set(label.subarray(y * w, y * w + w), (top + y) * width + left);
  } catch {
    // Words are a help, not the point: the sheet does without.
  }
  return pixels;
}

function paintDrawing(at?: { x: number; y: number }): void {
  const d = drawing;
  if (!d) return;
  const { width, height, box } = d;
  const pixels = d.dim.slice();
  const x0 = Math.round(box.x);
  const y0 = Math.round(box.y);
  const x1 = Math.round(box.x + box.width);
  const y1 = Math.round(box.y + box.height);
  for (let y = y0; y < y1; y++) pixels.fill(CLEAR, y * width + x0, y * width + x1);
  // Its edge, two pixels inside it, so the edge of the window does not hide it.
  for (let t = 0; t < 2; t++) {
    for (const y of [y0 + t, y1 - 1 - t]) if (y >= 0 && y < height) pixels.fill(EDGE_COLOR, y * width + x0, y * width + x1);
    for (let y = y0; y < y1; y++) {
      if (x0 + t < width) pixels[y * width + x0 + t] = EDGE_COLOR;
      if (x1 - 1 - t >= 0) pixels[y * width + x1 - 1 - t] = EDGE_COLOR;
    }
  }
  const screen = GetDC(null);
  const dc = CreateCompatibleDC(screen);
  const bits = [null];
  const info = header(width, height);
  const bitmap = CreateDIBSection(screen, info, 0, bits, null, 0);
  try {
    if (!bitmap) return;
    SetDIBits(dc, bitmap, 0, height, pixels, info, 0);
    const was = SelectObject(dc, bitmap);
    UpdateLayeredWindow(d.window, screen, at ?? null, { cx: width, cy: height }, dc, { x: 0, y: 0 }, 0, { op: 0, flags: 0, alpha: 255, format: 1 }, ULW_ALPHA);
    SelectObject(dc, was);
  } finally {
    if (bitmap) DeleteObject(bitmap);
    DeleteDC(dc);
    ReleaseDC(null, screen);
  }
}

function registerDraw(): void {
  if (drawClass) return;
  drawClass = koffi.register(onDraw, koffi.pointer(PictureWndProc));
  RegisterClassExW({
    cbSize: koffi.sizeof(PictureWNDCLASS),
    style: 0,
    lpfnWndProc: drawClass,
    cbClsExtra: 0,
    cbWndExtra: 0,
    hInstance: GetModuleHandleW(null),
    hIcon: null,
    hCursor: LoadCursorW(null, CROSS),
    hbrBackground: null,
    lpszMenuName: null,
    lpszClassName: DRAW_CLASS,
    hIconSm: null,
  });
}

function onDraw(hwnd: unknown, msg: number, wparam: number, lparam: number): number {
  try {
    if (msg === WM_MOUSEACTIVATE) return MA_NOACTIVATE;
    const d = drawing;
    if (d && same(d.window, hwnd)) {
      if (msg === WM_SETCURSOR) {
        SetCursor(LoadCursorW(null, CROSS));
        return 1;
      }
      if (msg === WM_LBUTTONDOWN) {
        d.from = pointOf(lparam);
        d.kept = d.box;
        SetCapture(hwnd);
        return 0;
      }
      if (msg === WM_MOUSEMOVE && d.from) {
        if (!(Number(wparam) & MK_LBUTTON)) return letGoOfDrawing(pointOf(lparam)), 0;
        d.box = boxBetween(d.from, pointOf(lparam), d.width, d.height);
        inPixels(() => paintDrawing());
        return 0;
      }
      if (msg === WM_LBUTTONUP && d.from) {
        letGoOfDrawing(pointOf(lparam));
        return 0;
      }
      if (msg === WM_RBUTTONUP) {
        endDrawing(null);
        return 0;
      }
    }
  } catch {
    // Nothing may be thrown into Windows.
  }
  return Number(DefWindowProcW(hwnd, msg, wparam, lparam));
}

/** A drag that drew a box keeps it; a click that drew nothing leaves the one before. */
function letGoOfDrawing(at: { x: number; y: number }): void {
  const d = drawing;
  if (!d?.from) return;
  const box = boxBetween(d.from, at, d.width, d.height);
  d.from = null;
  ReleaseCapture();
  if (box.width < 6 || box.height < 6) {
    d.box = d.kept;
    inPixels(() => paintDrawing());
    return;
  }
  endDrawing(box);
}

function pumpDraw(): void {
  const window = drawing?.window;
  if (!window) return;
  const msg = {};
  for (let i = 0; i < 32 && drawing; i++) {
    if (!PeekMessageW(msg, window, 0, 0, 1)) break;
    DispatchMessageW(msg);
  }
}
