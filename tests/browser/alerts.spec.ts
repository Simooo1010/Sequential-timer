import { expect, test, type Page } from '@playwright/test';

// Activity-end alerts (sub-step 3e). AudioContext and Notification are
// replaced by counting stubs, so the test sees each tone and notification.

declare global {
  interface Window {
    __alerts: { tones: number; contexts: number; notifications: string[]; permissionRequests: number };
  }
}

async function stubAlerts(page: Page, permission: NotificationPermission): Promise<void> {
  await page.addInitScript((perm) => {
    window.__alerts = { tones: 0, contexts: 0, notifications: [], permissionRequests: 0 };
    class FakeParam {
      value = 0;
      setValueAtTime() {
        return this;
      }
      exponentialRampToValueAtTime() {
        return this;
      }
    }
    class FakeNode {
      frequency = new FakeParam();
      gain = new FakeParam();
      type = 'sine';
      connect(next: unknown) {
        return next;
      }
      start() {
        return undefined;
      }
      stop() {
        return undefined;
      }
    }
    // One tone = two beeps (two oscillators). The context itself is shared and created at Start.
    let beeps = 0;
    class FakeAudioContext {
      currentTime = 0;
      destination = {};
      state = 'running';
      constructor() {
        window.__alerts.contexts += 1;
      }
      resume() {
        return Promise.resolve();
      }
      createOscillator() {
        beeps += 1;
        window.__alerts.tones = Math.floor(beeps / 2);
        return new FakeNode();
      }
      createGain() {
        return new FakeNode();
      }
      close() {
        return Promise.resolve();
      }
    }
    let current: NotificationPermission = perm;
    class FakeNotification {
      static get permission() {
        return current;
      }
      static requestPermission() {
        window.__alerts.permissionRequests += 1;
        current = 'granted';
        return Promise.resolve(current);
      }
      readonly title: string;
      constructor(title: string) {
        this.title = title;
        window.__alerts.notifications.push(title);
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true });
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true });
  }, permission);
}

async function startOneStep(page: Page, seconds: string, mode: 'Manual' | 'Automatic' = 'Manual', steps = 1): Promise<void> {
  await page.goto('/#/plan');
  for (let i = 0; i < steps; i += 1) {
    await page.getByRole('button', { name: 'Add a step' }).click();
    const editor = page.getByRole('form', { name: 'New activity' });
    await editor.getByLabel('Name').fill(`Step ${String(i + 1)}`);
    await editor.getByLabel('Minutes').fill('0');
    await editor.getByLabel('Seconds').fill(seconds);
    await editor.getByRole('button', { name: 'Add step' }).click();
  }
  await page.getByRole('button', { name: mode }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  // The session screen has loaded (and checked recovery) before the test moves the clock.
  await expect(page.getByRole('timer').first()).toBeVisible();
}

const alerts = (page: Page) => page.evaluate(() => window.__alerts);

test('asks for notification permission at session start, then plays a tone and notifies when an activity ends', async ({ page }) => {
  await stubAlerts(page, 'default');
  await page.clock.install();
  await startOneStep(page, '20', 'Manual', 2);
  expect((await alerts(page)).permissionRequests).toBe(1);
  expect((await alerts(page)).tones).toBe(0);
  expect((await alerts(page)).contexts).toBe(1); // audio started inside the Start click (iPhone Safari)
  await page.clock.runFor(21_000);
  await expect(page.getByText('Activity finished').first()).toBeVisible();
  const a = await alerts(page);
  expect(a.tones).toBe(1);
  expect(a.contexts).toBe(1); // the end tone reuses the context from the Start click
  expect(a.notifications).toEqual(['Activity finished']);
});

test('the Sound and Notifications switches turn each alert off', async ({ page }) => {
  await stubAlerts(page, 'granted');
  await page.clock.install();
  await page.goto('/#/settings');
  await page.getByRole('switch', { name: 'Sound' }).click();
  await startOneStep(page, '10', 'Manual', 2);
  await page.clock.runFor(11_000);
  await expect(page.getByText('Activity finished').first()).toBeVisible();
  let a = await alerts(page);
  expect(a.tones).toBe(0);
  expect(a.notifications).toHaveLength(1);

  await page.goto('/#/settings');
  await page.getByRole('switch', { name: 'Notifications' }).click();
  await page.goto('/#/session');
  await page.getByRole('button', { name: 'Start next' }).click();
  await page.clock.runFor(11_000);
  // The last activity reaching zero completes the session (no next activity).
  await expect(page.getByRole('heading', { level: 1, name: 'Session complete' })).toBeVisible();
  a = await alerts(page);
  expect(a.notifications).toHaveLength(1); // no new notification
  expect(a.tones).toBe(0);
});

test('no invented alerts for activities that ended while the app was closed', async ({ page: first }) => {
  let page = first;
  await stubAlerts(page, 'granted');
  await page.clock.install();
  await startOneStep(page, '30', 'Automatic', 3);
  await page.clock.runFor(6_000);
  // Really close the app (no page left running), then open it 10 minutes later.
  const at = await page.evaluate(() => Date.now());
  const context = page.context();
  await page.close();
  page = await context.newPage();
  await stubAlerts(page, 'granted');
  await page.clock.install({ time: at + 10 * 60_000 });
  await page.goto('/#/session');
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await dialog.getByRole('radio', { name: /Apply estimated time/ }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Session complete' })).toBeVisible();
  const a = await alerts(page);
  expect(a.tones).toBe(0);
  expect(a.notifications).toHaveLength(0);
});

test('alerts also play when the activity ends while another screen is open (Home), once only', async ({ page }) => {
  await stubAlerts(page, 'granted');
  await page.clock.install();
  await startOneStep(page, '20', 'Manual', 2);
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Continue session' })).toBeVisible();
  await page.clock.runFor(21_000);
  await expect.poll(async () => (await alerts(page)).tones).toBe(1);
  expect((await alerts(page)).notifications).toEqual(['Activity finished']);
  // The crossing was stored on Home: the session screen shows the wait at zero, and no second alert plays.
  await page.getByRole('link', { name: 'Continue session' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Next: Step 2' })).toBeVisible();
  await page.clock.runFor(2_000);
  const a = await alerts(page);
  expect(a.tones).toBe(1);
  expect(a.notifications).toHaveLength(1);
});

test('an activity that ends right after leaving the session screen still alerts at once (review nit N2)', async ({ page }) => {
  await stubAlerts(page, 'granted');
  await page.clock.install();
  await startOneStep(page, '3', 'Manual', 2);
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.clock.runFor(3_500);
  await expect.poll(async () => (await alerts(page)).tones).toBe(1);
  expect((await alerts(page)).notifications).toEqual(['Activity finished']);
});
