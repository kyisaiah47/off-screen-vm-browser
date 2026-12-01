// tunnel.mjs: the host side of the CDP tunnel, and a probe for it.
//
// The browser's debugging port listens on the GUEST's loopback, so nothing on the VM network can
// reach it. The host reaches it with an SSH local forward that also binds host loopback only:
//
//   127.0.0.1:19300 (host)  ->  ssh  ->  127.0.0.1:9300 (guest, signed-in browser)
//   127.0.0.1:19301 (host)  ->  ssh  ->  127.0.0.1:9301 (guest, capture browser)
//
// Keep the forward under a supervisor (launchd, systemd --user). ensureTunnel() is a fallback.
import { spawn } from 'node:child_process';

/** One GET of /json/version. Resolves the body, or null. */
export async function probe(browserURL, { timeoutMs = 2500, fetchImpl = globalThis.fetch } = {}) {
  try {
    const res = await fetchImpl(`${String(browserURL).replace(/\/$/, '')}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const body = await res.json();
    return body && body.webSocketDebuggerUrl ? body : null;
  } catch { return null; }
}

/**
 * ssh arguments for one forward process carrying every pair in `forwards`.
 * forwards: [{ local: 19300, remote: 9300 }, ...]. Binds 127.0.0.1 on both ends, always.
 */
export function tunnelArgs({ host, user, key = '', knownHosts = '', forwards, background = false }) {
  if (!host || !user) throw new Error('tunnel: host and user are required');
  if (!Array.isArray(forwards) || !forwards.length) throw new Error('tunnel: at least one forward is required');
  const args = [];
  if (key) args.push('-i', key);
  if (knownHosts) args.push('-o', `UserKnownHostsFile=${knownHosts}`);
  args.push('-o', 'StrictHostKeyChecking=yes', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', background ? '-fN' : '-N');
  for (const { local, remote } of forwards) {
    for (const v of [local, remote]) {
      if (!Number.isInteger(Number(v)) || Number(v) <= 0 || Number(v) > 65535) throw new Error(`tunnel: bad port ${v}`);
    }
    args.push('-L', `127.0.0.1:${Number(local)}:127.0.0.1:${Number(remote)}`);
  }
  args.push(`${user}@${host}`);
  return args;
}

/**
 * Make sure browserURL answers. If not, start a background forward with `sshArgs` and poll.
 * Throws code TUNNEL_DOWN when it does not come up in time.
 */
export async function ensureTunnel(browserURL, { sshArgs, timeoutMs = 20_000, check = probe, run = runSsh } = {}) {
  const up = await check(browserURL);
  if (up) return up;
  if (!sshArgs) {
    const e = new Error(`TUNNEL_DOWN: ${browserURL} does not answer and no ssh arguments were given`);
    e.code = 'TUNNEL_DOWN';
    throw e;
  }
  const r = await run(sshArgs, Math.min(timeoutMs, 15_000));
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await check(browserURL);
    if (v) return v;
    if (Date.now() >= deadline) {
      const e = new Error(`TUNNEL_DOWN: ${browserURL} did not answer within ${Math.round(timeoutMs / 1000)}s (ssh exit ${r.code}${r.err ? `: ${r.err}` : ''})`);
      e.code = 'TUNNEL_DOWN';
      throw e;
    }
    await new Promise((res) => setTimeout(res, 300));
  }
}

function runSsh(args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn('ssh', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, timeoutMs);
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, err: err.trim().split('\n').pop() || '' }); });
  });
}
