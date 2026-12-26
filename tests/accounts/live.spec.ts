import { devices, expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';

// Shared running session between two devices of one account (design:
// docs/SHARED-SESSION.md), on the Auth and Firestore emulators. Two
// browser contexts stand for a computer and a phone.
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

async function addStep(page: Page, name: string, minutes: string, seconds = '0'): Promise<void> {
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill(name);
  await editor.getByRole('button', { name: 'Focus' }).click();
  await editor.getByLabel('Minutes').fill(minutes);
  await editor.getByLabel('Seconds').fill(seconds);
  await editor.getByRole('button', { name: 'Add step' }).click();
  await expect(editor).toBeHidden();
}

async function startPlan(page: Page, steps: [string, string, string][], mode: 'Manual' | 'Automatic'): Promise<void> {
  await page.goto('/#/plan');
  for (const [name, minutes, seconds] of steps) await addStep(page, name, minutes, seconds);
  await page.getByRole('button', { name: mode }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('timer').first()).toBeVisible();
}

/** A computer that is signed in with a verified account. */
async function computer(browser: Browser, request: APIRequestContext, email: string): Promise<Page> {
  const a = await (await browser.newContext()).newPage();
  await a.goto('/#/account');
  await a.getByRole('button', { name: 'Create an account' }).click();
  await a.getByLabel('Email').fill(email);
  await a.getByLabel('Password').fill(PASSWORD);
  await a.getByRole('button', { name: 'Create account' }).click();
  await expect(a.getByRole('button', { name: 'I opened the link' })).toBeVisible();
  await verifyEmail(request, email);
  await a.getByRole('button', { name: 'I opened the link' }).click();
  await expect(a.getByText(/Last sync:/)).toBeVisible();
  return a;
}

/** A phone (mobile user agent, phone width) signed in to the same account. A clock offset in ms makes its clock wrong. */
async function phone(browser: Browser, email: string, clockOffsetMs = 0): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  if (clockOffsetMs !== 0) {
    await context.addInitScript(`(() => {
      const off = ${String(clockOffsetMs)};
      const Real = Date;
      class Shifted extends Real {
        constructor(...args) { if (args.length === 0) super(Real.now() + off); else super(...args); }
        static now() { return Real.now() + off; }
      }
      window.Date = Shifted;
    })();`);
  }
  const page = await context.newPage();
  await page.goto('/#/account');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).last().click();
  await expect(page.getByText(/Last sync:/)).toBeVisible();
  return { page, context };
}

const seconds = async (page: Page): Promise<number> => {
  const text = (await page.getByRole('timer').first().textContent()) ?? '';
  const [m = '0', s = '0'] = text.trim().split(':');
  return Number(m) * 60 + Number(s);
};

test('a session started on the computer is offered on the phone and both control it', async ({ browser, request }) => {
  const email = 'live@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email);
  await startPlan(pc, [['Write', '10', '0'], ['Edit', '5', '0']], 'Manual');

  // The phone shows a prompt and does not jump to the session by itself.
  const offer = ph.getByRole('region', { name: 'Session running on your computer' });
  await ph.goto('/#/');
  await expect(offer).toBeVisible();
  await expect(ph).toHaveURL(/#\/$/);
  await offer.getByRole('button', { name: 'Continue here' }).click();
  await expect(ph).toHaveURL(/#\/session$/);
  await expect(ph.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  expect(Math.abs((await seconds(ph)) - (await seconds(pc)))).toBeLessThanOrEqual(2);
  await expect(ph.getByTestId('live-note')).toContainText('Sound and notifications play on this device');
  await expect(pc.getByTestId('live-note')).toContainText('play on your phone');

  // Pause on the phone, resume on the computer, skip on the phone, start next on the computer.
  await ph.getByRole('button', { name: 'Pause' }).click();
  await expect(pc.getByText('Paused')).toBeVisible();
  await pc.getByRole('button', { name: 'Resume' }).click();
  await expect(ph.getByRole('button', { name: 'Pause' })).toBeVisible();
  await ph.getByRole('button', { name: 'Skip' }).click();
  await expect(pc.getByRole('button', { name: 'Start next' })).toBeVisible();
  await pc.getByRole('button', { name: 'Start next' }).click();
  await expect(ph.getByRole('heading', { level: 1, name: 'Edit' })).toBeVisible();

  // End on the phone: the computer follows, and each device has exactly one record in history.
  await ph.getByRole('button', { name: 'End session' }).click();
  await ph.getByRole('dialog', { name: 'End this session now?' }).getByRole('button', { name: 'End session' }).click();
  await expect(ph.getByRole('heading', { level: 1, name: 'Session ended early' })).toBeVisible();
  await expect(pc.getByRole('heading', { level: 1, name: 'Session ended early' })).toBeVisible();
  for (const page of [pc, ph]) {
    await page.goto('/#/history');
    await expect(page.getByRole('link', { name: /Ended early/ })).toHaveCount(1);
  }
  // After a sync pass nobody has a conflict or a duplicate.
  await pc.goto('/#/account');
  await pc.getByRole('button', { name: 'Sync now' }).click();
  await expect(pc.getByText(/conflict/i)).toHaveCount(0);
  await pc.goto('/#/history');
  await expect(pc.getByRole('link', { name: /Ended early/ })).toHaveCount(1);
});

test('a phone with a clock 5 minutes wrong shows the same remaining time', async ({ browser, request }) => {
  const email = 'skew@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email, 5 * 60_000);
  await startPlan(pc, [['Write', '10', '0']], 'Manual');
  await ph.goto('/#/');
  await ph.getByRole('button', { name: 'Continue here' }).click();
  await expect(ph).toHaveURL(/#\/session$/);
  expect(Math.abs((await seconds(ph)) - (await seconds(pc)))).toBeLessThanOrEqual(2);
  // A command from the wrong clock keeps both in step.
  await ph.getByRole('button', { name: 'Pause' }).click();
  await expect(pc.getByText('Paused')).toBeVisible();
  await pc.waitForTimeout(2500);
  expect(Math.abs((await seconds(ph)) - (await seconds(pc)))).toBeLessThanOrEqual(1);
});

test('offline: the timer keeps running, and an older change does not undo a newer one', async ({ browser, request }) => {
  const email = 'offline@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph, context } = await phone(browser, email);
  await startPlan(pc, [['Write', '10', '0'], ['Edit', '5', '0']], 'Manual');
  await ph.goto('/#/');
  await ph.getByRole('button', { name: 'Continue here' }).click();
  await expect(ph.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();

  await context.setOffline(true);
  await expect(ph.getByTestId('live-note')).toContainText('No connection');
  const before = await seconds(ph);
  await ph.waitForTimeout(2200);
  expect(await seconds(ph)).toBeLessThan(before); // the timer runs offline
  await pc.getByRole('button', { name: 'Pause' }).click(); // newer, reaches the cloud first
  await expect(pc.getByText('Paused')).toBeVisible();
  await ph.getByRole('button', { name: 'Skip' }).click(); // older, made offline
  await context.setOffline(false);

  // The cloud version wins; the phone says so.
  await expect(ph.getByText('Paused')).toBeVisible();
  await expect(ph.getByText(/changed on another device at the same moment/)).toBeVisible();
  await expect(pc.getByText('Paused')).toBeVisible();
  await expect(pc.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
});

test('two different sessions: the second stays on its device and nothing is lost', async ({ browser, request }) => {
  const email = 'two@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email);
  await startPlan(pc, [['Write', '10', '0']], 'Manual');
  await startPlan(ph, [['Read', '10', '0']], 'Manual');
  await expect(ph.getByText(/Another session is already running on your other device/)).toBeVisible();
  await expect(ph.getByRole('heading', { level: 1, name: 'Read' })).toBeVisible();
  await expect(pc.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  await expect(pc.getByText('Paused')).toHaveCount(0);
  // Commands on the phone session do not reach the computer.
  await ph.getByRole('button', { name: 'Pause' }).click();
  await expect(ph.getByText('Paused')).toBeVisible();
  await pc.waitForTimeout(1500);
  await expect(pc.getByText('Paused')).toHaveCount(0);
});

test('an automatic step end is stored by the device used last and the other follows', async ({ browser, request }) => {
  const email = 'auto@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email);
  await startPlan(pc, [['Write', '0', '25'], ['Edit', '5', '0']], 'Automatic');
  await ph.goto('/#/');
  await ph.getByRole('button', { name: 'Continue here' }).click();
  await expect(ph.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  await expect(ph.getByRole('heading', { level: 1, name: 'Edit' })).toBeVisible({ timeout: 40_000 });
  await expect(pc.getByRole('heading', { level: 1, name: 'Edit' })).toBeVisible({ timeout: 10_000 });
  expect(Math.abs((await seconds(ph)) - (await seconds(pc)))).toBeLessThanOrEqual(2);
});
