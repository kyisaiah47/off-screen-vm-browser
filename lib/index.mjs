// off-screen-vm-browser: borrow a headed, signed-in browser that runs in a VM, off your screen.
export { attach, attachCapture, withTab, withCaptureTab, MUTE_SCRIPT } from './attach.mjs';
export { endpoints, isLoopback, DEFAULTS } from './config.mjs';
export { wipeReason, WipeRefused, guardPuppeteerBrowser, guardPlaywrightContext, guardPlaywrightSession, protect } from './wipe-guard.mjs';
export { acquireLock } from './lock.mjs';
export {
  detectChallenge, readSurface, haltOnChallenge, waitForClear, assertNotHalted,
  readHalt, setHalt, listHalts, clearHalt, ChallengeHalt,
} from './challenge.mjs';
export { probe, tunnelArgs, ensureTunnel } from './tunnel.mjs';
