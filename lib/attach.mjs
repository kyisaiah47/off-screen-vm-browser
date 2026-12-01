// attach.mjs: borrow the VM browser, never own it.
//
// Agents never start a browser. They connect over CDP to the one already running in the VM,
// through a tunnel that listens on host loopback, and they leave it as they found it:
//   - only browser.disconnect(), never browser.close() (that would kill the shared browser)
//   - close only the tabs this process opened, never by URL match, never someone else's
//   - a tab showing a challenge stays open so the human can clear it in the VM window
//   - an optional lock per key (an account, a site) so parallel agents do not collide
//   - media in own tabs is muted, and pages are told they are focused without being raised
//   - on the signed-in browser, cookie and storage wipes are refused (wipe-guard.mjs)
//
// Driver: puppeteer-core, passed in or imported lazily. It is a peer dependency.
import { execFileSync } from 'node:child_process';
import { endpoints, isLoopback, sameEndpoint } from './config.mjs';
import { guardPuppeteerBrowser } from './wipe-guard.mjs';
import { acquireLock } from './lock.mjs';

// Runs in every own tab before page scripts. Forces media elements muted.
export const MUTE_SCRIPT = `(() => {
  try {
    const P = HTMLMediaElement.prototype, orig = P.play;
    P.play = function (...a) { try { this.muted = true; } catch {} return orig.apply(this, a); };
    document.addEventListener('play', (e) => { try { e.target.muted = true; } catch {} }, true);
  } catch {}
})();`;

// ── one exit hook per process, however many sessions attach ────────────────────────────────
const sweeps = new Set();
let exitHooked = false;
function hookExit(fn) {
  sweeps.add(fn);
  if (exitHooked) return;
  exitHooked = true;
  const runAll = () => { for (const f of sweeps) { try { f(); } catch {} } };
  process.on('exit', runAll);
  process.on('SIGTERM', () => { runAll(); process.exit(143); });
  process.on('SIGINT', () => { runAll(); process.exit(130); });
}

/** Close one target over plain HTTP. Synchronous so it works inside an exit handler. */
export function closeTargetSync(browserURL, targetId) {
  execFileSync('curl', ['-sf', '--max-time', '3', `${String(browserURL).replace(/\/$/, '')}/json/close/${targetId}`], { stdio: 'ignore' });
}

async function targetIdOf(page) {
  try {
    const s = await page.createCDPSession();
    const { targetInfo } = await s.send('Target.getTargetInfo');
    await s.detach().catch(() => {});
    return targetInfo?.targetId || null;
  } catch { return null; }
}

/**
 * Connect to a VM browser. Returns { browser, ownPages, newPage(), keepPage(p), findPage(re), done() }.
 *
 * opts.browserURL  CDP endpoint on host loopback (default: the signed-in browser)
 * opts.capture     true for the clean capture browser: no wipe guard, refuses the signed-in URL
 * opts.lock        a key (account or site) to hold exclusively until done()
 * opts.puppeteer   a puppeteer-core module (default: dynamic import)
 */
export async function attach(opts = {}) {
  const env = endpoints(opts.env);
  const capture = !!opts.capture;
  const browserURL = opts.browserURL || (capture ? env.captureURL : env.signedInURL);
  if (!isLoopback(browserURL) && !opts.allowRemote) {
    throw new Error(`attach: ${browserURL} is not on host loopback. The tunnel must listen on 127.0.0.1 only.`);
  }
  if (capture && sameEndpoint(browserURL, env.signedInURL)) {
    throw new Error('attach: the capture session was pointed at the signed-in browser. Use the capture endpoint.');
  }
  const lock = opts.lock ? await acquireLock(opts.lock, { owner: opts.owner || '', ...(opts.lockOpts || {}) }) : null;
  let browser;
  try {
    const pptr = opts.puppeteer || (await import('puppeteer-core')).default;
    browser = await pptr.connect({ browserURL, defaultViewport: null, protocolTimeout: opts.protocolTimeout ?? 180_000 });
    if (!capture) await guardPuppeteerBrowser(browser, browserURL);
  } catch (e) {
    lock?.release();
    try { browser?.disconnect(); } catch {}
    throw e;
  }
  // The shared browser outlives every agent. Closing it is refused outright.
  browser.close = async () => { throw new Error('attach: browser.close() is refused on a borrowed browser. Call done() to disconnect.'); };

  const closeTarget = opts.closeTarget || closeTargetSync;
  const ownPages = new Set();
  const ownIds = new Map(); // page -> targetId, so tabs can be closed over HTTP at exit
  let finished = false;

  const keepable = (p) => p.__osvbKeep || p.__osvbChallenge;

  // Exit path: the process may die without calling done(). Close own tabs over HTTP.
  const sweep = () => {
    for (const [p, id] of ownIds) {
      if (!id || keepable(p)) continue;
      try { closeTarget(browserURL, id); } catch {}
    }
    ownIds.clear();
  };
  if (opts.exitSweep !== false) hookExit(sweep);

  return {
    browser,
    browserURL,
    ownPages,
    capture,
    async newPage() {
      const p = await browser.newPage();
      ownPages.add(p);
      ownIds.set(p, await targetIdOf(p));
      // Dismiss dialogs: an accepted confirm() is a click nobody decided to make.
      try { p.on('dialog', (d) => { Promise.resolve(d.type?.() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}); }); } catch {}
      try { await p.evaluateOnNewDocument(MUTE_SCRIPT); } catch {}
      try {
        // Pages behave as if focused (timers, rAF, focus events) without the window being raised.
        const s = await p.createCDPSession();
        await s.send('Emulation.setFocusEmulationEnabled', { enabled: true });
        p.__osvbSession = s; // the override lives as long as this session
      } catch {}
      p.bringToFront = async () => {}; // never raise a window, even inside the VM
      return p;
    },
    /** Leave this tab open after done(), for a page meant to outlive the run (a hand sign-in). */
    keepPage(p) { p.__osvbKeep = true; return p; },
    /** Reuse one of THIS process's own tabs. Other agents' tabs are never handed out. */
    findPage(re) { return [...ownPages].find((p) => !p.isClosed?.() && re.test(p.url())) || null; },
    async done() {
      if (finished) return;
      finished = true;
      for (const p of ownPages) {
        if (keepable(p)) continue;
        try { await p.close(); } catch {}
        ownIds.delete(p);
      }
      sweeps.delete(sweep);
      lock?.release();
      try { browser.disconnect(); } catch {}
    },
  };
}

export const attachCapture = (opts = {}) => attach({ ...opts, capture: true });

/** Run fn(page, session) in a fresh own tab on the signed-in browser; always cleans up. */
export async function withTab(fn, opts = {}) {
  const s = await attach(opts);
  try {
    const page = await s.newPage();
    if (opts.url) await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    return await fn(page, s);
  } finally {
    await s.done();
  }
}

/** The same on the capture browser: screenshots, layout probes, anything needing a clean jar. */
export const withCaptureTab = (fn, opts = {}) => withTab(fn, { ...opts, capture: true });
