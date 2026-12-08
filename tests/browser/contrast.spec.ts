import { expect, test, type Page } from '@playwright/test';

// Tape UI step 10: small text on coloured fills meets WCAG 2.2 AA (4.5:1),
// and errors use ink, not a new hue. Checked in light and dark.

function ratio(a: string, b: string): number {
  const lum = (rgb: string): number => {
    const [r, g, bl] = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (bl ?? 0);
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const colours = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { fg: s.color, bg: s.backgroundColor };
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`selected plan block and field errors are readable (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/#/plan');
    await page.getByRole('button', { name: 'Add a step' }).click();
    const editor = page.getByRole('form', { name: 'New activity' });
    await editor.getByLabel('Name').fill('Write intro');
    await editor.getByLabel('Minutes').fill('2');
    await editor.getByRole('button', { name: 'Add step' }).click();
    await expect(editor).toBeHidden();

    await page.locator('.pblock').first().click();
    const block = await colours(page, '.pblock-sel');
    expect(ratio(block.fg, block.bg)).toBeGreaterThanOrEqual(4.5);

    const edit = page.getByRole('form', { name: 'Edit activity' });
    await edit.getByLabel('Name', { exact: true }).fill('');
    await edit.getByRole('button', { name: 'Save' }).click();
    const err = page.locator('.err').first();
    await expect(err).toBeVisible();
    const ink = await page.locator('body').evaluate((el) => getComputedStyle(el).color);
    expect((await colours(page, '.err')).fg).toBe(ink);
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`paused wipe text is readable on both hatch stripes (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/#/plan');
    await page.getByRole('button', { name: 'Add a step' }).click();
    const editor = page.getByRole('form', { name: 'New activity' });
    await editor.getByLabel('Name').fill('Write intro');
    await editor.getByLabel('Minutes').fill('2');
    await editor.getByRole('button', { name: 'Add step' }).click();
    await page.getByRole('button', { name: 'Start session' }).click();
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.locator('.stage-paused')).toBeVisible();

    // The hatch is a gradient: read its two stripe colours from the computed background.
    const { text, stripes, chip } = await page.locator('.stage-over').evaluate((el) => {
      const s = getComputedStyle(el);
      const label = getComputedStyle(el.querySelector('.stage-label') as Element);
      return {
        text: getComputedStyle(el.querySelector('.cd') as Element).color,
        stripes: s.backgroundImage.match(/rgba?\([^)]*\)/g) ?? [],
        chip: { fg: label.color, bg: label.backgroundColor },
      };
    });
    expect(stripes.length).toBeGreaterThanOrEqual(2);
    // Title and countdown are large text: 3:1 against every stripe.
    for (const stripe of stripes) expect(ratio(text, stripe)).toBeGreaterThanOrEqual(3);
    // The 14 px stage label sits in an ink chip: 4.5:1.
    expect(ratio(chip.fg, chip.bg)).toBeGreaterThanOrEqual(4.5);
  });
}
