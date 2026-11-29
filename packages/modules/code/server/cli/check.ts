/**
 * Prove the Code screen's rules, with no network and nothing changed in the
 * real checkout.
 *
 *   npm run code-check -w @everything/server
 *
 * The rules worth a suite are the ones that decide what can be read and
 * written: only files the repository ships, never a secret, never a path that
 * climbs out; a save that keeps a file's line ends and byte-order mark, and
 * refuses to write over a change made meanwhile. Saving is tried in a
 * throwaway folder.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoRoot } from '../../../../server/src/paths.js';
import { diffLines, languageOf, tokenize } from '../../web/highlight.js';
import { applyField, canRead, countBlocks, print, readBlocks, strictProblem, treeProblems, type Block, type FieldEdit } from '../../web/block-reader.js';
import { canDropAt, deleteBlock, duplicateBlock, extentOf, insertCode, moveBlock } from '../../web/block-edit.js';
import { PALETTE } from '../../web/block-palette.js';
import {
  CodeError,
  encode,
  decode,
  isSecret,
  knownPath,
  listing,
  openFile,
  parseStatus,
  partsOf,
  readOnlyReason,
  saveFile,
  syntaxProblem,
  versionOf,
} from '../files.js';

let failures = 0;
function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? '  \x1b[32m✓\x1b[0m' : '  \x1b[31m✗\x1b[0m'} ${what}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function refused(path: string): Promise<boolean> {
  try {
    await knownPath(repoRoot, path);
    return false;
  } catch (error) {
    return error instanceof CodeError;
  }
}

console.log('\nWhat is offered');
for (const secret of [
  '.env',
  'packages/server/.env',
  'packages/server/.env.local',
  'packages/server/data/everything.db',
  'packages/server/data/manga.json',
  'packages/agent/agent.config.json',
  'features.json',
  'modules.json',
  'modules/someone/server/index.js',
  'instances/sam/instance.json',
  'logs/server.log',
  'backups/x.zip',
  'runtime/node/node.exe',
  'node_modules/zod/package.json',
  'instances/sam/host-key',
]) {
  check(`refuses ${secret}`, isSecret(secret));
}
check('offers .env.example, which is an example', !isSecret('packages/server/.env.example'));
check('offers the shipped packages, whose folder is called modules', !isSecret('packages/modules/manga/server/index.ts'));

const list = await listing(repoRoot);
check('the checkout lists its files', list.files.length > 100, `${list.files.length} from ${list.source}`);
check('every listed file passes the secret rule', list.files.every((f) => !isSecret(f)));
check('the listing includes this file', list.files.includes('packages/modules/code/server/cli/check.ts'));
check('no listed file is in data/', !list.files.some((f) => /(^|\/)data\//.test(f)));
for (const path of ['../outside.txt', 'packages/../../outside.txt', 'C:/Windows/win.ini', '/etc/passwd', '.env', 'packages\\server\\.env', '']) {
  check(`a request for ${JSON.stringify(path)} is refused`, await refused(path));
}
check('a listed file is accepted', (await knownPath(repoRoot, 'package.json')) === 'package.json');
check('a backslash spelling of a listed file is accepted as the same file', (await knownPath(repoRoot, 'packages\\web\\package.json')) === 'packages/web/package.json');
check('migrations are read only', readOnlyReason('packages/server/drizzle/0001_stiff_speedball.sql') !== null);
check('the lockfile is read only', readOnlyReason('package-lock.json') !== null);
check('an ordinary file is not', readOnlyReason('packages/web/src/App.tsx') === null);

console.log('\ngit status');
const status = parseStatus(' M a.ts\0?? new.ts\0A  added.ts\0R  moved.ts\0old.ts\0 D gone.ts\0');
check('a modified file is changed', status.get('a.ts') === 'changed');
check('an untracked file is new', status.get('new.ts') === 'new');
check('an added file is new', status.get('added.ts') === 'new');
check('a rename is the new name, and the old one is not read as a file', status.get('moved.ts') === 'changed' && !status.has('old.ts'));
check('a deleted file is not listed', !status.has('gone.ts'));

console.log('\nReading and writing');
const scratch = mkdtempSync(join(tmpdir(), 'code-check-'));
try {
  const crlf = Buffer.from('one\r\ntwo\r\n');
  writeFileSync(join(scratch, 'crlf.ts'), crlf);
  const opened = openFile(scratch, 'crlf.ts');
  check('a CRLF file opens with plain line ends', opened.text === 'one\ntwo\n');
  const saved = await saveFile(scratch, 'crlf.ts', 'one\ntwo\nthree\n', opened.version);
  check('saving it keeps CRLF', saved.saved && readFileSync(join(scratch, 'crlf.ts'), 'utf8') === 'one\r\ntwo\r\nthree\r\n');

  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"a":1}\n')]);
  writeFileSync(join(scratch, 'bom.json'), bom);
  const bomOpened = openFile(scratch, 'bom.json');
  check('a byte-order mark is not shown', bomOpened.text === '{"a":1}\n');
  await saveFile(scratch, 'bom.json', '{"a":2}\n', bomOpened.version);
  check('and is kept on save', readFileSync(join(scratch, 'bom.json')).subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
  check('a PowerShell script always gets one', encode('x.ps1', 'Write-Host "—"', null).subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
  check('a plain file does not', encode('x.ts', 'x', Buffer.from('y'))[0] === 0x78);
  check('decode and encode round-trip a CRLF file', encode('x.ts', decode(crlf), crlf).equals(crlf));

  writeFileSync(join(scratch, 'race.ts'), 'first\n');
  const raced = openFile(scratch, 'race.ts');
  writeFileSync(join(scratch, 'race.ts'), 'changed elsewhere\n');
  const conflict = await saveFile(scratch, 'race.ts', 'mine\n', raced.version);
  check('a file changed since it was opened is not written over', !conflict.saved && readFileSync(join(scratch, 'race.ts'), 'utf8') === 'changed elsewhere\n');
  check('and the answer carries the version on disk, to save over it on purpose', conflict.version === versionOf(Buffer.from('changed elsewhere\n')));

  writeFileSync(join(scratch, 'pic.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]));
  const picture = openFile(scratch, 'pic.png');
  check('a picture opens as not text', picture.text === null && picture.readOnly !== null);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

console.log('\nWhat would stop a file working');
const missing = await syntaxProblem('x.ts', 'export function a() {\n  return 1;\n');
check('a missing brace is found', missing !== null, missing ? `line ${missing.line}: ${missing.message}` : '');
const tsx = await syntaxProblem('x.tsx', 'export const A = () => <div className="a">hi</div>;\n');
check('a working .tsx is fine', tsx === null, tsx?.message);
check('types are not a syntax problem', (await syntaxProblem('x.ts', 'const a: number = "nope";\n')) === null);
const badJson = await syntaxProblem('x.json', '{\n  "a": 1,\n}\n');
check('a trailing comma in JSON is found', badJson !== null && badJson.line >= 2, badJson ? `line ${badJson.line}` : '');
check('CSS is not checked', (await syntaxProblem('x.css', '.a { color: ')) === null);

console.log('\nColouring');
const samples: Array<[string, string]> = [
  ['a.ts', "import { a } from 'b';\n/* two\nlines */ const x = `t${1}` + 0x1f; // end\nfunction f<T>(y: T) { return <div>{y}</div>; }\n"],
  ['a.css', '.a { color: #fff; --x: 1px; } @media (max-width: 3px) {}\n'],
  ['a.json', '{"a": [1, true, null, "s"]}'],
  ['a.md', '# Head\n\nSome `code` and **bold**, [[link]].\n\n```\nfenced\n```\n'],
  ['a.ps1', "<# block #>\n$x = Get-Item 'a' # note\nif ($x -eq 1) { }\n"],
  ['a.sql', "CREATE TABLE `t` (a integer DEFAULT 'x'); -- c\n"],
  ['a.txt', 'plain'],
];
for (const [path, text] of samples) {
  const tokens = tokenize(text, languageOf(path));
  check(`${path} colours back to exactly its text`, tokens.map(([, part]) => part).join('') === text);
}
const block = tokenize('/* one\ntwo */ x', 'ts');
check('a comment over two lines is one comment', block[0]?.[0] === 'comment' && block[0][1] === '/* one\ntwo */');
const arrow = tokenize('const f = () => 1;', 'ts');
check('an arrow is not drawn as a tag', !arrow.some(([kind, part]) => kind === 'tag' && part.includes('>')));
check('a generic is not drawn as a tag', !tokenize('useState<number>(0)', 'ts').some(([kind]) => kind === 'tag'));
check('an element still is', tokenize('return (<div>', 'tsx').some(([kind, part]) => kind === 'tag' && part === '<div'));

console.log('\nWhat changed');
const diff = diffLines('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n');
check('a changed line is a removal and an addition', diff.some(([k, t]) => k === 'removed' && t === 'b') && diff.some(([k, t]) => k === 'added' && t === 'B'));
check('an added line is found', diff.some(([k, t]) => k === 'added' && t === 'e'));
check('numbers are the new file’s', diff.find(([k, t]) => k === 'added' && t === 'e')?.[2] === 5);
check('no change is no diff', diffLines('x\ny', 'x\ny').length === 0);

console.log('\nBlocks');
{
  // Every script the repository ships reads as blocks and prints back to itself, byte for byte.
  const scripts = list.files.filter((f) => canRead(languageOf(f)));
  let blocks = 0;
  let raw = 0;
  let unread = 0;
  const wrong: string[] = [];
  const started = performance.now();
  for (const file of scripts) {
    const text = readFileSync(join(repoRoot, file), 'utf8');
    const { root, problem } = readBlocks(text, languageOf(file)!);
    if (problem) unread += 1;
    const problems = treeProblems(root);
    if (print(root, text) !== text || problems.length) wrong.push(`${file}${problems[0] ? `: ${problems[0]}` : ''}`);
    const counts = countBlocks(root);
    blocks += counts.blocks;
    raw += counts.raw;
  }
  const took = Math.round(performance.now() - started);
  check(`all ${scripts.length} scripts print back to exactly their text`, wrong.length === 0, wrong.slice(0, 3).join('; '));
  check('every one of them reads as code', unread === 0, `${unread} did not`);
  const share = blocks ? (raw / blocks) * 100 : 0;
  check('under 2% of blocks are grey (code not drawn as blocks yet)', share < 2, `${raw} of ${blocks} (${share.toFixed(2)}%), read in ${took}ms`);

  const shapes = (src: string, language = 'ts') => readBlocks(src, language).root;
  const first = (src: string, language = 'ts') => shapes(src, language).items[0]!;
  const words = (b: Block) => [...b.head, ...b.arms.flatMap((a) => a.head)].map((p) => (p.t === 'slot' ? `(${p.block.shape})` : p.text)).join(' ');
  const chain = first('if (a) { x(); } else if (b) { y(); } else { z(); }');
  check('if, else if, else is one C-block of three parts', chain.shape === 'c' && chain.arms.length === 3 && words({ ...chain, arms: [chain.arms[1]!] }).startsWith('else if'));
  check('a function at the top of a file is a define hat', first('export function go(a: number): string { return "x"; }').shape === 'hat');
  check('so is a constant arrow function', first('const go = (a) => a * 2;').shape === 'hat');
  check('a function inside one is a C-block', first('function a() { function b() {} }').arms[0]!.body!.items[0]!.shape === 'c');
  check('return is a cap', first('function a() { return 1; }').arms[0]!.body!.items[0]!.shape === 'cap');
  check('a comparison reads as equals', words(first('a === b;')).includes('='));
  check('a comment above a statement is its note', first('// why\nx = 1;').notes[0]?.text === 'why');
  check('a comment at the end of its line is drawn after it', first('x = 1; // because\ny = 2;').notes[0]?.after === true);
  const doc = first('/**\n * Does a thing.\n * Twice.\n */\nfunction f() {}');
  check('a doc comment loses its stars', doc.notes[0]?.text === 'Does a thing.\nTwice.');
  const jsx = first('const A = () => <div className="x">Hi {name}</div>;', 'tsx');
  const element = jsx.arms[0]!.head.find((p) => p.t === 'slot');
  check('JSX is drawn as a looks block with its children', element?.t === 'slot' && element.block.cat === 'looks' && element.block.arms[0]?.body?.items.length === 2);
  const broken = readBlocks('function (', 'ts');
  check('a file with a mistake still prints back', print(broken.root, 'function (') === 'function (' && broken.problem !== null);

  const field = (src: string, language = 'ts'): FieldEdit => {
    const find = (b: Block): FieldEdit | null => {
      for (const p of [...b.head, ...b.arms.flatMap((a) => a.head)]) if (p.t === 'field' && p.edit) return p.edit;
      for (const k of b.kids) {
        const found = find(k);
        if (found) return found;
      }
      return null;
    };
    return find(shapes(src, language))!;
  };
  const changed = (src: string, value: string, language = 'ts') => {
    const result = applyField(src, field(src, language), value);
    return 'text' in result ? result.text : `error: ${result.error}`;
  };
  check('a string keeps its quote mark and escapes', changed("x = 'a';", "it's") === "x = 'it\\'s';");
  check('a new line in a string is written as \\n', changed('x = "a";', 'one\ntwo') === 'x = "one\\ntwo";');
  check('a number must be one', changed('x = 1;', 'two').startsWith('error') && changed('x = 1;', '2.5') === 'x = 2.5;');
  check('a JSX string swaps its quote mark rather than escaping', changed('<a b="x" />;', 'say "hi"', 'tsx') === "<a b='say \"hi\"' />;");
  check('JSX text keeps the spacing around it', changed('<a>\n  Hello\n</a>;', 'Bye', 'tsx') === '<a>\n  Bye\n</a>;');
  check('JSX text refuses a brace', changed('<a>Hi</a>;', 'a {b}', 'tsx').startsWith('error'));
  const renamed = (() => {
    const src = 'const count = 1;';
    const name = first(src).head.find((p) => p.t === 'name');
    if (name?.t !== 'name' || !name.edit) return 'no edit';
    const result = applyField(src, name.edit, 'total');
    return 'text' in result ? result.text : result.error;
  })();
  check('a constant is renamed where it is made', renamed === 'const total = 1;', renamed);
  check('a name cannot be a keyword', 'error' in applyField('const a = 1;', { start: 6, end: 7, as: 'name', quote: '' }, 'class'));

  console.log('\nMoving, deleting and adding blocks');
  const out = (edit: { text: string } | { error: string }) => ('text' in edit ? edit.text : `error: ${edit.error}`);
  const bodyOf = (b: Block) => b.arms[0]!.body!;
  const fn = 'function f() {\n  a();\n  // about b\n  b();\n  c();\n}\n';
  const fnRead = readBlocks(fn, 'ts');
  const body = bodyOf(fnRead.root.items[0]!);
  const [a, b, c] = body.items as [Block, Block, Block];
  check('a block moves up, taking its comment', out(moveBlock(fn, b, body, 0, fnRead.fixed)) === 'function f() {\n  // about b\n  b();\n  a();\n  c();\n}\n');
  check('a block moves to the end', out(moveBlock(fn, a, body, 3, fnRead.fixed)) === 'function f() {\n  // about b\n  b();\n  c();\n  a();\n}\n');
  check('dropped where it is, nothing changes', out(moveBlock(fn, a, body, 1, fnRead.fixed)) === fn && out(moveBlock(fn, a, body, 0, fnRead.fixed)) === fn);
  check('a block is deleted with its comment', out(deleteBlock(fn, b)) === 'function f() {\n  a();\n  c();\n}\n');
  check('a block is copied under itself', out(duplicateBlock(fn, c, body, fnRead.fixed)) === 'function f() {\n  a();\n  // about b\n  b();\n  c();\n  c();\n}\n');
  const empty = readBlocks('function g() {}\n', 'ts');
  check('new code opens up an empty {}', out(insertCode('function g() {}\n', bodyOf(empty.root.items[0]!), 0, 'x();')) === 'function g() {\n  x();\n}\n');
  const nest = 'if (a) {\n  x();\n}\ny();\n';
  const nestRead = readBlocks(nest, 'ts');
  const ifBody = bodyOf(nestRead.root.items[0]!);
  check('a block moves into a C-block, indented to fit', out(moveBlock(nest, nestRead.root.items[1]!, ifBody, 1, nestRead.fixed)) === 'if (a) {\n  x();\n  y();\n}\n');
  check('and out of one', out(moveBlock(nest, ifBody.items[0]!, nestRead.root, 2, nestRead.fixed)) === 'if (a) {\n}\ny();\nx();\n');
  check('a block cannot go inside itself', out(moveBlock(nest, nestRead.root.items[0]!, ifBody, 0, nestRead.fixed)).startsWith('error'));
  const shared = readBlocks('x(); y();\n', 'ts');
  check('a block sharing its line is left to the text', out(deleteBlock('x(); y();\n', shared.root.items[1]!)).startsWith('error'));
  check('a body without braces takes no drops', !canDropAt('if (a) b();\n', bodyOf(readBlocks('if (a) b();\n', 'ts').root.items[0]!), 1));
  const tpl = 'if (a) {\n  const s = `one\n  two`;\n}\n';
  const tplRead = readBlocks(tpl, 'ts');
  check('a template over two lines keeps its spacing when moved', out(moveBlock(tpl, bodyOf(tplRead.root.items[0]!).items[0]!, tplRead.root, 1, tplRead.fixed)) === 'if (a) {\n}\nconst s = `one\n  two`;\n');
  const crlf = 'a();\r\nb();\r\n';
  const crlfRead = readBlocks(crlf, 'ts');
  check('a file with Windows line ends keeps them', out(moveBlock(crlf, crlfRead.root.items[1]!, crlfRead.root, 0, crlfRead.fixed)) === 'b();\r\na();\r\n');
  check('new code in a Windows file gets Windows line ends', out(insertCode(crlf, crlfRead.root, 2, 'if (true) {\n}')) === 'a();\r\nb();\r\nif (true) {\r\n}\r\n');
  const jsxSrc = 'x = (\n  <div>\n    <p />\n    <b />\n  </div>\n);\n';
  const jsxRead = readBlocks(jsxSrc, 'tsx');
  const findHolds = (blk: Block, holds: string): Block | null => {
    if (blk.holds === holds) return blk;
    for (const k of blk.kids) {
      const found = findHolds(k, holds);
      if (found) return found;
    }
    return null;
  };
  const kids = findHolds(jsxRead.root, 'children')!;
  check('what a screen draws moves too', out(moveBlock(jsxSrc, kids.items[1]!, kids, 0, jsxRead.fixed)) === 'x = (\n  <div>\n    <b />\n    <p />\n  </div>\n);\n');
  const klass = readBlocks('class A {}\n', 'ts');
  check('a method goes into an empty class', out(insertCode('class A {}\n', findHolds(klass.root, 'members')!, 0, 'm() {\n}')) === 'class A {\n  m() {\n  }\n}\n');
  check('a statement cannot go where members go', findHolds(klass.root, 'members')!.holds !== 'statements');
  const misread: string[] = [];
  for (const template of PALETTE) {
    const [src, language] =
      template.holds === 'statements' ? ['function f() {\n  a();\n}\n', 'ts'] : template.holds === 'members' ? ['class A {\n  b = 1;\n}\n', 'ts'] : ['x = (\n  <div>\n    <p />\n  </div>\n);\n', 'tsx'];
    const reading = readBlocks(src, language);
    const into = template.holds === 'statements' ? bodyOf(reading.root.items[0]!) : findHolds(reading.root, template.holds)!;
    for (const at of [0, into.items.length]) {
      const result = insertCode(src, into, at, template.code);
      if ('error' in result || strictProblem(result.text, language)) misread.push(`${template.id} at ${at}`);
    }
  }
  check('a block change is held to what the build accepts', strictProblem('return;\n', 'ts') !== null && strictProblem('function f() {\n  return;\n}\n', 'ts') === null);
  check(`every block in the palette (${PALETTE.length}) reads as code wherever it goes`, misread.length === 0, misread.join(', '));

  // On the real files: two blocks swapped still read as code, and swapped back give the very same text.
  let swaps = 0;
  let exact = 0;
  const unswapped: string[] = [];
  // Blank lines sit between blocks rather than belonging to one, so a block moved away and back may come back on the other side of one.
  const lines = (t: string) => t.split(/\r?\n/).filter((l) => l.trim() !== '').join('\n');
  for (const file of list.files.filter((f) => canRead(languageOf(f)))) {
    const text = readFileSync(join(repoRoot, file), 'utf8');
    const language = languageOf(file)!;
    const reading = readBlocks(text, language);
    const scripts: Block[] = [];
    const gather = (blk: Block) => {
      if (blk.holds && blk.items.length >= 2) scripts.push(blk);
      blk.kids.forEach(gather);
    };
    gather(reading.root);
    for (const script of scripts.slice(0, 4)) {
      const i = script.items.findIndex((item, n) => n + 1 < script.items.length && extentOf(text, item) && extentOf(text, script.items[n + 1]!));
      if (i < 0) continue;
      const there = moveBlock(text, script.items[i]!, script, i + 2, reading.fixed);
      if ('error' in there) {
        unswapped.push(`${file}: ${there.error}`);
        continue;
      }
      const after = readBlocks(there.text, language);
      if (after.problem) {
        unswapped.push(`${file} line ${script.items[i]!.line}: ${after.problem}`);
        continue;
      }
      // Find the same script in the new reading by where it starts (nothing before it moved).
      const again: Block[] = [];
      const gatherAgain = (blk: Block) => {
        if (blk.holds && blk.start === script.start) again.push(blk);
        blk.kids.forEach(gatherAgain);
      };
      gatherAgain(after.root);
      const same = again[0];
      const back = same ? moveBlock(there.text, same.items[i + 1]!, same, i, after.fixed) : { error: 'script not found again' };
      if ('error' in back || lines(back.text) !== lines(text)) unswapped.push(`${file} line ${script.items[i]!.line}: did not come back`);
      else {
        swaps += 1;
        if (back.text === text) exact += 1;
      }
    }
  }
  check(`blocks swapped in the real files read, and swap back to the same lines (${swaps} swaps, ${exact} byte for byte)`, unswapped.length === 0 && swaps > 500, unswapped.slice(0, 3).join('; '));
}

console.log('\nThe map');
const parts = partsOf(repoRoot, list.files);
check('every package has a part', ['packages/web', 'packages/server', 'packages/modules/manga', 'packages/modules/code'].every((f) => parts.some((p) => p.folder === f)));
check('the core parts have plain names', parts.find((p) => p.folder === 'packages/server')?.title === 'The server');
check('each part says what it is', parts.every((p) => p.summary.length > 20), parts.filter((p) => p.summary.length <= 20).map((p) => p.folder).join(', '));

console.log(failures === 0 ? '\nAll good.\n' : `\n${failures} failed.\n`);
process.exit(failures === 0 ? 0 : 1);
