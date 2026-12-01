[← Back to README](../README.md)

# 1. Off your screen

*The browser runs headed in a VM, and agents reach it through a loopback tunnel.*

<p align="center"><img src="../assets/fig-overview.png" width="100%" alt="Two panels. Left: a hand rests on a mouse in front of a monitor whose screen stays clear. Right: the robot agent types at a green browser window inside a white box set off to the side."></p>

Automation browsers on the host get in the way of the person at the keyboard. A window opens over the editor, takes focus in the middle of a sentence or plays a video's sound. Moving those windows off screen is fragile, because the operating system brings them back whenever the browser opens a tab.

A VM removes the problem instead of hiding it. The browser draws to the guest's display, so nothing reaches your screen, your focus or your speakers. The VM window can stay minimized or on another desktop, and you open it only when you want to watch or step in.

## The rule

Run one Chromium-based browser, headed, inside the VM, on a dedicated persistent profile. Bind its DevTools port to the guest's loopback. Reach it from the host only through an SSH local forward that binds the host's loopback.

```text
127.0.0.1:19300 (host)  --ssh-->  127.0.0.1:9300 (guest)   signed-in browser
127.0.0.1:19301 (host)  --ssh-->  127.0.0.1:9301 (guest)   capture browser
```

These are example ports. Set `OSVB_SIGNED_IN_URL` and `OSVB_CAPTURE_URL` to match your own forwards.

## Why headed

A headed browser on a real display presents like a person's browser, so sites challenge it less often than a headless one. Its profile persists between runs, so a sign-in you do once in the VM window stays valid for every later agent run. Recent Chrome releases refuse remote debugging on the default profile, so `start-browsers.sh` always passes a dedicated `--user-data-dir`.

## The code

`setup/guest/start-browsers.sh` starts both browsers in the guest with `--mute-audio` and loopback DevTools ports, and does nothing when a port already answers. `setup/host/tunnel.sh` holds both forwards open and reconnects. `lib/tunnel.mjs` builds the same forward arguments and refuses anything that is not loopback:

```js
args.push('-L', `127.0.0.1:${Number(local)}:127.0.0.1:${Number(remote)}`);
```

---

[Next →](02-attach-never-launch.md) (2. Attach, never launch)
