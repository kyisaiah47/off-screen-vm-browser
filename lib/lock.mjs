// lock.mjs: one driver per key, across processes.
//
// Parallel agents share one browser. Each opens and closes only its own tabs, which keeps them out
// of each other's way for most work. Some work must not overlap at all: two agents signing in to the
// same account, or posting from it, race on the same session even in separate tabs. Take a lock
// keyed by that account or site for the whole stretch.
//
// File based (exclusive create), so it works across separate processes. A lock whose holder pid is
// gone is stale and is taken over. A live holder is never evicted: the waiter times out and names it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_LOCK_DIR = path.join(os.tmpdir(), 'off-screen-vm-browser', 'locks');

const safeKey = (key) => String(key).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);

export function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

const held = new Map(); // lock files this process holds, released at exit
let exitHooked = false;
function hookExit() {
  if (exitHooked) return;
  exitHooked = true;
  process.on('exit', () => {
    for (const file of held.keys()) { try { releaseFile(file); } catch {} }
  });
}

function readHolder(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function releaseFile(file) {
  const h = readHolder(file);
  if (h && h.pid === process.pid) fs.rmSync(file, { force: true });
}

/**
 * Acquire the lock for `key`. Resolves to { release() }. Exclusive per acquisition, even within
 * one process: two sessions in the same process are still two drivers.
 * Throws code LOCK_TIMEOUT, naming the holder, when it cannot get the lock in time.
 */
export async function acquireLock(key, { dir = DEFAULT_LOCK_DIR, timeoutMs = 90_000, pollMs = 250, owner = '' } = {}) {
  if (!key) throw new Error('lock: a key is required');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${safeKey(key)}.lock`);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, key: String(key), owner, at: Date.now() }), { flag: 'wx', mode: 0o600 });
      held.set(file, true);
      hookExit();
      return { release: once(() => drop(file)) };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const holder = readHolder(file);
    if (holder && !pidAlive(holder.pid)) { fs.rmSync(file, { force: true }); continue; } // stale
    if (Date.now() >= deadline) {
      const err = new Error(`LOCK_TIMEOUT: ${key} is held by pid ${holder?.pid ?? '?'}${holder?.owner ? ` (${holder.owner})` : ''} since ${holder?.at ? new Date(holder.at).toISOString() : '?'}`);
      err.code = 'LOCK_TIMEOUT';
      err.holder = holder;
      throw err;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

function drop(file) {
  if (!held.delete(file)) return;
  releaseFile(file);
}

function once(fn) { let done = false; return () => { if (!done) { done = true; fn(); } }; }
