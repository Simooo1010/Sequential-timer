import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Account deletion (step 5e) on the Auth and Firestore emulators.
const PROJECT = 'sequential-timer-3e8b8';
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const PASSWORD = 'correct horse 42';
const EMAIL = 'leaving@example.test';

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

/** Count the account's cloud documents, reading as the emulator owner (bypasses the rules). */
async function cloudCount(request: APIRequestContext, uid: string): Promise<number> {
  let total = 0;
  for (const c of ['sequences', 'sessions']) {
    const res = await request.get(`${FIRESTORE}/users/${uid}/${c}`, { headers: { Authorization: 'Bearer owner' } });
    const body = (await res.json()) as { documents?: unknown[] };
    total += body.documents?.length ?? 0;
  }
  return total;
}

async function uidOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    data: { email, password: PASSWORD, returnSecureToken: true },
  });
  const body = (await res.json()) as { localId?: string };
  return body.localId ?? '';
}

let cloudBefore = 0;

async function setUp(page: Page, request: APIRequestContext): Promise<string> {
  await page.goto('/tests/browser/harness/storage.html');
  await page.waitForFunction(() => window.harnessReady);
  await page.evaluate(async () => {
    const h = window.harness;
    const storage = await h.openStorage();
    const now = Date.now();
    await storage.namespace(h.GUEST).sequences.put({
      schemaVersion: 1,
      id: crypto.randomUUID(),
      title: 'Before the account',
      activities: [{ id: crypto.randomUUID(), name: 'Write', kind: 'work', durationSeconds: 600 }],
      transitionMode: 'manual',
      createdAt: now,
      updatedAt: now,
      revision: 0,
    });
    storage.close();
  });
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Copy into this account' }).click();
  await verifyEmail(request, EMAIL);
  await page.getByRole('button', { name: 'I opened the link' }).click();
  await expect(page.getByRole('button', { name: 'Delete account…' })).toBeVisible();
  // Sync is on by default: let the first pass finish and stop sync, so the cloud count stays stable.
  await expect(page.getByText(/Last sync:/)).toBeVisible();
  await page.getByRole('switch', { name: 'Sync this account' }).click();
  const uid = await uidOf(request, EMAIL);
  // Seed one cloud record as the emulator owner (sync is not needed for this test).
  const seeded = await request.patch(`${FIRESTORE}/users/${uid}/sequences/seeded`, {
    headers: { Authorization: 'Bearer owner' },
    data: { fields: { payload: { stringValue: '' }, revision: { integerValue: '1' }, deleted: { booleanValue: true }, deviceId: { stringValue: 'test' } } },
  });
  expect(seeded.ok()).toBe(true);
  // The shared running session and a device record belong to the account too.
  const live = await request.patch(`${FIRESTORE}/users/${uid}/live/current`, {
    headers: { Authorization: 'Bearer owner' },
    data: { fields: { sessionId: { stringValue: 'x' }, seq: { integerValue: '1' } } },
  });
  expect(live.ok()).toBe(true);
  const device = await request.patch(`${FIRESTORE}/users/${uid}/devices/00000000-0000-4000-8000-000000000001`, {
    headers: { Authorization: 'Bearer owner' },
    data: { fields: { label: { stringValue: 'phone' } } },
  });
  expect(device.ok()).toBe(true);
  // So are a draft and the synced preferences.
  const draftSeed = await request.patch(`${FIRESTORE}/users/${uid}/drafts/00000000-0000-4000-8000-0000000000d1`, {
    headers: { Authorization: 'Bearer owner' },
    data: { fields: { payload: { stringValue: '{}' }, revision: { integerValue: '1' }, deleted: { booleanValue: false }, deviceId: { stringValue: 'test' } } },
  });
  expect(draftSeed.ok()).toBe(true);
  const prefsSeed = await request.patch(`${FIRESTORE}/users/${uid}/settings/prefs`, {
    headers: { Authorization: 'Bearer owner' },
    data: { fields: { payload: { stringValue: '{}' }, deviceId: { stringValue: 'test' } } },
  });
  expect(prefsSeed.ok()).toBe(true);
  // Sync is on by default, so the copied sequence may be in the cloud too: remember how many records exist now.
  cloudBefore = await cloudCount(request, uid);
  expect(cloudBefore).toBeGreaterThanOrEqual(1);
  return uid;
}

test('deleting the account needs the password and the typed email, then removes cloud data and the sign-in', async ({ page, request }) => {
  const uid = await setUp(page, request);
  await page.getByRole('button', { name: 'Delete account…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  const confirm = dialog.getByRole('button', { name: 'Delete account' });
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole('switch', { name: 'Keep this account’s data on this device' })).toHaveAttribute('aria-checked', 'true');

  await dialog.getByLabel('Your password (for your security)').fill('wrong password 9');
  await dialog.getByLabel(/To confirm, type your email address/).fill(EMAIL);
  await confirm.click();
  await expect(dialog.getByRole('alert')).toContainText('The email or password is not correct.');
  expect(await cloudCount(request, uid)).toBe(cloudBefore);

  await dialog.getByLabel('Your password (for your security)').fill(PASSWORD);
  await confirm.click();
  await expect(page.getByRole('status').first()).toContainText('Your account was deleted.');
  await expect(page.getByRole('heading', { name: 'Sign in', level: 2 })).toBeVisible();
  expect(await cloudCount(request, uid)).toBe(0);
  expect((await request.get(`${FIRESTORE}/users/${uid}/live/current`, { headers: { Authorization: 'Bearer owner' } })).status()).toBe(404);
  expect((await request.get(`${FIRESTORE}/users/${uid}/devices/00000000-0000-4000-8000-000000000001`, { headers: { Authorization: 'Bearer owner' } })).status()).toBe(404);
  expect((await request.get(`${FIRESTORE}/users/${uid}/drafts/00000000-0000-4000-8000-0000000000d1`, { headers: { Authorization: 'Bearer owner' } })).status()).toBe(404);
  expect((await request.get(`${FIRESTORE}/users/${uid}/settings/prefs`, { headers: { Authorization: 'Bearer owner' } })).status()).toBe(404);

  // The sign-in identity is gone.
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).last().click();
  await expect(page.getByRole('alert')).toContainText('The email or password is not correct.');

  // Guest data on this device is unchanged.
  await page.goto('/#/');
  await expect(page.getByText('Before the account')).toBeVisible();
});
