/**
 * The blocks view of a file (2026-11-26): the code drawn as Scratch and
 * Stencyl draw a program. `block-reader.ts` reads the file; this draws what it
 * read, and changes it as Scratch does.
 *
 * **Every change is a change to the text**, made by `block-edit.ts` (or
 * `applyField` for a value) and handed to the editor's draft, so the text view
 * shows it, Save saves it with its usual check, and nothing is saved before.
 * Each change is read again before it is made, and refused if the file would
 * stop reading as code. Undo takes the blocks view's own changes back.
 *
 * - **Dragging**: a block's ⠿ grip (a finger or a mouse) or its header (a
 *   mouse) picks it up, with the comments above it; a line shows where it will
 *   go, and only places its kind of code can go take it (a statement into a
 *   function, a member into a class, an element into an element). Near the top
 *   or bottom of the window the page scrolls.
 * - **Deleting**: drop it on the bin that appears at the bottom while dragging,
 *   or on the palette as in Scratch, or right-click it.
 * - **Adding**: drag a block from the palette (＋ Add blocks), or tap one and
 *   then tap a ＋ where it should go, which is also the keyboard's way.
 * - **Right-click** a block: show it in the text, edit it as code, duplicate or
 *   delete it.
 *
 * Long blocks start folded (`FOLD_LINES`). The small number at the end of each
 * block is its line, and goes to it in the text.
 */
import { createContext, Fragment, useContext, useDeferredValue, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useContextMenu, type MenuItem } from '@app/ContextMenu';
import { applyField, countBlocks, readBlocks, strictProblem, type Block, type FieldEdit, type Holds, type Note, type Piece } from './block-reader';
import { canDropAt, deleteBlock, duplicateBlock, extentOf, insertCode, moveBlock, replaceCode, type Edit } from './block-edit';
import { GROUPS, PALETTE, type Template } from './block-palette';
import './blocks.css';

/** A block longer than this many lines starts folded. */
const FOLD_LINES = 40;
/** How far a press moves before it is a drag rather than a tap. */
const SLOP_PX = 5;
/** Within this of the window's top or bottom, a drag scrolls the page. */
const EDGE_PX = 70;
const PALETTE_OPEN = 'code.blocks-palette';

const keyOf = (block: Block) => `${block.start}:${block.end}:${block.shape}`;

type Lifted = { what: 'block'; block: Block; holds: Holds } | { what: 'new'; template: Template; holds: Holds };
type Target = { script: Block; index: number; ok: boolean } | 'bin' | null;

interface Context {
  editable: boolean;
  jump: (line: number) => void;
  commit: (edit: FieldEdit, value: string) => string | null;
  isOpen: (block: Block) => boolean;
  toggle: (block: Block) => void;
  movable: (block: Block) => boolean;
  lift: (event: ReactPointerEvent, block: Block) => void;
  target: Target;
  lifted: Lifted | null;
  placing: Template | null;
  place: (script: Block, index: number) => void;
}

const BlocksContext = createContext<Context | null>(null);
const useBlocks = () => useContext(BlocksContext)!;

/** Which block a fold belongs to, kept across a change elsewhere in the file (which moves the characters but not the lines). */
const foldKey = (block: Block) => `${block.line}:${block.shape}:${block.cat}`;

/** A few words saying which block is being carried. */
function summary(block: Block): string {
  const head = block.arms[0]?.head ?? block.head;
  const words = head.map((p) => (p.t === 'slot' ? '…' : p.text)).join(' ');
  return words.length > 48 ? `${words.slice(0, 47)}…` : words;
}

function readOpen(): boolean {
  try {
    return localStorage.getItem(PALETTE_OPEN) === '1';
  } catch {
    return false;
  }
}

export default function Blocks({
  text,
  language,
  readOnly,
  onJump,
  onChange,
}: {
  text: string;
  language: string;
  readOnly: boolean;
  onJump: (line: number) => void;
  onChange: (text: string) => void;
}) {
  const shown = useDeferredValue(text);
  const reading = useMemo(() => readBlocks(shown, language), [shown, language]);
  const counts = useMemo(() => countBlocks(reading.root), [reading]);
  const index = useMemo(() => {
    const parent = new Map<Block, Block>();
    const byKey = new Map<string, Block>();
    const walk = (block: Block) => {
      byKey.set(keyOf(block), block);
      for (const item of block.items) parent.set(item, block);
      block.kids.forEach(walk);
    };
    walk(reading.root);
    return { parent, byKey };
  }, [reading]);

  const [every, setEvery] = useState<'usual' | 'open' | 'folded'>('usual');
  const [folds, setFolds] = useState<Map<string, boolean>>(() => new Map());
  const [history, setHistory] = useState<Array<{ before: string; after: string }>>([]);
  const [notice, setNotice] = useState('');
  const [lifted, setLifted] = useState<Lifted | null>(null);
  const [target, setTarget] = useState<Target>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const [placing, setPlacing] = useState<Template | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(readOpen);
  const [editing, setEditing] = useState<{ block: Block; value: string; problem: string } | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const editable = !readOnly;
  // Handlers on the window outlive a render, so they read what is current from here.
  const latest = useRef({ text, shown, reading, index, onChange, language });
  latest.current = { text, shown, reading, index, onChange, language };

  /** Makes a change, after reading it again; the reason it was not made, or null. */
  const apply = (result: Edit): string | null => {
    const now = latest.current;
    if ('error' in result) return result.error;
    if (now.shown !== now.text) return 'Still drawing the last change. Try again in a moment.';
    if (result.text === now.text) return null;
    const problem = strictProblem(result.text, now.language);
    if (problem && !strictProblem(now.text, now.language)) return `That would stop the file working (${problem}), so it was not done.`;
    setHistory((before) => [...before.slice(-49), { before: now.text, after: result.text }]);
    now.onChange(result.text);
    return null;
  };

  const say = (why: string | null) => setNotice(why ?? '');

  const isOpen = (block: Block) => folds.get(foldKey(block)) ?? (every === 'open' ? true : every === 'folded' ? false : block.endLine - block.line < FOLD_LINES);
  const movable = (block: Block) => editable && shown === text && !!index.parent.get(block)?.holds && extentOf(text, block) !== null;

  /** Where a carried block would go, from what is under the pointer. */
  const findTarget = (x: number, y: number, carried: Lifted, source: Element | null): Target => {
    const hit = document.elementFromPoint(x, y);
    if (!hit) return null;
    if (carried.what === 'block' && hit.closest('.sb-bin, .sb-palette')) return 'bin';
    const area = canvas.current;
    if (!area || !area.contains(hit)) return null;
    const rootKey = keyOf(latest.current.reading.root);
    let box = hit.closest<HTMLElement>('[data-script]');
    while (box && (box.dataset.holds !== carried.holds || (source && source.contains(box)))) box = box.parentElement?.closest<HTMLElement>('[data-script]') ?? null;
    if (!box) {
      if (carried.holds !== 'statements') return null;
      box = area.querySelector<HTMLElement>(`[data-script="${rootKey}"]`);
      if (!box) return null;
    }
    const key = box.dataset.script!;
    const containers = key === rootKey ? [...area.querySelectorAll<HTMLElement>(`:scope > [data-script="${rootKey}"]`)] : [box];
    const items = containers.flatMap((c) => [...c.children].filter((e) => e.classList.contains('sb-item')));
    let at = items.findIndex((item) => {
      const edge = (item.firstElementChild ?? item).getBoundingClientRect();
      return y < edge.top + edge.height / 2;
    });
    if (at < 0) at = items.length;
    const script = latest.current.index.byKey.get(key);
    if (!script) return null;
    return { script, index: at, ok: canDropAt(latest.current.text, script, at) };
  };

  /** Picks up a block, or a new one from the palette: a tap on a palette block chooses it for placing instead. */
  const begin = (event: ReactPointerEvent, carried: Lifted) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement;
    const source = carried.what === 'block' ? handle.closest('.sb-item') : null;
    const x0 = event.clientX;
    const y0 = event.clientY;
    const id = event.pointerId;
    let active = false;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (!active) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < SLOP_PX) return;
        active = true;
        try {
          handle.setPointerCapture(id);
        } catch {
          // The window still hears the moves.
        }
        document.body.classList.add('sb-dragging');
        window.getSelection()?.removeAllRanges();
        setPlacing(null);
        setLifted(carried);
      }
      e.preventDefault();
      pointer.current = { x: e.clientX, y: e.clientY };
      setGhost({ x: e.clientX, y: e.clientY });
      setTarget(findTarget(e.clientX, e.clientY, carried, source));
    };
    const finish = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', finish, true);
      window.removeEventListener('keydown', escape, true);
      document.body.classList.remove('sb-dragging');
      pointer.current = null;
      setLifted(null);
      setGhost(null);
      setTarget(null);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const where = active ? findTarget(e.clientX, e.clientY, carried, source) : null;
      finish();
      if (!active) {
        if (carried.what === 'new') {
          setPlacing(carried.template);
          say(null);
        }
        return;
      }
      // Letting go over a button is not also a press of it.
      const eat = (c: MouseEvent) => {
        c.preventDefault();
        c.stopPropagation();
      };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
      drop(where, carried);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('keydown', escape, true);
  };

  const drop = (where: Target, carried: Lifted) => {
    const now = latest.current;
    if (where === 'bin' && carried.what === 'block') say(apply(deleteBlock(now.text, carried.block)));
    else if (where && where !== 'bin') {
      say(apply(carried.what === 'block' ? moveBlock(now.text, carried.block, where.script, where.index, now.reading.fixed) : insertCode(now.text, where.script, where.index, carried.template.code)));
    }
  };

  // While carrying, the page scrolls near the window's top and bottom.
  useEffect(() => {
    if (!lifted) return;
    const timer = window.setInterval(() => {
      const at = pointer.current;
      if (!at) return;
      const step = at.y < EDGE_PX ? -14 : at.y > window.innerHeight - EDGE_PX ? 14 : 0;
      if (step === 0) return;
      window.scrollBy(0, step);
      setTarget(findTarget(at.x, at.y, lifted, null));
    }, 30);
    return () => window.clearInterval(timer);
  }, [lifted]);

  const place = (script: Block, at: number) => {
    if (!placing) return;
    const why = apply(insertCode(latest.current.text, script, at, placing.code));
    say(why);
    if (!why) setPlacing(null);
  };

  const lastChange = history[history.length - 1];
  const canUndo = editable && lastChange !== undefined && lastChange.after === text;
  const undo = () => {
    if (!canUndo || !lastChange) return;
    setHistory((before) => before.slice(0, -1));
    onChange(lastChange.before);
    say(null);
  };

  const menuFor = useRef<Block | null>(null);
  const menu = useContextMenu((): MenuItem[] => {
    const block = menuFor.current;
    if (!block) return [];
    const items: MenuItem[] = [{ label: `Show line ${block.line} in the text`, onSelect: () => onJump(block.line) }];
    if (!editable) return items;
    items.push({ label: 'Edit as code…', onSelect: () => setEditing({ block, value: latest.current.text.slice(block.start, block.end), problem: '' }) });
    if (movable(block)) {
      const script = index.parent.get(block)!;
      items.push({ label: 'Duplicate', onSelect: () => say(apply(duplicateBlock(latest.current.text, block, script, latest.current.reading.fixed))) });
      items.push({ label: 'Delete block', danger: true, onSelect: () => say(apply(deleteBlock(latest.current.text, block))) });
    }
    return items;
  });

  const context: Context = {
    editable,
    jump: onJump,
    commit: (edit, value) => {
      if (shown !== text) return 'Still drawing the last change. Try again in a moment.';
      return apply(applyField(text, edit, value));
    },
    isOpen,
    toggle: (block) =>
      setFolds((before) => {
        const next = new Map(before);
        next.set(foldKey(block), !isOpen(block));
        return next;
      }),
    movable,
    lift: (event, block) => {
      const script = index.parent.get(block);
      if (script?.holds) begin(event, { what: 'block', block, holds: script.holds });
    },
    target,
    lifted,
    placing,
    place,
  };

  // Each definition is a script of its own, as in Scratch; the statements between them stack together.
  const scripts = useMemo(() => {
    const out: Array<{ items: Block[]; first: number }> = [];
    reading.root.items.forEach((item, i) => {
      const last = out[out.length - 1];
      if (!last || item.shape === 'hat' || last.items[last.items.length - 1]!.shape === 'hat') out.push({ items: [item], first: i });
      else last.items.push(item);
    });
    return out;
  }, [reading]);
  const rootKey = keyOf(reading.root);

  const setAll = (to: 'open' | 'folded') => {
    setEvery(to);
    setFolds(new Map());
  };

  const togglePalette = () => {
    const next = !paletteOpen;
    setPaletteOpen(next);
    if (!next) setPlacing(null);
    try {
      localStorage.setItem(PALETTE_OPEN, next ? '1' : '0');
    } catch {
      // not remembered
    }
  };

  const saveEdit = () => {
    if (!editing) return;
    const why = apply(replaceCode(latest.current.text, editing.block, editing.value));
    if (why) setEditing({ ...editing, problem: why });
    else {
      setEditing(null);
      say(null);
    }
  };

  return (
    <BlocksContext.Provider value={context}>
      <div
        className="sb-root"
        onKeyDown={(event) => {
          const typing = (event.target as Element).closest('input, textarea, select');
          if (!typing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && canUndo) {
            event.preventDefault();
            undo();
          }
        }}
      >
        <div className="sb-bar">
          <p className="meta">
            {counts.blocks.toLocaleString()} blocks
            {counts.raw > 0 && `, ${counts.raw} shown as the code itself (not drawn as blocks yet)`}. The number on a block is its line: tap it to see it in the text.
            {editable && ' Drag a block by its ⠿ to move it; right-click for more. Every change goes into the file, ready to save.'}
          </p>
          <div className="sb-bar-actions">
            {editable && (
              <>
                <button type="button" className={`btn${paletteOpen ? ' primary' : ''}`} onClick={togglePalette} aria-expanded={paletteOpen}>
                  ＋ Add blocks
                </button>
                <button type="button" className="btn" onClick={undo} disabled={!canUndo}>
                  Undo
                </button>
              </>
            )}
            <button type="button" className="btn" onClick={() => setAll('open')}>
              Unfold all
            </button>
            <button type="button" className="btn" onClick={() => setAll('folded')}>
              Fold all
            </button>
          </div>
        </div>
        {editable && paletteOpen && (
          <div className="sb-palette" aria-label="Blocks to add">
            {GROUPS.map((group) => (
              <div className="sb-palette-group" key={group.cat}>
                <span className="meta">{group.label}</span>
                {PALETTE.filter((t) => t.cat === group.cat).map((template) => (
                  <button
                    type="button"
                    key={template.id}
                    className={`sb sb-${template.cat} sb-chip${placing?.id === template.id ? ' chosen' : ''}`}
                    onPointerDown={(event) => begin(event, { what: 'new', template, holds: template.holds })}
                    onClick={(event) => {
                      // A press from the keyboard (no pointer) chooses it for placing.
                      if (event.detail === 0) setPlacing(template);
                    }}
                    title={template.code}
                  >
                    {template.label}
                  </button>
                ))}
              </div>
            ))}
            <span className="meta">Drag one where it should go, or tap it and then tap a ＋. Drop a block back here to delete it.</span>
          </div>
        )}
        {placing && (
          <div className="sb-placing banner">
            <span>
              Tap a <strong>＋</strong> to put <strong>{placing.label}</strong> there.
            </span>
            <button type="button" className="btn" onClick={() => setPlacing(null)}>
              Cancel
            </button>
          </div>
        )}
        {notice && <p className="banner sb-notice">{notice}</p>}
        {reading.problem && (
          <p className="banner">
            This file has a mistake the reader stopped at ({reading.problem}). The blocks are drawn from what it could read, and the file is unchanged.
          </p>
        )}
        <div
          className="sb-canvas"
          ref={canvas}
          aria-label="The file as blocks"
          onContextMenu={(event) => {
            const el = (event.target as Element).closest<HTMLElement>('[data-b]');
            const block = el ? index.byKey.get(el.dataset.b!) : undefined;
            if (!block) return;
            menuFor.current = block;
            menu.onContextMenu(event);
          }}
        >
          {scripts.map((group, g) => (
            <div className="sb-script sb-items" key={group.items[0]!.start} data-script={rootKey} data-holds="statements">
              {group.items.map((item, i) => (
                <Fragment key={item.start}>
                  <Gap script={reading.root} at={group.first + i} />
                  <Item block={item} />
                </Fragment>
              ))}
              {g === scripts.length - 1 && <Gap script={reading.root} at={reading.root.items.length} />}
            </div>
          ))}
          {scripts.length === 0 && (
            <div className="sb-script sb-items" data-script={rootKey} data-holds="statements">
              <Gap script={reading.root} at={0} />
              {reading.root.tail.length === 0 && <p className="meta">This file has no code in it.</p>}
            </div>
          )}
          {reading.root.tail.length > 0 && (
            <div className="sb-script">
              <Notes notes={reading.root.tail} />
            </div>
          )}
        </div>
        {menu.menu}
        {lifted && ghost && (
          <div className={`sb-ghost sb sb-${lifted.what === 'block' ? lifted.block.cat : lifted.template.cat}`} style={{ left: ghost.x + 12, top: ghost.y + 12 }} aria-hidden="true">
            {lifted.what === 'block' ? summary(lifted.block) : lifted.template.label}
          </div>
        )}
        {lifted?.what === 'block' && <div className={`sb-bin${target === 'bin' ? ' over' : ''}`}>🗑 Drop here to delete it</div>}
        {editing && (
          <div className="sb-dialog-back" onPointerDown={(event) => event.target === event.currentTarget && setEditing(null)}>
            <div className="sb-dialog card" role="dialog" aria-label="Edit this block as code">
              <strong>Edit as code</strong>
              <span className="meta">Line {editing.block.line}. Only this block's code changes, and only if the file still reads as code after.</span>
              <textarea
                className="sb-dialog-text"
                value={editing.value}
                rows={Math.min(18, Math.max(3, editing.value.split('\n').length + 1))}
                onChange={(event) => setEditing({ ...editing, value: event.target.value, problem: '' })}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setEditing(null);
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) saveEdit();
                }}
                spellCheck={false}
                autoFocus
              />
              {editing.problem && <p className="banner">{editing.problem}</p>}
              <div className="sb-dialog-actions">
                <button type="button" className="btn" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="button" className="btn primary" onClick={saveEdit}>
                  Change it
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </BlocksContext.Provider>
  );
}

/** Where a carried block would go, and in placing mode a ＋ to put the chosen block there. */
function Gap({ script, at }: { script: Block; at: number }) {
  const { target, placing, place } = useBlocks();
  const showLine = target !== null && target !== 'bin' && target.script === script && target.index === at;
  return (
    <>
      {showLine && <div className={`sb-drop${target.ok ? '' : ' no'}`} aria-hidden="true" />}
      {placing && placing.holds === script.holds && (
        <button type="button" className="sb-gap" onClick={() => place(script, at)} aria-label={`Put ${placing.label} here`}>
          ＋
        </button>
      )}
    </>
  );
}

/** A statement in a stack, with its comments beside it. */
function Item({ block }: { block: Block }) {
  const { lifted } = useBlocks();
  return (
    <div className={`sb-item${lifted?.what === 'block' && lifted.block === block ? ' carried' : ''}`}>
      <BlockView block={block} />
      {block.notes.length > 0 && <Notes notes={block.notes} />}
    </div>
  );
}

function Notes({ notes }: { notes: Note[] }) {
  return (
    <div className="sb-notes">
      {notes.map((note, i) => (
        <NoteView key={i} text={note.text} />
      ))}
    </div>
  );
}

/** A comment as a sticky note: its first line, and all of it when tapped. */
function NoteView({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" className={`sb-note${open ? ' open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} title={open ? undefined : text}>
      {text}
    </button>
  );
}

function Script({ block }: { block: Block }) {
  return (
    <div className="sb-items" data-script={block.holds ? keyOf(block) : undefined} data-holds={block.holds ?? undefined}>
      {block.items.map((item, i) => (
        <Fragment key={item.start}>
          <Gap script={block} at={i} />
          <Item block={item} />
        </Fragment>
      ))}
      <Gap script={block} at={block.items.length} />
      {block.tail.length > 0 && <Notes notes={block.tail} />}
      {block.items.length === 0 && block.tail.length === 0 && <span className="sb-empty" aria-label="nothing" />}
    </div>
  );
}

function LineChip({ block }: { block: Block }) {
  const { jump } = useBlocks();
  return (
    <button type="button" className="sb-line" onClick={() => jump(block.line)} title={`Show line ${block.line} in the text`}>
      {block.line}
    </button>
  );
}

/** The grip a block is picked up by, and a mouse press on its header, which does the same. */
function useGrip(block: Block) {
  const { movable, lift } = useBlocks();
  const can = movable(block);
  const grip = can ? (
    <span className="sb-grip" onPointerDown={(event) => lift(event, block)} title="Drag to move this block" aria-hidden="true">
      ⠿
    </span>
  ) : null;
  const onPointerDown = can
    ? (event: ReactPointerEvent) => {
        if (event.pointerType !== 'mouse' || (event.target as Element).closest('input, textarea, select, button')) return;
        lift(event, block);
      }
    : undefined;
  return { grip, onPointerDown };
}

function BlockView({ block }: { block: Block }) {
  const { isOpen, toggle } = useBlocks();
  const { grip, onPointerDown } = useGrip(block);
  const kind = `sb sb-${block.cat}`;
  const key = keyOf(block);
  switch (block.shape) {
    case 'script':
      return <Script block={block} />;
    case 'raw':
      return (
        <code className={`${kind} sb-rawcode`} data-b={key}>
          {block.head[0]?.t === 'code' ? block.head[0].text : ''}
        </code>
      );
    case 'note':
      return <NoteView text={block.head[0]?.t === 'word' ? block.head[0].text : ''} />;
    case 'value':
      return (
        <span className="sb-value" data-b={key} onPointerDown={onPointerDown}>
          {grip}
          <Pieces pieces={block.head} />
        </span>
      );
    case 'reporter':
    case 'boolean':
      return (
        <span className={`${kind} sb-${block.shape}`} data-b={key}>
          <Pieces pieces={block.head} />
        </span>
      );
    default:
      break;
  }
  if (block.arms.length === 0) {
    return (
      <div className={`${kind} sb-block sb-${block.shape}`} data-b={key}>
        <div className="sb-head" onPointerDown={onPointerDown}>
          {grip}
          <Pieces pieces={block.head} />
          <LineChip block={block} />
        </div>
      </div>
    );
  }
  const foldable = block.arms.some((arm) => arm.body && arm.body.items.length > 0);
  const open = !foldable || isOpen(block);
  const lines = block.endLine - block.line + 1;
  return (
    <div className={`${kind} sb-c${block.shape === 'hat' ? ' sb-hat' : ''}`} data-b={key}>
      {block.arms.map((arm, i) =>
        !open && i > 0 ? null : (
          <Fragment key={i}>
            <div className="sb-c-head" onPointerDown={i === 0 ? onPointerDown : undefined}>
              {i === 0 && grip}
              {i === 0 && foldable && (
                <button type="button" className="sb-fold" onClick={() => toggle(block)} aria-expanded={open} title={open ? 'Fold this block' : 'Unfold this block'}>
                  {open ? '▾' : '▸'}
                </button>
              )}
              <Pieces pieces={arm.head} />
              {i === 0 && <LineChip block={block} />}
            </div>
            {open && arm.body && (
              <div className="sb-c-arm">
                <Script block={arm.body} />
              </div>
            )}
            {!open && i === 0 && (
              <div className="sb-c-arm">
                <button type="button" className="sb-folded" onClick={() => toggle(block)}>
                  {lines === 1 ? '1 line' : `${lines} lines`} folded: unfold
                </button>
              </div>
            )}
          </Fragment>
        )
      )}
      <div className="sb-c-foot">{open && <Pieces pieces={block.foot} />}</div>
    </div>
  );
}

function Pieces({ pieces }: { pieces: Piece[] }) {
  return (
    <>
      {pieces.map((piece, i) => (
        <PieceView piece={piece} key={i} />
      ))}
    </>
  );
}

function PieceView({ piece }: { piece: Piece }) {
  switch (piece.t) {
    case 'word':
      return <span className="sb-word">{piece.text}</span>;
    case 'callee':
      return piece.edit ? <Field text={piece.text} edit={piece.edit} look="sb-callee" /> : <span className="sb-callee">{piece.text}</span>;
    case 'name':
      return piece.edit ? <Field text={piece.text} edit={piece.edit} look="sb-name" /> : <span className="sb-name">{piece.text}</span>;
    case 'type':
      return <span className="sb-type">{piece.text}</span>;
    case 'code':
      return <code className="sb-code">{piece.text}</code>;
    case 'field':
      return <Field text={piece.text} edit={piece.edit} look="sb-field" />;
    case 'slot':
      return piece.block.tall ? (
        <div className="sb-tallslot">
          <BlockView block={piece.block} />
        </div>
      ) : (
        <BlockView block={piece.block} />
      );
  }
}

/** A typed-in value or a name being given. A box to type in when the file can be changed here, else the text. */
function Field({ text, edit, look }: { text: string; edit: FieldEdit | null; look: 'sb-field' | 'sb-name' | 'sb-callee' }) {
  const { editable, commit } = useBlocks();
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  // A value over several lines cannot be typed into one box; the text view (or Edit as code) changes those.
  if (!editable || !edit || /[\n\r]/.test(text)) {
    if (look !== 'sb-field') return <span className={look}>{text}</span>;
    return <span className={`sb-field${text ? '' : ' empty'}`}>{text || 'empty'}</span>;
  }
  const value = draft ?? text;
  const save = () => {
    if (draft === null || draft === text) {
      setDraft(null);
      setProblem('');
      return;
    }
    const why = commit(edit, draft);
    setProblem(why ?? '');
    if (!why) setDraft(null);
  };
  return (
    <input
      className={`${look} sb-input${problem ? ' wrong' : ''}`}
      value={value}
      style={{ width: `${Math.min(48, Math.max(2, value.length + 1))}ch` }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') save();
        if (event.key === 'Escape') {
          setDraft(null);
          setProblem('');
        }
      }}
      inputMode={edit.as === 'number' ? 'decimal' : undefined}
      aria-label={edit.as === 'number' ? 'A number' : edit.as === 'name' ? 'A name' : 'A value'}
      aria-invalid={problem ? true : undefined}
      title={problem || (edit.as === 'name' ? 'Renames it here only, not where it is used' : undefined)}
      spellCheck={edit.as === 'jsx-text'}
    />
  );
}
