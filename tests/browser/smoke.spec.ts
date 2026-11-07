import { expect, test } from '@playwright/test';

test('placeholder page loads and does not register a service worker', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#app')).toContainText('Sequential timer');
  const registrations = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    return regs.length;
  });
  expect(registrations).toBe(0);
});

test('Italian device language shows the Italian placeholder', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'it-IT' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.locator('#app')).toContainText('fase successiva');
  await context.close();
});
