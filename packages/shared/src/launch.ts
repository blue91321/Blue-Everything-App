/**
 * What PowerShell is told when the app runs one of its own scripts: the tray's
 * Restart, Stop and Open (agent), and Restart, Update and Start the agent from
 * the app (server). The one copy, so the two cannot differ.
 *
 * The script, its parameters and its log arrive as environment variables, so
 * nothing from a path is in the command text, which cmd.exe reads before
 * PowerShell does. Parameters are splatted as a hashtable: an array splat passes
 * `-Open` as a plain string rather than binding it.
 *
 * **A log that cannot be written never stops the script (2026-12-24).** `*>>`
 * opens its file before the script runs a line and holds it until the script
 * ends, and a second one on the same file is refused, which ends the command
 * there. Opening the window from the tray keeps `tray.log` for up to sixteen
 * seconds, so a Restart clicked in that time took the icon away and restarted
 * nothing. A log in use is passed over for `tray-2.log`, then `tray-3.log`, and
 * with none to be had the script runs without one.
 */
export const LAUNCH_COMMAND =
  '$p = @{}; (ConvertFrom-Json $env:EVERYTHING_LAUNCH_PARAMS).psobject.Properties | ForEach-Object { $p[$_.Name] = $_.Value }; ' +
  '$to = $null; foreach ($end in @($null, 2, 3)) { ' +
  "$try = $env:EVERYTHING_LAUNCH_LOG; if ($end) { $try = $try -replace '\\.log$', ('-' + $end + '.log') }; " +
  "try { [IO.File]::Open($try, 'Append', 'Write', 'Read').Close(); $to = $try; break } catch { } }; " +
  'if ($to) { & $env:EVERYTHING_LAUNCH_SCRIPT @p *>> $to } else { & $env:EVERYTHING_LAUNCH_SCRIPT @p *> $null }';

/** What `cmd.exe` is given: `start` makes a process that outlives whoever asked for it. */
export const launchArgs = (): string[] => [
  '/c',
  'start',
  '/b',
  '',
  'powershell.exe',
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-Command',
  LAUNCH_COMMAND,
];

export const launchEnv = (script: string, params: Record<string, string | boolean>, log: string): Record<string, string> => ({
  EVERYTHING_LAUNCH_SCRIPT: script,
  EVERYTHING_LAUNCH_PARAMS: JSON.stringify(params),
  EVERYTHING_LAUNCH_LOG: log,
});
