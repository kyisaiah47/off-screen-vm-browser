#!/bin/sh
# Container entrypoint: display, window manager, VNC, both browsers, and socat bridges from the
# container interface to the loopback-only DevTools and VNC ports.
set -eu
Xvfb "$DISPLAY" -screen 0 1440x900x24 -nolisten tcp &
sleep 1
openbox >/dev/null 2>&1 &
if [ -n "${VNC_PASSWORD:-}" ]; then
  x11vnc -display "$DISPLAY" -rfbport 5901 -localhost -forever -shared -quiet -passwd "$VNC_PASSWORD" &
else
  x11vnc -display "$DISPLAY" -rfbport 5901 -localhost -forever -shared -quiet -nopw &
fi
socat TCP-LISTEN:5900,fork,reuseaddr TCP:127.0.0.1:5901 &
socat TCP-LISTEN:9300,fork,reuseaddr TCP:127.0.0.1:"$OSVB_SIGNED_PORT" &
socat TCP-LISTEN:9301,fork,reuseaddr TCP:127.0.0.1:"$OSVB_CAPTURE_PORT" &
# Keep the browsers running, like the guest units do.
while :; do start-browsers.sh || true; sleep 30; done
