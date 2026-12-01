// challenge.mjs: when a page shows a CAPTCHA or bot check, stop and hand it to the human.
//
// An agent that keeps retrying through a challenge gets the account flagged. So on the first
// detection it stops, records a halt for that key (an account or a site), and tells the human to
// open the VM window and clear it by hand. The tab is left open for them. Two ways to resume:
//   waitForClear(page)   the agent stays and polls the same page until the challenge is gone
//   clearHalt(key)       a person lifts the recorded halt; refused while a challenge tab is open
//
// Nothing here clicks, types, reloads or navigates. It only reads URL, title, text and frame URLs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_HALT_DIR = path.join(os.homedir(), '.off-screen-vm-browser', 'halts');

// [kind, pattern]. Frame URLs are where most widgets live.
export const CHALLENGE_URLS = [
  ['cloudflare', /challenges\.cloudflare\.com|\/cdn-cgi\/challenge-platform/i],
  ['recaptcha', /google\.com\/recaptcha|recaptcha\.net\/recaptcha/i],
  ['hcaptcha', /hcaptcha\.com\/captcha|newassets\.hcaptcha\.com/i],
  ['arkose', /arkoselabs\.com|funcaptcha\.com/i],
  ['datadome', /captcha-delivery\.com|geo\.captcha-delivery/i],
  ['perimeterx', /px-captcha|perimeterx\.net/i],
  ['checkpoint', /\/(checkpoint|challenge)(\/|$|\?)/i],
];
export const CHALLENGE_TITLES = [
  ['cloudflare', /^just a moment|attention required|^one more step/i],
  ['captcha', /captcha|are you a robot|security check|verify you are human/i],
];
export const CHALLENGE_TEXT = [
  ['cloudflare', /verify you are human by completing the action below|checking (if the site connection is secure|your browser before accessing)/i],
  ['captcha', /i'?m not a robot|press (and|&) hold|complete the security check|unusual traffic from your (computer|network)/i],
];
const TEXT_MAX = 1500; // a challenge page IS the message; a long article that mentions one is not
const TEXT_HEAD = 600;

/** { kind, via } when the surface looks like a challenge, else null. Pure. */
export function detectChallenge({ url = '', title = '', text = '', frames = [] } = {}) {
  for (const [kind, re] of CHALLENGE_URLS) if (re.test(url)) return { kind, via: 'url' };
  for (const [kind, re] of CHALLENGE_TITLES) if (re.test(title || '')) return { kind, via: 'title' };
  const compact = String(text || '').slice(0, 20000).replace(/\s+/g, ' ').trim();
  for (const [kind, re] of CHALLENGE_TEXT) {
    const m = re.exec(compact);
    if (m && (compact.length <= TEXT_MAX || m.index <= TEXT_HEAD)) return { kind, via: 'text' };
  }
  for (const f of frames || []) {
    if (f && f.visible === false) continue; // invisible pre-checks load on healthy pages too
    const fu = String((f && f.url) || '');
    for (const [kind, re] of CHALLENGE_URLS) if (kind !== 'checkpoint' && re.test(fu)) return { kind, via: 'frame' };
  }
  return null;
}

const cap = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), ms))]);

/** Read a live page (puppeteer or Playwright) without changing it. Never throws. */
export async function readSurface(page) {
  let url = '', title = '', text = '', frames = [];
  try { url = typeof page.url === 'function' ? page.url() : String(page.url || ''); } catch {}
  try { title = (await cap(page.title(), 5000)) || ''; } catch {}
  try { text = (await cap(page.evaluate(() => (document.body ? document.body.innerText : '')), 5000)) || ''; } catch {}
  try { frames = (page.frames?.() || []).slice(1).map((f) => ({ url: f.url() })); } catch {}
  return { url, title, text, frames };
}

export class ChallengeHalt extends Error {
  constructor({ key, kind, url, title }) {
    super(`CHALLENGE_HALT: a ${kind} challenge is open${key ? ` for ${key}` : ''} (${title || url}). `
      + 'The agent stopped and made no further attempts. Open the VM window, clear it by hand in that tab, '
      + `then resume${key ? ` (or run: osvb clear ${key})` : ''}.`);
    this.code = 'CHALLENGE_HALT';
    Object.assign(this, { key, kind, url, title });
  }
}

// ── halt records ────────────────────────────────────────────────────────────────────────────
const fileFor = (dir, key) => path.join(dir, `${String(key).replace(/[^A-Za-z0-9._-]+/g, '_')}.json`);

export function readHalt(key, { dir = DEFAULT_HALT_DIR } = {}) {
  try { return JSON.parse(fs.readFileSync(fileFor(dir, key), 'utf8')); } catch { return null; }
}

export function setHalt(key, rec, { dir = DEFAULT_HALT_DIR } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const prev = readHalt(key, { dir });
  const now = new Date().toISOString();
  const out = { key: String(key), kind: rec.kind || 'challenge', url: rec.url || '', title: rec.title || '', firstSeen: prev?.firstSeen || now, lastSeen: now };
  fs.writeFileSync(fileFor(dir, key), JSON.stringify(out, null, 2));
  return out;
}

export function listHalts({ dir = DEFAULT_HALT_DIR } = {}) {
  try {
    return fs.readdirSync(dir).filter((n) => n.endsWith('.json'))
      .map((n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { return null; } })
      .filter(Boolean);
  } catch { return []; }
}

/** Throws ChallengeHalt when `key` is halted. Call before driving anything for that key. */
export function assertNotHalted(key, opts = {}) {
  const rec = readHalt(key, opts);
  if (rec) throw new ChallengeHalt({ key, kind: rec.kind, url: rec.url, title: rec.title });
}

/**
 * Look at a page. On a challenge: record the halt (when a key is given) and throw ChallengeHalt.
 * Returns the surface when clean.
 */
export async function haltOnChallenge(page, { key = '', dir = DEFAULT_HALT_DIR, read = readSurface } = {}) {
  const s = await read(page);
  const hit = detectChallenge(s);
  if (!hit) return s;
  if (key) setHalt(key, { kind: hit.kind, url: s.url, title: s.title }, { dir });
  if (page) page.__osvbChallenge = true; // the tab stays open for the human
  throw new ChallengeHalt({ key, kind: hit.kind, url: s.url, title: s.title });
}

/**
 * The resume path for an agent that stays. Polls the page (read only) until the challenge is gone
 * or timeoutMs passes. `notify` is called once with the human-facing message.
 */
export async function waitForClear(page, { timeoutMs = 10 * 60_000, pollMs = 3000, notify = (m) => console.error(m), read = readSurface } = {}) {
  const first = detectChallenge(await read(page));
  if (!first) return { cleared: true, waitedMs: 0 };
  notify(`Challenge (${first.kind}) open in the VM browser. Open the VM window and clear it; this agent resumes on its own.`);
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await new Promise((r) => setTimeout(r, pollMs));
    if (!detectChallenge(await read(page))) { if (page) page.__osvbChallenge = false; return { cleared: true, waitedMs: Date.now() - t0 }; }
  }
  return { cleared: false, waitedMs: Date.now() - t0 };
}

/** Read every tab of a browser over /json/list (no debugger attached). */
export async function listTargets(browserURL, { fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(`${String(browserURL).replace(/\/$/, '')}/json/list`, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`json/list answered ${res.status}`);
  return res.json();
}

/**
 * A person lifts a halt. Refused while any tab still shows a challenge, and refused when the
 * browser cannot be read: clearing on "could not tell" sends the agent straight back at it.
 */
export async function clearHalt(key, { dir = DEFAULT_HALT_DIR, browserURL, targets = listTargets } = {}) {
  const rec = readHalt(key, { dir });
  if (!rec) return { cleared: false, why: `${key} is not halted` };
  let list;
  try { list = await targets(browserURL); } catch (e) { return { cleared: false, why: `could not read the browser (${e.message}); the halt stays` }; }
  const open = (list || []).find((t) => t && (t.type === 'page' || t.type === 'iframe') && detectChallenge({ url: t.url, title: t.title }));
  if (open) return { cleared: false, why: `a challenge is still open (${open.title || open.url}); clear it in the VM window first` };
  fs.rmSync(fileFor(dir, key), { force: true });
  return { cleared: true, why: 'no tab shows a challenge' };
}
