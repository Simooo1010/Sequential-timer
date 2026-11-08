import { GUEST, openStorage } from '../../../src/storage';
import { advance, endEarly, pause, startSession } from '../../../src/engine/session';
import type { Session } from '../../../src/domain/schema';

const harness = { GUEST, openStorage, startSession, pause, endEarly, advance };

declare global {
  interface Window {
    harness: typeof harness;
    harnessReady: boolean;
    lastSession?: Session;
  }
}

window.harness = harness;
window.harnessReady = true;
