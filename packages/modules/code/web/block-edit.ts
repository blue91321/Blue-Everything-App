/**
 * Moving, deleting, copying and adding blocks, as changes to the text
 * (2026-11-26). No imports but types, so `code-check` asserts it directly.
 *
 * A block is moved by moving its lines. It is cut out of the text whole (with
 * the comments above it, which are about it) and put back in at the new place,
 * re-indented to fit there, and nothing else in the file is touched: the code
 * inside is the same characters it was. Lines inside a string or template that
 * runs over several lines are never re-indented, since those spaces are the
 * string's contents (`Reading.fixed`).
 *
 * So only a block that stands on lines of its own can be picked up. One sharing
 * a line with other code (`if (a) return;`, `<b>x</b>` inside a sentence)
 * cannot be cut out without rewriting that line, and is changed in the text
 * instead; `extentOf` says which is which.
 *
 * Every function returns the new text or the reason it cannot, and none checks
 * that the result still reads as code: the blocks view does that by reading it
 * again, the same way for every kind of change.
 */
import type { Block } from './block-reader.js';

export type Edit = { text: string } | { error: string };

/** The lines a block stands on, from its comments' first line to the end of its last line. */
export interface Extent {
  from: number;
  to: number;
}

const newline = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');
const lineStart = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1;
const lineEnd = (text: string, pos: number) => {
  const at = text.indexOf('\n', pos);
  return at === -1 ? text.length : at;
};
const indentOf = (text: string, pos: number) => {
  const start = lineStart(text, pos);
  return /^[ \t]*/.exec(text.slice(start, start + 400))![0];
};

/** What one step of indentation is in this file: a tab, or the smallest run of spaces a line starts with. */
export function indentUnit(text: string): string {
  let smallest = Infinity;
  for (const match of text.matchAll(/^([ \t]+)\S/gm)) {
    const run = match[1]!;
    if (run.startsWith('\t')) return '\t';
    if (run.length < smallest) smallest = run.length;
    if (smallest <= 2) break;
  }
  return smallest === Infinity ? '  ' : ' '.repeat(smallest);
}

/** Only spaces and comments: what may follow a block on its last line. */
const quiet = (rest: string) => /^\s*(?:\/\*(?:(?!\*\/).)*\*\/\s*)*(?:\/\/.*)?$/.test(rest);

/** The whole lines `block` stands on, or null when it shares a line with other code. */
export function extentOf(text: string, block: Block): Extent | null {
  const begin = block.lead ?? block.start;
  const from = lineStart(text, begin);
  if (text.slice(from, begin).trim() !== '') return null;
  const end = lineEnd(text, block.end);
  if (!quiet(text.slice(block.end, end))) return null;
  return { from, to: end < text.length ? end + 1 : end };
}

/**
 * Where a block goes in when dropped at `index` in `script`: the place in the
 * text, the indentation it takes, and how the lines are wrapped there (an
 * empty `{}` has to be opened up onto lines of its own).
 */
interface Place {
  start: number;
  end: number;
  indent: string;
  wrap: (lines: string) => string;
}

function placeFor(text: string, script: Block, index: number): Place | { error: string } {
  if (!script.holds || script.open === undefined || script.close === undefined) return { error: 'Blocks cannot be dropped there yet: it would need commas or braces added.' };
  const nl = newline(text);
  const items = script.items;
  const sharing = { error: 'The blocks there share lines with other code, so that is changed in the text.' };
  if (index < items.length) {
    const next = extentOf(text, items[index]!);
    if (!next) return sharing;
    return { start: next.from, end: next.from, indent: indentOf(text, items[index]!.start), wrap: (lines) => lines + nl };
  }
  if (items.length > 0) {
    const last = items[items.length - 1]!;
    const after = extentOf(text, last);
    if (!after) return sharing;
    const atEnd = after.to === text.length && !text.endsWith('\n');
    return { start: after.to, end: after.to, indent: indentOf(text, last.start), wrap: (lines) => (atEnd ? nl : '') + lines + nl };
  }
  // An empty script.
  if (script.open === 0 && script.close === text.length) {
    const needs = text.length > 0 && !text.endsWith('\n');
    return { start: text.length, end: text.length, indent: '', wrap: (lines) => (needs ? nl : '') + lines + nl };
  }
  const base = indentOf(text, script.anchor ?? script.start);
  const indent = base + indentUnit(text);
  const inside = text.slice(script.open, script.close);
  const closing = lineStart(text, script.close);
  if (inside.includes('\n') && closing > script.open && text.slice(closing, script.close).trim() === '') {
    // `{` and `}` already on lines of their own (perhaps with comments between): in just above the `}`.
    return { start: closing, end: closing, indent, wrap: (lines) => lines + nl };
  }
  if (inside.trim() !== '') return sharing;
  // `{}`, `{ }`, `<div></div>`, or a `case x:` with nothing under it.
  const lineFollows = text[script.close] === '\n' || text[script.close] === '\r';
  return { start: script.open, end: script.close, indent, wrap: (lines) => nl + lines + (lineFollows ? '' : nl + base) };
}

/** The lines of `chunk` (which starts at `offset` in the text) moved to `indent`, leaving the insides of `fixed` alone. */
function reindent(chunk: string, offset: number, indent: string, fixed: ReadonlyArray<readonly [number, number]>): string {
  const from = /^[ \t]*/.exec(chunk)![0];
  const body = chunk.replace(/\r?\n$/, '');
  if (from === indent) return body;
  let at = offset;
  return body
    .split('\n')
    .map((line) => {
      const here = at;
      at += line.length + 1;
      if (fixed.some(([s, e]) => s < here && here < e)) return line;
      return line.startsWith(from) ? indent + line.slice(from.length) : line;
    })
    .join('\n');
}

/** `code` (written with `\n` and no indentation) indented to `indent`, with the file's own line ends. */
function indentCode(code: string, indent: string, nl: string): string {
  return code
    .split('\n')
    .map((line) => (line.trim() ? indent + line : ''))
    .join(nl);
}

/** A block taken out, with its comments and its lines. */
export function deleteBlock(text: string, block: Block): Edit {
  const extent = extentOf(text, block);
  if (!extent) return { error: 'This block shares its line with other code, so it is deleted in the text.' };
  return { text: text.slice(0, extent.from) + text.slice(extent.to) };
}

/** A block moved to `index` in `script` (which may be the script it is in). Dropped where it already is, the text is unchanged. */
export function moveBlock(text: string, block: Block, script: Block, index: number, fixed: ReadonlyArray<readonly [number, number]>): Edit {
  const extent = extentOf(text, block);
  if (!extent) return { error: 'This block shares its line with other code, so it is moved in the text.' };
  const place = placeFor(text, script, index);
  if ('error' in place) return place;
  const inside = (pos: number) => pos > extent.from && pos < extent.to;
  if (inside(place.start) || inside(place.end)) return { error: 'A block cannot go inside itself.' };
  if (place.start === place.end && (place.start === extent.from || place.start === extent.to)) return { text };
  const moved = place.wrap(reindent(text.slice(extent.from, extent.to), extent.from, place.indent, fixed).replace(/\r$/, ''));
  if (place.start >= extent.to) return { text: text.slice(0, extent.from) + text.slice(extent.to, place.start) + moved + text.slice(place.end) };
  return { text: text.slice(0, place.start) + moved + text.slice(place.end, extent.from) + text.slice(extent.to) };
}

/** A copy of a block, put in just under it. */
export function duplicateBlock(text: string, block: Block, script: Block, fixed: ReadonlyArray<readonly [number, number]>): Edit {
  const extent = extentOf(text, block);
  if (!extent) return { error: 'This block shares its line with other code, so it is copied in the text.' };
  const index = script.items.indexOf(block);
  const place = placeFor(text, script, index + 1);
  if ('error' in place) return place;
  const copy = place.wrap(reindent(text.slice(extent.from, extent.to), extent.from, place.indent, fixed).replace(/\r$/, ''));
  return { text: text.slice(0, place.start) + copy + text.slice(place.end) };
}

/** New code (written with `\n`, unindented) put in at `index` in `script`. */
export function insertCode(text: string, script: Block, index: number, code: string): Edit {
  const place = placeFor(text, script, index);
  if ('error' in place) return place;
  return { text: text.slice(0, place.start) + place.wrap(indentCode(code, place.indent, newline(text))) + text.slice(place.end) };
}

/** Whether something can be dropped at `index` in `script`, so the screen can say so before it is let go. */
export const canDropAt = (text: string, script: Block, index: number): boolean => !('error' in placeFor(text, script, index));

/** One block's own code replaced, as typed: the blocks view then reads it again. */
export function replaceCode(text: string, block: Block, code: string): Edit {
  return { text: text.slice(0, block.start) + code + text.slice(block.end) };
}
