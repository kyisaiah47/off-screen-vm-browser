#!/bin/sh
# start-browsers.sh: runs INSIDE the VM (or container), from its desktop session.
#
# Starts two instances of one Chromium-based browser, each on its own profile, each with its
# DevTools port on the guest's loopback only:
#   signed-in  port $OSVB_SIGNED_PORT  (default 9300)  profile $OSVB_PROFILES/signed-in
#   capture    port $OSVB_CAPTURE_PORT (default 9301)  profile $OSVB_PROFILES/capture
# A port that already answers is left alone, so this is safe to run on a timer.
#
# Linux:  BROWSER=<binary or path>      (google-chrome, chromium, microsoft-edge, brave-browser)
# macOS:  BROWSER_APP="<app name>"      ("Google Chrome", "Chromium", "Opera Neon")
# Extra flags for every instance: OSVB_EXTRA_FLAGS (word-split).
set -eu

SIGNED_PORT="${OSVB_SIGNED_PORT:-9300}"
CAPTURE_PORT="${OSVB_CAPTURE_PORT:-9301}"
PROFILES="${OSVB_PROFILES:-$HOME/.osvb}"
EXTRA="${OSVB_EXTRA_FLAGS:-}"
BROWSER="${BROWSER:-google-chrome}"
if [ "$(uname)" = Darwin ]; then
  BROWSER_APP="${BROWSER_APP:-Google Chrome}"
fi

answers() { curl -sf --max-time 2 "http://127.0.0.1:$1/json/version" >/dev/null 2>&1; }

start_one() {
  port="$1"; profile="$2"
  if answers "$port"; then echo "osvb: port $port already answers"; return 0; fi
  mkdir -p "$profile"
  # A dedicated --user-data-dir is required: recent Chrome refuses remote debugging on the
  # default profile. Debugging binds 127.0.0.1 by default. Background throttling is off so tabs
  # keep running while the VM window is minimized.
  # shellcheck disable=SC2086
  set -- --remote-debugging-port="$port" --user-data-dir="$profile" --mute-audio \
    --no-first-run --no-default-browser-check \
    --disable-background-timer-throttling --disable-renderer-backgrounding \
    --disable-backgrounding-occluded-windows $EXTRA about:blank
  if [ "$(uname)" = Darwin ]; then
    open -na "$BROWSER_APP" --args "$@"
  else
    nohup "$BROWSER" "$@" >/dev/null 2>&1 &
  fi
  i=0
  while [ $i -lt 40 ]; do
    if answers "$port"; then echo "osvb: port $port up ($profile)"; return 0; fi
    sleep 0.5; i=$((i + 1))
  done
  echo "osvb: port $port did not answer within 20s" >&2
  return 1
}

start_one "$SIGNED_PORT" "$PROFILES/signed-in"
start_one "$CAPTURE_PORT" "$PROFILES/capture"
