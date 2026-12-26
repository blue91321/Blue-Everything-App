/**
 * The rules the Linux agent reads `/proc` by, without needing Linux.
 *
 *   npm run linux-check -w @everything/agent
 *
 * Only the pure parts: turning what a process gave as `argv[0]` into a path,
 * and deciding which processes in a Steam library are games. What `/proc` and
 * D-Bus actually answer is for `npm run doctor` on the Linux machine itself.
 */
import { isLibraryGame, pathFromArgv0 } from '../sense-linux.js';
import { steamInstallOf } from '@everything/shared/games';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures++;
}

const BS = String.fromCharCode(92);
const win = (...parts: string[]): string => parts.join(BS);

/* ---- argv[0] ---- */

const proton = win('Z:', 'home', 'deck', '.local', 'share', 'Steam', 'steamapps', 'common', 'Warframe', 'Warframe.x64.exe');
check(
  "Wine's Z: drive is the root",
  pathFromArgv0(proton) === '/home/deck/.local/share/Steam/steamapps/common/Warframe/Warframe.x64.exe',
  String(pathFromArgv0(proton))
);
check('a Proton game is found by its own name', (pathFromArgv0(proton) ?? '').split('/').pop() === 'Warframe.x64.exe');
const prefix = win('C:', 'windows', 'system32', 'services.exe');
check('another drive letter stays a Windows path', pathFromArgv0(prefix) === 'C:/windows/system32/services.exe', String(pathFromArgv0(prefix)));
check('a native absolute path is kept', pathFromArgv0('/usr/bin/steam') === '/usr/bin/steam');
check('a bare name is no path', pathFromArgv0('steam') === null);
check('nothing is no path', pathFromArgv0('') === null);

/* ---- which are games ---- */

const lib = '/home/deck/.local/share/Steam/steamapps/common';
check('a Proton game in the library is a game', isLibraryGame('warframe.x64.exe', `${lib}/Warframe/Warframe.x64.exe`));
check('a native game in the library is a game', isLibraryGame('hades', `${lib}/Hades/Hades`));
check('an SD card library counts too', isLibraryGame('game', '/run/media/mmcblk0p1/steamapps/common/Game/game'));
check('Proton itself is not', !isLibraryGame('proton', `${lib}/Proton 9.0 (Beta)/proton`));
check("Steam's container runtime is not", !isLibraryGame('pv-adverb', `${lib}/SteamLinuxRuntime_sniper/pressure-vessel/bin/pv-adverb`));
check('SteamVR, which runs whenever the headset does, is not', !isLibraryGame('vrcompositor', `${lib}/SteamVR/bin/linux64/vrcompositor`));
check("a game's crash handler is not a second game", !isLibraryGame('unitycrashhandler64.exe', `${lib}/Game/UnityCrashHandler64.exe`));
check("Wine's server is not", !isLibraryGame('wineserver', `${lib}/Proton 9.0/files/bin/wineserver`));
check('Steam itself is not', !isLibraryGame('steam', '/home/deck/.local/share/Steam/ubuntu12_32/steam'));
check('a file in the common folder itself is not', !isLibraryGame('x', `${lib}/`));

/* ---- the Steam address, from a Linux path ---- */

const install = steamInstallOf(pathFromArgv0(proton) ?? '');
check(
  'the Steam library is found from a Linux path',
  install?.steamapps === '/home/deck/.local/share/Steam/steamapps' && install.installDir === 'Warframe',
  JSON.stringify(install)
);

/* ---- nothing Windows-only loads on Linux ---- */

/*
 * Every module the agent loads on Linux, imported in a child Node that says
 * it is Linux and refuses `koffi` and `sherpa-onnx`: a static import of
 * either, anywhere on that path, is an agent that stops as it starts on the
 * Frame. Run on plain Node with `ts-resolve.mjs`, as the Linux app runs.
 */
{
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath, pathToFileURL } = await import('node:url');
  const { resolve: resolvePath, dirname } = await import('node:path');
  const here = dirname(fileURLToPath(import.meta.url));
  const repo = resolvePath(here, '../../../..');
  const pretend = [
    "import { registerHooks } from 'node:module';",
    "Object.defineProperty(process, 'platform', { value: 'linux' });",
    'registerHooks({ resolve(s, c, next) {',
    "  if (s === 'koffi' || s.startsWith('sherpa-onnx')) throw new Error('loaded ' + s + ' from ' + c.parentURL);",
    '  return next(s, c);',
    '} });',
  ].join('\n');
  const modules = [
    'packages/agent/src/sense.ts',
    'packages/agent/src/attention.ts',
    'packages/agent/src/display.ts',
    'packages/agent/src/popup.ts',
    'packages/agent/src/sound.ts',
    'packages/agent/src/client.ts',
    'packages/agent/src/games.ts',
    'packages/modules/integrations/agent/index.ts',
  ];
  const script = modules.map((m) => `await import(${JSON.stringify(pathToFileURL(resolvePath(repo, m)).href)});`).join('\n');
  const run = spawnSync(
    process.execPath,
    [
      '--import',
      pathToFileURL(resolvePath(repo, 'scripts/ts-resolve.mjs')).href,
      '--import',
      `data:text/javascript,${encodeURIComponent(pretend)}`,
      '--input-type=module',
      '-e',
      `${script}\nconsole.log('linux:' + (await import(${JSON.stringify(pathToFileURL(resolvePath(repo, 'packages/agent/src/sense.ts')).href)})).platformName);`,
    ],
    { cwd: resolvePath(repo, 'packages/agent'), encoding: 'utf8' }
  );
  check(
    'the Linux path loads on plain Node with no koffi or sherpa-onnx',
    run.status === 0 && run.stdout.includes('linux:Linux'),
    (run.stderr || run.stdout).split('\n').find((l) => /Error|loaded/.test(l)) ?? `exit ${run.status}`
  );
}

console.log(failures ? `\n${failures} failed` : '\nAll Linux checks passed.');
process.exit(failures ? 1 : 0);
