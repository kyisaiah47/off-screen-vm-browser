[← Back to README](../README.md)

# 5. Hand off challenges

*On a CAPTCHA the agent halts, and you clear it in the VM window.*

<p align="center"><img src="../assets/fig-challenge.png" width="100%" alt="Three panels. Left: the green window in the VM box shows a puzzle with a missing piece, and the robot steps back with its hands up under a red X. Middle: a person's hand reaches in and places the missing piece. Right: the puzzle is gone and the robot works at the green window again."></p>

A headed, signed-in browser meets fewer bot checks, but it still meets some. An agent that retries through a challenge, or tries to solve it, gets the account flagged faster. A person clearing it by hand takes a few seconds.

The VM makes the hand-off cheap. The browser is already running with the challenge on screen. You open the VM window, clear it, and close the window again. The agent never needs a new session.

## The rule

On the first detection the agent stops, makes no further attempts for that key, and tells you what is open. The challenge tab stays open. The agent resumes only after the challenge is gone.

## The code

`detectChallenge()` reads URL, title, body text and frame URLs and returns a kind: `cloudflare`, `recaptcha`, `hcaptcha`, `arkose`, `datadome`, `perimeterx`, `checkpoint` or `captcha`. It never clicks, types, reloads or navigates. Invisible pre-check frames are ignored, and a long article that only mentions a CAPTCHA far down the page does not count.

There are two ways to resume:

```js
// 1. Halt and exit. The halt is recorded per key; later runs refuse to start until it is lifted.
assertNotHalted('example.com');
await haltOnChallenge(page, { key: 'example.com' }); // throws ChallengeHalt with the message for you

// 2. Stay and wait. The agent polls the same page until you have cleared it in the VM window.
const { cleared } = await waitForClear(page, { timeoutMs: 10 * 60_000 });
```

The message the agent passes on:

```text
CHALLENGE_HALT: a cloudflare challenge is open for example.com (Just a moment...). The agent stopped and made no further attempts. Open the VM window, clear it by hand in that tab, then resume (or run: osvb clear example.com).
```

## Lifting a halt

`osvb clear <key>` lifts a recorded halt. It reads the browser's `/json/list` without attaching to any page. It refuses while any tab still shows a challenge, and it refuses when the browser cannot be read, because clearing on an unknown state sends the agent straight back to the challenge.

```sh
node bin/osvb.mjs halts
node bin/osvb.mjs clear example.com
```

---

[← Prev](04-never-wipe.md) (4. Never wipe the signed-in browser) | [Next →](security.md) (Security)
