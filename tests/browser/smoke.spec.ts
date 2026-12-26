import { expect, test, type Page } from '@playwright/test';

// App shell checks (build step 3a): routes, language, theme, fonts, keyboard
// focus and horizontal overflow. Only Chromium runs here; Safari on iPhone and
// WebView2 stay pending for the owner's real devices.

const routes = ['/', '/#/history', '/#/plan', '/#/session', '/#/settings', '/#/account'] as const;
// SPEC 5.4: 320, 375, 768, 1200 and 1440 CSS pixels.
const widths = [320, 375, 768, 1200, 1440] as const;

async function hasHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

test('home loads and does not register a service worker', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
  // A new installation has no history: the dashboard shows its empty state.
  await expect(page.getByRole('heading', { level: 1, name: 'Ready when you are.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'New session' })).toBeVisible();
  await expect(page.getByText('No focus time yet')).toBeVisible();
  await expect(page.getByText('No saved sequences')).toBeVisible();
  await expect(page.getByText('No sessions yet')).toBeVisible();
  const registrations = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
  expect(registrations).toBe(0);
});

test('Italian device language shows Italian text', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'it-IT' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.getByRole('navigation', { name: 'Principale' }).getByRole('link', { name: 'Cronologia' })).toBeVisible();
  await context.close();
});

test('manual language override applies at once and survives a reload', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Italiano' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.getByRole('heading', { level: 1, name: 'Impostazioni' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Impostazioni' })).toBeVisible();
  await page.getByRole('button', { name: 'Lingua del dispositivo' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('sound and notification switches toggle and persist', async ({ page }) => {
  await page.goto('/#/settings');
  const sound = page.getByRole('switch', { name: 'Sound' });
  await expect(sound).toHaveAttribute('aria-checked', 'true');
  await sound.click();
  await expect(sound).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('switch', { name: 'Notifications' })).toHaveAttribute('aria-checked', 'true');
});

test('header menu opens Settings and Account, and Escape closes it', async ({ page }) => {
  await page.goto('/');
  const menuButton = page.getByRole('button', { name: 'Menu: settings and account' });
  await menuButton.click();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  await expect(menuButton).toBeFocused();
  await menuButton.click();
  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
  // This build has no Firebase config (accounts off): the screen says so and offers no sign-in.
  await expect(page.getByText('Accounts are not set up in this version of the app.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0);
  await menuButton.click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('menu closes when keyboard focus leaves it', async ({ page }) => {
  await page.goto('/');
  const menuButton = page.getByRole('button', { name: 'Menu: settings and account' });
  await menuButton.click();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab'); // Settings
  await page.keyboard.press('Tab'); // Account
  await expect(page.getByRole('link', { name: 'Account' })).toBeFocused();
  await page.keyboard.press('Tab'); // Send feedback
  await expect(page.getByRole('button', { name: 'Send feedback' })).toBeFocused();
  await page.keyboard.press('Tab'); // out of the menu
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
});

test('menu item click works when the press blurs the button without a new focus target (Safari)', async ({ page }) => {
  await page.goto('/');
  const menuButton = page.getByRole('button', { name: 'Menu: settings and account' });
  await menuButton.focus();
  await page.keyboard.press('Enter');
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  // Safari sequence: pointerdown on the link, the button loses focus with no
  // relatedTarget (links are not focused on click), then the click happens.
  const settings = page.getByRole('link', { name: 'Settings' });
  await settings.dispatchEvent('pointerdown', { bubbles: true });
  await menuButton.evaluate((el) => {
    el.blur();
  });
  await expect(settings).toBeVisible();
  await settings.dispatchEvent('click');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('a press that starts in the menu and ends outside does not block closing on Tab', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  const menuButton = page.getByRole('button', { name: 'Menu: settings and account' });
  await menuButton.click();
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
  // Press inside the menu, release elsewhere, no click.
  await page.getByRole('link', { name: 'Settings' }).dispatchEvent('pointerdown', { bubbles: true });
  await page.locator('h1').dispatchEvent('pointerup', { bubbles: true });
  await menuButton.focus();
  await page.keyboard.press('Tab'); // Settings
  await page.keyboard.press('Tab'); // Account
  await page.keyboard.press('Tab'); // Send feedback
  await page.keyboard.press('Tab'); // out
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
});

test('only one link is named Home; the wordmark has its own name', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toHaveCount(1);
  const wordmark = page.getByRole('link', { name: 'Step Clock, go to Dashboard' });
  await expect(wordmark).toBeVisible();
  await expect(wordmark).not.toHaveAttribute('aria-current', /.*/);
});

test('keyboard focus is visible with a 3px ring', async ({ page }) => {
  await page.goto('/');
  // The app renders after async start-up; press Tab only once the page is there.
  await expect(page.locator('h1')).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    const style = getComputedStyle(el);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
  expect(outline).toEqual({ width: '3px', style: 'solid' });
});

test('local fonts load (no font CDN)', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname !== 'localhost') external.push(request.url());
  });
  await page.goto('/');
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([document.fonts.load('700 18px Unbounded'), document.fonts.load('400 15px Inter')]);
    return document.fonts.check('700 18px Unbounded') && document.fonts.check('400 15px Inter');
  });
  expect(loaded).toBe(true);
  expect(external).toEqual([]);
  const license = await page.request.get('/licenses/Unbounded-OFL.txt');
  expect(await license.text()).toContain('SIL Open Font License');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme} theme follows the system setting`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme });
    const page = await context.newPage();
    await page.goto('/');
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe(scheme === 'light' ? 'rgb(255, 252, 248)' : 'rgb(27, 23, 22)');
    await context.close();
  });
}

for (const scheme of ['light', 'dark'] as const) {
  for (const locale of ['en-US', 'it-IT'] as const) {
    test(`no horizontal overflow: ${scheme}, ${locale}, all widths and routes`, async ({ browser }) => {
      const context = await browser.newContext({ colorScheme: scheme, locale });
      const page = await context.newPage();
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        for (const route of routes) {
          await page.goto(route);
          await expect(page.locator('h1')).toBeVisible();
          // Open the menu too, so its popover is part of the check.
          await page.locator('.ah-r .ibtn').click();
          expect(await hasHorizontalOverflow(page), `${route} at ${width}px`).toBe(false);
          await page.keyboard.press('Escape');
        }
      }
      await context.close();
    });
  }
}

test('menu opens the feedback dialog, which checks the message before sending', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu: settings and account' }).click();
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Write at least a few words.');
  // This build has no Firebase config, so a valid message is told it cannot be sent here.
  await dialog.getByLabel('Your message').fill('I was not sure what the tape shows');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Feedback is not available here right now.');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
