// config.mjs: where the two VM browsers answer on the host, and which one is protected.
//
// Two browsers run inside the VM, each reached through its own loopback-only tunnel:
//   signed-in  holds your sessions. Agents borrow it. Nothing may wipe it.
//   capture    is never signed in. Screenshots and anything needing a clean jar go here.
//
// The defaults are example ports. Override them with environment variables.

export const DEFAULTS = Object.freeze({
  signedInURL: 'http://127.0.0.1:19300', // host forward -> guest 127.0.0.1:9300
  captureURL: 'http://127.0.0.1:19301',  // host forward -> guest 127.0.0.1:9301
});

export function endpoints(env = process.env) {
  return {
    signedInURL: env.OSVB_SIGNED_IN_URL || DEFAULTS.signedInURL,
    captureURL: env.OSVB_CAPTURE_URL || DEFAULTS.captureURL,
  };
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** True when a CDP URL points at this machine's loopback, which is where a tunnel must listen. */
export function isLoopback(url) {
  try { return LOOPBACK.has(new URL(String(url)).hostname); } catch { return false; }
}

export function portOf(url) {
  try {
    const u = new URL(String(url));
    return u.port || (u.protocol === 'https:' || u.protocol === 'wss:' ? '443' : '80');
  } catch { return ''; }
}

/** Same host:port, ignoring scheme (http vs ws) and path. */
export function sameEndpoint(a, b) {
  try {
    const x = new URL(String(a)), y = new URL(String(b));
    const h = (u) => (LOOPBACK.has(u.hostname) ? 'loopback' : u.hostname);
    return h(x) === h(y) && portOf(a) === portOf(b);
  } catch { return false; }
}
