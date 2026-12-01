<div align="center">

<img src="assets/banner.png" width="100%" alt="A white robot works in a green browser window inside a box on the right, while a person's monitor on the left stays clear.">

[![Works with Claude Code · Codex](https://img.shields.io/badge/works%20with-Claude%20Code%20%C2%B7%20Codex-111111)](#quickstart)
[![License: source-available](https://img.shields.io/badge/license-source--available-lightgrey)](LICENSE)

</div>

> **off-screen VM browser** *noun*
> A headed browser runs inside a virtual machine, keeps signed-in sessions in a persistent profile, and accepts coding-agent connections over CDP through a loopback-only tunnel. It appears on your screen only when you open the VM window.
>
> *Agents use a real browser, and your screen stays clear.*

The pattern uses the Chrome DevTools Protocol, puppeteer's connect mode, SSH local forwards and an ordinary VM. The repo uses an essay with working code beside it, following permission-slips by the same author. ([permission-slips](https://github.com/kyisaiah47/permission-slips))

## The problem

Coding agents now sign in to dashboards, fill forms, read pages behind a login and take screenshots. Each of those jobs needs a browser.

A browser launched on your own machine competes with you for it. Windows pop up in front of your work, take focus while you type, play audio from a video tab and move with the mouse. Several agents running in parallel each open their own window.

A headless browser stays out of sight but gets blocked more often. Many sites detect it and serve a CAPTCHA or an error page. It also starts from an empty profile on every run, so the agent has to sign in again and trips more checks.

Handing the agent your everyday browser keeps it signed in and headed. It also puts your personal sessions within reach of every tool call, and the agent's tabs take over the browser you are using.

**How can agents use a real, signed-in browser without taking your screen or personal sessions?**

## How it works

The browser runs headed inside a VM on a persistent profile that you sign in to once. Its DevTools port listens on the guest's loopback. The host reaches it through an SSH forward that also binds loopback only. Agents attach through that tunnel, open and close their own tabs, and disconnect. They never launch a browser of their own.

The VM window can stay minimized or on another desktop. Nothing the agents do reaches your screen, your keyboard focus or your speakers. When a site asks for a CAPTCHA, the agent stops and tells you. You open the VM window, clear the check by hand and leave the browser running.

<p align="center"><img src="assets/fig-overview.png" width="100%" alt="Two panels. Left: a hand rests on a mouse in front of a monitor whose screen stays clear. Right: the robot agent types at a green browser window inside a white box set off to the side."></p>

```mermaid
flowchart LR
    subgraph Host["Your machine"]
        Agent["Agent<br/>(Claude Code, Codex)"]
        Guard["guard.py<br/>(PreToolUse hook)"]
        Lib["attach() / withTab()<br/>own tabs, lock, wipe guard"]
        T1["127.0.0.1:19300"]
        T2["127.0.0.1:19301"]
    end
    subgraph VM["VM (off your screen)"]
        Signed["Signed-in browser<br/>headed, persistent profile<br/>127.0.0.1:9300"]
        Capture["Capture browser<br/>never signed in<br/>127.0.0.1:9301"]
    end
    Human(["You, only when needed:<br/>open the VM window"])
    Agent -- tool call --> Guard
    Guard -- launch or wipe: deny --> Agent
    Agent --> Lib
    Lib --> T1
    Lib --> T2
    T1 == SSH forward ==> Signed
    T2 == SSH forward ==> Capture
    Human -. clears a CAPTCHA .-> Signed
```

## The five rules

The pattern has five rules. Each rule has its own page with the reason behind it and the code that enforces it.

| # | Rule | One line |
|---|------|----------|
| 1 | [Off your screen](docs/01-off-your-screen.md) | The browser runs headed in a VM, and agents reach it through a loopback tunnel. |
| 2 | [Attach, never launch](docs/02-attach-never-launch.md) | A hook blocks any browser launch on the host. |
| 3 | [Borrow, don't own](docs/03-borrow-dont-own.md) | Agents disconnect, close only their own tabs, take a lock when they share an account, and never raise a window or play sound. |
| 4 | [Never wipe the signed-in browser](docs/04-never-wipe.md) | Cookie and storage clears are refused there, and a second clean browser takes the jobs that need an empty jar. |
| 5 | [Hand off challenges](docs/05-hand-off-challenges.md) | On a CAPTCHA the agent halts, and you clear it in the VM window. |

## Why not headless, and why not your own browser

- **Headless.** Sites detect headless browsers more readily and answer them with challenges or errors. A headless run usually starts from a fresh profile, so no sign-in survives between runs.
- **A browser on your machine.** An automation browser on the host steals focus, opens windows and plays audio while you work. Your everyday browser also holds your personal sessions, and those should stay out of an agent's reach.
- **A browser in a VM.** A headed browser in a VM keeps a persistent profile, so it stays signed in between runs. It runs outside your screen, and you can open its window when you need to step in.

## Quickstart

Set up a VM with a desktop session and a Chromium-based browser, then start the two browsers inside it. There are guides for a macOS host with UTM and for a Linux VM or container. ([macOS + UTM](docs/setup-macos-utm.md), [Linux](docs/setup-linux.md))

```sh
# inside the VM
BROWSER="google-chrome" ./setup/guest/start-browsers.sh
```

Open the tunnel from the host. Keep it running under launchd or systemd. The setup guides include unit files.

```sh
# on the host
OSVB_GUEST=agent@vm.local OSVB_KEY=~/.ssh/osvb_vm ./setup/host/tunnel.sh
node bin/osvb.mjs status
```

Install the hooks. In Claude Code:

```text
/plugin marketplace add kyisaiah47/off-screen-vm-browser
/plugin install off-screen-vm-browser@off-screen-vm-browser
```

For Codex, see the Codex setup guide. ([Codex](docs/codex.md), [Claude Code](docs/claude-code.md))

Drive the browser from agent code. `puppeteer-core` is a peer dependency.

```js
import puppeteer from 'puppeteer-core';
import { withTab, withCaptureTab, haltOnChallenge } from 'off-screen-vm-browser';

// Signed-in work: an own tab on the VM browser, closed afterwards, browser left running.
await withTab(async (page) => {
  await haltOnChallenge(page, { key: 'example.com' }); // stops and tells you if a CAPTCHA is up
  console.log(await page.title());
}, { puppeteer, url: 'https://example.com/account', lock: 'example.com' });

// Screenshots and clean-jar work go to the capture browser.
await withCaptureTab((page) => page.screenshot({ path: 'shot.png' }), { puppeteer, url: 'https://example.com/' });
```

## Opera Neon, if you want it

Any Chromium-based browser works. Opera Neon is one optional choice, because it ships its own agent features. Its MCP Connector lets an external client such as Claude Code read tabs, read page content and take screenshots by default, with clicks, typing, navigation and form filling as opt-in tools. Neon also has a built-in agent, Neon Do, and both features need a Neon subscription. ([details](docs/opera-neon.md))

## Security

One browser that holds many signed-in sessions and that agents can drive is a large blast radius. A prompt injection on any page the agent reads can try to use every session in that browser.

- **The VM boundary.** The browser, its profile and its cookies live in the guest. Your host browser, keychain and files stay out of it.
- **Loopback only.** The DevTools port binds the guest's loopback and the forward binds the host's loopback. Nothing on your network can reach CDP, and `attach()` refuses a non-loopback endpoint.
- **Gate risky actions.** Sign in to the accounts the agents need and nothing else. Gate the actions that matter, such as posting, paying or sending, with permission-slips, so a slip you type is required for each one. ([permission-slips](https://github.com/kyisaiah47/permission-slips))

The full threat model is in its own page. ([security](docs/security.md))

## Limits

- The hook matches command and code text. A launch reached through an indirect path it cannot see is not caught. The runtime wipe guard in the library covers puppeteer connections made through `attach()`.
- A container shares the host kernel, so it is a weaker boundary than a full VM.
- Headed and signed in reduces bot checks. It does not end them, and that is why the hand-off exists.

## Prior art and thanks

This repo draws on the Chrome DevTools Protocol and puppeteer's connect mode, SSH local forwarding, UTM and QEMU, Xvfb and VNC for headed browsers without a monitor, and the hooks systems in Claude Code and Codex that make an outside guard possible.

## License

Copyright 2026 Isaiah Kim. Released under the skills license in LICENSE: you may install, use and privately adapt it. Isaiah Kim ([kyisaiah47](https://github.com/kyisaiah47)). [LICENSE](LICENSE) · [PRIVACY.md](PRIVACY.md)
