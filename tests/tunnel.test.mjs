// Tests for lib/tunnel.mjs and lib/config.mjs. ssh and fetch are mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tunnelArgs, probe, ensureTunnel } from '../lib/tunnel.mjs';
import { endpoints, isLoopback, sameEndpoint } from '../lib/config.mjs';

test('forwards bind loopback on both ends', () => {
  const a = tunnelArgs({ host: 'vm.local', user: 'agent', key: '/k', forwards: [{ local: 19300, remote: 9300 }, { local: 19301, remote: 9301 }] });
  assert.ok(a.includes('127.0.0.1:19300:127.0.0.1:9300'));
  assert.ok(a.includes('127.0.0.1:19301:127.0.0.1:9301'));
  assert.ok(a.includes('ExitOnForwardFailure=yes'));
  assert.equal(a.at(-1), 'agent@vm.local');
  assert.ok(!a.some((x) => /0\.0\.0\.0|\*:/.test(x)));
  assert.throws(() => tunnelArgs({ host: 'h', user: 'u', forwards: [{ local: 0, remote: 9300 }] }), /bad port/);
});

test('probe needs a websocket URL in /json/version', async () => {
  const ok = async () => ({ ok: true, json: async () => ({ Browser: 'Chrome/1', webSocketDebuggerUrl: 'ws://x' }) });
  const bad = async () => ({ ok: true, json: async () => ({}) });
  assert.equal((await probe('http://127.0.0.1:19300', { fetchImpl: ok })).Browser, 'Chrome/1');
  assert.equal(await probe('http://127.0.0.1:19300', { fetchImpl: bad }), null);
  assert.equal(await probe('http://127.0.0.1:19300', { fetchImpl: async () => { throw new Error('refused'); } }), null);
});

test('ensureTunnel starts ssh only when the endpoint is down', async () => {
  let ran = 0, up = false;
  const check = async () => (up ? { webSocketDebuggerUrl: 'ws://x' } : null);
  const run = async () => { ran += 1; up = true; return { code: 0, err: '' }; };
  await ensureTunnel('http://127.0.0.1:19300', { sshArgs: ['-N'], check, run });
  assert.equal(ran, 1);
  await ensureTunnel('http://127.0.0.1:19300', { sshArgs: ['-N'], check, run });
  assert.equal(ran, 1);
  await assert.rejects(ensureTunnel('http://127.0.0.1:19300', { check: async () => null }), (e) => e.code === 'TUNNEL_DOWN');
});

test('config: env overrides and loopback checks', () => {
  assert.equal(endpoints({}).signedInURL, 'http://127.0.0.1:19300');
  assert.equal(endpoints({ OSVB_CAPTURE_URL: 'http://127.0.0.1:29301' }).captureURL, 'http://127.0.0.1:29301');
  assert.ok(isLoopback('http://localhost:1'));
  assert.ok(!isLoopback('http://10.0.0.5:9300'));
  assert.ok(sameEndpoint('http://127.0.0.1:19300', 'ws://localhost:19300/devtools/browser/abc'));
  assert.ok(!sameEndpoint('http://127.0.0.1:19300', 'http://127.0.0.1:19301'));
});
