/**
 * A file's code read as blocks, the way Scratch and Stencyl draw a program
 * (2026-11-26): stacks of statements that click together, C-shaped blocks
 * wrapping what an `if` or a loop runs, rounded blocks for values and
 * pointed ones for yes-or-no questions, each in its category's colour.
 *
 * **It is a way of looking at the code, never a second copy of it.** The file
 * is not rewritten to suit the blocks; the blocks are read out of the file.
 * Every block remembers exactly which characters it came from, and what lies
 * between a block's inner blocks (keywords, brackets, spacing, comments) is
 * kept as it is, so `print` puts the blocks back together into the very same
 * text, byte for byte. `code-check` asserts that over every script the
 * repository ships. That is also what makes the blocks an editor later: a
 * change made on a block is a change to its characters, spliced into the text,
 * which is then read again (`applyField` is the first such change).
 *
 * **Anything it cannot draw yet is a grey block of the code as written**, so
 * every file opens and nothing is hidden or reworded; drawing more of the
 * language is adding cases here, not changing what the file holds.
 *
 * The reading is `@babel/parser`, the parser Vite's React plugin already runs
 * on every screen at build time, so it reads TypeScript and JSX as the build
 * does. This file is loaded only with the blocks view.
 */
import { parse } from '@babel/parser';

export { canRead } from './block-languages.js';

export type Category =
  | 'control'
  | 'variables'
  | 'operators'
  | 'functions'
  | 'calls'
  | 'looks'
  | 'lists'
  | 'types'
  | 'modules'
  | 'values'
  | 'raw';

/**
 * - `hat`: a definition at the top of a file, rounded on top like Scratch's "define".
 * - `stack`: one statement, which clicks onto the one above and below.
 * - `c`: wraps one or more stacks (an `if`, a loop, a function inside something).
 * - `cap`: ends a stack (`return`, `throw`), so nothing clicks below it.
 * - `reporter`: a value, rounded. `boolean`: a yes-or-no value, pointed.
 * - `value`: a typed-in value (a string or a number), drawn as a white box.
 * - `script`: a list of statements, the inside of a C-block or the file itself.
 * - `note`: a comment, drawn as Scratch's yellow sticky note.
 * - `raw`: code not drawn as blocks yet, shown as written.
 */
export type Shape = 'hat' | 'stack' | 'c' | 'cap' | 'reporter' | 'boolean' | 'value' | 'script' | 'note' | 'raw';

/** Where a typed-in value sits in the text, and how a new one is written back. */
export interface FieldEdit {
  start: number;
  end: number;
  as: 'string' | 'number' | 'jsx-text' | 'jsx-attr' | 'name';
  /** The quote mark the string was written with. */
  quote: string;
}

export type Piece =
  /** A label on the block ("if", "then", "repeat while"). */
  | { t: 'word'; text: string }
  /** What a call calls, in bold. */
  | { t: 'callee'; text: string; edit?: FieldEdit }
  /** A variable's or a property's name; `edit` when it is the place the name is given, and can be renamed there. */
  | { t: 'name'; text: string; edit?: FieldEdit }
  /** A TypeScript type, which says what kind of value goes somewhere. */
  | { t: 'type'; text: string }
  /** A short piece of code shown as written (a parameter list, a pattern). */
  | { t: 'code'; text: string }
  /** A value typed in; `edit` says how to change it, null when it cannot be. */
  | { t: 'field'; text: string; edit: FieldEdit | null }
  /** A block inside this one. */
  | { t: 'slot'; block: Block };

export interface Arm {
  head: Piece[];
  /** The stack this part of the C-block runs, or null for a header alone. */
  body: Block | null;
}

export interface Note {
  text: string;
  line: number;
  /** A comment at the end of a statement's own line is drawn after it, not above. */
  after: boolean;
}

/** What a script may hold, so a block is only ever dropped where its kind of code can go. */
export type Holds = 'statements' | 'members' | 'children';

export interface Block {
  shape: Shape;
  cat: Category;
  start: number;
  end: number;
  line: number;
  endLine: number;
  head: Piece[];
  /** A C-block's parts, each a header and what it wraps. */
  arms: Arm[];
  /** Drawn under a C-block's last arm (a do-while's condition). */
  foot: Piece[];
  /** A script's statements, in order. */
  items: Block[];
  /** Comments just above this block (or, `after`, on its line). */
  notes: Note[];
  /** A script's comments after its last statement. */
  tail: Note[];
  /** Too big to sit inline: drawn on a line of its own inside its parent. */
  tall: boolean;
  /** Every block directly inside this one, in the order they appear in the text. */
  kids: Block[];
  /**
   * A script: what can be dropped into it, or null when nothing can (a body
   * written without braces, where a second statement would need them; an
   * object's properties, which need commas).
   */
  holds?: Holds | null;
  /** A script: where its inside begins and ends (just after the `{`, at the `}`). */
  open?: number;
  close?: number;
  /** A script: a place on the line whose indentation its opener has (the `{`, the element), from which its blocks are indented. */
  anchor?: number;
  /** Where the comments above this block begin, when it has any: moving or deleting it takes them too. */
  lead?: number;
}

export interface Reading {
  root: Block;
  /** The parser's complaint, when the file does not read as code: the file is then one grey block. */
  problem: string | null;
  /** Strings and templates over several lines, whose lines are their contents: moving a block never re-indents inside them. */
  fixed: Array<[number, number]>;
}

type AstNode = { type: string; start: number; end: number; loc: { start: { line: number }; end: { line: number } } } & Record<string, any>;
interface Comment {
  type: 'CommentBlock' | 'CommentLine';
  value: string;
  start: number;
  end: number;
  loc: { start: { line: number }; end: { line: number } };
}

function pluginsFor(language: string): ('typescript' | 'jsx')[] {
  if (language === 'tsx') return ['typescript', 'jsx'];
  // A `.ts` file may write `<T>value`, which JSX would read as an element.
  if (language === 'ts' || language === 'mts' || language === 'cts') return ['typescript'];
  return ['jsx'];
}

/* ==== 1. Reading ==== */

class Reader {
  private lineStarts: number[] = [0];
  private comments: Comment[];
  readonly fixed: Array<[number, number]> = [];

  constructor(
    readonly text: string,
    comments: Comment[]
  ) {
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) this.lineStarts.push(i + 1);
    this.comments = comments;
  }

  lineOf(pos: number): number {
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineStarts[mid]! <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }

  src(node: { start: number; end: number }): string {
    return this.text.slice(node.start, node.end);
  }

  /** On one line, as a label: newlines and runs of spaces become one space. */
  flat(node: { start: number; end: number }): string {
    return this.src(node).replace(/\s+/g, ' ').trim();
  }

  make(shape: Shape, cat: Category, range: { start: number; end: number }, head: Piece[] = [], more: Partial<Block> = {}): Block {
    const block: Block = {
      shape,
      cat,
      start: range.start,
      end: range.end,
      line: this.lineOf(range.start),
      endLine: this.lineOf(Math.max(range.start, range.end - 1)),
      head,
      arms: [],
      foot: [],
      items: [],
      notes: [],
      tail: [],
      tall: false,
      kids: [],
      ...more,
    };
    return finish(block);
  }

  raw(node: { start: number; end: number }): Block {
    return this.make('raw', 'raw', node, [{ t: 'code', text: this.src(node) }]);
  }

  /** Comments between two places, as notes. */
  notesBetween(from: number, to: number): Comment[] {
    // The comments are in order, so the first at or after `from` is found by halving.
    let lo = 0;
    let hi = this.comments.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.comments[mid]!.start < from) lo = mid + 1;
      else hi = mid;
    }
    const out: Comment[] = [];
    for (let i = lo; i < this.comments.length && this.comments[i]!.end <= to; i++) out.push(this.comments[i]!);
    return out;
  }

  /** A list of statements (or members, or children) as a stack, with the comments between them as notes. */
  script(nodes: AstNode[], start: number, end: number, each: (node: AstNode) => Block | null, inside: { holds: Holds; open: number; close: number; anchor: number } | null = null): Block {
    const items: Block[] = [];
    let cursor = start;
    let previous: Block | null = null;
    for (const node of nodes) {
      const block = each(node);
      if (!block) continue;
      for (const comment of this.notesBetween(cursor, block.start)) {
        const note = toNote(comment);
        if (previous && comment.loc.start.line === previous.endLine) previous.notes.push({ ...note, after: true });
        else {
          block.notes.push(note);
          block.lead = Math.min(block.lead ?? comment.start, comment.start);
        }
      }
      block.notes = mergeNotes(block.notes);
      items.push(block);
      cursor = block.end;
      previous = block;
    }
    const tail: Note[] = [];
    for (const comment of this.notesBetween(cursor, end)) {
      const note = toNote(comment);
      if (previous && comment.loc.start.line === previous.endLine) previous.notes.push({ ...note, after: true });
      else tail.push(note);
    }
    if (previous) previous.notes = mergeNotes(previous.notes);
    return this.make('script', 'raw', { start, end }, [], { items, tail: mergeNotes(tail), holds: inside?.holds ?? null, open: inside?.open, close: inside?.close, anchor: inside?.anchor });
  }

  /** What a statement runs: a `{ }` body, or the single statement written without braces. */
  body(node: AstNode): Block {
    if (node.type === 'BlockStatement') return this.script(node.body, node.start, node.end, (n) => this.statement(n, false), this.braces(node, 'statements'));
    return this.script([node], node.start, node.end, (n) => this.statement(n, false));
  }

  /** The inside of a `{ }`. */
  braces(node: { start: number; end: number }, holds: Holds) {
    return { holds, open: node.start + 1, close: node.end - 1, anchor: node.start };
  }

  /* ==== 2. Statements ==== */

  statement(node: AstNode, top: boolean): Block {
    try {
      return this.statementOf(node, top);
    } catch {
      // A shape of node this file has not met, read wrongly: it is shown as written rather than not at all.
      return this.raw(node);
    }
  }

  private statementOf(node: AstNode, top: boolean): Block {
    switch (node.type) {
      case 'ExpressionStatement': {
        const block = this.expression(node.expression);
        if (block.shape === 'raw') return { ...block, start: node.start, end: node.end };
        return finish({ ...block, shape: 'stack', start: node.start, end: node.end, tall: false });
      }
      case 'VariableDeclaration':
        return this.declaration(node, top);
      case 'FunctionDeclaration':
        return this.definition(node, node, node.id ? node.id.name : 'function', top, node.id);
      case 'ClassDeclaration':
        return this.classOf(node, top);
      case 'IfStatement': {
        const arms: Arm[] = [];
        let at: AstNode | null = node;
        let first = true;
        while (at) {
          arms.push({ head: [{ t: 'word', text: first ? 'if' : 'else if' }, this.slot(at.test), { t: 'word', text: 'then' }], body: this.body(at.consequent) });
          first = false;
          const next: AstNode | null = at.alternate;
          if (next && next.type === 'IfStatement') at = next;
          else {
            if (next) arms.push({ head: [{ t: 'word', text: 'else' }], body: this.body(next) });
            at = null;
          }
        }
        return this.make('c', 'control', node, [], { arms });
      }
      case 'ForStatement': {
        const head: Piece[] = [{ t: 'word', text: 'repeat: start with' }];
        if (node.init) head.push(this.slot(node.init));
        if (node.test) head.push({ t: 'word', text: 'while' }, this.slot(node.test));
        if (node.update) head.push({ t: 'word', text: 'then each time' }, this.slot(node.update));
        return this.make('c', 'control', node, [], { arms: [{ head, body: this.body(node.body) }] });
      }
      case 'ForOfStatement':
      case 'ForInStatement': {
        const left = node.left.type === 'VariableDeclaration' ? node.left.declarations[0].id : node.left;
        const head: Piece[] = [
          { t: 'word', text: node.type === 'ForInStatement' ? 'for each key' : node.await ? 'for each, waiting for each,' : 'for each' },
          ...this.pattern(left),
          { t: 'word', text: node.type === 'ForInStatement' ? 'in' : 'of' },
          this.slot(node.right),
        ];
        return this.make('c', 'control', node, [], { arms: [{ head, body: this.body(node.body) }] });
      }
      case 'WhileStatement':
        return this.make('c', 'control', node, [], { arms: [{ head: [{ t: 'word', text: 'repeat while' }, this.slot(node.test)], body: this.body(node.body) }] });
      case 'DoWhileStatement':
        return this.make('c', 'control', node, [], {
          arms: [{ head: [{ t: 'word', text: 'repeat' }], body: this.body(node.body) }],
          foot: [{ t: 'word', text: 'again while' }, this.slot(node.test)],
        });
      case 'ReturnStatement':
        return this.make('cap', 'control', node, node.argument ? [{ t: 'word', text: 'give back' }, this.slot(node.argument)] : [{ t: 'word', text: 'stop here' }]);
      case 'ThrowStatement':
        return this.make('cap', 'control', node, [{ t: 'word', text: 'stop with the error' }, this.slot(node.argument)]);
      case 'BreakStatement':
        return this.make('cap', 'control', node, [{ t: 'word', text: node.label ? `leave ${node.label.name}` : 'leave the loop' }]);
      case 'ContinueStatement':
        return this.make('cap', 'control', node, [{ t: 'word', text: node.label ? `next go round ${node.label.name}` : 'next go round' }]);
      case 'TryStatement': {
        const arms: Arm[] = [{ head: [{ t: 'word', text: 'try' }], body: this.body(node.block) }];
        if (node.handler) {
          const head: Piece[] = [{ t: 'word', text: 'if that fails' }];
          if (node.handler.param) head.push({ t: 'word', text: 'with' }, ...this.pattern(node.handler.param));
          arms.push({ head, body: this.body(node.handler.body) });
        }
        if (node.finalizer) arms.push({ head: [{ t: 'word', text: 'and either way' }], body: this.body(node.finalizer) });
        return this.make('c', 'control', node, [], { arms });
      }
      case 'SwitchStatement': {
        const arms: Arm[] = [{ head: [{ t: 'word', text: 'depending on' }, this.slot(node.discriminant)], body: null }];
        for (const kase of node.cases as AstNode[]) {
          const head: Piece[] = kase.test ? [{ t: 'word', text: 'when it is' }, this.slot(kase.test)] : [{ t: 'word', text: 'otherwise' }];
          const from = kase.test ? kase.test.end : kase.start;
          const colon = this.text.indexOf(':', from) + 1;
          arms.push({ head, body: this.script(kase.consequent, from, kase.end, (n) => this.statement(n, false), { holds: 'statements', open: colon, close: kase.end, anchor: kase.start }) });
        }
        return this.make('c', 'control', node, [], { arms });
      }
      case 'BlockStatement':
        return this.make('c', 'control', node, [], { arms: [{ head: [{ t: 'word', text: 'together' }], body: this.body(node) }] });
      case 'ImportDeclaration':
        return this.importOf(node);
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration': {
        const inner: AstNode | null = node.declaration ?? null;
        const label = node.type === 'ExportDefaultDeclaration' ? 'export as the main thing' : 'export';
        if (inner && (/Declaration$/.test(inner.type) || inner.type === 'TSDeclareFunction')) {
          const block = this.statement(inner, top);
          return finish(prefix({ ...block, start: node.start, end: node.end, line: this.lineOf(node.start) }, label));
        }
        if (inner) return this.make('stack', 'modules', node, [{ t: 'word', text: label }, this.slot(inner)]);
        return this.exportList(node);
      }
      case 'ExportAllDeclaration':
        return this.make('stack', 'modules', node, [{ t: 'word', text: 'export everything from' }, this.stringField(node.source)]);
      case 'TSInterfaceDeclaration': {
        const head: Piece[] = [{ t: 'word', text: 'shape' }, { t: 'name', text: node.id.name }];
        if (node.typeParameters) head.push({ t: 'type', text: this.flat(node.typeParameters) });
        if (node.extends?.length) head.push({ t: 'word', text: 'like' }, ...(node.extends as AstNode[]).map((e): Piece => ({ t: 'type', text: this.flat(e) })));
        const body = node.body as AstNode;
        return this.make(top ? 'hat' : 'c', 'types', node, [], { arms: [{ head, body: this.members(body.body, body.start, body.end) }] });
      }
      case 'TSTypeAliasDeclaration': {
        const head: Piece[] = [{ t: 'word', text: 'type' }, { t: 'name', text: node.id.name }];
        if (node.typeParameters) head.push({ t: 'type', text: this.flat(node.typeParameters) });
        const type = node.typeAnnotation as AstNode;
        if (type.type === 'TSTypeLiteral') {
          return this.make(top ? 'hat' : 'c', 'types', node, [], { arms: [{ head: [...head, { t: 'word', text: 'is a shape' }], body: this.members(type.members, type.start, type.end) }] });
        }
        return this.make('stack', 'types', node, [...head, { t: 'word', text: 'is' }, { t: 'type', text: this.flat(type) }]);
      }
      case 'TSEnumDeclaration': {
        const members: AstNode[] = node.members ?? node.body?.members ?? [];
        const body = this.script(members, node.id.end, node.end, (m) =>
          this.make('stack', 'types', m, m.initializer ? [{ t: 'name', text: this.flat(m.id) }, { t: 'word', text: '=' }, this.slot(m.initializer)] : [{ t: 'name', text: this.flat(m.id) }])
        );
        return this.make('c', 'types', node, [], { arms: [{ head: [{ t: 'word', text: 'choices' }, { t: 'name', text: node.id.name }], body }] });
      }
      case 'TSModuleDeclaration': {
        if (node.body?.type !== 'TSModuleBlock') return this.raw(node);
        const label = node.global || node.id?.type === 'Identifier' && node.id.name === 'global' ? 'add to what every file knows' : `inside ${this.flat(node.id)}`;
        return this.make('c', 'types', node, [], {
          arms: [{ head: [{ t: 'word', text: label }], body: this.script(node.body.body, node.body.start, node.body.end, (n) => this.statement(n, false), this.braces(node.body, 'statements')) }],
        });
      }
      case 'TSDeclareFunction':
        return this.make('stack', 'types', node, [{ t: 'word', text: 'a function' }, { t: 'name', text: node.id?.name ?? '' }, { t: 'word', text: 'can be called as' }, { t: 'type', text: this.flat({ start: node.id?.end ?? node.start, end: node.end }) }]);
      case 'EmptyStatement':
        return this.make('stack', 'raw', node, [{ t: 'word', text: 'nothing' }]);
      default:
        return this.raw(node);
    }
  }

  private declaration(node: AstNode, top: boolean): Block {
    const declarators = node.declarations as AstNode[];
    const only = declarators.length === 1 ? declarators[0]! : null;
    const init: AstNode | null = only?.init ?? null;
    if (only && init && only.id.type === 'Identifier' && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')) {
      return this.definition(node, init, only.id.name, top, only.id);
    }
    const kindWord = node.kind === 'const' ? 'constant' : node.kind === 'let' || node.kind === 'var' ? 'variable' : node.kind;
    const head: Piece[] = [{ t: 'word', text: node.declare ? `declared ${kindWord}` : kindWord }];
    declarators.forEach((d, i) => {
      if (i > 0) head.push({ t: 'word', text: 'and' });
      head.push(...this.pattern(d.id));
      if (d.init) head.push({ t: 'word', text: '=' }, this.slot(d.init));
    });
    return this.make('stack', 'variables', node, head);
  }

  /** A function: Scratch's "define" block, with what it runs under it. */
  private definition(range: AstNode, fn: AstNode, name: string, top: boolean, id: AstNode | null = null): Block {
    const callee: Piece = fn.generator || !id ? { t: 'callee', text: fn.generator ? `${name}*` : name } : { t: 'callee', text: name, edit: this.nameEdit(id) };
    const head: Piece[] = [{ t: 'word', text: fn.async ? 'define, waiting inside,' : 'define' }, callee];
    if (fn.typeParameters) head.push({ t: 'type', text: this.flat(fn.typeParameters) });
    head.push(...this.params(fn.params));
    if (fn.returnType) head.push({ t: 'word', text: 'gives' }, { t: 'type', text: this.flat(fn.returnType.typeAnnotation) });
    const shape: Shape = top ? 'hat' : 'c';
    if (fn.body.type === 'BlockStatement') return this.make(shape, 'functions', range, [], { arms: [{ head, body: this.body(fn.body) }] });
    return this.make(shape, 'functions', range, [], { arms: [{ head: [...head, { t: 'word', text: 'gives back' }, this.slot(fn.body)], body: null }] });
  }

  private params(params: AstNode[]): Piece[] {
    if (params.length === 0) return [];
    const out: Piece[] = [{ t: 'word', text: 'with' }];
    for (const param of params) out.push(...this.pattern(param));
    return out;
  }

  /** A name being given a value (a parameter, a declared variable, a destructured pattern), with its type. */
  pattern(node: AstNode): Piece[] {
    const type: AstNode | null = node.typeAnnotation?.typeAnnotation ?? null;
    const written = type ? this.text.slice(node.start, node.typeAnnotation.start).replace(/\s+/g, ' ').trim() : this.flat(node);
    const name: Piece =
      node.type === 'Identifier'
        ? { t: 'name', text: `${node.name}${node.optional ? '?' : ''}`, edit: node.optional ? undefined : this.nameEdit(node) }
        : { t: 'name', text: written };
    return type ? [name, { t: 'type', text: this.flat(type) }] : [name];
  }

  /** Where an identifier's own name is written (in Babel an identifier's range also covers its type). */
  nameEdit(id: AstNode): FieldEdit {
    return { start: id.start, end: id.start + (id.name as string).length, as: 'name', quote: '' };
  }

  private classOf(node: AstNode, top: boolean): Block {
    const head: Piece[] = [{ t: 'word', text: node.abstract ? 'kind of thing, never made directly,' : 'kind of thing' }];
    if (node.id) head.push({ t: 'callee', text: node.id.name, edit: this.nameEdit(node.id) });
    if (node.superClass) head.push({ t: 'word', text: 'based on' }, this.slot(node.superClass));
    if (node.implements?.length) head.push({ t: 'word', text: 'and like' }, ...(node.implements as AstNode[]).map((e): Piece => ({ t: 'type', text: this.flat(e) })));
    const body = node.body as AstNode;
    const members = this.script(body.body, body.start, body.end, (m) => this.member(m), this.braces(body, 'members'));
    return this.make(top ? 'hat' : 'c', 'functions', node, [], { arms: [{ head, body: members }] });
  }

  private member(node: AstNode): Block {
    try {
      const marks = [node.static ? 'shared' : '', node.accessibility ?? '', node.readonly ? 'fixed' : ''].filter(Boolean);
      const key = node.computed ? `[${this.flat(node.key)}]` : this.flat(node.key);
      if (node.type === 'ClassMethod' || node.type === 'ClassPrivateMethod' || node.type === 'TSDeclareMethod') {
        const name = node.kind === 'constructor' ? 'when one is made' : node.kind === 'get' ? `get ${key}` : node.kind === 'set' ? `set ${key}` : key;
        if (node.type === 'TSDeclareMethod' || !node.body) return this.make('stack', 'types', node, [{ t: 'word', text: 'a method' }, { t: 'code', text: this.flat(node) }]);
        const block = this.definition(node, node, name, false);
        return marks.length ? finish(prefix(block, marks.join(' '))) : block;
      }
      if (node.type === 'ClassProperty' || node.type === 'ClassPrivateProperty' || node.type === 'ClassAccessorProperty') {
        const type = node.typeAnnotation?.typeAnnotation;
        const head: Piece[] = [{ t: 'word', text: [...marks, 'property'].join(' ') }, { t: 'name', text: type ? `${key}${node.optional ? '?' : ''}: ${this.flat(type)}` : key }];
        if (node.value) head.push({ t: 'word', text: '=' }, this.slot(node.value));
        return this.make('stack', 'variables', node, head);
      }
      if (node.type === 'StaticBlock') {
        return this.make('c', 'functions', node, [], { arms: [{ head: [{ t: 'word', text: 'when the kind is set up' }], body: this.script(node.body, node.start, node.end, (n) => this.statement(n, false)) }] });
      }
      return this.raw(node);
    } catch {
      return this.raw(node);
    }
  }

  /** An interface's or a type's members, one row each. */
  private members(members: AstNode[], start: number, end: number): Block {
    return this.script(members, start, end, (m) => this.make('stack', 'types', m, [{ t: 'code', text: this.flat(m).replace(/[;,]$/, '') }]));
  }

  private importOf(node: AstNode): Block {
    const specifiers = node.specifiers as AstNode[];
    const typeOnly = node.importKind === 'type';
    if (specifiers.length === 0) return this.make('stack', 'modules', node, [{ t: 'word', text: 'load' }, this.stringField(node.source)]);
    const names = specifiers.map((s) => {
      if (s.type === 'ImportDefaultSpecifier') return s.local.name as string;
      if (s.type === 'ImportNamespaceSpecifier') return `everything as ${s.local.name}`;
      const imported = s.imported.type === 'Identifier' ? s.imported.name : s.imported.value;
      const shown = imported === s.local.name ? imported : `${imported} as ${s.local.name}`;
      return s.importKind === 'type' ? `type ${shown}` : shown;
    });
    return this.make('stack', 'modules', node, [
      { t: 'word', text: typeOnly ? 'use the types' : 'use' },
      ...names.map((text): Piece => ({ t: 'name', text })),
      { t: 'word', text: 'from' },
      this.stringField(node.source),
    ]);
  }

  private exportList(node: AstNode): Block {
    const names = (node.specifiers as AstNode[]).map((s) => {
      const local = this.flat(s.local ?? s.exported);
      const exported = this.flat(s.exported);
      return local === exported ? local : `${local} as ${exported}`;
    });
    const head: Piece[] = [{ t: 'word', text: node.exportKind === 'type' ? 'export the types' : 'export' }, ...names.map((text): Piece => ({ t: 'name', text }))];
    if (node.source) head.push({ t: 'word', text: 'from' }, this.stringField(node.source));
    return this.make('stack', 'modules', node, head);
  }

  /* ==== 3. Values ==== */

  slot(node: AstNode): Piece {
    return { t: 'slot', block: node.type === 'VariableDeclaration' ? this.statement(node, false) : this.expression(node) };
  }

  expression(node: AstNode): Block {
    try {
      return this.expressionOf(node);
    } catch {
      return this.raw(node);
    }
  }

  private stringField(node: AstNode, jsx = false): Piece {
    return { t: 'field', text: node.value, edit: { start: node.start, end: node.end, as: jsx ? 'jsx-attr' : 'string', quote: this.text[node.start] ?? '"' } };
  }

  /** `a.b.c`, `this.x`, `import.meta.env`: a name written with dots, read as one name. */
  private dotted(node: AstNode): string | null {
    if (node.type === 'Identifier') return node.name;
    if (node.type === 'ThisExpression') return 'this';
    if (node.type === 'Super') return 'super';
    if (node.type === 'MetaProperty') return this.flat(node);
    if ((node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') && !node.computed) {
      const object = this.dotted(node.object);
      const property = node.property.type === 'PrivateName' ? `#${node.property.id.name}` : node.property.name;
      if (object === null || typeof property !== 'string') return null;
      return `${object}${node.optional ? '?.' : '.'}${property}`;
    }
    return null;
  }

  private expressionOf(node: AstNode): Block {
    switch (node.type) {
      case 'Identifier':
        return this.make('reporter', node.name === 'undefined' ? 'values' : 'variables', node, [{ t: 'name', text: node.name }]);
      case 'ThisExpression':
      case 'Super':
      case 'MetaProperty':
        return this.make('reporter', 'variables', node, [{ t: 'name', text: this.flat(node) }]);
      case 'StringLiteral':
        if (this.src(node).includes('\n')) this.fixed.push([node.start, node.end]);
        return this.make('value', 'values', node, [this.stringField(node)]);
      case 'NumericLiteral':
      case 'BigIntLiteral':
        return this.make('value', 'values', node, [{ t: 'field', text: this.src(node), edit: node.type === 'NumericLiteral' ? { start: node.start, end: node.end, as: 'number', quote: '' } : null }]);
      case 'RegExpLiteral':
        return this.make('reporter', 'operators', node, [{ t: 'word', text: 'pattern' }, { t: 'code', text: this.src(node) }]);
      case 'TaggedTemplateExpression':
        return this.make('reporter', 'calls', node, [{ t: 'callee', text: this.dotted(node.tag) ?? this.flat(node.tag) }, ...(node.typeParameters ? [{ t: 'type', text: this.flat(node.typeParameters) } as Piece] : []), this.slot(node.quasi)]);
      case 'BooleanLiteral':
        return this.make('boolean', 'operators', node, [{ t: 'word', text: node.value ? 'true' : 'false' }]);
      case 'NullLiteral':
        return this.make('reporter', 'values', node, [{ t: 'word', text: 'nothing (null)' }]);
      case 'TemplateLiteral': {
        if (this.src(node).includes('\n')) this.fixed.push([node.start, node.end]);
        const quasis = node.quasis as AstNode[];
        if (node.expressions.length === 0) return this.make('value', 'values', node, [{ t: 'field', text: quasis[0]?.value.cooked ?? '', edit: null }]);
        const head: Piece[] = [{ t: 'word', text: 'join' }];
        quasis.forEach((q, i) => {
          if (q.value.cooked) head.push({ t: 'field', text: q.value.cooked, edit: null });
          const e = node.expressions[i];
          if (e) head.push(this.slot(e));
        });
        return this.make('reporter', 'operators', node, head);
      }
      case 'BinaryExpression': {
        const compare = ['==', '===', '!=', '!==', '<', '>', '<=', '>=', 'instanceof', 'in'].includes(node.operator);
        const word = OPERATOR_WORDS[node.operator] ?? node.operator;
        return this.make(compare ? 'boolean' : 'reporter', 'operators', node, [this.slot(node.left), { t: 'word', text: word }, this.slot(node.right)]);
      }
      case 'LogicalExpression': {
        if (node.operator === '&&' && (node.right.type === 'JSXElement' || node.right.type === 'JSXFragment')) {
          return this.make('reporter', 'looks', node, [{ t: 'word', text: 'only if' }, this.slot(node.left), { t: 'word', text: 'show' }, this.slot(node.right)]);
        }
        const word = node.operator === '&&' ? 'and' : node.operator === '||' ? 'or' : 'or, if that is missing,';
        return this.make(node.operator === '??' ? 'reporter' : 'boolean', 'operators', node, [this.slot(node.left), { t: 'word', text: word }, this.slot(node.right)]);
      }
      case 'UnaryExpression': {
        if (node.operator === '!') return this.make('boolean', 'operators', node, [{ t: 'word', text: 'not' }, this.slot(node.argument)]);
        const word = node.operator === 'typeof' ? 'what type is' : node.operator === 'void' ? 'ignore' : node.operator === 'delete' ? 'delete' : node.operator;
        return this.make('reporter', 'operators', node, [{ t: 'word', text: word }, this.slot(node.argument)]);
      }
      case 'UpdateExpression':
        return this.make('reporter', 'variables', node, [
          { t: 'word', text: 'change' },
          this.target(node.argument),
          { t: 'word', text: node.operator === '++' ? 'by 1' : 'by -1' },
        ]);
      case 'AssignmentExpression': {
        const value = this.slot(node.right);
        const target = this.target(node.left);
        switch (node.operator) {
          case '=':
            return this.make('reporter', 'variables', node, [{ t: 'word', text: 'set' }, target, { t: 'word', text: 'to' }, value]);
          case '+=':
            return this.make('reporter', 'variables', node, [{ t: 'word', text: 'change' }, target, { t: 'word', text: 'by' }, value]);
          case '-=':
            return this.make('reporter', 'variables', node, [{ t: 'word', text: 'take' }, value, { t: 'word', text: 'off' }, target]);
          case '??=':
            return this.make('reporter', 'variables', node, [{ t: 'word', text: 'if' }, target, { t: 'word', text: 'is missing, set it to' }, value]);
          case '||=':
            return this.make('reporter', 'variables', node, [{ t: 'word', text: 'if' }, target, { t: 'word', text: 'is empty, set it to' }, value]);
          default:
            return this.make('reporter', 'variables', node, [{ t: 'word', text: 'set' }, target, { t: 'word', text: node.operator }, value]);
        }
      }
      case 'ConditionalExpression':
        return this.make('reporter', 'operators', node, [
          { t: 'word', text: 'if' },
          this.slot(node.test),
          { t: 'word', text: 'then' },
          this.slot(node.consequent),
          { t: 'word', text: 'else' },
          this.slot(node.alternate),
        ]);
      case 'CallExpression':
      case 'OptionalCallExpression':
      case 'NewExpression':
        return this.call(node);
      case 'MemberExpression':
      case 'OptionalMemberExpression': {
        const dotted = this.dotted(node);
        if (dotted !== null) return this.make('reporter', 'variables', node, [{ t: 'name', text: dotted }]);
        if (node.computed) return this.make('reporter', 'lists', node, [{ t: 'word', text: 'item' }, this.slot(node.property), { t: 'word', text: node.optional ? 'of, if there is one,' : 'of' }, this.slot(node.object)]);
        const property = node.property.type === 'PrivateName' ? `#${node.property.id.name}` : this.flat(node.property);
        return this.make('reporter', 'variables', node, [this.slot(node.object), { t: 'word', text: `${node.optional ? '?.' : '.'}${property}` }]);
      }
      case 'ArrowFunctionExpression':
      case 'FunctionExpression': {
        const head: Piece[] = [{ t: 'word', text: node.async ? 'a function, waiting inside,' : 'a function' }];
        if (node.id) head.push({ t: 'callee', text: node.id.name });
        if (node.typeParameters) head.push({ t: 'type', text: this.flat(node.typeParameters) });
        head.push(...this.params(node.params));
        if (node.returnType) head.push({ t: 'word', text: 'gives' }, { t: 'type', text: this.flat(node.returnType.typeAnnotation) });
        if (node.body.type === 'BlockStatement') {
          return this.make('c', 'functions', node, [], { arms: [{ head, body: this.body(node.body) }], tall: true });
        }
        const body = this.slot(node.body);
        return this.make('reporter', 'functions', node, [...head, { t: 'word', text: 'gives back' }, body], { tall: body.t === 'slot' && body.block.tall });
      }
      case 'ObjectExpression':
        return this.objectOf(node);
      case 'ArrayExpression': {
        const elements = (node.elements as (AstNode | null)[]).filter((e): e is AstNode => e !== null);
        if (elements.length === 0) return this.make('reporter', 'lists', node, [{ t: 'word', text: 'empty list' }]);
        if (this.fitsInline(node) && elements.every((e) => !this.expression(e).tall)) {
          return this.make('reporter', 'lists', node, [{ t: 'word', text: 'list' }, ...elements.map((e) => this.slot(e))]);
        }
        return this.make('c', 'lists', node, [], { arms: [{ head: [{ t: 'word', text: 'list' }], body: this.script(elements, node.start, node.end, (e) => this.expression(e)) }], tall: true });
      }
      case 'SpreadElement':
        return this.make('reporter', 'lists', node, [{ t: 'word', text: 'everything in' }, this.slot(node.argument)]);
      case 'AwaitExpression':
        return this.make('reporter', 'control', node, [{ t: 'word', text: 'wait for' }, this.slot(node.argument)]);
      case 'YieldExpression':
        return this.make('reporter', 'control', node, node.argument ? [{ t: 'word', text: node.delegate ? 'hand out everything in' : 'hand out' }, this.slot(node.argument)] : [{ t: 'word', text: 'pause here' }]);
      case 'SequenceExpression':
        return this.make('reporter', 'operators', node, (node.expressions as AstNode[]).flatMap((e, i): Piece[] => (i ? [{ t: 'word', text: 'then' }, this.slot(e)] : [{ t: 'word', text: 'do' }, this.slot(e)])));
      case 'TSAsExpression':
      case 'TSSatisfiesExpression': {
        const type = this.flat(node.typeAnnotation);
        const word = node.type === 'TSSatisfiesExpression' ? 'fitting' : type === 'const' ? 'as it is, fixed' : 'treated as';
        return this.make('reporter', 'types', node, type === 'const' ? [this.slot(node.expression), { t: 'word', text: word }] : [this.slot(node.expression), { t: 'word', text: word }, { t: 'type', text: type }]);
      }
      case 'TSNonNullExpression':
        return this.make('reporter', 'types', node, [this.slot(node.expression), { t: 'word', text: '(surely there)' }]);
      case 'ClassExpression':
        return { ...this.classOf(node, false), tall: true };
      case 'JSXElement':
      case 'JSXFragment':
        return this.element(node);
      default:
        return this.raw(node);
    }
  }

  /** Where an assignment writes: a name when it is one, else the expression as a block. */
  private target(node: AstNode): Piece {
    const dotted = this.dotted(node);
    if (dotted !== null) return { t: 'name', text: dotted };
    if (node.type === 'ObjectPattern' || node.type === 'ArrayPattern') return { t: 'name', text: this.flat(node) };
    return this.slot(node);
  }

  private call(node: AstNode): Block {
    const callee = node.callee as AstNode;
    const head: Piece[] = [];
    if (node.type === 'NewExpression') head.push({ t: 'word', text: 'make a new' });
    if (callee.type === 'Import') head.push({ t: 'word', text: 'load the file' });
    else {
      const dotted = this.dotted(callee);
      if (dotted !== null) head.push({ t: 'callee', text: dotted });
      else if ((callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') && !callee.computed) {
        const property = callee.property.type === 'PrivateName' ? `#${callee.property.id.name}` : this.flat(callee.property);
        head.push(this.slot(callee.object), { t: 'callee', text: `${callee.optional ? '?.' : '.'}${property}` });
      } else head.push({ t: 'word', text: 'call' }, this.slot(callee));
    }
    const typeArgs = node.typeParameters ?? node.typeArguments;
    if (typeArgs) head.push({ t: 'type', text: this.flat(typeArgs) });
    if (node.optional) head.push({ t: 'word', text: 'if it is there' });
    for (const argument of node.arguments as AstNode[]) head.push(this.slot(argument));
    return this.make('reporter', node.type === 'NewExpression' ? 'functions' : 'calls', node, head);
  }

  private fitsInline(node: AstNode): boolean {
    const source = this.src(node);
    return source.length <= 70 && !source.includes('\n');
  }

  private objectOf(node: AstNode): Block {
    const properties = node.properties as AstNode[];
    if (properties.length === 0) return this.make('reporter', 'lists', node, [{ t: 'word', text: 'empty object' }]);
    const row = (p: AstNode): Block => {
      try {
        if (p.type === 'SpreadElement') return this.make('stack', 'lists', p, [{ t: 'word', text: 'everything in' }, this.slot(p.argument)]);
        const key: Piece = p.computed ? this.slot(p.key) : { t: 'name', text: p.key.type === 'StringLiteral' ? p.key.value : this.flat(p.key) };
        if (p.type === 'ObjectMethod') {
          const name = p.computed ? this.flat(p.key) : key.t === 'name' ? key.text : 'method';
          return this.definition(p, p, p.kind === 'get' ? `get ${name}` : p.kind === 'set' ? `set ${name}` : name, false);
        }
        if (p.shorthand) return this.make('stack', 'lists', p, [key]);
        return this.make('stack', 'lists', p, [key, { t: 'word', text: ':' }, this.slot(p.value)]);
      } catch {
        return this.raw(p);
      }
    };
    if (this.fitsInline(node) && properties.length <= 3) {
      const rows = properties.map(row);
      if (rows.every((r) => !r.tall && r.shape !== 'c')) {
        const head: Piece[] = [{ t: 'word', text: 'object' }];
        for (const r of rows) head.push(...r.head);
        return this.make('reporter', 'lists', node, head);
      }
    }
    return this.make('c', 'lists', node, [], { arms: [{ head: [{ t: 'word', text: 'object' }], body: this.script(properties, node.start, node.end, row) }], tall: true });
  }

  /* ==== 4. JSX: what a screen draws ==== */

  private element(node: AstNode): Block {
    const opening = node.type === 'JSXFragment' ? null : (node.openingElement as AstNode);
    const head: Piece[] = [{ t: 'callee', text: opening ? `<${this.flat(opening.name)}>` : '<> group' }];
    if (opening?.typeArguments ?? opening?.typeParameters) head.push({ t: 'type', text: this.flat(opening.typeArguments ?? opening.typeParameters) });
    for (const attribute of (opening?.attributes ?? []) as AstNode[]) {
      if (attribute.type === 'JSXSpreadAttribute') {
        head.push({ t: 'word', text: 'everything in' }, this.slot(attribute.argument));
        continue;
      }
      head.push({ t: 'name', text: this.flat(attribute.name) });
      const value = attribute.value as AstNode | null;
      if (!value) continue;
      head.push({ t: 'word', text: '=' });
      if (value.type === 'StringLiteral') head.push(this.stringField(value, true));
      else if (value.type === 'JSXExpressionContainer') {
        if (value.expression.type !== 'JSXEmptyExpression') head.push(this.slot(value.expression));
      } else head.push(this.slot(value));
    }
    const children = (node.children as AstNode[]).filter((c) => !(c.type === 'JSXText' && c.value.trim() === ''));
    if (children.length === 0) return this.make('stack', 'looks', node, head, { tall: head.length > 7 });
    const from = opening ? opening.end : node.openingFragment.end;
    const to = node.type === 'JSXFragment' ? node.closingFragment.start : node.closingElement?.start ?? node.end;
    const body = this.script(children, from, to, (child) => this.child(child), { holds: 'children', open: from, close: to, anchor: node.start });
    return this.make('c', 'looks', node, [], { arms: [{ head, body }], tall: true });
  }

  private child(node: AstNode): Block | null {
    switch (node.type) {
      case 'JSXText': {
        const raw = this.src(node);
        const lead = raw.length - raw.trimStart().length;
        const trail = raw.length - raw.trimEnd().length;
        const range = { start: node.start + lead, end: node.end - trail };
        return this.make('value', 'looks', range, [{ t: 'field', text: this.src(range).replace(/\s+/g, ' '), edit: { ...range, as: 'jsx-text', quote: '' } }]);
      }
      case 'JSXExpressionContainer': {
        if (node.expression.type === 'JSXEmptyExpression') {
          const comments = this.notesBetween(node.start, node.end);
          if (comments.length === 0) return null;
          return this.make('note', 'raw', node, [{ t: 'word', text: comments.map((c) => toNote(c).text).join('\n') }]);
        }
        const block = this.expression(node.expression);
        return { ...block, start: node.start, end: node.end };
      }
      case 'JSXElement':
      case 'JSXFragment':
        return this.element(node);
      default:
        return this.raw(node);
    }
  }
}

const OPERATOR_WORDS: Record<string, string> = {
  '===': '=',
  '!==': '≠',
  '==': '≈',
  '!=': '≉',
  '<=': '≤',
  '>=': '≥',
  '*': '×',
  '/': '÷',
  '%': 'remainder',
  '**': 'to the power',
  instanceof: 'is a',
  in: 'is in',
};

function toNote(comment: Comment): Note {
  const text =
    comment.type === 'CommentLine'
      ? comment.value.trim()
      : comment.value
          .replace(/^\*+/, '')
          .split('\n')
          .map((line) => line.replace(/^\s*\*? ?/, ''))
          .join('\n')
          .trim();
  return { text, line: comment.loc.start.line, after: false };
}

/** Line comments one under the other are one note, as they are one thought. */
function mergeNotes(notes: Note[]): Note[] {
  const out: Note[] = [];
  for (const note of notes) {
    const last = out[out.length - 1];
    if (last && last.after === note.after && note.line === last.line + last.text.split('\n').length) out[out.length - 1] = { ...last, text: `${last.text}\n${note.text}` };
    else out.push(note);
  }
  return out;
}

/** A word in front of a block's first header (`export`, `shared`). */
function prefix(block: Block, word: string): Block {
  const piece: Piece = { t: 'word', text: word };
  if (block.arms.length > 0) return { ...block, arms: [{ ...block.arms[0]!, head: [piece, ...block.arms[0]!.head] }, ...block.arms.slice(1)] };
  return { ...block, head: [piece, ...block.head] };
}

/** Works out a block's kids from what it draws: every slot and body, in the order of the text. */
function finish(block: Block): Block {
  const kids: Block[] = [];
  const from = (pieces: Piece[]) => {
    for (const piece of pieces) if (piece.t === 'slot') kids.push(piece.block);
  };
  from(block.head);
  for (const arm of block.arms) {
    from(arm.head);
    if (arm.body) kids.push(arm.body);
  }
  from(block.foot);
  kids.push(...block.items);
  kids.sort((a, b) => a.start - b.start);
  block.kids = kids;
  // A value holding something on lines of its own (a function, a screen) runs over lines too.
  if ((block.shape === 'reporter' || block.shape === 'boolean') && block.head.some((p) => p.t === 'slot' && p.block.tall)) block.tall = true;
  return block;
}

/**
 * Reads `text` as blocks. Never throws: a file that does not read as code is
 * one grey block of itself, with the parser's complaint.
 */
export function readBlocks(text: string, language: string): Reading {
  let ast: { program: AstNode; comments?: Comment[]; errors?: { message: string }[] };
  try {
    ast = parse(text, {
      sourceType: 'module',
      plugins: pluginsFor(language),
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      allowImportExportEverywhere: true,
      allowUndeclaredExports: true,
    }) as unknown as typeof ast;
  } catch (error) {
    const reader = new Reader(text, []);
    const all = { start: 0, end: text.length };
    return { root: reader.make('script', 'raw', all, [], { items: [reader.raw(all)] }), problem: error instanceof Error ? error.message : String(error), fixed: [] };
  }
  const reader = new Reader(text, (ast.comments ?? []).slice().sort((a, b) => a.start - b.start));
  const root = reader.script(ast.program.body, 0, text.length, (node) => reader.statement(node, true), { holds: 'statements', open: 0, close: text.length, anchor: 0 });
  return { root, problem: ast.errors?.length ? ast.errors[0]!.message : null, fixed: reader.fixed.sort((a, b) => a[0] - b[0]) };
}

/**
 * Why `text` would not run, read as strictly as the build reads it (no
 * `return` outside a function, no recovering from a mistake), or null. The
 * blocks are read leniently so a file with a mistake still draws; a change made
 * with blocks is held to this, so Save's own check never has to refuse it.
 */
export function strictProblem(text: string, language: string): string | null {
  try {
    parse(text, { sourceType: 'module', plugins: pluginsFor(language) });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/* ==== 5. Back to text ==== */

/**
 * The blocks put back together as text: each block's own characters, with its
 * inner blocks printed in their places. For blocks read from `text` and not
 * changed, this is `text` exactly.
 */
export function print(block: Block, text: string): string {
  let out = '';
  let at = block.start;
  for (const kid of block.kids) {
    out += text.slice(at, kid.start) + print(kid, text);
    at = kid.end;
  }
  return out + text.slice(at, block.end);
}

/** What is wrong with a tree's ranges, if anything: every block inside its parent, in order, none overlapping. */
export function treeProblems(block: Block, out: string[] = []): string[] {
  let at = block.start;
  for (const kid of block.kids) {
    if (kid.start < at || kid.end > block.end || kid.end < kid.start) out.push(`line ${kid.line}: a ${kid.shape} block at ${kid.start}–${kid.end} is not inside its parent (${block.start}–${block.end}) after ${at}`);
    at = Math.max(at, kid.end);
    treeProblems(kid, out);
  }
  return out;
}

/** How many blocks of each shape a tree holds, and how many are grey (not drawn as blocks yet). */
export function countBlocks(block: Block, counts = { blocks: 0, raw: 0 }): { blocks: number; raw: number } {
  if (block.shape !== 'script') counts.blocks += 1;
  if (block.shape === 'raw') counts.raw += 1;
  for (const kid of block.kids) countBlocks(kid, counts);
  return counts;
}

/* ==== 6. Changing a value ==== */

const RESERVED = new Set(
  'break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await'.split(' ')
);

/** Written by code rather than typed, since either one typed into a file ends the line it is on. */
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

const NUMBER =/^(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[+-]?\d+)?$|^0x[\da-f_]+$|^0b[01_]+$|^0o[0-7_]+$/i;

/**
 * The text with one typed-in value changed, written the way its kind of value
 * is written (a string's quotes and escapes, a JSX string's lack of them), or
 * why the value cannot be written there. Nothing else in the text moves.
 */
export function applyField(text: string, edit: FieldEdit, value: string): { text: string } | { error: string } {
  let written: string;
  switch (edit.as) {
    case 'number':
      if (!NUMBER.test(value.trim())) return { error: 'That is not a number.' };
      written = value.trim();
      break;
    case 'string': {
      const q = edit.quote;
      written =
        q +
        value
          .replace(/\\/g, '\\\\')
          .split(q)
          .join(`\\${q}`)
          .replace(/\n/g, '\\n')
          .replace(/\r/g, '\\r')
          .split(LINE_SEPARATOR)
          .join('\\u2028')
          .split(PARAGRAPH_SEPARATOR)
          .join('\\u2029') +
        q;
      break;
    }
    case 'jsx-attr': {
      // A JSX string has no escapes: it takes whichever quote mark it does not contain.
      if (/[\n\r]/.test(value)) return { error: 'This value cannot go over more than one line.' };
      const q = !value.includes(edit.quote) ? edit.quote : !value.includes('"') ? '"' : !value.includes("'") ? "'" : null;
      if (q === null) return { error: 'This value cannot hold both kinds of quote mark.' };
      written = q + value + q;
      break;
    }
    case 'name':
      if (!/^[A-Za-z_$][\w$]*$/.test(value)) return { error: 'A name is letters, digits, _ and $, and does not start with a digit.' };
      if (RESERVED.has(value)) return { error: `"${value}" is a word the language keeps for itself.` };
      written = value;
      break;
    case 'jsx-text':
      if (/[{}<>]/.test(value)) return { error: 'Text on a screen cannot hold { } < or > as it is written here.' };
      if (value.trim() === '') return { error: 'Leave some text: removing it is a change to the screen, not to the words.' };
      written = value;
      break;
  }
  return { text: text.slice(0, edit.start) + written + text.slice(edit.end) };
}
