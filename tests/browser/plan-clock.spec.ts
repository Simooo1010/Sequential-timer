import { expect, test } from '@playwright/test';

// A wide 12-hour time ("12:48 PM") next to a long total must fit in the Plan header.
test.use({ locale: 'en-US', timezoneId: 'America/New_York' });

for (const width of [360, 390, 900, 1280]) {
  test(`plan end time in 12-hour style fits at ${width} px`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-26T15:28:00Z'));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/plan');
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Add a step' }).first().click();
      const editor = page.getByRole('form', { name: 'New activity' });
      await editor.getByLabel('Name').fill(`Step ${i}`);
      await editor.getByLabel('Minutes').fill('70');
      await editor.getByLabel('Seconds').fill('0');
      await editor.getByRole('button', { name: 'Add step' }).click();
    }
    const end = page.locator('.pt-v.red');
    await expect(end).toHaveText('12:48 PM');
    const box = await end.boundingBox();
    if (!box) throw new Error('end time has no box');
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThan(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
