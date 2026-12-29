import { expect, test, type Page, type Route } from '@playwright/test';
import { handleTvToken } from '../../src/server/tvToken';

// Full TV sign-in on the emulators: the TV is driven with arrows and OK only, the phone confirms.
// /api/tv-token is a Vercel function, so here its real handler answers, with a throw-away key.
const PROJECT = 'sequential-timer-3e8b8';
const AUTH = 'http://127.0.0.1:9099';
const EMAIL = 'tv@example.test';
const PASSWORD = 'correct horse 42';

const claims = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as { user_id: string };

async function api(route: Route, signerKey: string): Promise<void> {
  const req = route.request();
  if (req.method() === 'GET') {
    await route.fulfill({ json: { ready: true } });
    return;
  }
  const res = await handleTvToken(
    new Request(req.url(), { method: 'POST', headers: await req.allHeaders() }),
    { projectId: PROJECT, signerEmail: `tv@${PROJECT}.iam.gserviceaccount.com`, signerKey },
    // Emulator ID tokens are unsigned; the signature check is covered by unit tests.
    (token) => Promise.resolve(claims(token).user_id),
  );
  await route.fulfill({ status: res.status, body: await res.text(), contentType: 'application/json' });
}

/** Move with the remote until the named control has the focus. */
async function arrowTo(page: Page, name: string): Promise<void> {
  const target = page.getByRole('button', { name, exact: true });
  for (const key of ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft']) {
    for (let i = 0; i < 12; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press(key);
    }
  }
  await expect(target).toBeFocused();
}

test('the TV signs in after the phone confirms the code', async ({ browser, request }) => {
  await request.delete(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`);
  const { privateKey } = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const signerKey = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;

  // The phone: an account with a verified email.
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await phoneContext.route('**/api/tv-token', (route) => api(route, signerKey));
  const phone = await phoneContext.newPage();
  await phone.goto('/#/account');
  await phone.getByRole('button', { name: 'Create an account' }).click();
  await phone.getByLabel('Email').fill(EMAIL);
  await phone.getByLabel('Password').fill(PASSWORD);
  await phone.getByRole('button', { name: 'Create account' }).click();
  await expect(phone.getByText(`Signed in as ${EMAIL}`)).toBeVisible();
  const codes = (await (await request.get(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json()) as { oobCodes: { oobLink: string }[] };
  await request.get(codes.oobCodes.at(-1)?.oobLink ?? '');
  await phone.getByRole('button', { name: 'I opened the link' }).click();
  await expect(phone.getByText('Email address checked.')).toBeVisible();

  const tvContext = await browser.newContext({
    viewport: { width: 961, height: 540 },
    userAgent: 'Mozilla/5.0 (Linux; Android 11; wv) Chrome/142.0 StepClockTV/1',
  });
  await tvContext.route('**/api/tv-token', (route) => api(route, signerKey));
  const tv = await tvContext.newPage();
  await tv.goto('/#/account');
  await expect(tv.getByRole('button', { name: 'Show the code' })).toBeVisible();
  await arrowTo(tv, 'Show the code');
  await tv.keyboard.press('Enter');
  // Back closes the code box at the first press; the screen stays.
  await expect(tv.locator('.tv-code')).toBeVisible();
  expect(await tv.evaluate(() => window.stepClockTvBack?.())).toBe(true);
  await expect(tv.locator('.tv-code')).toHaveCount(0);
  await expect(tv).toHaveURL(/#\/account$/);
  await arrowTo(tv, 'Show the code');
  await tv.keyboard.press('Enter');
  const code = await tv.locator('.tv-code').innerText();
  // The focus stays beside the code, so the whole QR stays on the TV screen.
  await expect(tv.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(tv.getByRole('img', { name: /QR code/ })).toBeInViewport({ ratio: 0.99 });
  await tv.screenshot({ path: 'test-results/tv-pairing-tv.png' });

  await phone.goto(`/#/tv/${code.replace('-', '')}`);
  await expect(phone.getByText(code)).toBeVisible();
  await expect(phone.getByText(EMAIL)).toBeVisible();
  await phone.screenshot({ path: 'test-results/tv-pairing-phone.png' });
  await phone.getByRole('button', { name: 'Sign in the TV' }).click();
  await expect(phone.getByText('Done. Your TV is signing in.')).toBeVisible();
  await expect(tv.getByText(`Signed in as ${EMAIL}`)).toBeVisible();

  // The code works once.
  await phone.reload();
  await expect(phone.getByText('This code is not valid any more.')).toBeVisible();
  await phoneContext.close();
  await tvContext.close();
});
