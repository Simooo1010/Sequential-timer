import { expect, test, type Page } from '@playwright/test';

// The running session stays alive while the user navigates, and shows in a mini player.

async function startSession(page: Page): Promise<void> {
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Write');
  await editor.getByLabel('Minutes').fill('5');
  await editor.getByLabel('Seconds').fill('0');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Manual' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('timer').first()).toBeVisible();
}

// In-app navigation: change the hash, no page reload.
const go = (page: Page, route: string) => page.evaluate((r) => { window.location.hash = r; }, route);

test('the mini player follows the session through History and Settings and returns to Focus', async ({ page }) => {
  await page.clock.install();
  await startSession(page);
  await expect(page.getByRole('timer').first()).toHaveText('05:00');
  await expect(page.getByRole('region', { name: 'Running session' })).toHaveCount(0); // not on the Focus screen

  await go(page, '/history');
  const mini = page.getByRole('region', { name: 'Running session' });
  await expect(mini).toBeVisible();
  await expect(mini.getByText('Write')).toBeVisible();
  const time = page.getByTestId('mini-time');
  await expect(time).toHaveText('05:00');
  await page.clock.runFor(20_000);
  await expect(time).toHaveText('04:40');

  await go(page, '/settings');
  await expect(mini).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(time).toHaveText('04:30');

  // Pause from the mini player: the time freezes and the state is visible.
  await mini.getByRole('button', { name: 'Pause' }).click();
  await expect(mini.getByText('Paused')).toBeVisible();
  await page.clock.runFor(30_000);
  await expect(time).toHaveText('04:30');
  await mini.getByRole('button', { name: 'Resume' }).click();
  await page.clock.runFor(5_000);
  await expect(time).toHaveText('04:25');

  // Click the mini player: back on Focus, same session, mini player gone.
  await mini.getByRole('button', { name: /Back to Write/ }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  await expect(page.getByRole('timer').first()).toHaveText('04:25');
  await expect(page.getByRole('region', { name: 'Running session' })).toHaveCount(0);
});

test('starting a new session while one runs asks first', async ({ page }) => {
  await startSession(page);
  await go(page, '/plan');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Read');
  await editor.getByLabel('Minutes').fill('3');
  await editor.getByLabel('Seconds').fill('0');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'A session is already running' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'End it and start the new one' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  // The plan on screen (Write, then Read) is the new session: a fresh countdown.
  await expect(page.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  await expect(page.getByText('Read').first()).toBeVisible();
});
