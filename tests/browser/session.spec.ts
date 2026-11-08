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
  await page.getByRole('link', { name: 'Home', exact: true }).click();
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

test('recovery after the app was closed offers Apply estimated time or Resume from last saved state', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, [['Long task', '30', '0']], 'Manual');
  await page.clock.runFor(6_000); // a "last seen" save happens
  // Simulate a closed app: jump the clock 5 minutes and reload.
  await page.clock.setSystemTime(Date.now() + 5 * 60_000);
  await page.reload();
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
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continue session' })).toBeVisible();
  await page.clock.runFor(60_000); // one minute on Home, app open
  await page.getByRole('link', { name: 'Continue session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Long task' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Welcome back' })).toHaveCount(0);
  // The minute on Home counted as running time.
  await expect(timer(page)).toHaveText(/^28:5\d$/);
});
