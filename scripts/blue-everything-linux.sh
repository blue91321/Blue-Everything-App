#!/bin/sh
# Blue Everything on Linux: the agent, signed in to your Blue Everything on
# another machine (2026-11-29, for a Steam Frame; any x64 or arm64 Linux).
#
#   sh blue-everything.sh               start it, signing in first if needed
#   sh blue-everything.sh sign-in       sign in again (a code from Settings -> Devices)
#   sh blue-everything.sh stop          stop it
#   sh blue-everything.sh status        is it running, and where is it signed in
#   sh blue-everything.sh autostart on  start with your session, game mode too (systemd)
#   sh blue-everything.sh autostart off
#   sh blue-everything.sh doctor        what it can see of this machine
#   sh blue-everything.sh logs          the end of its log
#
# The Linux counterpart of desktop.ps1. It brings its own Node, as the Windows
# app does: fetched once from nodejs.org into runtime/, checked against the
# SHA-256 nodejs.org publishes, and never installed anywhere else. Nothing here
# needs root, and nothing is written outside this folder except the systemd
# unit `autostart on` puts in ~/.config/systemd/user.
#
# The agent runs on plain Node (`scripts/ts-resolve.mjs`), with no tsx, so the
# folder has nothing compiled for one platform in it.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
# At the top of the download, or in scripts/ in the repository.
if [ -d "$here/packages/agent" ]; then root=$here; else root=$(dirname -- "$here"); fi

NODE_MAJOR=24
# The same floor runtime/node is held to on Windows (node-runtime.ps1).
NODE_MIN=24.22.3
UNIT=blue-everything.service
unit_file=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$UNIT

agent_dir=$root/packages/agent
config=$agent_dir/agent.config.json
logs=$root/logs
pidfile=$logs/agent.pid

die() {
  echo "$*" >&2
  exit 1
}

case $(uname -m) in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) die "Blue Everything runs on x64 and arm64 Linux, and this is $(uname -m)." ;;
esac
node_dir=$root/runtime/node-linux-$arch
node=$node_dir/bin/node

# Is version $1 at least $2?
version_ge() {
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]
}

fetch_node() {
  command -v curl >/dev/null || die "Needs curl to fetch Node.js once."
  echo "Downloading Node.js $NODE_MAJOR for Linux $arch into this folder (about 30MB)..."
  version=$(curl -fsSL https://nodejs.org/dist/index.json | grep -o "\"version\":\"v$NODE_MAJOR\.[0-9]*\.[0-9]*\"" | head -n 1 | cut -d '"' -f 4)
  [ -n "$version" ] || die "Could not find a Node.js $NODE_MAJOR release on nodejs.org."
  version_ge "${version#v}" "$NODE_MIN" || die "The newest Node.js $NODE_MAJOR on nodejs.org ($version) is older than $NODE_MIN."
  name=node-$version-linux-$arch
  work=$(mktemp -d)
  curl -fsSL -o "$work/$name.tar.gz" "https://nodejs.org/dist/$version/$name.tar.gz"
  # A download cut short or altered on the way is refused here, not unpacked into the folder the app runs from.
  want=$(curl -fsSL "https://nodejs.org/dist/$version/SHASUMS256.txt" | grep "  $name.tar.gz\$" | cut -d ' ' -f 1)
  got=$(sha256sum "$work/$name.tar.gz" | cut -d ' ' -f 1)
  if [ -z "$want" ] || [ "$got" != "$want" ]; then
    rm -rf "$work"
    die "The Node.js download did not match the checksum nodejs.org publishes for $name.tar.gz."
  fi
  tar -xzf "$work/$name.tar.gz" -C "$work"
  mkdir -p "$root/runtime"
  # Moved aside rather than deleted first, so a failure leaves the old one working.
  rm -rf "$node_dir.old"
  if [ -d "$node_dir" ]; then mv "$node_dir" "$node_dir.old"; fi
  mv "$work/$name" "$node_dir"
  rm -rf "$node_dir.old" "$work"
  echo "Node.js $version is in runtime/node-linux-$arch."
}

ensure_ready() {
  if [ ! -x "$node" ] || ! version_ge "$("$node" -p process.versions.node)" "$NODE_MIN"; then fetch_node; fi
  # The app's shared code, where the agent's imports look for it. Relative, so moving the folder keeps it.
  link=$root/node_modules/@everything/shared
  if [ ! -e "$link/package.json" ]; then
    mkdir -p "$root/node_modules/@everything"
    rm -rf "$link"
    ln -s ../../packages/shared "$link"
  fi
  mkdir -p "$logs"
}

signed_in() {
  [ -f "$config" ] && grep -q '"token"' "$config"
}

sign_in() {
  ensure_ready
  (cd "$agent_dir" && "$node" --import "$root/scripts/ts-resolve.mjs" src/cli/sign-in.ts "$@")
}

# Matched by this folder with its separator, so a folder whose name extends this one's is not taken for it.
running() {
  [ -f "$pidfile" ] || return 1
  pid=$(cat "$pidfile")
  [ -r "/proc/$pid/cmdline" ] && tr '\0' ' ' <"/proc/$pid/cmdline" | grep -qF "$agent_dir/"
}

service_on() {
  [ -f "$unit_file" ] && systemctl --user is-enabled --quiet "$UNIT" 2>/dev/null
}

start() {
  ensure_ready
  signed_in || sign_in
  if service_on; then
    systemctl --user restart "$UNIT"
    echo "Started (systemd, $UNIT). Popups arrive as desktop notifications."
    return
  fi
  if running; then
    echo "Already running (pid $(cat "$pidfile"))."
    return
  fi
  if [ -f "$logs/agent.log" ]; then mv "$logs/agent.log" "$logs/agent.prev.log"; fi
  cd "$agent_dir"
  # --expose-gc: switching a package off gives its memory back (CLAUDE.md, Leanness).
  nohup "$node" --expose-gc --import "$root/scripts/ts-resolve.mjs" "$agent_dir/src/index.ts" >"$logs/agent.log" 2>&1 &
  echo $! >"$pidfile"
  sleep 2
  if ! running; then
    echo "It stopped as it started:" >&2
    tail -n 8 "$logs/agent.log" >&2
    exit 1
  fi
  echo "Running. Popups arrive as desktop notifications; 'sh $0 autostart on' keeps it on."
}

stop() {
  stopped=no
  if [ -f "$unit_file" ] && systemctl --user is-active --quiet "$UNIT" 2>/dev/null; then
    systemctl --user stop "$UNIT"
    stopped=yes
  fi
  if running; then
    kill "$(cat "$pidfile")"
    stopped=yes
  fi
  rm -f "$pidfile"
  if [ "$stopped" = yes ]; then echo "Stopped."; else echo "It was not running."; fi
}

status() {
  if signed_in; then
    echo "Signed in to $(grep -o '"serverUrl": *"[^"]*"' "$config" | cut -d '"' -f 4)"
  else
    echo "Not signed in: sh $0 sign-in"
  fi
  if service_on && systemctl --user is-active --quiet "$UNIT"; then
    echo "Running, and starts with your session ($UNIT)."
  elif running; then
    echo "Running (pid $(cat "$pidfile")); not set to start with your session."
  else
    echo "Not running."
  fi
}

autostart() {
  case ${1:-} in
    on)
      ensure_ready
      signed_in || sign_in
      command -v systemctl >/dev/null || die "Starting with your session needs systemd, which this machine does not have."
      if running; then kill "$(cat "$pidfile")"; rm -f "$pidfile"; fi
      mkdir -p "$(dirname -- "$unit_file")"
      cat >"$unit_file" <<UNIT_END
[Unit]
Description=Blue Everything (the agent)

[Service]
WorkingDirectory=$agent_dir
ExecStart="$node" --expose-gc --import "$root/scripts/ts-resolve.mjs" "$agent_dir/src/index.ts"
Restart=on-failure
RestartSec=30
StandardOutput=append:$logs/agent.log
StandardError=append:$logs/agent.log

[Install]
WantedBy=default.target
UNIT_END
      systemctl --user daemon-reload
      systemctl --user enable --now "$UNIT"
      echo "It starts with your session now, in desktop and game mode. 'sh $0 autostart off' undoes it."
      ;;
    off)
      if [ -f "$unit_file" ]; then
        systemctl --user disable --now "$UNIT" 2>/dev/null || true
        rm -f "$unit_file"
        systemctl --user daemon-reload
      fi
      echo "It no longer starts with your session."
      ;;
    *) die "autostart on, or autostart off" ;;
  esac
}

case ${1:-start} in
  start) start ;;
  sign-in) shift; sign_in "$@" ;;
  stop) stop ;;
  status) status ;;
  autostart) autostart "${2:-}" ;;
  doctor)
    ensure_ready
    (cd "$agent_dir" && "$node" --import "$root/scripts/ts-resolve.mjs" src/doctor.ts)
    ;;
  logs) tail -n 40 "$logs/agent.log" ;;
  *) die "start, sign-in, stop, status, autostart on|off, doctor or logs" ;;
esac
