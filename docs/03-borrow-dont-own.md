[← Back to README](../README.md)

# 3. Borrow, don't own

*Agents disconnect, close only their own tabs, take a lock when they share an account, and never raise a window or play sound.*

<p align="center"><img src="../assets/fig-borrow.png" width="100%" alt="Three panels. The robot slides its own green tab in beside the grey tabs in the VM box, works with it, then takes only its own tab and walks away, leaving the box and every grey tab in place."></p>

The VM browser is shared. Several agents use it at once, sessions persist across runs, and you may be looking at a tab yourself. One careless call breaks the browser for everyone else.

## The rule

| Do | Never |
|----|-------|
| `browser.disconnect()` | `browser.close()`, which kills the shared browser |
| Close the tabs this process opened | Close tabs by URL match or tabs another agent opened |
| Reuse only your own tabs (`findPage`) | Take over an existing tab you found in the browser |
| Hold a lock while you drive a shared account | Sign in or post from one account in two agents at once |
| Leave a challenge tab open for the human | Close a tab someone may be typing into |
| Mute media and emulate focus | `bringToFront()` or anything that raises a window |

## The code

`attach()` returns a session that enforces each row:

- `browser.close` is replaced with a function that throws. `done()` closes own tabs and calls `disconnect()`.
- Every tab from `newPage()` is recorded with its CDP target id. `done()` closes those tabs. An exit hook closes them over `/json/close` if the process dies without calling `done()`.
- `keepPage(p)` exempts a tab meant to outlive the run, such as a sign-in page left for you. A tab marked by the challenge halt is also left open.
- `findPage(re)` searches only this process's tabs.
- `newPage()` installs a script that forces media elements muted, turns on `Emulation.setFocusEmulationEnabled` so pages behave as focused, makes `bringToFront()` a no-op, and dismisses dialogs. A `beforeunload` prompt is accepted so the agent's own navigation goes through.

```js
const s = await attach({ puppeteer, lock: 'account:work-email' });
try {
  const page = await s.newPage();
  // ...
} finally {
  await s.done(); // own tabs closed, lock released, browser left running
}
```

## The lock

<p align="center"><img src="../assets/fig-lock.png" width="100%" alt="Two panels. Left: two robots reach for the same green window, and a red X marks the second one. Right: one robot works inside the padlocked box while the other waits its turn outside."></p>

Own tabs keep agents apart for most work. Two agents driving the same account still race on the same session, even from separate tabs. `lock: '<key>'` takes a file lock for that key until `done()`. The lock is exclusive across processes and within one process. A lock left by a dead process is taken over. A live holder is never evicted: the waiter times out with `LOCK_TIMEOUT` and the holder's pid and owner in the message.

## Sound

Start the VM browsers with `--mute-audio`, which `start-browsers.sh` does, and give the VM no sound device. The in-page mute covers media elements in tabs that `attach()` opens.

---

[← Prev](02-attach-never-launch.md) (2. Attach, never launch) | [Next →](04-never-wipe.md) (4. Never wipe the signed-in browser)
