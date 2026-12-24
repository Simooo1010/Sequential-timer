import { expect, test } from '@playwright/test';

for (const scheme of ['light', 'dark'] as const) {
  test(`phone step editor is a solid sheet with side padding (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/plan');
    await page.getByRole('button', { name: 'Add a step' }).click();
    const editor = page.locator('.plan-sel > .editor');
    await expect(editor).toBeVisible();
    const style = await editor.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, pl: parseFloat(s.paddingLeft), pos: s.position, body: getComputedStyle(document.body).overflow };
    });
    expect(style.pos).toBe('fixed');
    expect(style.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(style.bg).not.toBe('transparent');
    expect(style.pl).toBeGreaterThanOrEqual(12);
    expect(style.body).toBe('hidden');
  });
}
