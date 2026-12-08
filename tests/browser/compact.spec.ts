import { expect, test, type Page } from '@playwright/test';

// Compact view (step 4b) in Chromium with a stub of the Tauri 2 IPC bridge.
// The stub records the window commands; a real WebView2 window is NOT tested.

interface Call {
  cmd: string;
  args: Record<string, unknown> | undefined;
}

async function fakeTauri(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { __calls: { cmd: string; args: unknown }[] };
    w.__calls = [];
    w['isTauri'] = true;
    w['__TAURI_INTERNALS__'] = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      transformCallback: () => 0,
      invoke: (cmd: string, args: unknown) => {
        w.__calls.push({ cmd, args });
        if (cmd === 'plugin:window|inner_size') return Promise.resolve({ width: 2400, height: 1520 });
        if (cmd === 'plugin:window|outer_position') return Promise.resolve({ x: 100, y: 50 });
        if (cmd === 'plugin:window|is_maximized') return Promise.resolve(false);
        return Promise.resolve(null);
      },
    };
  });
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: Call[] }).__calls);
const commands = async (page: Page) => (await calls(page)).map((c) => c.cmd);

async function startOneStep(page: Page): Promise<void> {
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Write');
  await editor.getByLabel('Minutes').fill('1');
  await editor.getByLabel('Seconds').fill('0');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Manual' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('timer').first()).toBeVisible();
}

test('the web app has no compact view button', async ({ page }) => {
  await startOneStep(page);
  await expect(page.getByRole('button', { name: 'Compact view' })).toHaveCount(0);
});

test('Windows app: compact view shows the activity, pauses and resumes, and returns to the full app', async ({ page }) => {
  await fakeTauri(page);
  await page.clock.install();
  await startOneStep(page);

  await page.getByRole('button', { name: 'Compact view' }).click();
  await expect(page).toHaveURL(/#\/compact$/);
  const compact = page.getByRole('main', { name: 'Compact view' });
  await expect(compact.getByText('Write')).toBeVisible();
  await expect(compact.getByText('Focus')).toBeVisible();
  await expect(compact.getByRole('timer')).toHaveText('01:00');
  // The window became small and always on top.
  const entered = await calls(page);
  const setSize = entered.find((c) => c.cmd === 'plugin:window|set_size');
  expect(setSize?.args).toMatchObject({ label: 'main', value: { size: { type: 'Logical', width: 340, height: 210 } } });
  expect(entered.find((c) => c.cmd === 'plugin:window|set_always_on_top')?.args).toMatchObject({ label: 'main', value: true });

  await page.clock.runFor(10_000);
  await expect(compact.getByRole('timer')).toHaveText('00:50');
  await compact.getByRole('button', { name: 'Pause' }).click();
  await expect(compact.getByText('Paused')).toBeVisible();
  await page.clock.runFor(20_000);
  await expect(compact.getByRole('timer')).toHaveText('00:50');
  await compact.getByRole('button', { name: 'Resume' }).click();
  await page.clock.runFor(5_000);
  await expect(compact.getByRole('timer')).toHaveText('00:45');

  await compact.getByRole('button', { name: 'Open full app' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Write' })).toBeVisible();
  const all = await calls(page);
  const after = all.slice(entered.length);
  expect(after.find((c) => c.cmd === 'plugin:window|set_always_on_top')?.args).toMatchObject({ value: false });
  // The old size and place come back.
  expect(after.find((c) => c.cmd === 'plugin:window|set_size')?.args).toMatchObject({ value: { size: { type: 'Physical', width: 2400, height: 1520 } } });
  expect(after.find((c) => c.cmd === 'plugin:window|set_position')?.args).toMatchObject({ value: { position: { type: 'Physical', x: 100, y: 50 } } });
  expect(await commands(page)).not.toContain('plugin:window|maximize');
});

test('Windows app: compact view in Italian, dark, at its real size has no overflow', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'it-IT', colorScheme: 'dark', viewport: { width: 340, height: 210 } });
  const page = await context.newPage();
  await fakeTauri(page);
  await page.goto('/#/compact');
  await expect(page.getByRole('main', { name: 'Vista compatta' })).toBeVisible();
  await expect(page.getByText('Nessuna sessione in corso.')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await context.close();
});

test('Windows app: leaving the compact view by another route (for example Back) restores the full window', async ({ page }) => {
  await fakeTauri(page);
  await startOneStep(page);
  await page.getByRole('button', { name: 'Compact view' }).click();
  await expect(page).toHaveURL(/#\/compact$/);
  // The URL changes before React shows the route; wait for the compact view so
  // its cleanup is registered (a slow CI runner showed this race).
  await expect(page.getByRole('main', { name: 'Compact view' })).toBeVisible();
  const entered = (await calls(page)).length;

  // Same-document route change, as history Back does inside the app; a real
  // page.goBack() depends on the history entries and was flaky in CI.
  await page.evaluate(() => {
    window.location.hash = '#/';
  });
  await expect(page).not.toHaveURL(/#\/compact$/);
  await expect
    .poll(async () => (await calls(page)).slice(entered).find((c) => c.cmd === 'plugin:window|set_always_on_top')?.args)
    .toMatchObject({ value: false });
});
