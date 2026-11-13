import { expect, test } from '@playwright/test';

// Simulates the Windows app shell in Chromium: Tauri 2 sets `isTauri` on the
// global object before the page runs. Real WebView2 behavior is NOT covered here.
test('inside the Windows app the service worker is removed and stays off', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-runtime', 'web');
  // A registration left from an earlier version: register the built worker on the web runtime.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
  });
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(1);

  await page.addInitScript(() => {
    (globalThis as { isTauri?: boolean }).isTauri = true;
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-runtime', 'tauri');
  await expect(page.getByRole('heading', { level: 1, name: 'Ready when you are.' })).toBeVisible();
  await expect
    .poll(async () => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length))
    .toBe(0);
});

test('Settings shows the version and whether this is the web or the Windows app', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByText(/^Web app · Version \d+\.\d+\.\d+$/)).toBeVisible();
  await page.addInitScript(() => {
    (globalThis as { isTauri?: boolean }).isTauri = true;
  });
  await page.reload();
  await expect(page.getByText(/^Windows app · Version \d+\.\d+\.\d+$/)).toBeVisible();
});
