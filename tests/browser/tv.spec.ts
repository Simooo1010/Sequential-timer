import { expect, test } from '@playwright/test';

test.describe('TV app (remote control)', () => {
  test.use({ viewport: { width: 961, height: 540 }, userAgent: 'Mozilla/5.0 (Linux; Android 11; wv) Chrome/142.0 StepClockTV/1' });

  test('arrows move the focus, never skip a step, and Back is handled', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Use Deep work' }).click();
    await page.getByRole('button', { name: /^Start/ }).click();
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    await expect(pause).toBeFocused();
    await expect(pause).toBeInViewport({ ratio: 1 });

    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: /^Skip/ })).toBeFocused();
    await expect(page.locator('.fv h1')).toHaveText('Deep focus');

    await page.getByRole('button', { name: 'End session' }).click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    expect(await page.evaluate(() => window.stepClockTvBack?.())).toBe(true);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    expect(await page.evaluate(() => window.stepClockTvBack?.())).toBe(true);
    await expect(page).toHaveURL(/#\/$/);
    expect(await page.evaluate(() => window.stepClockTvBack?.())).toBe(false);
  });

  test('a normal browser gets no TV mode', async ({ browser }) => {
    const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/142.0' });
    const page = await context.newPage();
    await page.goto('http://localhost:4173/');
    await expect(page.getByRole('button', { name: 'Use Deep work' })).toBeVisible();
    expect(await page.evaluate(() => [document.documentElement.hasAttribute('data-tv'), typeof window.stepClockTvBack])).toEqual([false, 'undefined']);
    await context.close();
  });
});
