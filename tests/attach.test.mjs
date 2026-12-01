// Mocked tests for lib/attach.mjs. A fake puppeteer stands in for the VM browser; nothing is
// launched and no network connection is made.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attach, attachCapture, withTab, MUTE_SCRIPT } from '../lib/attach.mjs';
import { unprotectAll } from '../lib/wipe-guard.mjs';

let nextId = 1;

function fakePage(url = 'about:blank') {
  const page = {
    _url: url, closed: false, scripts: [], cdp: [], listeners: {},
    url() { return this._url; },
    isClosed() { return this.closed; },
    async close() { this.closed = true; },
    on(ev, fn) { this.listeners[ev] = fn; },
    async evaluateOnNewDocument(src) { this.scripts.push(src); },
    async goto(u) { this._url = u; },
    async createCDPSession() {
      const id = `T${nextId++}`;
      return {
        send: async (m, p) => { page.cdp.push([m, p]); return m === 'Target.getTargetInfo' ? { targetInfo: { targetId: id } } : {}; },
        detach: async () => {},
      };
    },
  };
  return page;
}

function fakePuppeteer({ wsURL = 'ws://127.0.0.1:19300/devtools/browser/x' } = {}) {
  class Conn { url() { return wsURL; } _rawSend() { return Promise.resolve({}); } }
  const conn = new Conn();
  const foreign = fakePage('https://someone-elses-tab.example/');
  const state = { connects: [], disconnected: 0, closedBrowser: 0, pages: [foreign], Conn, foreign };
  const browser = {
    async newPage() { const p = fakePage(); state.pages.push(p); return p; },
    async pages() { return state.pages; },
    disconnect() { state.disconnected += 1; },
    async close() { state.closedBrowser += 1; },
    target: () => ({ createCDPSession: async () => ({ connection: () => conn, detach: async () => {} }) }),
  };
  return { state, puppeteer: { connect: async (o) => { state.connects.push(o); return browser; } } };
}

const lockDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'osvb-test-'));

test('refuses an endpoint that is not on host loopback', async () => {
  const { puppeteer } = fakePuppeteer();
  await assert.rejects(attach({ browserURL: 'http://192.168.1.20:9300', puppeteer, exitSweep: false }), /loopback/);
});

test('capture session refuses the signed-in endpoint', async () => {
  const { puppeteer } = fakePuppeteer();
  await assert.rejects(attachCapture({ browserURL: 'http://127.0.0.1:19300', puppeteer, exitSweep: false }), /signed-in/);
});

test('connects with the real window size and guards the signed-in connection', async () => {
  unprotectAll();
  const { state, puppeteer } = fakePuppeteer();
  const s = await attach({ puppeteer, exitSweep: false });
  assert.equal(state.connects[0].browserURL, 'http://127.0.0.1:19300');
  assert.equal(state.connects[0].defaultViewport, null);
  assert.equal(state.Conn.prototype._rawSend.__osvbWipeGuard, true);
  await s.done();
});

test('the capture session is not wrapped by the wipe guard', async () => {
  const { state, puppeteer } = fakePuppeteer({ wsURL: 'ws://127.0.0.1:19301/devtools/browser/y' });
  const s = await attachCapture({ puppeteer, exitSweep: false });
  assert.equal(state.connects[0].browserURL, 'http://127.0.0.1:19301');
  assert.equal(state.Conn.prototype._rawSend.__osvbWipeGuard, undefined);
  await s.done();
});

test('done() closes only own tabs, keeps kept and challenge tabs, and only disconnects', async () => {
  const { state, puppeteer } = fakePuppeteer();
  const s = await attach({ puppeteer, exitSweep: false });
  const a = await s.newPage(), b = await s.newPage(), c = await s.newPage();
  s.keepPage(b);
  c.__osvbChallenge = true;
  await assert.rejects(s.browser.close(), /refused/);
  await s.done();
  assert.equal(a.closed, true);
  assert.equal(b.closed, false, 'kept tab stays');
  assert.equal(c.closed, false, 'challenge tab stays for the human');
  assert.equal(state.foreign.closed, false, 'never touches a tab it did not open');
  assert.equal(state.closedBrowser, 0);
  assert.equal(state.disconnected, 1);
  await s.done();
  assert.equal(state.disconnected, 1, 'idempotent');
});

test('own tabs are muted, focus-emulated and never raised', async () => {
  const { puppeteer } = fakePuppeteer();
  const s = await attach({ puppeteer, exitSweep: false });
  const p = await s.newPage();
  assert.deepEqual(p.scripts, [MUTE_SCRIPT]);
  assert.ok(p.cdp.some(([m, prm]) => m === 'Emulation.setFocusEmulationEnabled' && prm.enabled === true));
  assert.equal(typeof p.listeners.dialog, 'function');
  await p.bringToFront(); // resolves without doing anything
  await s.done();
});

test('findPage only hands back this process\'s own tabs', async () => {
  const { puppeteer } = fakePuppeteer();
  const s = await attach({ puppeteer, exitSweep: false });
  assert.equal(s.findPage(/someone-elses/), null);
  const p = await s.newPage();
  await p.goto('https://example.com/inbox');
  assert.equal(s.findPage(/example\.com/), p);
  await s.done();
});

test('a lock key keeps a second driver out until the first is done', async () => {
  const dir = lockDir();
  const one = fakePuppeteer(), two = fakePuppeteer();
  const s1 = await attach({ puppeteer: one.puppeteer, lock: 'account:demo', lockOpts: { dir }, exitSweep: false });
  await assert.rejects(
    attach({ puppeteer: two.puppeteer, lock: 'account:demo', lockOpts: { dir, timeoutMs: 300, pollMs: 50 }, exitSweep: false }),
    (e) => e.code === 'LOCK_TIMEOUT',
  );
  await s1.done();
  const s2 = await attach({ puppeteer: two.puppeteer, lock: 'account:demo', lockOpts: { dir, timeoutMs: 300 }, exitSweep: false });
  await s2.done();
});

test('withTab opens a tab, runs, and cleans up even when fn throws', async () => {
  const { state, puppeteer } = fakePuppeteer();
  let seen;
  await assert.rejects(withTab(async (p) => { seen = p; throw new Error('boom'); }, { puppeteer, url: 'https://example.com/', exitSweep: false }), /boom/);
  assert.equal(seen.url(), 'https://example.com/');
  assert.equal(seen.closed, true);
  assert.equal(state.disconnected, 1);
});
