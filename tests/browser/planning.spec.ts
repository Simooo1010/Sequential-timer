import { expect, test, type Page } from '@playwright/test';

// Planning screen (sub-step 3c) against the production build. Each test has a
// fresh browser context, so IndexedDB starts empty.

async function addStep(page: Page, name: string, minutes: string, kind: 'Focus' | 'Break' = 'Focus'): Promise<void> {
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill(name);
  await editor.getByRole('button', { name: kind }).click();
  await editor.getByLabel('Minutes').fill(minutes);
  await editor.getByRole('button', { name: 'Add step' }).click();
  await expect(editor).toBeHidden();
}

const rows = (page: Page) => page.getByRole('list', { name: 'Activities in this plan' }).getByRole('listitem');

test('add steps with validation, totals and the transition mode; the draft survives a reload', async ({ page }) => {
  await page.goto('/#/plan');
  await expect(page.getByRole('heading', { level: 1, name: 'Make a little plan.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plan with AI' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Start session' })).toBeDisabled();

  // Validation: empty name and zero duration show text errors.
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await expect(editor.getByLabel('Name')).toBeFocused();
  await editor.getByLabel('Minutes').fill('0');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await expect(editor.getByText('Enter a name. Use 1 to 120 characters on one line.')).toBeVisible();
  await expect(editor.getByText('Set a duration from 1 second to 24 hours, in whole numbers.')).toBeVisible();
  await expect(editor.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await editor.getByRole('button', { name: 'Cancel' }).click();

  await addStep(page, 'Gather your notes', '3');
  await addStep(page, 'Take a breath', '5', 'Break');
  await addStep(page, 'Draft the first paragraph', '8');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByText('3 activities · 16 min planned')).toBeVisible();
  await expect(page.getByText('11 min focus · 5 min break')).toBeVisible();

  await page.getByRole('button', { name: 'Automatic' }).click();
  await page.getByLabel('Plan name (optional)').fill('Writing warm-up');
  await expect(page.getByText('Draft saved on this device')).toBeVisible();

  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByLabel('Plan name (optional)')).toHaveValue('Writing warm-up');
  await expect(page.getByRole('button', { name: 'Automatic' })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).nth(1)).toContainText('Take a breath');
  await expect(rows(page).nth(1)).toContainText('Break');
});

test('move with the keyboard buttons announces the new position; edit; delete and undo', async ({ page }) => {
  await page.goto('/#/plan');
  await addStep(page, 'One', '1');
  await addStep(page, 'Two', '2');
  await addStep(page, 'Three', '3');

  const up = page.getByRole('button', { name: 'Move up: Three' });
  await up.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Moved “Three” to position 2 of 3.')).toBeVisible();
  await expect(rows(page).nth(1)).toContainText('Three');
  await expect(page.getByRole('button', { name: 'Move up: One' })).toBeDisabled();

  await page.getByRole('button', { name: 'Edit: Two' }).click();
  const editor = page.getByRole('form', { name: 'Edit activity' });
  await expect(editor.getByLabel('Minutes')).toHaveValue('2');
  await editor.getByLabel('Name').fill('Two, renamed');
  await editor.getByLabel('Note (optional)').fill('Keep it short.');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(rows(page).nth(2)).toContainText('Two, renamed');
  await expect(rows(page).nth(2)).toContainText('Keep it short.');

  await page.getByRole('button', { name: 'Delete: One' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText('2 activities · 5 min planned')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText('One');
});

test('save the plan as a sequence; it appears on Home and opens back into planning', async ({ page }) => {
  await page.goto('/#/plan');
  await addStep(page, 'Read', '10');
  await addStep(page, 'Reflect', '5');
  await page.getByRole('button', { name: 'Save as sequence' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as sequence' });
  await dialog.getByLabel('Sequence name').fill('Read & reflect');
  await dialog.getByRole('button', { name: 'Save sequence' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Saved as a sequence: Read & reflect')).toBeVisible();
  await expect(rows(page)).toHaveCount(2); // the plan on screen does not change

  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  const saved = page.locator('section').filter({ hasText: 'Saved sequences' });
  await expect(saved.getByText('2 activities · 15 min')).toBeVisible();

  // Change the draft, then open the saved sequence: it loads in a new draft.
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Delete: Reflect' }).click();
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await saved.getByRole('link', { name: 'Open Read & reflect' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Make a little plan.' })).toBeVisible();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByLabel('Plan name (optional)')).toHaveValue('Read & reflect');
});

test('planning has no horizontal overflow at 320 px with the editor open', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/#/plan');
  await addStep(page, 'A step with a fairly long name to test wrapping on a phone', '4');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('opening a missing saved sequence shows a notice and keeps the current plan', async ({ page }) => {
  await page.goto('/#/plan');
  await addStep(page, 'Keep me', '2');
  await page.goto('/#/plan?sequence=00000000-0000-4000-8000-000000000999');
  await expect(page.getByText('The saved sequence was not found. Your current plan is unchanged.')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  // The notice stays after the address is cleaned up.
  await page.waitForTimeout(1000);
  await expect(page.getByText('The saved sequence was not found. Your current plan is unchanged.')).toBeVisible();
});

test('a failing draft read shows the storage message, not an empty plan', async ({ page }) => {
  await page.addInitScript(() => {
    IDBIndex.prototype.getAll = function () {
      throw new DOMException('Simulated read failure', 'UnknownError');
    };
  });
  await page.goto('/#/plan');
  await expect(page.getByRole('alert')).toContainText('The app cannot open its storage in this browser.');
  await expect(page.getByRole('button', { name: 'Add a step' })).toHaveCount(0);
});

test('Undo has no time limit: it stays until the next change to the plan', async ({ page }) => {
  await page.clock.install();
  await page.goto('/#/plan');
  await addStep(page, 'One', '1');
  await addStep(page, 'Two', '2');
  await page.getByRole('button', { name: 'Delete: One' }).click();
  await page.clock.fastForward(60_000);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  // The next change ends the Undo offer.
  await page.getByRole('button', { name: 'Automatic' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('deleting several steps in a row keeps the page scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/#/plan');
  for (let i = 1; i <= 10; i += 1) await addStep(page, `Step ${i}`, '1');
  await expect(rows(page)).toHaveCount(10);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(maxScroll).toBeGreaterThan(200); // the page is long enough for a scroll jump to show
  for (let i = 1; i <= 4; i += 1) {
    // dispatchEvent clicks without Playwright's own scroll-into-view, so only the app can move the page.
    await page.getByRole('button', { name: `Delete: Step ${i}`, exact: true }).dispatchEvent('click');
    await expect(rows(page)).toHaveCount(10 - i);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
});
