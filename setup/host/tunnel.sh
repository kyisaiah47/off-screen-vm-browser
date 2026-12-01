#!/bin/sh
# tunnel.sh: runs on the HOST. One SSH process carrying both forwards, loopback on both ends:
#   127.0.0.1:$OSVB_LOCAL_SIGNED  -> guest 127.0.0.1:$OSVB_SIGNED_PORT   (19300 -> 9300)
#   127.0.0.1:$OSVB_LOCAL_CAPTURE -> guest 127.0.0.1:$OSVB_CAPTURE_PORT  (19301 -> 9301)
# Reconnects when the link drops. Run it under launchd or systemd (see the unit files here).
#
#   OSVB_GUEST=agent@vm.local OSVB_KEY=~/.ssh/osvb_vm ./tunnel.sh
set -eu
: "${OSVB_GUEST:?set OSVB_GUEST=user@guest}"
KEY="${OSVB_KEY:-$HOME/.ssh/osvb_vm}"
LS="${OSVB_LOCAL_SIGNED:-19300}"; LC="${OSVB_LOCAL_CAPTURE:-19301}"
GS="${OSVB_SIGNED_PORT:-9300}";   GC="${OSVB_CAPTURE_PORT:-9301}"

while :; do
  ssh -i "$KEY" \
    -o StrictHostKeyChecking=yes -o BatchMode=yes -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
    -N -L "127.0.0.1:$LS:127.0.0.1:$GS" -L "127.0.0.1:$LC:127.0.0.1:$GC" "$OSVB_GUEST" || true
  echo "osvb tunnel: ssh exited; reconnecting in 5s" >&2
  sleep 5
done
