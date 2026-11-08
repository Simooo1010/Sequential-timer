import { expect, test, type Page } from '@playwright/test';

// Real IndexedDB in Chromium. WebView2 (Windows app) and Safari on iPhone are
// NOT tested here; they stay pending for the owner's real devices.
const HARNESS = 'http://localhost:5173/tests/browser/harness/storage.html';

async function openHarness(page: Page): Promise<void> {
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.harnessReady);
}

test('a session and a draft survive a page reload (real IndexedDB)', async ({ page }) => {
  await openHarness(page);
  const started = await page.evaluate(async () => {
    const h = window.harness;
    const storage = await h.openStorage('browser-test');
    const ns = storage.namespace(h.GUEST);
    let n = 0;
    const newId = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
    const ctx = { now: 1_700_000_000_000, newId };
    const plan = {
      title: 'Browser plan',
      transitionMode: 'manual' as const,
      activities: [{ id: newId(), name: 'Write', kind: 'work' as const, durationSeconds: 60 }],
    };
    const result = h.startSession(plan, { sequenceId: null, deviceId: 'browser' }, ctx);
    if (!result.ok) throw new Error(result.error);
    const stored = await ns.sessions.start(result.session);
    const paused = h.pause(result.session, { ...ctx, now: ctx.now + 20_000 });
    if (!paused.ok) throw new Error(paused.error);
    await ns.sessions.commit(paused.session, stored);
    await ns.drafts.put({
      schemaVersion: 1,
      id: newId(),
      sequenceId: null,
      title: 'Unsaved plan',
      activities: [],
      transitionMode: 'manual',
      updatedAt: ctx.now,
    });
    storage.close();
    return paused.session.id;
  });

  await page.reload();
  await page.waitForFunction(() => window.harnessReady);
  const after = await page.evaluate(async () => {
    const h = window.harness;
    const storage = await h.openStorage('browser-test');
    const ns = storage.namespace(h.GUEST);
    const active = await ns.sessions.getActive();
    const drafts = await ns.drafts.list();
    storage.close();
    return { id: active?.session.id, state: active?.session.state, drafts: drafts.items.map((d) => d.title) };
  });
  expect(after).toEqual({ id: started, state: 'paused', drafts: ['Unsaved plan'] });
});

test('a second tab cannot start another active session', async ({ browser }) => {
  const context = await browser.newContext();
  const [a, b] = [await context.newPage(), await context.newPage()];
  await openHarness(a);
  await openHarness(b);
  const start = (page: Page, seed: number) =>
    page.evaluate(async (s) => {
      const h = window.harness;
      const storage = await h.openStorage('two-tabs');
      let n = s;
      const newId = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
      const plan = {
        title: 'P',
        transitionMode: 'manual' as const,
        activities: [{ id: newId(), name: 'A', kind: 'work' as const, durationSeconds: 5 }],
      };
      const r = h.startSession(plan, { sequenceId: null, deviceId: 'd' }, { now: 1, newId });
      if (!r.ok) throw new Error(r.error);
      try {
        await storage.namespace(h.GUEST).sessions.start(r.session);
        return 'started';
      } catch (e) {
        return (e as { code?: string }).code ?? 'error';
      } finally {
        storage.close();
      }
    }, seed);
  expect(await start(a, 100)).toBe('started');
  expect(await start(b, 200)).toBe('active-session-exists');
  await context.close();
});
