# Code (packages/modules/code)

Moved out of the root CLAUDE.md on 2026-11-27, word for word, so it loads only when working here. The rules that apply everywhere are in the root file; read them first.

### Code: the app's own source, inside the app

`packages/modules/code/`, a package like any other, so deleting the folder
takes it away. It opens on **Parts of the app**: a card per part, named and
described by the first paragraph of its README, which opens that README with
its folder unfolded. Then a tree of every file, a search, and an editor with
line numbers and colouring. `npm run code-check -w @everything/server` proves
the rules below.

**Only what the repository ships is offered.** The list is `git ls-files`
(tracked, plus new files git would not ignore), or `release-files.txt` in a
release zip, so `data/`, the database, `.env`, the agent's token, installed
packages and friends' copies are never on it, and a path not on it is refused
before anything is opened. `SECRET` in `files.ts` refuses those again by name,
because an ignore rule that silently stops matching has happened here twice.

**Git is run, which the server otherwise does not do to the OS.** It is the
same program on every platform, run with an argument list and no shell. Without
it the list comes from `release-files.txt` and "changed since the last commit"
is unknown; with neither, the screen says there is nothing to show. In Docker
there is no checkout to edit, which is the honest answer there.

**Reading is any of your devices; saving is this PC only.** The files are the
public repository's, so reading is the owner's set the People routes use. A
saved file is code this PC runs at the next start, so a device token that could
save would be a way to run anything here: the rule installing a package
follows. On a friend's copy the package does not load at all (`hostOnly` in the
manifest, a field added for it), since a copy runs this checkout's code.

**A save is checked first, for syntax only.** esbuild (already installed, tsx
runs on it) parses `.ts`, `.tsx` and `.js` in milliseconds, and JSON is parsed
as JSON. Types are not checked, because nothing that runs the app checks them
either: what stops the server or the build is a file that does not parse, and a
server that will not start cannot then be mended from this screen. The problem
is shown with **Go to line** and **Save anyway**, as a reply rather than an
error, since `apiRequest` keeps only an error's message.

**And it is written only over the version that was opened.** Each open carries
a SHA-1 of the bytes; a save against any other is refused with the version on
disk, and the screen offers to load that or save over it on purpose. A file
changed meanwhile in an editor, by git or by Claude is not silently undone.

**The file's own conventions are kept.** The editor sees `
` and no
byte-order mark; the save puts back CRLF if the file had it (or every line
would change in git's eyes) and the mark if it had one, and every `.ps1` gets a
mark whatever, for the reason publish-check refuses one without.
Migrations and the lockfile are read only, with the reason on screen: a
migration that has run is never run again, so changing one changes nothing.

**Nothing restarts on save.** The banner counts the files newer than the
running server, from any editor, and offers core's Restart (`start.ps1`
rebuilds the screens when their source is newer than the build).

**The editor is a transparent text box over a coloured copy of its text**
(`Editor.tsx`): typing, undo, selection, the phone keyboard and a screen reader
are all the browser's own. Both are the size of the text inside one scrolling
box, rather than a text box scrolling with a picture following it, because two
scroll positions kept in step lag a frame. The colouring is `highlight.ts`, a
few regular expressions per language and no imports: a wrong guess colours a
line wrongly and never saves anything wrongly, and an editor library would be
the largest dependency in the repo. It is drawn from a deferred copy of the
text, and while that lags the text box shows its own text, so what is on screen
is never the old text. Tab indents, through `execCommand('insertText')`,
deprecated and still the only way to keep the browser's undo; **Esc then Tab
leaves**, so the keyboard is never trapped. **What changed** is a line diff
against the last commit, and **Put back as committed** fills the editor with it
without saving.

**`/api/code` is never kept offline**: the files change under it, and one is
half a megabyte. The screen is 8.4KB gzipped and only loads when opened; the
main bundle gained its menu entry.

Verified in the browser pane against the running app: the map, a folder
opening on a card, colouring on a `.ts` (text box and picture the same size and
text), a save and its undoing on this package's README, a broken brace refused
with the line it names and nothing written, the diff of a draft against the
commit, and at 375px the map, the tree, a file with Back and no sideways
scroll.

#### Blocks: the code drawn as Scratch draws it (2026-11-26)

Asked for as a Scratch or Stencyl view in the code viewer, under one rule:
**the code must not change to fit the view**; the view has to read, and be
able to reproduce, every file there is, and later work as an editor. **Text |
Blocks** on an open file (remembered per device, `code.shown-as`) shows a
`.ts`, `.tsx`, `.js` or `.mjs` file as blocks: a define hat per function at the
top of a file, C-blocks for `if`/`else if`/`else`, loops, `try` and `switch`,
caps for `return` and `throw`, rounded values, pointed yes-or-no blocks, purple
blocks for what a screen draws (JSX), teal for imports, blue for types, and
comments as yellow sticky notes beside their block (above it when there is no
room, `wrap-reverse`). The words are plain English with the code's own names
("if … then", "for each [x] of", "give back", "set [x] to").

**Lossless by construction** (`block-reader.ts`): every block keeps the range
of characters it came from, and what lies between a block's inner blocks
(keywords, brackets, spacing, comments) is left in the text. `print` puts the
blocks back as their own slices with their kids printed in place, so blocks
read from a file print back to it byte for byte. `code-check` reads all 471
scripts the repository ships and asserts that, that every block sits inside
its parent in order (`treeProblems`), and that under 2% are grey: a shape not
drawn yet is a grey block of the code as written, never dropped. Today **0 of
282,829** are grey. Reading all 471 takes under a second.

**The parser is `@babel/parser` 7.29.11**, the one Vite's React plugin already
runs on every screen, now a dependency of `@everything/web` (it was there
already, as a dependency of a dependency, so nothing new was downloaded). It
reads TypeScript and JSX as the build does, with `errorRecovery`, so a file
with a mistake still draws (with a banner) and still prints back. It is the
whole of the blocks chunk, **90KB gzipped, fetched only when Blocks is first
chosen** (`lazy` in `view.tsx`); the Code screen and the main bundle did not
grow. `block-languages.ts` (no imports) answers which files read as blocks, so
the screen can ask without loading the parser. It lives in the web package's
dependencies while the code that uses it is in the code package, which is the
one thing deleting `packages/modules/code` would leave behind.

**Editing has begun with values**: on the PC, a white box (a string, a number,
the words on a screen) can be typed into, and `applyField` writes exactly those
characters back into the editor's draft, the way that kind of value is written
(a string keeps its quote mark and escapes; a JSX string has no escapes, so it
swaps quote marks and refuses holding both; JSX text refuses `{ } < >`; a
number must be one). Nothing saves until Save, which syntax-checks as before,
and the text view shows the same draft. An edit is refused while the blocks are
a keystroke behind the text, since its range is from the copy they were drawn
from. A name where it is given (a constant, a variable, a parameter, a
function or a class) is a box too, renamed there only, not where it is used.

**Dragging, deleting and adding** (the same day, `block-edit.ts`, no imports
but types). **A block is moved by moving its lines**: cut out whole with the
comments above it (`Block.lead`), put back at the new place re-indented to fit
(`indentUnit` reads a tab or the file's smallest run of spaces), and nothing
else in the file is touched. Lines inside a string or template running over
several lines are never re-indented (`Reading.fixed`), since those spaces are
its contents. So only a block standing on lines of its own can be picked up
(`extentOf`); one sharing a line (`if (a) return;`) is changed in the text,
and says so. A script says what it may hold (`holds`: statements, a class's
members, an element's children) and where its inside is (`open`, `close`,
`anchor`), so a block only goes where its kind of code can, and an empty `{}`
or `<div></div>` is opened onto lines of its own. A body without braces and an
object's properties take no drops yet: they would need braces or commas added.
The file's own line ends are kept (a Windows file gets `\r\n` in new code too).

On screen (`Blocks.tsx`): a block's ⠿ grip (a finger or a mouse) or its header
(a mouse) picks it up; a line that takes no room shows where it will go, dashed
red where it cannot, and near the window's top or bottom the page scrolls.
Dropping on the bin at the bottom (or back on the palette, as in Scratch)
deletes it. **＋ Add blocks** opens a palette (`block-palette.ts`, sixteen
blocks by category) to drag from, or tap a block and then a ＋ where it goes,
which is also the keyboard's and the phone's easier way. Right-click: show it
in the text, **Edit as code…** (that block's own code in a box), Duplicate,
Delete. **Undo** (and Ctrl+Z outside a box) takes back the blocks view's own
changes while the draft is still what it left. **Every change is checked as
strictly as the build reads** (`strictProblem`: no `return` outside a function,
no recovery) and refused with the reason if it would stop the file working, so
Save's own check never has to refuse something made with blocks. The palette's
placeholders do nothing if saved untouched (`if (true)` with nothing in it, a
loop over `[]`, `while (false)`).

`code-check` asserts the edits (up, down, in and out of a C-block, not into
itself, deleting with its comment, copying, opening an empty `{}`, JSX
children, class members, a template's spacing kept, Windows line ends), that
every palette block reads where it goes, and **on the real files: two
neighbouring blocks swapped in up to four scripts per file still read, and
swapped back give the same lines** (1,678 swaps, 1,436 byte for byte; the rest
differ only in which side of a blank line a block lands, since blank lines sit
between blocks rather than belonging to one).

Verified in the pane with real mouse drags on `view.tsx`, never saved: a
constant dragged above the one before it, then Undo back to "Saved"; an
*if … then* put into a `try` by tapping the palette and a ＋ (indented to fit),
then dragged onto the bin, back to "Saved" exactly; the right-click menu's four
items; Edit as code refusing a stray bracket with the parser's reason and
taking a valid change; *give back* at the top of the file refused; and the
palette and ＋ marks at 375 wide with no sideways scroll. **Not verified**: a
finger drag on the iPhone. **Still to come**: dragging a value out of one block
into another (a condition into an `if`), and objects' properties.

Long blocks start folded (over 40 lines; `foldKey` keeps a fold by line, so a
change elsewhere does not move it), with Unfold all and Fold all; the small
number at the end of a block is its line and opens the text there. Measured:
the 2,400-line `Reader.tsx` opens as blocks in 0.36s, and unfolding all of it
(5,597 blocks) takes 0.2s.

Verified in the pane against the running app: `view.tsx` and `Reader.tsx`
drawn at 1280 and 375 wide with no sideways scroll; a string changed in a block
showing "not saved yet" and in the text, then changed back to "Saved" (the same
text exactly); a word typed into a number box refused; a line number opening the
text at that line. **Not verified**: the iPhone.

**`quiet` in `block-edit.ts` was exponential** on a long run of quotes and
backslashes (code scanning, #80 and #81; rewritten 2026-12-22). Two branches of
a repeated group must not both be able to match the same character.
