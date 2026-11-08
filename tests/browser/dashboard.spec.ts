import { expect, test, type Page } from '@playwright/test';

// Dashboard with real data: the storage harness (Vite dev server, port 5173)
// writes finished sessions into the app database on the same origin, then the
// app (also served by the dev server) reads them.
const DEV = 'http://localhost:5173';
const HARNESS = `${DEV}/tests/browser/harness/storage.html`;

async function seedFinishedSessions(page: Page): Promise<void> {
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.harnessReady);
  await page.evaluate(async () => {
    const h = window.harness;
    const storage = await h.openStorage(); // the app database
    const ns = storage.namespace(h.GUEST);
    let n = 0;
    const newId = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
    const now = Date.now();
    const plan = (title: string) => ({
      title,
      transitionMode: 'automatic' as const,
      activities: [
        { id: newId(), name: 'Write', kind: 'work' as const, durationSeconds: 600 },
        { id: newId(), name: 'Rest', kind: 'break' as const, durationSeconds: 300 },
        { id: newId(), name: 'Edit', kind: 'work' as const, durationSeconds: 300 },
      ],
    });
    // 1) Completed today, 30 min ago: 15 min focus, 3 activities completed.
    const startA = now - 30 * 60_000;
    const a = h.startSession(plan('Writing warm-up'), { sequenceId: null, deviceId: 'browser' }, { now: startA, newId });
    if (!a.ok) throw new Error(a.error);
    const storedA = await ns.sessions.start(a.session);
    const doneA = h.advance(a.session, { now: startA + 20 * 60_000, newId });
    await ns.sessions.commit(doneA, storedA);
    // 2) Ended early 5 min into the first activity, today: 5 min focus, not a completed session.
    const startB = now - 10 * 60_000;
    const b = h.startSession(plan('Desk reset'), { sequenceId: null, deviceId: 'browser' }, { now: startB, newId });
    if (!b.ok) throw new Error(b.error);
    const storedB = await ns.sessions.start(b.session);
    const ended = h.endEarly(h.advance(b.session, { now: startB + 5 * 60_000, newId }), { now: startB + 5 * 60_000, newId });
    if (!ended.ok) throw new Error(ended.error);
    await ns.sessions.commit(ended.session, storedB);
    storage.close();
  });
}

test('dashboard shows totals, chart and recent sessions from local data', async ({ page }) => {
  await seedFinishedSessions(page);
  await page.goto(`${DEV}/`);
  await expect(page.getByRole('heading', { level: 1, name: 'Your focus so far' })).toBeVisible();

  const metric = (label: string) => page.locator('.metric').filter({ hasText: label }).locator('.v');
  await expect(metric('Focus time')).toHaveText('20 min'); // 15 + 5, breaks excluded
  await expect(metric('Completed sessions')).toHaveText('1'); // ended early is not counted
  await expect(metric('Completed activities')).toHaveText('3'); // all 3 activities of the first session (engine counts finished breaks too); none in the second

  const chart = page.getByRole('img', { name: /Focus minutes per day/ });
  await expect(chart).toHaveAttribute('aria-label', /Total 20 min\./);
  await expect(page.locator('.chart-x .current')).toContainText('today');

  await page.getByRole('button', { name: 'Weekly' }).click();
  await expect(page.getByRole('img', { name: /Focus minutes per week/ })).toBeVisible();
  await expect(page.locator('.chart-x .current')).toContainText('this week');

  const recent = page.locator('section').filter({ hasText: 'Recent sessions' });
  await expect(recent.getByText('Desk reset')).toBeVisible();
  await expect(recent.getByText('Writing warm-up')).toBeVisible();
  await expect(recent.getByRole('link', { name: 'View history' })).toBeVisible();
});

test('dashboard with data has no horizontal overflow at 320 px', async ({ page }) => {
  await seedFinishedSessions(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${DEV}/`);
  await expect(page.getByRole('heading', { level: 1, name: 'Your focus so far' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});
