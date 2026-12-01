// wipe-guard.mjs: nothing clears cookies or storage on the signed-in browser.
//
// One CDP call (Network.clearBrowserCookies) is browser-wide. Sent to the signed-in browser it
// signs you out of every site at once. This guard refuses that family of calls on any connection
// whose URL is a protected endpoint, at the lowest layer the driver has, so page-level helpers
// (page.deleteCookie, browserContext.deleteCookie) are covered too.
//
// Allowed: deleting ONE named, non-auth cookie on a local or dev host (your own app's dev session).
// Anything needing a clean jar belongs on the capture browser, which this guard never touches.
//
// Puppeteer: every message from every session goes through Connection.prototype._rawSend, and a
// Connection knows its websocket URL. The prototype is reached from a live browser, so no internal
// module path is imported. Playwright: wrap the CDPSession and BrowserContext you were handed.
import { sameEndpoint } from './config.mjs';

const HARD = new Set([
  'Network.clearBrowserCookies',
  'Network.clearBrowserCache',
  'Storage.clearCookies',
  'Storage.clearDataForOrigin',
  'Storage.clearDataForStorageKey',
]);
const AUTH_NAME = /sess|auth|token|sid|login|signin|sign_in|jsession|csrf|xsrf|remember|secure-|__host-|oauth|account|user/i;

export function localHost(h) {
  const host = String(h || '').replace(/^\./, '').toLowerCase();
  return host === 'localhost' || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '[::1]' || host === '::1'
    || /\.(local|test|localhost)$/.test(host);
}

function hostOf(c) {
  if (c?.domain) return String(c.domain);
  try { return new URL(String(c?.url)).hostname; } catch { return ''; }
}

/** One named non-auth cookie on a local or dev host. */
export function scopedDelete(c) {
  return !!(c && typeof c.name === 'string' && c.name && !AUTH_NAME.test(c.name) && localHost(hostOf(c)));
}

const expiring = (c) => typeof c?.expires === 'number' && c.expires > 0 && c.expires < Date.now() / 1000;

/** Why a CDP call would wipe signed-in state, or '' when it is allowed. */
export function wipeReason(method, params = {}) {
  const m = String(method || '');
  if (HARD.has(m) || /^Storage\.clear/.test(m)) return `${m} clears cookies or storage browser-wide or per origin`;
  if (m === 'Network.deleteCookies') return scopedDelete(params) ? '' : `${m} must name one non-auth cookie on a local or dev host`;
  if (m === 'Network.setCookie' && expiring(params)) return scopedDelete(params) ? '' : `${m} with a past expiry deletes a cookie`;
  if ((m === 'Network.setCookies' || m === 'Storage.setCookies') && Array.isArray(params?.cookies)) {
    const bad = params.cookies.filter((c) => expiring(c) && !scopedDelete(c));
    if (bad.length) return `${m} with a past expiry deletes ${bad.length} cookie(s)`;
  }
  return '';
}

export class WipeRefused extends Error {
  constructor(method, reason) {
    super(`WIPE_REFUSED: ${method} on the signed-in browser is refused: ${reason}. `
      + 'It holds your sessions. Use the capture browser (attachCapture / withCaptureTab) for a clean jar.');
    this.code = 'WIPE_REFUSED';
    this.method = method;
  }
}

// ── puppeteer ───────────────────────────────────────────────────────────────────────────────
const protectedURLs = new Set();
const isProtected = (url) => [...protectedURLs].some((p) => sameEndpoint(p, url));

/** Mark an endpoint as signed-in. Every wrapped connection to it refuses wipes. */
export function protect(url) { protectedURLs.add(String(url)); }
export function unprotectAll() { protectedURLs.clear(); } // tests only

/** Wrap a Connection-like prototype's _rawSend (puppeteer) once. Returns true when wrapped. */
export function wrapConnectionPrototype(proto) {
  if (!proto || typeof proto._rawSend !== 'function') return false;
  if (proto._rawSend.__osvbWipeGuard) return true;
  const raw = proto._rawSend;
  const wrapped = function (callbacks, method, params, sessionId, options) {
    let url = '';
    try { url = this.url(); } catch {}
    if (isProtected(url)) {
      const why = wipeReason(method, params);
      if (why) return Promise.reject(new WipeRefused(method, why));
    }
    return raw.call(this, callbacks, method, params, sessionId, options);
  };
  wrapped.__osvbWipeGuard = true;
  proto._rawSend = wrapped;
  return true;
}

/**
 * Install the guard for a connected puppeteer browser and protect its endpoint.
 * Reaches the Connection prototype through a short-lived browser-target session.
 */
export async function guardPuppeteerBrowser(browser, url) {
  protect(url);
  const session = await browser.target().createCDPSession();
  try {
    const conn = session.connection();
    const ok = wrapConnectionPrototype(Object.getPrototypeOf(conn));
    if (!ok) throw new Error('wipe-guard: this puppeteer build has no Connection._rawSend; refusing to drive the signed-in browser unguarded');
    return true;
  } finally {
    await session.detach().catch(() => {});
  }
}

// ── playwright ──────────────────────────────────────────────────────────────────────────────
/** Wrap one Playwright CDPSession so wipes are refused on it. */
export function guardPlaywrightSession(session) {
  if (!session || session.__osvbWipeGuard) return session;
  const send = session.send.bind(session);
  session.send = (method, params) => {
    const why = wipeReason(method, params);
    return why ? Promise.reject(new WipeRefused(method, why)) : send(method, params);
  };
  session.__osvbWipeGuard = true;
  return session;
}

/** Wrap a Playwright BrowserContext connected to the signed-in browser. */
export function guardPlaywrightContext(ctx) {
  if (!ctx || ctx.__osvbWipeGuard) return ctx;
  const { clearCookies, newCDPSession } = ctx;
  if (typeof clearCookies === 'function') ctx.clearCookies = (opts) => {
    const o = opts || {};
    const scoped = typeof o.name === 'string' && !AUTH_NAME.test(o.name) && typeof o.domain === 'string' && localHost(o.domain);
    return scoped ? clearCookies.call(ctx, opts) : Promise.reject(new WipeRefused('BrowserContext.clearCookies', 'it clears cookies'));
  };
  if (typeof newCDPSession === 'function') ctx.newCDPSession = async (...a) => guardPlaywrightSession(await newCDPSession.apply(ctx, a));
  ctx.__osvbWipeGuard = true;
  return ctx;
}
