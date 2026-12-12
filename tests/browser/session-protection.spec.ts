import { expect, test, type Page } from '@playwright/test';

async function startLongSession(page: Page) {
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Long task');
  await editor.getByLabel('Minutes').fill('30');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('timer').first()).toBeVisible();
}

test('a reload during a session resumes it with the right time', async ({ page }) => {
  await page.clock.install();
  await startLongSession(page);
  await page.clock.runFor(61_000); // one minute passes; "last seen" is saved
  const before = await page.getByRole('timer').first().textContent();
  expect(before).toMatch(/28:5\d|29:0\d/);
  await page.reload();
  // A short reload needs no recovery choice; the session carries on.
  await expect(page.getByRole('timer').first()).toBeVisible();
  const after = await page.getByRole('timer').first().textContent();
  expect(after).toMatch(/28:5\d|29:0\d|28:4\d/);
  await expect(page.getByRole('dialog', { name: 'Welcome back' })).toHaveCount(0);
});

test('the browser warns before closing while a session runs, not before', async ({ page }) => {
  await page.goto('/#/plan');
  const idleBlocked = await page.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(idleBlocked).toBe(false);
  await startLongSession(page);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const e = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
      }),
    )
    .toBe(true);
});

test('a second tab is read-only until it takes control', async ({ page, context }) => {
  await startLongSession(page);
  const second = await context.newPage();
  await second.goto('/#/session');
  await expect(second.getByText('This session is controlled by another tab or window.', { exact: false })).toBeVisible();
  await second.getByRole('button', { name: 'Take control here' }).click();
  await expect(second.getByText('This session is controlled by another tab', { exact: false })).toHaveCount(0);
  await expect(page.getByText('This session is controlled by another tab or window.', { exact: false })).toBeVisible();
});
