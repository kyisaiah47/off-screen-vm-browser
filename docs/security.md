[← Back to README](../README.md)

# Security

This pattern concentrates risk on purpose. One browser holds sessions for many accounts, and agents can drive it. Anyone who can reach its DevTools port can read every cookie and act as you on every site it is signed in to. Plan for that.

## What the pattern contains

| Layer | What it stops |
|-------|---------------|
| The VM | The browser and its profile cannot read your host files, host browser or keychain. A browser exploit lands in the guest. |
| Guest loopback | The DevTools port is not reachable from the VM network or your LAN. |
| Host loopback | The forward binds `127.0.0.1`, so other machines cannot use your tunnel. `attach()` refuses a non-loopback endpoint. |
| SSH key and pinned host key | Only your host opens the forward, with `StrictHostKeyChecking=yes` and `BatchMode=yes`. |
| The guard hook | Agents cannot quietly start a browser on the host or wipe the signed-in profile. |
| permission-slips | Actions you mark as risky need a slip you typed in the prompt. |

## What it does not contain

- Any process on your host can connect to a loopback port. The tunnel is as trusted as your host user account.
- An agent that is allowed to drive the browser can do anything you can do in it. Prompt injection on a page the agent reads can try to steer it toward another signed-in site.
- The hook matches text. It is a guard against drift, not a sandbox against a hostile agent.

## Recommendations

- Sign the VM browser in to the accounts agents need, and nothing personal. Keep banking, primary email and password managers in your own browser.
- Gate the actions that matter with permission-slips: posting, sending, paying, deleting and changing account settings. ([permission-slips](https://github.com/kyisaiah47/permission-slips))
- Use a full VM where you can. A container shares the host kernel.
- Bind VNC or the VM display to loopback too, and set a VNC password if anything else can reach it.
- Snapshot the VM after the sign-ins, so a broken profile can be rolled back without signing in again.

---

[← Prev](05-hand-off-challenges.md) (5. Hand off challenges)
