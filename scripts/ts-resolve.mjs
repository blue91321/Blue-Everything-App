/**
 * Lets plain Node run the agent's TypeScript, with no tsx and so no esbuild
 * (2026-11-29, for the Linux desktop client).
 *
 *   node --import ./scripts/ts-resolve.mjs packages/agent/src/index.ts
 *
 * Node 24 strips types itself, but it resolves `./x.js` to `./x.js` only, and
 * the source imports its siblings as `.js` the way TypeScript asks. This hook
 * tries the `.ts` beside a `.js` that is not there. That is all it does.
 *
 * tsx does this and more, but it runs on esbuild, a binary per platform, and
 * the install that builds a release has only its own platform's. Without it,
 * one folder runs on Linux x64 and arm64 alike.
 */
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !/^\.{1,2}\/.*\.js$/.test(specifier)) throw error;
      return nextResolve(specifier.replace(/\.js$/, '.ts'), context);
    }
  },
});
