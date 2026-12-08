import { expect, test, type Page } from '@playwright/test';

// Sub-step 3f: edit and reorder upcoming activities during a session.

type Labels = { addStep: string; newActivity: string; name: string; minutes: string; add: string; manual: string; start: string };
const EN: Labels = { addStep: 'Add a step', newActivity: 'New activity', name: 'Name', minutes: 'Minutes', add: 'Add step', manual: 'Manual', start: 'Start session' };
const IT: Labels = { addStep: 'Aggiungi un passo', newActivity: 'Nuova attività', name: 'Nome', minutes: 'Minuti', add: 'Aggiungi passo', manual: 'Manuale', start: 'Avvia sessione' };

async function startPlan(page: Page, names: string[], l: Labels = EN): Promise<void> {
  await page.goto('/#/plan');
  for (const name of names) {
    await page.getByRole('button', { name: l.addStep }).click();
    const editor = page.getByRole('form', { name: l.newActivity });
    await editor.getByLabel(l.name).fill(name);
    await editor.getByLabel(l.minutes).fill('1');
    await editor.getByRole('button', { name: l.add }).click();
    await expect(editor).toBeHidden();
  }
  await page.getByRole('button', { name: l.manual }).click();
  await page.getByRole('button', { name: l.start }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('timer').first()).toBeVisible(); // loaded before a test moves the clock
}

const panel = (page: Page) => page.getByRole('region', { name: 'Upcoming activities' });
const rows = (page: Page) => panel(page).getByRole('list', { name: 'Upcoming activities' }).getByRole('listitem');

test('edit, reorder, delete with undo and add upcoming activities; changes are stored and the current activity does not change', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, ['Alpha', 'Beta', 'Gamma']);
  await page.getByRole('button', { name: 'Edit upcoming activities' }).click();

  // Only the activities after the current one are listed.
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText('Beta');
  await expect(rows(page).nth(1)).toContainText('Gamma');

  // Reorder: Gamma becomes next.
  await panel(page).getByRole('button', { name: 'Move up: Gamma' }).click();
  await expect(rows(page).nth(0)).toContainText('Gamma');
  await expect(page.locator('.dock-side.r .nm-name')).toHaveText('Gamma');

  // Edit Beta.
  await panel(page).getByRole('button', { name: 'Edit: Beta' }).click();
  const editor = page.getByRole('form', { name: 'Edit activity' });
  await editor.getByLabel('Name').fill('Beta two');
  await editor.getByLabel('Minutes').fill('2');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(rows(page).nth(1)).toContainText('Beta two');
  await expect(rows(page).nth(1)).toContainText('2 min');

  // Delete with undo.
  await panel(page).getByRole('button', { name: 'Delete: Gamma' }).click();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText('Gamma');

  // Add.
  await panel(page).getByRole('button', { name: 'Add an activity' }).click();
  const add = page.getByRole('form', { name: 'New activity' });
  await add.getByLabel('Name').fill('Delta');
  await add.getByLabel('Minutes').fill('1');
  await add.getByRole('button', { name: 'Add step' }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(2)).toContainText('Delta');

  // The current activity is unchanged and the countdown keeps running.
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible();

  // Stored before shown: a reload keeps the new order.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Alpha' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit upcoming activities' }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText('Gamma');
  await expect(rows(page).nth(1)).toContainText('Beta two');

  // After Alpha finishes, it is no longer listed (finished activities do not change).
  await page.getByRole('button', { name: 'Done' }).click();
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Start next' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gamma' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit upcoming activities' }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(panel(page)).not.toContainText('Alpha');
});

test('an upcoming activity that already ran is marked done and can only be moved', async ({ page }) => {
  await page.clock.install();
  await startPlan(page, ['One', 'Two', 'Three']);
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Start next' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Two' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click(); // back to One: finished, so it waits at 00:00
  await page.getByRole('button', { name: 'Restart' }).click(); // One runs again; Two (upcoming) has a visit
  await expect(page.getByRole('heading', { level: 1, name: 'One' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit upcoming activities' }).click();
  const two = rows(page).filter({ hasText: 'Two' });
  await expect(two).toContainText('Already done');
  await expect(two.getByRole('button', { name: 'Edit: Two' })).toBeDisabled();
  await expect(two.getByRole('button', { name: 'Delete: Two' })).toBeDisabled();
  await expect(two.getByRole('button', { name: 'Move down: Two' })).toBeEnabled();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`upcoming panel in Italian at 320 px has no horizontal overflow (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, locale: 'it-IT', viewport: { width: 320, height: 800 } });
    const page = await context.newPage();
    await startPlan(page, ['Scrivere una relazione lunga', 'Rivedere'], IT);
    await page.getByRole('button', { name: 'Modifica le prossime attività' }).click();
    const region = page.getByRole('region', { name: 'Prossime attività' });
    await expect(region).toBeVisible();
    await expect(region.getByText('Le modifiche valgono solo per questa sessione.', { exact: false })).toBeVisible();
    await region.getByRole('button', { name: 'Aggiungi un’attività' }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
    await context.close();
  });
}
