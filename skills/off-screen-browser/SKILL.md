---
name: off-screen-browser
description: Use for any browser work: signing in, reading a page behind a login, filling a form, scraping or taking a screenshot. The browser runs headed in a VM off the user's screen and is reached over CDP through a loopback tunnel. Attach to it; never start a browser on the host.
---

# Off-screen VM browser

A real, signed-in browser runs inside a VM. Use it over CDP. Do not start Playwright, Puppeteer or Chrome on this machine; a hook denies it.

## Which browser

- Signed-in work (accounts, dashboards, forms): `withTab()` or `attach()`. Endpoint `OSVB_SIGNED_IN_URL`, default `http://127.0.0.1:19300`.
- Screenshots, layout checks, anything that needs a clean cookie jar: `withCaptureTab()` or `attachCapture()`. Endpoint `OSVB_CAPTURE_URL`, default `http://127.0.0.1:19301`.

```js
import puppeteer from 'puppeteer-core';
import { withTab, haltOnChallenge } from 'off-screen-vm-browser';
await withTab(async (page) => {
  await haltOnChallenge(page, { key: 'example.com' });
  return page.title();
}, { puppeteer, url: 'https://example.com/', lock: 'example.com' });
```

## Rules

1. Only `done()` / `disconnect()`. Never `browser.close()`.
2. Open your own tabs and close only those. Never close, navigate or reuse a tab you did not open.
3. Pass `lock: '<account or site>'` when signing in to, posting from or changing an account.
4. Never clear cookies, cache or storage on the signed-in browser. Use the capture browser for a clean jar.
5. On a CAPTCHA or bot check, stop. Do not retry or try to solve it. Tell the user the message from `ChallengeHalt`: open the VM window, clear it in that tab, then resume. Or wait with `waitForClear(page)`.
6. If the endpoint does not answer, run `node bin/osvb.mjs status` and report it. Do not start a browser to work around it.
