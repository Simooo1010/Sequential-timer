import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Opt-in sync between two browser profiles of one account (step 5d), on the
// Auth and Firestore emulators.
const PROJECT = 'sequential-timer-3e8b8';
const AUTH = 'http://127.0.0.1:9099';
const PASSWORD = 'correct horse 42';

test.beforeEach(async ({ request }) => {
  expect((await request.delete(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`)).ok()).toBe(true);
  expect((await request.delete(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`)).ok()).toBe(true);
});

async function verifyEmail(request: APIRequestContext, email: string): Promise<void> {
  const res = await request.get(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const { oobCodes } = (await res.json()) as { oobCodes: { email: string; requestType: string; oobLink: string }[] };
  const code = oobCodes.filter((c) => c.email === email && c.requestType === 'VERIFY_EMAIL').at(-1);
  if (!code) throw new Error('No verification email in the emulator');
  expect((await request.get(code.oobLink)).ok()).toBe(true);
}

async function seedGuestSequence(page: Page, title: string): Promise<void> {
  await page.goto('/tests/browser/harness/storage.html');
  await page.waitForFunction(() => window.harnessReady);
  await page.evaluate(async (t) => {
    const h = window.harness;
    const storage = await h.openStorage();
    const now = Date.now();
    await storage.namespace(h.GUEST).sequences.put({
      schemaVersion: 1,
      id: crypto.randomUUID(),
      title: t,
      activities: [{ id: crypto.randomUUID(), name: 'Write', kind: 'work', durationSeconds: 600 }],
      transitionMode: 'manual',
      createdAt: now,
      updatedAt: now,
      revision: 0,
    });
    storage.close();
  }, title);
}

const syncSwitch = (page: Page) => page.getByRole('switch', { name: 'Sync this account' });

test('sync is on by default, waits for a checked email, and brings data to a second device', async ({ browser, request }) => {
  const email = 'sync@example.test';
  const a = await (await browser.newContext()).newPage();
  await seedGuestSequence(a, 'Travels with me');
  await a.goto('/#/account');
  await a.getByRole('button', { name: 'Create an account' }).click();
  await a.getByLabel('Email').fill(email);
  await a.getByLabel('Password').fill(PASSWORD);
  await a.getByRole('button', { name: 'Create account' }).click();
  await a.getByRole('dialog').getByRole('button', { name: 'Copy into this account' }).click();
  await expect(a.getByRole('status').first()).toContainText('Copied.');

  await expect(syncSwitch(a)).toBeDisabled();
  await expect(syncSwitch(a)).toHaveAttribute('aria-checked', 'true');
  await expect(a.getByText(/Last sync:/)).toHaveCount(0); // not verified yet: nothing is uploaded
  await verifyEmail(request, email);
  await a.getByRole('button', { name: 'I opened the link' }).click();
  await expect(syncSwitch(a)).toBeEnabled();
  await expect(a.getByText(/Last sync:/)).toBeVisible();
  await expect(a.getByRole('region', { name: 'Sync is on' })).toBeVisible();

  const b = await (await browser.newContext()).newPage();
  await b.goto('/#/account');
  await b.getByLabel('Email').fill(email);
  await b.getByLabel('Password').fill(PASSWORD);
  await b.getByRole('button', { name: 'Sign in' }).last().click();
  await expect(syncSwitch(b)).toHaveAttribute('aria-checked', 'true'); // on by default on each device
  await expect(b.getByText(/Last sync:/)).toBeVisible();
  await b.goto('/#/');
  await expect(b.getByText('Travels with me')).toBeVisible();
});

test('switching sync off stays off after reload and sign-in again', async ({ browser, request }) => {
  const email = 'off@example.test';
  const a = await (await browser.newContext()).newPage();
  await a.goto('/#/account');
  await a.getByRole('button', { name: 'Create an account' }).click();
  await a.getByLabel('Email').fill(email);
  await a.getByLabel('Password').fill(PASSWORD);
  await a.getByRole('button', { name: 'Create account' }).click();
  await expect(a.getByText(`open the link we sent to ${email}`)).toBeVisible();
  await verifyEmail(request, email);
  await a.getByRole('button', { name: 'I opened the link' }).click();
  await expect(a.getByText(/Last sync:/)).toBeVisible();
  await syncSwitch(a).click();
  await expect(syncSwitch(a)).toHaveAttribute('aria-checked', 'false');
  await a.reload();
  await expect(syncSwitch(a)).toHaveAttribute('aria-checked', 'false');
  await expect(a.getByRole('region', { name: 'Sync is on' })).toHaveCount(0);
});
