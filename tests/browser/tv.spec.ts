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

test.describe('TV app (remote control), Italian', () => {
  test.use({ viewport: { width: 961, height: 540 }, userAgent: 'Mozilla/5.0 (Linux; Android 11; wv) Chrome/142.0 StepClockTV/1', locale: 'it-IT' });
  const back = () => window.stepClockTvBack?.();

  test('Back closes the step editor at the first press', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Usa Lavoro profondo' }).click();
    await page.locator('.pblock').first().click();
    await expect(page.locator('.editor')).toBeVisible();
    expect(await page.evaluate(back)).toBe(true);
    await expect(page.locator('.editor')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/plan$/);
  });

  test('the open menu does not scroll away past its last entry', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /^Menu/ }).click();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Lascia un parere' })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('up from "Settimanale" goes up through the template list, not past it', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Usa Lavoro profondo' }).click();
    await page.getByRole('button', { name: /^Avvia/ }).click();
    await expect(page.locator('.btn-main')).toBeFocused();
    await page.evaluate(() => { window.location.hash = '#/'; });
    await expect(page.locator('.dash .ban a')).toBeVisible();
    await page.getByRole('button', { name: 'Settimanale' }).focus();
    await page.keyboard.press('ArrowUp');
    // The list of templates sits above the chart: its last entry comes first.
    await expect(page.getByRole('button', { name: 'Usa Cucinare la cena' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('button', { name: 'Usa Routine del mattino' })).toBeFocused();
  });

  test('a long step name is not cut at the top of the running step', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Usa Lavoro profondo' }).click();
    await page.locator('.pblock').first().click();
    await page.locator('.editor input').first().fill('Concentrazione profonda sul capitolo più lungo della tesi di laurea');
    await page.locator('.editor button[type="submit"]').click();
    await page.getByRole('button', { name: /^Avvia/ }).click();
    await expect(page.locator('.btn-main')).toBeFocused();
    const cut = await page.evaluate(() => {
      const stage = document.querySelector('.stage')?.getBoundingClientRect();
      return ['.stage-label', '.stage .title', '.stage .cd'].filter((s) => {
        const r = document.querySelector(s)?.getBoundingClientRect();
        return !stage || !r || r.top < stage.top || r.bottom > stage.bottom;
      });
    });
    expect(cut).toEqual([]);
  });
});
