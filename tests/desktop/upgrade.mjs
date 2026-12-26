// Upgrade test helper for the Windows test builds (they open a WebView2 debug port).
// node tests/desktop/upgrade.mjs seed   <exe> <version> : start the app, save a sequence, close it
// node tests/desktop/upgrade.mjs verify <exe> <version>  : start the app, check the sequence is still there and the version shown
import { spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const [mode, exe, version] = process.argv.slice(2);
if (!['seed', 'verify'].includes(mode) || !exe) throw new Error('Usage: upgrade.mjs seed|verify <exe> [version]');
const port = 9222;
const app = spawn(exe, [], { stdio: 'ignore' });
let failed = false;
try {
  let browser;
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      break;
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.waitForLoadState('domcontentloaded');
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });

  if (mode === 'seed') {
    await page.evaluate(() => (location.hash = '#/plan'));
    for (const [name, minutes] of [['Read', '10'], ['Reflect', '5']]) {
      await page.getByRole('button', { name: 'Add a step' }).click();
      const editor = page.getByRole('form', { name: 'New activity' });
      await editor.getByLabel('Name').fill(name);
      await editor.getByLabel('Minutes').fill(minutes);
      await editor.getByRole('button', { name: 'Add step' }).click();
      await expect(editor).toBeHidden();
    }
    await page.getByRole('button', { name: 'Save as sequence' }).click();
    const dialog = page.getByRole('dialog', { name: 'Save as sequence' });
    await dialog.getByLabel('Sequence name').fill('Upgrade keep');
    await dialog.getByRole('button', { name: 'Save sequence' }).click();
    await expect(page.getByText('Saved as a sequence: Upgrade keep')).toBeVisible();
    await page.waitForTimeout(2000); // let storage settle before the app is closed
    console.log('OK: sequence "Upgrade keep" saved');
    await page.evaluate(() => (location.hash = '#/settings'));
    await expect(page.getByText(`Version ${version}`)).toBeVisible();
    console.log(`OK: Settings shows Version ${version} (old build)`);
    // A setting that must survive the upgrade: flip the first switch and remember where it ended.
    const sw = page.getByRole('switch').first();
    await sw.click();
    const state = await sw.getAttribute('aria-checked');
    await page.evaluate((v) => localStorage.setItem('ci.settingKept', v), state);
    await page.waitForTimeout(1000);
    console.log(`OK: first Settings switch saved as aria-checked=${state}`);
  } else {
    await page.evaluate(() => (location.hash = '#/'));
    const saved = page.locator('section').filter({ hasText: 'Saved sequences' });
    await expect(saved.getByText('Upgrade keep')).toBeVisible({ timeout: 30_000 });
    console.log('OK: the saved sequence survived the upgrade');
    await page.evaluate(() => (location.hash = '#/settings'));
    await expect(page.getByText(`Version ${version}`)).toBeVisible();
    console.log(`OK: Settings shows Version ${version}`);
    const kept = await page.evaluate(() => localStorage.getItem('ci.settingKept'));
    expect(kept).not.toBeNull();
    expect(await page.getByRole('switch').first().getAttribute('aria-checked')).toBe(kept);
    console.log('OK: the changed setting and the browser storage survived the upgrade');
  }
  await browser.close();
} catch (err) {
  failed = true;
  console.error('UPGRADE TEST FAILED:', err);
} finally {
  app.kill();
}
process.exit(failed ? 1 : 0);
