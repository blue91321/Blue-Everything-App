/**
 * The blocks that can be added, as Scratch's palette lists them by category
 * (2026-11-26). Each is the code it adds, written with `\n` and no
 * indentation; `insertCode` indents it to where it is dropped. No imports but
 * types, so `code-check` reads every one and asserts it reads as code.
 *
 * The placeholders are chosen to do nothing if saved untouched: an `if (true)`
 * with nothing inside, a loop over an empty list, a `while (false)`. A name
 * like `name` is a placeholder to rename in its white box.
 */
import type { Category, Holds } from './block-reader.js';

export interface Template {
  id: string;
  /** What kind of script it can go in: a statement in a function, a member of a class, a child of an element. */
  holds: Holds;
  cat: Category;
  label: string;
  code: string;
}

export const PALETTE: Template[] = [
  { id: 'if', holds: 'statements', cat: 'control', label: 'if … then', code: 'if (true) {\n}' },
  { id: 'if-else', holds: 'statements', cat: 'control', label: 'if … then … else', code: 'if (true) {\n} else {\n}' },
  { id: 'for-each', holds: 'statements', cat: 'control', label: 'for each … of', code: 'for (const item of []) {\n}' },
  { id: 'while', holds: 'statements', cat: 'control', label: 'repeat while', code: 'while (false) {\n}' },
  { id: 'try', holds: 'statements', cat: 'control', label: 'try … if that fails', code: 'try {\n} catch (error) {\n}' },
  { id: 'return', holds: 'statements', cat: 'control', label: 'give back', code: 'return;' },
  { id: 'throw', holds: 'statements', cat: 'control', label: 'stop with the error', code: "throw new Error('Something went wrong');" },
  { id: 'const', holds: 'statements', cat: 'variables', label: 'constant … =', code: 'const name = 0;' },
  { id: 'let', holds: 'statements', cat: 'variables', label: 'variable … =', code: 'let name = 0;' },
  { id: 'log', holds: 'statements', cat: 'calls', label: 'console.log', code: "console.log('Hello');" },
  { id: 'function', holds: 'statements', cat: 'functions', label: 'define', code: 'function name() {\n}' },
  { id: 'method', holds: 'members', cat: 'functions', label: 'define (in a kind of thing)', code: 'method() {\n}' },
  { id: 'property', holds: 'members', cat: 'variables', label: 'property (in a kind of thing)', code: 'property = 0;' },
  { id: 'div', holds: 'children', cat: 'looks', label: '<div> (on a screen)', code: '<div></div>' },
  { id: 'p', holds: 'children', cat: 'looks', label: '<p> text (on a screen)', code: '<p>Text</p>' },
  { id: 'button', holds: 'children', cat: 'looks', label: '<button> (on a screen)', code: '<button type="button">Press</button>' },
];

/** The palette's groups, in Scratch's order. */
export const GROUPS: Array<{ cat: Category; label: string }> = [
  { cat: 'control', label: 'Control' },
  { cat: 'variables', label: 'Variables' },
  { cat: 'calls', label: 'Calls' },
  { cat: 'functions', label: 'Functions' },
  { cat: 'looks', label: 'Screens' },
];
