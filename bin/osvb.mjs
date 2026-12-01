#!/usr/bin/env node
// osvb: status and challenge halts for the off-screen VM browser.
//
//   osvb status                 does each endpoint answer over the tunnel?
//   osvb halts                  list recorded challenge halts
//   osvb clear <key>            lift a halt; refused while a challenge tab is still open
//
// Exit codes: 0 ok, 1 an endpoint is down, 2 usage, 3 still halted.
import { endpoints } from '../lib/config.mjs';
import { probe } from '../lib/tunnel.mjs';
import { listHalts, clearHalt } from '../lib/challenge.mjs';

const [cmd, key] = process.argv.slice(2);
const env = endpoints();

if (cmd === 'status') {
  let down = 0;
  for (const [name, url] of [['signed-in', env.signedInURL], ['capture', env.captureURL]]) {
    const v = await probe(url);
    if (!v) down += 1;
    console.log(`${name.padEnd(10)} ${url}  ${v ? `up (${v.Browser || 'unknown browser'})` : 'DOWN'}`);
  }
  process.exit(down ? 1 : 0);
} else if (cmd === 'halts') {
  const h = listHalts();
  if (!h.length) console.log('no key is halted on a challenge');
  for (const r of h) console.log(`${r.key}\t${r.kind}\tsince ${r.firstSeen}\t${r.title || r.url}`);
  process.exit(0);
} else if (cmd === 'clear' && key) {
  const r = await clearHalt(key, { browserURL: env.signedInURL });
  console.log(`${key}: ${r.cleared ? 'CLEARED' : 'NOT CLEARED'}. ${r.why}.`);
  process.exit(r.cleared || /not halted/.test(r.why) ? 0 : 3);
} else {
  console.error('usage: osvb status | osvb halts | osvb clear <key>');
  process.exit(2);
}
