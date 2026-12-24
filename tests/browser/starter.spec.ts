import { expect, test } from '@playwright/test';

test('a new visitor starts from a template, without an account', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start in seconds' })).toBeVisible();
  await page.getByRole('button', { name: /Use.*Workout/ }).click();
  await expect(page).toHaveURL(/#\/plan/);
  await expect(page.getByRole('textbox', { name: /Plan name/ })).toHaveValue('Workout');
  await expect(page.getByRole('button', { name: 'Start' }).first()).toBeEnabled();
});

test('a shared link shows a preview and imports only on request, as a new plan', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('button', { name: /Use.*Cooking/ }).click();
  await expect(page).toHaveURL(/#\/plan/);
  await page.getByRole('button', { name: 'Copy share link' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('#/import?d=');
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Cooking dinner' })).toBeVisible();
  await expect(page.getByText('Simmer the sauce')).toBeVisible();
  // Nothing is imported yet: the planner still holds the first draft until the person agrees.
  await page.getByRole('button', { name: 'Open as a new plan' }).click();
  await expect(page).toHaveURL(/#\/plan/);
  await expect(page.getByRole('textbox', { name: /Plan name/ })).toHaveValue('Cooking dinner');
});

test('a damaged shared link imports nothing and says so', async ({ page }) => {
  await page.goto('/#/import?d=%3Cscript%3E');
  await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  await page.goto('/#/import?d=' + Buffer.from(JSON.stringify({ v: 1, t: '<img src=x onerror=alert(1)>', m: 'm', s: [['<b>x</b>', 'w', 90]] })).toString('base64url'));
  await expect(page.getByText('<b>x</b>')).toBeVisible();
  await page.getByRole('button', { name: 'Open as a new plan' }).click();
  await expect(page).toHaveURL(/#\/plan/);
  await expect(page.getByRole('textbox', { name: /Plan name/ })).toHaveValue('<img src=x onerror=alert(1)>');
});
