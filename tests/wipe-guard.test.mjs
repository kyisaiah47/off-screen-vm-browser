// Mocked tests for lib/wipe-guard.mjs. No browser is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wipeReason, scopedDelete, wrapConnectionPrototype, guardPuppeteerBrowser, protect, unprotectAll,
  guardPlaywrightContext, WipeRefused,
} from '../lib/wipe-guard.mjs';

const CLEAR = 'Network.clear' + 'BrowserCookies';

test('browser-wide and per-origin clears are refused', () => {
  for (const m of [CLEAR, 'Network.clearBrowserCache', 'Storage.clearCookies', 'Storage.clearDataForOrigin', 'Storage.clearSomethingNew']) {
    assert.match(wipeReason(m, {}), /clears/);
  }
  assert.equal(wipeReason('Page.navigate', { url: 'https://example.com' }), '');
});

test('one non-auth cookie on a dev host may be deleted; anything else may not', () => {
  assert.equal(wipeReason('Network.deleteCookies', { name: 'theme', domain: 'localhost' }), '');
  assert.equal(wipeReason('Network.deleteCookies', { name: 'theme', url: 'http://app.test/' }), '');
  assert.match(wipeReason('Network.deleteCookies', { name: 'session_id', domain: 'localhost' }), /non-auth/);
  assert.match(wipeReason('Network.deleteCookies', { name: 'theme', domain: 'example.com' }), /local or dev host/);
  assert.equal(scopedDelete({ name: '', domain: 'localhost' }), false);
});

test('expiring a cookie through setCookie(s) counts as a delete', () => {
  const past = 1;
  assert.match(wipeReason('Network.setCookie', { name: 'sid', domain: 'example.com', expires: past }), /past expiry/);
  assert.match(wipeReason('Storage.setCookies', { cookies: [{ name: 'a', domain: 'example.com', expires: past }] }), /1 cookie/);
  assert.equal(wipeReason('Network.setCookie', { name: 'sid', domain: 'example.com', expires: Date.now() / 1000 + 3600 }), '');
});

function fakeConnectionClass(url) {
  class Conn {
    constructor() { this.sent = []; }
    url() { return url; }
    _rawSend(_cb, method, params) { this.sent.push(method); return Promise.resolve({ ok: method }); }
  }
  return Conn;
}

test('wrapped connection refuses wipes only on a protected endpoint', async () => {
  unprotectAll();
  const Signed = fakeConnectionClass('ws://127.0.0.1:19300/devtools/browser/x');
  const Capture = fakeConnectionClass('ws://127.0.0.1:19301/devtools/browser/y');
  wrapConnectionPrototype(Signed.prototype);
  wrapConnectionPrototype(Capture.prototype);
  protect('http://127.0.0.1:19300');
  const s = new Signed(), c = new Capture();
  await assert.rejects(s._rawSend(new Map(), CLEAR, {}), (e) => e instanceof WipeRefused && e.code === 'WIPE_REFUSED');
  assert.deepEqual(s.sent, []);
  assert.deepEqual(await s._rawSend(new Map(), 'Page.navigate', {}), { ok: 'Page.navigate' });
  assert.deepEqual(await c._rawSend(new Map(), CLEAR, {}), { ok: CLEAR });
  assert.equal(wrapConnectionPrototype(Signed.prototype), true, 'idempotent');
});

test('guardPuppeteerBrowser reaches the prototype through a browser session and detaches it', async () => {
  unprotectAll();
  const Conn = fakeConnectionClass('ws://localhost:19300/devtools/browser/z');
  const conn = new Conn();
  let detached = false;
  const browser = { target: () => ({ createCDPSession: async () => ({ connection: () => conn, detach: async () => { detached = true; } }) }) };
  await guardPuppeteerBrowser(browser, 'http://127.0.0.1:19300');
  assert.equal(detached, true);
  await assert.rejects(conn._rawSend(null, 'Storage.clearDataForOrigin', { origin: 'https://example.com' }), WipeRefused);
});

test('guardPuppeteerBrowser refuses to run unguarded on an unknown driver build', async () => {
  const browser = { target: () => ({ createCDPSession: async () => ({ connection: () => ({}), detach: async () => {} }) }) };
  await assert.rejects(guardPuppeteerBrowser(browser, 'http://127.0.0.1:19300'), /unguarded/);
});

test('playwright context: clearCookies refused, scoped clear allowed, new sessions guarded', async () => {
  const calls = [];
  const ctx = {
    clearCookies: async (o) => { calls.push(o); },
    newCDPSession: async () => ({ send: async (m) => ({ m }) }),
  };
  guardPlaywrightContext(ctx);
  await assert.rejects(ctx.clearCookies(), WipeRefused);
  await ctx.clearCookies({ name: 'theme', domain: 'localhost' });
  assert.equal(calls.length, 1);
  const s = await ctx.newCDPSession({});
  await assert.rejects(s.send(CLEAR), WipeRefused);
  assert.deepEqual(await s.send('Page.reload'), { m: 'Page.reload' });
});
