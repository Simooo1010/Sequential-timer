import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// QA step 8: automated WCAG 2.2 AA scan (axe-core) of the main screens,
// in light and dark, on desktop and phone sizes.

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function scan(page: Page, label: string) {
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  const summary = result.violations.map(
    (v) => `${label}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(summary).toEqual([]);
}

async function addStep(page: Page) {
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Write intro');
  await editor.getByLabel('Minutes').fill('2');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await expect(editor).toBeHidden();
}

for (const scheme of ['light', 'dark'] as const) {
  for (const size of [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'phone', width: 390, height: 844 },
  ]) {
    test(`axe: main screens pass WCAG 2.2 AA (${scheme}, ${size.name})`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/');
      await scan(page, 'home');
      await addStep(page);
      await scan(page, 'plan');
      await page.getByRole('button', { name: 'Start session' }).click();
      await scan(page, 'focus');
      await page.getByRole('button', { name: 'Pause' }).click();
      await expect(page.locator('.stage-paused')).toBeVisible();
      await scan(page, 'paused');
    });
  }
}
