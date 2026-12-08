import { expect, test } from '@playwright/test';

// #25 review nit 2 (carried into 3f): while a recovery choice is open, Home says so.

test('Home explains a pending recovery choice after a real closure', async ({ page: first }) => {
  await first.clock.install();
  await first.goto('/#/plan');
  await first.getByRole('button', { name: 'Add a step' }).click();
  const editor = first.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Long task');
  await editor.getByLabel('Minutes').fill('30');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await first.getByRole('button', { name: 'Start session' }).click();
  await expect(first.getByRole('timer').first()).toBeVisible();
  await first.clock.runFor(6_000); // a "last seen" save happens

  // Really close the app, then reopen it on Home 5 minutes later.
  const at = await first.evaluate(() => Date.now());
  const context = first.context();
  await first.close();
  const page = await context.newPage();
  await page.clock.install({ time: at + 5 * 60_000 });
  await page.goto('/');
  await expect(page.getByText('Open the session to choose how to continue.', { exact: false })).toBeVisible();

  // After the choice, the hint is gone.
  await page.getByRole('link', { name: 'Continue session' }).click();
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continue session' })).toBeVisible();
  await expect(page.getByText('Open the session to choose how to continue.', { exact: false })).toHaveCount(0);
});
