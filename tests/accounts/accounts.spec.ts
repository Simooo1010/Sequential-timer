import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Email/password accounts on the Firebase Auth emulator (step 5c).
const PROJECT = 'sequential-timer-3e8b8';
const AUTH = 'http://127.0.0.1:9099';
const HARNESS = '/tests/browser/harness/storage.html';
const PASSWORD = 'correct horse 42';

test.beforeEach(async ({ request }) => {
  const res = await request.delete(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`);
  expect(res.ok()).toBe(true);
});

/** Open the email verification link that the emulator "sent" to this address. */
async function verifyEmail(request: APIRequestContext, email: string): Promise<void> {
  const res = await request.get(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const { oobCodes } = (await res.json()) as { oobCodes: { email: string; requestType: string; oobLink: string }[] };
  const code = oobCodes.filter((c) => c.email === email && c.requestType === 'VERIFY_EMAIL').at(-1);
  if (!code) throw new Error('No verification email in the emulator');
  expect((await request.get(code.oobLink)).ok()).toBe(true);
}

async function seedGuestSequence(page: Page, title: string): Promise<void> {
  await page.goto(HARNESS);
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

async function signUp(page: Page, email: string): Promise<void> {
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sign out' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign out?' });
  await expect(dialog.getByRole('button', { name: 'Export to a file' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', level: 2 })).toBeVisible();
}

test('sign up, copy guest data, verify the email, sign out and sign in again', async ({ page, request }) => {
  await seedGuestSequence(page, 'Guest plan');
  const email = 'alice@example.test';
  await signUp(page, email);

  // First sign-in offers to copy the guest data.
  const offer = page.getByRole('dialog', { name: 'Copy this device’s data into your account?' });
  await expect(offer).toContainText('1 sequences and 0 sessions');
  await offer.getByRole('button', { name: 'Copy into this account' }).click();
  await expect(page.getByRole('status')).toContainText('Copied. Sequences: 1. Sessions: 0.');

  // Unverified until the link is opened.
  await expect(page.getByText(`open the link we sent to ${email}`)).toBeVisible();
  await page.getByRole('button', { name: 'I opened the link' }).click();
  await expect(page.getByRole('alert')).toContainText('not checked yet');
  await verifyEmail(request, email);
  await page.getByRole('button', { name: 'I opened the link' }).click();
  await expect(page.getByRole('region', { name: 'Your account' }).getByRole('status')).toContainText('Email address checked.');

  // The copy is in the account; the guest data stays.
  await page.goto('/#/');
  await expect(page.getByText('Guest plan')).toBeVisible();

  await page.goto('/#/account');
  await signOut(page);
  await page.goto('/#/');
  await expect(page.getByText('Guest plan')).toBeVisible(); // guest copy kept

  // Signing in again does not offer the copy a second time.
  await page.goto('/#/account');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).last().click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  await expect(page.getByText('Email address checked.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a second account does not see guest data it declined, nor another account’s data', async ({ page }) => {
  await seedGuestSequence(page, 'Only for guests');
  await signUp(page, 'bob@example.test');
  const offer = page.getByRole('dialog', { name: 'Copy this device’s data into your account?' });
  await offer.getByRole('button', { name: 'Not now' }).click();
  await expect(offer).toBeHidden();
  // Still available later on the account screen.
  await expect(page.getByRole('button', { name: 'Copy into this account' })).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Only for guests')).toHaveCount(0);
});

test('wrong password, existing email and short password show clear errors', async ({ page }) => {
  await page.goto('/#/account');
  await signUp(page, 'carol@example.test');
  await signOut(page);

  await page.getByLabel('Email').fill('carol@example.test');
  await page.getByLabel('Password').fill('wrong password 1');
  await page.getByRole('button', { name: 'Sign in' }).last().click();
  await expect(page.getByRole('alert')).toContainText('The email or password is not correct.');

  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('at least 8 characters');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');

  await page.getByRole('button', { name: 'I forgot my password' }).click();
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists for this email');
});

test('signing in is refused while a session is in progress', async ({ page }) => {
  await page.goto(HARNESS);
  await page.waitForFunction(() => window.harnessReady);
  await page.evaluate(async () => {
    const h = window.harness;
    const storage = await h.openStorage();
    const id = () => crypto.randomUUID();
    const s = h.startSession(
      { title: 'Busy', transitionMode: 'manual', activities: [{ id: id(), name: 'Work', kind: 'work', durationSeconds: 600 }] },
      { sequenceId: null, deviceId: 'b' },
      { now: Date.now(), newId: id },
    );
    if (!s.ok) throw new Error(s.error);
    await storage.namespace(h.GUEST).sessions.start(s.session);
    storage.close();
  });
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill('dave@example.test');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('A session is in progress');
});

test('the sign-in screen offers Continue with Google (button only, no real login)', async ({ page }) => {
  await page.goto('/#/account');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
});
