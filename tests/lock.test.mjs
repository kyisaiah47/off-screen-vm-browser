// Tests for lib/lock.mjs, including a real second process.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireLock } from '../lib/lock.mjs';

const LOCK = fileURLToPath(new URL('../lib/lock.mjs', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'osvb-lock-'));

test('exclusive within one process, released on release()', async () => {
  const dir = tmp();
  const a = await acquireLock('site:example.com', { dir });
  await assert.rejects(acquireLock('site:example.com', { dir, timeoutMs: 200, pollMs: 20 }), (e) => e.code === 'LOCK_TIMEOUT' && e.holder.pid === process.pid);
  a.release();
  a.release(); // idempotent
  const b = await acquireLock('site:example.com', { dir, timeoutMs: 200 });
  b.release();
});

test('different keys do not block each other', async () => {
  const dir = tmp();
  const a = await acquireLock('one', { dir });
  const b = await acquireLock('two', { dir, timeoutMs: 100 });
  a.release(); b.release();
});

test('a lock left by a dead process is taken over', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'acct.lock'), JSON.stringify({ pid: 2147483000, key: 'acct', at: Date.now() }));
  const l = await acquireLock('acct', { dir, timeoutMs: 200 });
  l.release();
});

test('a live holder in another process is never evicted; the waiter names it', async () => {
  const dir = tmp();
  const child = spawn(process.execPath, ['--input-type=module', '-e',
    `const { acquireLock } = await import(${JSON.stringify(LOCK)});
     await acquireLock('acct', { dir: ${JSON.stringify(dir)}, owner: 'agent-b' });
     console.log('held'); setTimeout(() => process.exit(0), 1500);`], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => child.stdout.once('data', r));
  await assert.rejects(acquireLock('acct', { dir, timeoutMs: 300, pollMs: 50 }), (e) => /agent-b/.test(e.message));
  await new Promise((r) => child.once('exit', r));
  const l = await acquireLock('acct', { dir, timeoutMs: 1000 }); // released at the child's exit
  l.release();
});
