import { expect, test, type Page } from '@playwright/test';

// Layout guard: on phone widths no visible text may touch the screen edge,
// the page may not scroll sideways, and the Focus rows share one left edge.

const MIN_GAP = 14;

async function textEdges(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const found: { text: string; left: number; right: number; cls: string }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (!text || !el) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || el.closest('.sr-only, .visually-hidden, .stage-label, [inert]')) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const box = range.getBoundingClientRect();
      // Skip clipped screen-reader text and text scrolled away on purpose.
      if (box.width <= 1 || box.height <= 1 || box.right < 0 || box.left > vw) continue;
      found.push({ text: text.slice(0, 40), left: Math.round(box.left), right: Math.round(vw - box.right), cls: String(el.className) });
    }
    return found;
  });
}

async function expectClean(page: Page, label: string) {
  const bad = (await textEdges(page)).filter((e) => e.left < MIN_GAP || e.right < MIN_GAP);
  expect(bad, `${label}: text too close to the screen edge`).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
}

for (const width of [360, 390, 430]) {
  test(`phone ${width}px: text keeps its distance from the edge, Focus rows share a left edge`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/plan');
    await expectClean(page, 'plan');
    await page.getByRole('button', { name: 'Add a step' }).click();
    const editor = page.getByRole('form', { name: 'New activity' });
    await editor.getByLabel('Name').fill('Write intro');
    await editor.getByLabel('Minutes').fill('2');
    await expectClean(page, 'plan editor');
    await editor.getByRole('button', { name: 'Add step' }).click();
    await page.getByRole('button', { name: 'Start session' }).click();
    await expect(page.getByRole('timer').first()).toBeVisible();
    await expectClean(page, 'focus');

    // The notice, the session line and the activity title start at the same x.
    const lefts = await page.evaluate(() => {
      const x = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return NaN;
        const range = document.createRange();
        range.selectNodeContents(el);
        return Math.round(range.getBoundingClientRect().left);
      };
      return [x('.fv-note'), x('.fv-ctx .lab'), x('.stage-layer .title')];
    });
    expect(new Set(lefts).size, `Focus left edges differ: ${lefts.join(', ')}`).toBe(1);

    await page.getByRole('button', { name: 'Pause' }).click();
    await expectClean(page, 'paused');
    await page.getByRole('button', { name: 'Menu' }).click();
    await expectClean(page, 'menu');
    await page.keyboard.press('Escape');
    for (const route of ['history', 'settings', 'account']) {
      await page.goto(`/#/${route}`);
      await expectClean(page, route);
    }
  });
}
