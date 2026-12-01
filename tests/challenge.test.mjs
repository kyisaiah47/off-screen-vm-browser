// Tests for lib/challenge.mjs. Pages and the target list are mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectChallenge, haltOnChallenge, waitForClear, readHalt, listHalts, clearHalt, assertNotHalted, ChallengeHalt,
} from '../lib/challenge.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'osvb-halt-'));

test('detects common challenge surfaces', () => {
  assert.equal(detectChallenge({ title: 'Just a moment...' }).kind, 'cloudflare');
  assert.equal(detectChallenge({ url: 'https://example.com/checkpoint/challenge?x=1' }).kind, 'checkpoint');
  assert.equal(detectChallenge({ text: "I'm not a robot" }).kind, 'captcha');
  assert.equal(detectChallenge({ frames: [{ url: 'https://www.google.com/recaptcha/api2/anchor' }] }).kind, 'recaptcha');
  assert.equal(detectChallenge({ frames: [{ url: 'https://challenges.cloudflare.com/x', visible: false }] }), null, 'hidden pre-check is not a challenge');
});

test('a long page that only mentions a captcha deep in the text is not a challenge', () => {
  const text = 'lorem ipsum '.repeat(400) + "I'm not a robot";
  assert.equal(detectChallenge({ url: 'https://blog.example/post', title: 'A post', text }), null);
});

test('haltOnChallenge records the halt, marks the tab to stay open, and throws a human message', async () => {
  const dir = tmp();
  const page = {};
  const read = async () => ({ url: 'https://example.com/', title: 'Just a moment...', text: '', frames: [] });
  await assert.rejects(haltOnChallenge(page, { key: 'acct-a', dir, read }), (e) => {
    assert.ok(e instanceof ChallengeHalt);
    assert.match(e.message, /Open the VM window/);
    return true;
  });
  assert.equal(page.__osvbChallenge, true);
  assert.equal(readHalt('acct-a', { dir }).kind, 'cloudflare');
  assert.throws(() => assertNotHalted('acct-a', { dir }), ChallengeHalt);
  assert.equal(listHalts({ dir }).length, 1);
});

test('a clean page passes through', async () => {
  const s = await haltOnChallenge({}, { key: 'x', dir: tmp(), read: async () => ({ url: 'https://example.com/', title: 'Inbox', text: 'hello', frames: [] }) });
  assert.equal(s.title, 'Inbox');
});

test('waitForClear resumes once the human clears it in the VM window', async () => {
  const seq = ['Just a moment...', 'Just a moment...', 'Inbox'];
  const read = async () => ({ url: 'https://example.com/', title: seq.shift() ?? 'Inbox', text: '', frames: [] });
  const msgs = [];
  const r = await waitForClear({}, { read, pollMs: 5, timeoutMs: 1000, notify: (m) => msgs.push(m) });
  assert.equal(r.cleared, true);
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /VM window/);
});

test('waitForClear gives up after the timeout', async () => {
  const read = async () => ({ url: '', title: 'Just a moment...', text: '', frames: [] });
  const r = await waitForClear({}, { read, pollMs: 5, timeoutMs: 30, notify: () => {} });
  assert.equal(r.cleared, false);
});

test('clearHalt is refused while a challenge tab is open or the browser cannot be read', async () => {
  const dir = tmp();
  await haltOnChallenge({}, { key: 'acct-b', dir, read: async () => ({ url: '', title: 'Just a moment...', text: '', frames: [] }) }).catch(() => {});
  let r = await clearHalt('acct-b', { dir, targets: async () => [{ type: 'page', url: 'https://example.com', title: 'Just a moment...' }] });
  assert.equal(r.cleared, false);
  r = await clearHalt('acct-b', { dir, targets: async () => { throw new Error('connection refused'); } });
  assert.equal(r.cleared, false);
  assert.ok(readHalt('acct-b', { dir }));
  r = await clearHalt('acct-b', { dir, targets: async () => [{ type: 'page', url: 'https://example.com/inbox', title: 'Inbox' }] });
  assert.equal(r.cleared, true);
  assert.equal(readHalt('acct-b', { dir }), null);
});
