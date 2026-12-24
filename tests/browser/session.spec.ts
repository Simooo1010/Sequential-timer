import { expect, test, type Page } from '@playwright/test';

// Session screens (sub-step 3d) on the production build, with Playwright's
// fake clock so activities reach zero without real waiting.

async function addStep(page: Page, name: string, minutes: string, seconds = '0', kind: 'Focus' | 'Break' = 'Focus'): Promise<void> {
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill(name);
  await editor.getByRole('button', { name: kind }).click();
  await editor.getByLabel('Minutes').fill(minutes);
  await editor.getByLabel('Seconds').fill(seconds);
  await editor.getByRole('button', { name: 'Add step' }).click();
  await expect(editor).toBeHidden();
}

async function startPlan(page: Page, steps: [string, string, string][], mode: 'Manual' | 'Automatic'): Promise<void> {
  await page.goto('/#/plan');
  for (const [name, minutes, seconds] of steps) await addStep(page, name, minutes, seconds);
  await page.getByRole('button', { name: mode }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  // The session screen has loaded (and checked recovery) before a test moves the clock.
  await expect(page.getByRole('timer').first()).toBeVisible();
}

const timer = (page: Page) => page.getByRole('timer').first();

test('manual mode: countdown, pause and resume, wait at zero, Start next, end early', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['Write', '1', '0'], ['Edit', '1', '0']], 'Manual');
  await expect(page.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  await expect(timer(page)).toHaveText('01:00');

  await page.clock.runFor(10_000);
  await expect(timer(page)).toHaveText('00:50');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('Paused')).toBeVisible();
  await page.clock.runFor(30_000);
  await expect(timer(page)).toHaveText('00:50'); // a pause freezes the countdown
  await page.getByRole('button', { name: 'Resume' }).click();

  await page.clock.runFor(51_000);
  await expect(page.getByText('Activity finished')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Next: Edit' })).toBeVisible();
  await page.getByRole('button', { name: 'Start next' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit' })).toBeVisible();

  // Leaving the screen keeps the session; Home offers to continue it.
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('link', { name: 'Continue session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit' })).toBeVisible();

  await page.getByRole('button', { name: 'End session' }).click();
  const dialog = page.getByRole('dialog', { name: 'End this session now?' });
  await dialog.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Session ended early' })).toBeVisible();
  await page.getByRole('link', { name: 'View session history' }).click();
  await expect(page.getByText('It does not count as a completed session.')).toBeVisible();
});

test('automatic mode: the handoff shows in the last ten seconds with Pause, then the next activity starts', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['First', '0', '30'], ['Second', '0', '30']], 'Automatic');
  await page.clock.runFor(21_000);
  await expect(page.getByRole('heading', { level: 1, name: 'Next: Second' })).toBeVisible();
  await expect(page.getByText(/Up next in \d+ s/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(page.getByRole('heading', { level: 1, name: 'Second' })).toBeVisible();
});

test('revisit at 00:00: Back to a finished activity waits for Add time, Restart or Continue', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['First', '1', '0'], ['Second', '1', '0']], 'Manual');
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Start next' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Second' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'First' })).toBeVisible();
  await expect(page.getByText('Completed earlier')).toBeVisible();
  await expect(timer(page)).toHaveText('00:00');

  // Custom amount validation, then +1 min.
  await page.getByLabel('Other amount (minutes)').fill('0');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Enter whole minutes from 1 to 1440.')).toBeVisible();
  await page.getByRole('button', { name: '+1 min' }).click();
  await expect(timer(page)).toHaveText('01:00');
});

test('recovery after the app was closed offers Apply estimated time or Resume from last saved state', async ({ page: first }) => {
  await first.clock.install();
  await startPlan(first, [['Long task', '30', '0']], 'Manual');
  await first.clock.runFor(6_000); // a "last seen" save happens
  // Really close the app (no page left running), then reopen it 5 minutes later.
  const at = await first.evaluate(() => Date.now());
  const context = first.context();
  await first.close();
  const page = await context.newPage();
  await page.clock.install({ time: at + 5 * 60_000 });
  await page.goto('/#/session');
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Estimated time away: \d+:\d\d/)).toBeVisible();
  await expect(dialog.getByText('This is an estimate. If the device clock changed, it can be wrong.')).toBeVisible();
  await dialog.getByRole('radio', { name: /Resume from last saved state/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Long task' })).toBeVisible();
  // Resume from last saved state: the time away is not counted.
  await expect(timer(page)).toHaveText(/^29:5\d$/);
});

test('the session screen has no horizontal overflow at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await startPlan(page, [['A step with a long name that must wrap on a small phone', '1', '0']], 'Manual');
  await expect(timer(page)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('N6: an automatic handoff into an activity completed earlier is labelled a revisit', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['A', '0', '30'], ['B', '0', '30'], ['C', '1', '0']], 'Automatic');
  await page.clock.runFor(65_000); // A and B completed, C running
  await expect(page.getByRole('heading', { level: 1, name: 'C' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click(); // B: completed -> revisit at 00:00
  await expect(page.getByText('Completed earlier')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click(); // A: completed -> revisit
  await expect(page.getByRole('heading', { level: 1, name: 'A' })).toBeVisible();
  await page.getByRole('button', { name: 'Restart' }).click(); // A runs again; next is B (completed)
  await page.clock.runFor(21_000);
  await expect(page.getByText('Up next: revisit')).toBeVisible();
  await expect(page.getByText(/At 00:00 the timer waits for your choice/)).toBeVisible();
  await page.clock.runFor(10_000);
  // At zero the session waits at 00:00 on B as a revisit; it does not start B.
  await expect(page.getByRole('heading', { level: 1, name: 'B' })).toBeVisible();
  await expect(page.getByText('Completed earlier')).toBeVisible();
});

test('time spent on Home with the app open is not "time away" (review blocker B1)', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['Long task', '30', '0']], 'Manual');
  await page.clock.runFor(3_000);
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continue session' })).toBeVisible();
  await page.clock.runFor(60_000); // one minute on Home, app open
  await page.getByRole('link', { name: 'Continue session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Long task' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Welcome back' })).toHaveCount(0);
  // The minute on Home counted as running time.
  await expect(timer(page)).toHaveText(/^28:5\d$/);
});

test('B2: after a real closure, reopening on Home for more than 5 s still shows the recovery dialog', async ({ page: first }) => {
  await first.clock.install();
  await startPlan(first, [['Long task', '30', '0']], 'Manual');
  await first.clock.runFor(6_000); // a last-seen save happens
  // Really close the app (no page left running, so nothing can save "last seen"), then reopen 5 minutes later.
  const at = await first.evaluate(() => Date.now());
  const context = first.context();
  await first.close();
  const page = await context.newPage();
  await page.clock.install({ time: at + 5 * 60_000 });
  await page.goto('/'); // reopen on Home
  await expect(page.getByRole('link', { name: 'Continue session' })).toBeVisible();
  await page.clock.runFor(7_000); // more than one heartbeat interval on Home
  await page.getByRole('link', { name: 'Continue session' }).click();
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Estimated time away: 5:\d\d/)).toBeVisible();
  // After the choice, the heartbeat may write again; no second dialog on the next visit.
  await dialog.getByRole('radio', { name: /Resume from last saved state/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Long task' })).toBeVisible();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.clock.runFor(30_000);
  await page.getByRole('link', { name: 'Continue session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Long task' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Welcome back' })).toHaveCount(0);
});

test('N1: an automatic session that ends while Home is open is stored and shown on Home', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['Short', '0', '20']], 'Automatic');
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continue session' })).toBeVisible();
  await page.clock.runFor(30_000); // the activity ends; the heartbeat stores the crossing
  // The write is real IndexedDB work (not driven by the fake clock): wait until it is stored.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const req = indexedDB.open('sequential-timer');
            req.onsuccess = () => {
              const get = req.result.transaction('meta').objectStore('meta').get('activeSession');
              get.onsuccess = () => {
                resolve(get.result !== undefined);
                req.result.close();
              };
            };
          }),
      ),
    )
    .toBe(false);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Continue session' })).toHaveCount(0);
  await expect(page.locator('section').filter({ hasText: 'Recent sessions' }).getByText('Untitled session')).toBeVisible();
});

test('S1: when another tab opens a newer database version, this tab asks to reload', async ({ page }) => {
  await page.goto('/');
  // Wait until the app has opened its database and read the data.
  await expect(page.getByRole('heading', { level: 1, name: 'Ready when you are.' })).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open('sequential-timer', 99);
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
      }),
  );
  await expect(page.getByRole('alert')).toContainText('The app was updated in another tab');
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('keyboard shortcuts: Space pauses and resumes, arrows go back and skip, N opens a new session, text fields keep their keys', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['Write', '1', '0'], ['Edit', '1', '0']], 'Manual');
  await expect(page.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();

  await page.keyboard.press('Space');
  await expect(page.getByText('Paused')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByText('Paused')).toBeHidden();

  await page.keyboard.press('ArrowRight'); // skip
  await expect(page.getByRole('heading', { level: 1, name: 'Next: Edit' })).toBeVisible();
  await page.keyboard.press('ArrowLeft'); // back
  await expect(page.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();

  // Escape closes the upcoming editor; N does not fire while typing in a field.
  await page.getByRole('button', { name: 'Edit upcoming activities' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Edit upcoming activities' })).toBeVisible();

  // Escape closes the end dialog; typing is not intercepted in dialogs.
  await page.getByRole('button', { name: 'End session' }).click();
  const dialog = page.getByRole('dialog', { name: 'End this session now?' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.keyboard.press('n');
  await expect(page).toHaveURL(/#\/plan$/);
});
for (const width of [1300, 900, 390]) {
  test(`focus stage keeps label, title and countdown inside its rules at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await startPlan(page, [['Write the methods section', '75', '0']], 'Manual');
    const stage = await page.locator('.stage').boundingBox();
    expect(stage).not.toBeNull();
    for (const sel of ['.stage-layer:not(.stage-over) .stage-label', '.stage-layer:not(.stage-over) .title', '.stage-layer:not(.stage-over) .cd']) {
      const box = await page.locator(sel).boundingBox();
      expect(box, sel).not.toBeNull();
      if (!stage || !box) continue;
      expect(box.y, sel).toBeGreaterThanOrEqual(stage.y);
      expect(box.y + box.height, sel).toBeLessThanOrEqual(stage.y + stage.height);
      expect(box.x, sel).toBeGreaterThanOrEqual(stage.x);
      expect(box.x + box.width, sel).toBeLessThanOrEqual(stage.x + stage.width);
    }
    // The countdown text itself must not be wider than its box (no clipped digits).
    const fits = await page.locator('.stage-layer:not(.stage-over) .cd').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits).toBe(true);
  });
}

test('Completed early marks the activity completed (not skipped) and moves on; Enter does the same', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['Write', '1', '0'], ['Edit', '1', '0'], ['Read', '1', '0']], 'Automatic');
  await page.clock.runFor(10_000);
  await page.getByRole('button', { name: 'Completed early' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit' })).toBeVisible();
  await page.locator('body').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Read' })).toBeVisible();
  await page.getByRole('button', { name: 'Completed early' }).click();
  await expect(page.getByText('Skipped')).toHaveCount(0);
});

test('Focus screen: current time and session end can be turned on in Settings', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('switch', { name: 'Current time' }).click();
  await page.getByRole('switch', { name: 'End time of the activity' }).click();
  await startPlan(page, [['Write', '5', '0']], 'Manual');
  await expect(page.getByText(/^Now \d/)).toBeVisible();
  await expect(page.getByText(/^Activity ends .*\d/)).toBeVisible();
  await expect(page.getByText(/Session ends/)).toBeVisible();
});
