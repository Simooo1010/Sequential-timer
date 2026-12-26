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
    // 1) Completed today, 30 min ago: 15 min focus, 2 focus activities completed (plus 1 break, not counted).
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
  await expect(metric('Completed activities')).toHaveText('2'); // the 2 focus activities of the first session; breaks never count; none in the second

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

test('history: list, detail with ended-early note, and save as sequence', async ({ page }) => {
  await seedFinishedSessions(page);
  await page.goto(`${DEV}/#/history`);
  const list = page.getByRole('navigation', { name: 'Past sessions' });
  await expect(list.getByRole('link')).toHaveCount(2);
  await expect(list.getByText('Ended early')).toHaveCount(1);

  await list.getByRole('link', { name: /Desk reset/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Desk reset' })).toBeVisible();
  await expect(page.getByText('It does not count as a completed session.')).toBeVisible();
  const rows = page.locator('.tbl tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('5:00'); // 5 min actual on the first activity
  await expect(rows.nth(0)).toContainText('Not finished');

  await list.getByRole('link', { name: /Writing warm-up/ }).click();
  await page.getByRole('button', { name: 'Save as sequence' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as a new sequence' });
  await expect(dialog).toBeVisible();
  const nameField = dialog.getByLabel('Sequence name');
  await expect(nameField).toHaveValue('Writing warm-up (copy)');
  await nameField.fill('   ');
  await dialog.getByRole('button', { name: 'Save sequence' }).click();
  await expect(dialog.getByText('Enter a name from 1 to 120 characters, on one line.')).toBeVisible();
  await nameField.fill('Morning writing');
  await dialog.getByRole('button', { name: 'Save sequence' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Saved as a sequence: Morning writing' })).toBeVisible();

  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  const saved = page.locator('section').filter({ hasText: 'Saved sequences' });
  await expect(saved.getByText('Morning writing')).toBeVisible();
  await expect(saved.getByText('3 activities · 20 min')).toBeVisible();
});

test('history on a phone shows the list or the detail, with a way back', async ({ page }) => {
  await seedFinishedSessions(page);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${DEV}/#/history`);
  await page.getByRole('navigation', { name: 'Past sessions' }).getByRole('link', { name: /Writing warm-up/ }).click();
  await expect(page.getByRole('navigation', { name: 'Past sessions' })).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: 'Writing warm-up' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await page.getByRole('link', { name: 'All sessions' }).click();
  await expect(page.getByRole('navigation', { name: 'Past sessions' })).toBeVisible();
});

test('a failing storage read shows a message instead of endless loading', async ({ page }) => {
  // Make every index read fail after the database opens (history and sequence lists use index reads).
  await page.addInitScript(() => {
    IDBIndex.prototype.getAll = function () {
      throw new DOMException('Simulated read failure', 'UnknownError');
    };
  });
  await page.goto(`${DEV}/`);
  await expect(page.getByRole('alert')).toContainText('The app cannot open its storage in this browser.');
  await expect(page.getByText('Loading your data…')).toHaveCount(0);
  await page.goto(`${DEV}/#/history`);
  await expect(page.getByRole('alert')).toContainText('The app cannot open its storage in this browser.');
});

test('the chart label lists every bar value for screen readers', async ({ page }) => {
  await seedFinishedSessions(page);
  await page.goto(`${DEV}/`);
  const chart = page.getByRole('img', { name: /Focus minutes per day/ });
  await expect(chart).toHaveAttribute('aria-label', /\(today\): 20 min\.$/);
  const label = (await chart.getAttribute('aria-label')) ?? '';
  expect(label.match(/: \d+ min/g)).toHaveLength(7);
});

test('New session opens the planning screen', async ({ page }) => {
  await page.goto(`${DEV}/`);
  await page.getByRole('link', { name: 'New session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Make a little plan.' })).toBeVisible();
});

test('history: edit a session (with errors), restore it, and delete it', async ({ page }) => {
  await seedFinishedSessions(page);
  await page.goto(`${DEV}/#/history`);
  const list = page.getByRole('navigation', { name: 'Past sessions' });
  await list.getByRole('link', { name: /Writing warm-up/ }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit session' });
  await expect(dialog).toBeVisible();

  // A step longer than the session is refused, with the message near the steps.
  await dialog.getByRole('textbox', { name: 'Write: minutes' }).fill('90');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('The steps add up to more than the time between start and end.')).toBeVisible();

  await dialog.getByRole('textbox', { name: 'Write: minutes' }).fill('8');
  await dialog.getByLabel('Name').fill('Writing, fixed');
  await dialog.getByLabel('Note (optional)').fill('Forgot to press stop');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: 'Writing, fixed' })).toBeVisible();
  await expect(page.getByText('Forgot to press stop')).toBeVisible();
  await expect(list.getByText('Edited')).toHaveCount(1);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Restore original' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Writing warm-up' })).toBeVisible();
  await expect(list.getByText('Edited')).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this session?' });
  await confirm.getByRole('button', { name: 'Delete session' }).click();
  await expect(list.getByRole('link')).toHaveCount(1);
});
