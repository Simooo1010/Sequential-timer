import { expect, test, type Page } from '@playwright/test';

// Export and import (step 5a). The storage harness (Vite dev server) seeds
// one saved sequence and one finished session in the guest namespace; the
// app exports them, and a fresh browser context (empty database) imports
// the file.
const DEV = 'http://localhost:5173';
const HARNESS = `${DEV}/tests/browser/harness/storage.html`;

async function seed(page: Page): Promise<void> {
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.harnessReady);
  await page.evaluate(async () => {
    const h = window.harness;
    const storage = await h.openStorage();
    const ns = storage.namespace(h.GUEST);
    let n = 0;
    const newId = () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
    const now = Date.now();
    const activities = [{ id: newId(), name: 'Write', kind: 'work' as const, durationSeconds: 600 }];
    await ns.sequences.put({
      schemaVersion: 1,
      id: newId(),
      title: 'Exported plan',
      activities,
      transitionMode: 'manual',
      createdAt: now,
      updatedAt: now,
      revision: 0,
    });
    const start = now - 30 * 60_000;
    const s = h.startSession({ title: 'Exported run', transitionMode: 'manual', activities }, { sequenceId: null, deviceId: 'b' }, { now: start, newId });
    if (!s.ok) throw new Error(s.error);
    const stored = await ns.sessions.start(s.session);
    const ended = h.endEarly(s.session, { now: start + 60_000, newId });
    if (!ended.ok) throw new Error(ended.error);
    await ns.sessions.commit(ended.session, stored);
    storage.close();
  });
}

/** Import works only after local storage is ready; the visible button shows that state. */
async function waitUntilImportReady(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Import from a file' })).toBeEnabled();
}

async function importFile(page: Page, path: string): Promise<void> {
  await waitUntilImportReady(page);
  await page.getByTestId('import-file').setInputFiles(path);
}

/** Give the hidden file input a file made in the page (no Node file APIs needed). */
async function importText(page: Page, text: string): Promise<void> {
  await waitUntilImportReady(page);
  await page.getByTestId('import-file').evaluate((input, content) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], 'bad.json', { type: 'application/json' }));
    (input as HTMLInputElement).files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, text);
}

test('export, then import into an empty profile, then import again adds nothing', async ({ page, browser }, testInfo) => {
  await seed(page);
  await page.goto(`${DEV}/#/settings`);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export to a file' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^sequential-timer-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = testInfo.outputPath('backup.json');
  await download.saveAs(path);
  await expect(page.getByRole('status')).toContainText('Exported. Sequences: 1. Sessions: 1.');

  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await other.goto(`${DEV}/#/settings`);
  await importFile(other, path);
  const dialog = other.getByRole('dialog', { name: 'Import this file?' });
  await expect(dialog).toContainText('New sequences: 1');
  await expect(dialog).toContainText('New sessions in history: 1');
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(other.getByRole('status')).toContainText('Imported. Sequences: 1. Sessions: 1.');

  await other.goto(`${DEV}/#/`);
  await expect(other.getByText('Exported plan')).toBeVisible();

  await other.goto(`${DEV}/#/settings`);
  await importFile(other, path);
  await expect(dialog).toContainText('Already here, not added again: 2');
  await expect(dialog).toContainText('Nothing to import.');
  await expect(dialog.getByRole('button', { name: 'Import' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await fresh.close();
});

test('a file that is not a backup is rejected with a clear message', async ({ page }) => {
  await page.goto(`${DEV}/#/settings`);
  await importText(page, '{"hello": "world"}');
  await expect(page.getByRole('alert')).toContainText('This file is not a Sequential timer backup. Nothing was imported.');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a record with the same ID but different content is added as a copy; Cancel imports nothing', async ({ page }) => {
  await seed(page);
  await page.goto(`${DEV}/#/settings`);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export to a file' }).click();
  const text = await (await (await downloadPromise).createReadStream()).toArray().then((chunks) => chunks.map(String).join(''));
  const edited = text.replace('"Exported plan"', '"Exported plan, edited elsewhere"');
  expect(edited).not.toBe(text);

  // Cancel first: nothing changes.
  await importText(page, edited);
  const dialog = page.getByRole('dialog', { name: 'Import this file?' });
  await expect(dialog).toContainText('Different from a record with the same ID, added as a copy: 1');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.goto(`${DEV}/#/`);
  await expect(page.getByText('Exported plan, edited elsewhere')).toHaveCount(0);

  await page.goto(`${DEV}/#/settings`);
  await importText(page, edited);
  await dialog.getByRole('button', { name: 'Import' }).click();
  await expect(page.getByRole('status')).toContainText('Copy added: “Exported plan, edited elsewhere”');
  await page.goto(`${DEV}/#/`);
  await expect(page.getByText('Exported plan, edited elsewhere')).toBeVisible();
  await expect(page.getByText('Exported plan', { exact: true })).toBeVisible();
});
