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
  await expect(a.getByText(/Last sync:/)).toBeVisible({ timeout: 20_000 });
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
  // A device that signs in after a language was chosen elsewhere may already show Italian.
  await expect(page.getByText(/Last sync:|Ultima sincronizzazione:/)).toBeVisible({ timeout: 20_000 });
  return { page, context };
}


test.setTimeout(150_000);

const planName = (page: Page) => page.getByLabel('Plan name (optional)');

test('a saved plan appears on the other device while both are open', async ({ browser, request }) => {
  const email = 'plans@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email);
  await ph.goto('/#/');
  await pc.goto('/#/plan');
  await addStep(pc, 'Read', '10');
  await pc.getByRole('button', { name: 'Save as sequence' }).click();
  const dialog = pc.getByRole('dialog', { name: 'Save as sequence' });
  await dialog.getByLabel('Sequence name').fill('Evening reading');
  await dialog.getByRole('button', { name: 'Save sequence' }).click();
  await expect(dialog).toBeHidden();
  // No reload, no waiting for the 5 minute timer.
  await expect(ph.getByText('Evening reading').first()).toBeVisible({ timeout: 20_000 });
});

test('the plan being written follows to the other device, and typing is never overwritten', async ({ browser, request }) => {
  const email = 'drafts@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email);
  await ph.goto('/#/plan'); // an untouched empty plan is open on the phone
  await pc.goto('/#/plan');
  await planName(pc).fill('Deep work morning');
  await addStep(pc, 'Outline', '25');
  // The empty plan on the phone gives way to the plan from the computer.
  await expect(planName(ph)).toHaveValue('Deep work morning', { timeout: 25_000 });
  await expect(ph.getByText('Outline').first()).toBeVisible();

  // The person types on the phone: a change from the computer waits until they stop.
  await planName(ph).click();
  await planName(ph).fill('Deep work morning, phone');
  await planName(pc).fill('Deep work, computer edit');
  // While the field on the phone has focus and the text is being typed, nothing is replaced.
  await ph.waitForTimeout(6000);
  await expect(planName(ph)).toHaveValue('Deep work morning, phone');
  await expect(planName(pc)).toHaveValue('Deep work, computer edit');
  // Both sides changed. The device that syncs second keeps its text, and says that the other version was saved.
  const phoneText = await planName(ph).inputValue();
  const pcText = await planName(pc).inputValue();
  const said = /changed this plan at the same time/;
  await ph.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await pc.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await expect
    .poll(async () => (await ph.getByText(said).count()) + (await pc.getByText(said).count()), { timeout: 40_000 })
    .toBeGreaterThan(0);
  const keeper = (await ph.getByText(said).count()) > 0 ? ph : pc;
  await keeper.getByRole('button', { name: 'Open the other version' }).click();
  await expect(planName(keeper)).toHaveValue(keeper === ph ? pcText : phoneText);
});

test('language chosen on one device is used on the other, and a device never chosen does not undo it', async ({ browser, request }) => {
  const email = 'prefs@example.test';
  const pc = await computer(browser, request, email);
  const { page: ph } = await phone(browser, email);
  await ph.goto('/#/settings');
  await pc.goto('/#/settings');
  await pc.getByRole('button', { name: 'Italiano' }).click();
  await expect(ph.getByRole('heading', { name: 'Impostazioni' })).toBeVisible({ timeout: 25_000 });
  // The Focus details travel too.
  await pc.getByRole('switch', { name: 'Ora corrente' }).click();
  await ph.reload();
  await expect(ph.getByRole('switch', { name: 'Ora corrente' })).toHaveAttribute('aria-checked', 'true', { timeout: 25_000 });
  // A new device with defaults takes the choice from the cloud and does not send its defaults.
  const { page: tablet } = await phone(browser, email);
  await tablet.goto('/#/settings');
  await expect(tablet.getByRole('heading', { name: 'Impostazioni' })).toBeVisible({ timeout: 25_000 });
  await ph.reload();
  await expect(ph.getByRole('heading', { name: 'Impostazioni' })).toBeVisible();
});

test('with one device only nothing of the running session is uploaded; a second device mid-session still finds it', async ({ browser, request }) => {
  const email = 'saving@example.test';
  const pc = await computer(browser, request, email);
  await startPlan(pc, [['Write', '10', '0'], ['Edit', '5', '0']], 'Manual');
  await pc.getByRole('button', { name: 'Pause' }).click();
  await pc.getByRole('button', { name: 'Resume' }).click();
  await pc.waitForTimeout(3000);
  const liveDocs = async (): Promise<number> => {
    const res = await request.post(`http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents:runQuery`, {
      headers: { Authorization: 'Bearer owner' },
      data: { structuredQuery: { from: [{ collectionId: 'live', allDescendants: true }] } },
    });
    const rows = (await res.json()) as { document?: unknown }[];
    return rows.filter((r) => r.document).length;
  };
  expect(await liveDocs()).toBe(0);
  // A second device signs in mid-session: the computer publishes at once and the phone finds the session.
  const { page: ph } = await phone(browser, email);
  await ph.goto('/#/');
  await expect(ph.getByRole('region', { name: 'Session running on your computer' })).toBeVisible({ timeout: 25_000 });
  expect(await liveDocs()).toBe(1);
});
