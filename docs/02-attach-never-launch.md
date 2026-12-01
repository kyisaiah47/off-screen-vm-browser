[← Back to README](../README.md)

# 2. Attach, never launch

*A hook blocks any browser launch on the host.*

<p align="center"><img src="../assets/fig-launch.png" width="100%" alt="Two panels. Left: the robot tries to unwrap its own browser package on the host desk, and a red X marks it as blocked. Right: the robot plugs a cable into the side of the VM box, whose green window glows inside."></p>

Agents reach for whatever they know. Asked to check a page, many will write a Playwright script that starts a fresh Chromium on your machine. That browser opens on your screen, holds no sessions, and gets the sign-in prompts and bot checks the VM browser was set up to avoid.

An instruction in the prompt does not stop this reliably. A long task or a summarised history can outweigh it. The check has to run outside the model, before the tool call.

## The rule

`hooks/guard.py check` runs as a `PreToolUse` hook on every shell command and file write. It denies a call that starts a browser on the host and tells the agent to attach instead.

It matches these forms:

- the Playwright launch calls on Chromium, Firefox or WebKit, including the persistent-context and server variants
- Puppeteer's launch call, from the `puppeteer`, `puppeteer-core` or `puppeteer-extra` package
- the Playwright CLI commands that install, open or record with a bundled browser
- a Chrome-family binary run with the headless, remote-debugging or screenshot flags
- tools that drive the host browser, by tool-name pattern (`deny_tools` in the config)

When a shell command runs a local script, the guard reads that script too, so code written earlier is judged when it runs. Comment lines are skipped. The exact patterns are in `hooks/guard.py`.

```json
{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
  "permissionDecisionReason": "BLOCKED: this starts a browser on the host (...). Agents attach, never launch: connect to the VM browser over the tunnel with attach()/withTab(), or withCaptureTab() for screenshots and clean-jar work."}}
```

## What it lets through

- Commands that run in the guest: a shell command starting with `ssh`, `docker` or `podman`.
- Files under a guest path (`/guest/` by default), such as `setup/guest/start-browsers.sh`.
- Markdown and text files, which describe launches without running them.

## The attach side

`attach()` connects with puppeteer's `connect` to the endpoint on host loopback and refuses any other host. It sets `defaultViewport: null`, so pages keep the real window size of the VM browser.

Puppeteer is used rather than Playwright for the attach. Some Playwright versions send a download-behaviour command when connecting over CDP, and a stock Chrome rejects it and drops the socket. If your Playwright version connects cleanly, `guardPlaywrightContext()` adds the wipe guard to its context.

## Fails closed

If a config file exists but cannot be parsed, every guarded call is denied until it is fixed. With no config, the defaults apply.

---

[← Prev](01-off-your-screen.md) (1. Off your screen) | [Next →](03-borrow-dont-own.md) (3. Borrow, don't own)
