/**
 * Running one of the app's own scripts, and the tray icon when that fails:
 *
 *   npm run tray-check -w @everything/agent
 *
 * A made-up script in a throwaway folder, never `restart.ps1` or `stop.ps1`, so
 * the app running beside this is left alone. Windows only: elsewhere there is
 * no PowerShell and no tray, and it says so and passes.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchArgs, launchEnv } from '@everything/shared/launch';

if (process.platform !== 'win32') {
  console.log('Windows only: nothing to check here.');
  process.exit(0);
}

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`);
  if (!ok) failures++;
}
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
async function until(is: () => boolean, ms = 20_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (is()) return true;
  return is();
}

// Everything a path can hold that either shell might read as its own.
const dir = join(mkdtempSync(join(tmpdir(), 'tray-check-')), "it's 100% here");
mkdirSync(dir, { recursive: true });
const script = join(dir, 'probe.ps1');
writeFileSync(script, 'param([switch]$Open, [string]$Mark)\nWrite-Host "says $Mark"\nSet-Content -LiteralPath (Join-Path $PSScriptRoot "$Mark.txt") -Value "open=$Open"\n');
const log = join(dir, 'tray.log');
const read = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf16le') + readFileSync(file, 'utf8') : '');

function launch(mark: string): void {
  spawn('cmd.exe', launchArgs(), { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ...launchEnv(script, { Open: true, Mark: mark }, log) } }).unref();
}
/** Hold a log open the way a script writing to it does. */
async function hold(file: string): Promise<() => Promise<void>> {
  const ready = `${file}.held`;
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-Command', "& { 'holding'; Set-Content -LiteralPath $env:READY -Value 1; Start-Sleep 60 } *>> $env:HOLD"],
    { stdio: 'ignore', windowsHide: true, env: { ...process.env, HOLD: file, READY: ready } }
  );
  if (!(await until(() => existsSync(ready)))) throw new Error('could not hold the log');
  return async () => {
    const gone = new Promise((done) => child.once('exit', done));
    child.kill();
    await gone;
  };
}

try {
  launch('free');
  check('a script runs, with its switches', (await until(() => existsSync(join(dir, 'free.txt')))) && /open=True/.test(read(join(dir, 'free.txt'))), read(join(dir, 'free.txt')));
  check('  ...and what it says is in the log', await until(() => read(log).includes('says free')), read(log));
  await wait(500);

  const release = await hold(log);
  launch('busy');
  check('it still runs while another script has the log', await until(() => existsSync(join(dir, 'busy.txt'))));
  check('  ...writing to the next one', await until(() => read(join(dir, 'tray-2.log')).includes('says busy')));
  await wait(500);
  const more = [await hold(join(dir, 'tray-2.log')), await hold(join(dir, 'tray-3.log'))];
  launch('none');
  check('  ...and with no log to be had', await until(() => existsSync(join(dir, 'none.txt'))));
  for (const end of [release, ...more]) await end();

  /* The icon, with a Restart that stops nothing. */
  const { createTray } = await import('../tray.js');
  const said: string[] = [];
  const error = console.error;
  console.error = (...words: unknown[]) => void said.push(words.join(' '));
  let asked = '';
  const tray = createTray({
    tooltip: 'Blue Everything (tray-check)',
    onOpen: () => undefined,
    // What cmd does with a script that then fails: hands it over and leaves with 0.
    run: (name) => {
      asked = name;
      return spawn('cmd.exe', ['/c', 'exit 0'], { stdio: 'ignore', windowsHide: true });
    },
    leftBehindMs: 1500,
  });
  tray.quit();
  await wait(1000);
  check('Stop takes the icon down and waits', asked === 'stop.ps1' && said.length === 0, `${asked} ${said.join()}`);
  // Said only when Windows took the icon back: adding one that is there already is refused.
  const back = await until(() => said.some((s) => s.includes('the icon is back')), 3000);
  console.error = error;
  check('  ...and puts it back when the app was not stopped', back, said.join());
  tray.destroy();
} finally {
  rmSync(join(dir, '..'), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
console.log(failures === 0 ? '\nAll good' : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
