[← Back to README](../README.md)

# 4. Never wipe the signed-in browser

*Cookie and storage clears are refused there, and a second clean browser takes the jobs that need an empty jar.*

<p align="center"><img src="../assets/fig-wipe.png" width="100%" alt="Three panels. Left: the robot raises an eraser at the padlocked signed-in browser box, and a red X marks it as blocked. Middle: the robot walks away with the eraser lowered. Right: the robot wipes the green window in the open capture browser box."></p>

A screenshot script often clears cookies first so every shot starts from the same state. `Network.clearBrowserCookies` is browser-wide. Sent to the signed-in browser, that one call signs you out of every site, and every session has to be restored by hand.

## The rule

Nothing clears cookies, cache or storage on the signed-in browser. Work that needs a clean jar runs on a second browser in the same VM, the capture browser, which is never signed in to anything.

## Two layers

The hook stops the code before it is written or run. The library refuses the call at runtime if code gets past the hook.

`hooks/guard.py` denies a write or command containing `clearBrowserCookies`, `clearBrowserCache`, `Storage.clear*`, `.clearCookies(`, `Network.deleteCookies` or `.deleteCookie(`, unless the code targets only the capture browser. It treats the code as capture-only when it names the capture port, `withCaptureTab`, `attachCapture` or `OSVB_CAPTURE_URL`, and names nothing for the signed-in browser.

`lib/wipe-guard.mjs` wraps puppeteer's `Connection.prototype._rawSend`, the one path every CDP message takes, including the ones behind `page.deleteCookie`. On a connection to a protected endpoint it refuses:

- `Network.clearBrowserCookies`, `Network.clearBrowserCache`
- `Storage.clearCookies`, `Storage.clearDataForOrigin`, `Storage.clearDataForStorageKey` and any other `Storage.clear*`
- `Network.deleteCookies`, unless it names one non-auth cookie on a local or dev host
- `setCookie` or `setCookies` with a past expiry, which deletes a cookie, under the same exception

`attach()` installs the guard on every signed-in connection and refuses to continue if the driver build has no `_rawSend` to wrap. The refusal is an error with code `WIPE_REFUSED` that points to the capture browser.

## The capture browser

`withCaptureTab()` and `attachCapture()` connect to the capture endpoint and refuse the signed-in one. Clearing cookies there touches no account. Other capture jobs may run at the same time, so delete only your own cookie by name where you can.

```js
await withCaptureTab(async (page) => {
  await page.goto('http://localhost:3000/');
  await page.screenshot({ path: 'home.png' });
}, { puppeteer });
```

---

[← Prev](03-borrow-dont-own.md) (3. Borrow, don't own) | [Next →](05-hand-off-challenges.md) (5. Hand off challenges)
