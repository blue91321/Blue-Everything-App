/**
 * Compressed copies of the built app, made once at build time (2026-12-05).
 *
 * The server sent every file as it is: 488KB for the main script, about 2MB
 * for all of them, where gzip makes the main script about 146KB. On this PC
 * nobody notices. On a phone reaching the PC over Tailscale, through a relay
 * when the two cannot reach each other directly, a friend's phone took about
 * 95 seconds to open after updating to 0.6.5, and froze when a tab was changed
 * meanwhile: every file is renamed by an update, so the phone fetches them all
 * again, and a screen opened then waits behind them.
 *
 * So `dist/` holds a `.br` and a `.gz` beside each script, stylesheet and
 * page, and the server sends the one the browser asks for (`preCompressed` on
 * `@fastify/static`, in `server/src/app.ts`). Made here rather than on each
 * request because the files only change with a build, and with Node's own
 * zlib, so there is nothing to install. A copy that would not be smaller is not
 * written. Source maps are left alone: only devtools asks for them.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const WORTH = /\.(js|css|html|svg|json|webmanifest)$/;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (WORTH.test(name)) yield path;
  }
}

let before = 0;
let after = 0;
for (const path of files(dist)) {
  const body = readFileSync(path);
  if (body.length < 1024) continue;
  const br = brotliCompressSync(body, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 10, [constants.BROTLI_PARAM_SIZE_HINT]: body.length },
  });
  const gz = gzipSync(body, { level: 9 });
  if (br.length < body.length) writeFileSync(`${path}.br`, br);
  if (gz.length < body.length) writeFileSync(`${path}.gz`, gz);
  before += body.length;
  after += Math.min(body.length, br.length);
}
console.log(`precompress: ${Math.round(before / 1024)}KB of scripts and pages, ${Math.round(after / 1024)}KB as brotli`);
