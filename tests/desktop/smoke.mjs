// Windows desktop smoke test. Run on a Windows CI runner AFTER the installer is installed.
// It starts the installed app with WebView2 remote debugging, attaches Playwright over CDP,
// and checks that the window loads, the Tauri runtime is present and a session really runs.
// Usage: node tests/desktop/smoke.mjs "<path to installed exe>"
import { execSync, spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const exe = process.argv[2];
// --window-only: for the real (shipping) installer, which has no debugging port: only prove that the window opens.
const windowOnly = process.argv.includes('--window-only');
if (!exe) throw new Error('Usage: node tests/desktop/smoke.mjs <installed exe> [--window-only]');
const port = 9222;

const app = spawn(exe, [], {
  stdio: 'ignore',
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
});
let exited = false;
app.on('exit', () => (exited = true));

async function connect() {
  const deadline = Date.now() + 90_000;
  let last;
  while (Date.now() < deadline) {
    if (exited) throw new Error('The app exited before the test could attach.');
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw last;
}

// Proves that the app has a real, visible main window (used for the shipping installer, which has no debug port).
function windowCheck() {
  const out = execSync('pwsh -NoProfile -Command "Get-Process step-clock | Select-Object Id,MainWindowTitle,MainWindowHandle | ConvertTo-Json"', { encoding: 'utf8' });
  console.log(out);
  return out.includes('"MainWindowTitle": "Step Clock"') && !/"value":\s*0\s/.test(out);
}

let failed = false;
try {
  if (windowOnly) {
    await new Promise((r) => setTimeout(r, 20_000));
    if (exited) throw new Error('The app exited.');
    if (!windowCheck()) throw new Error('No visible app window.');
    console.log('OK (window only): the shipping installer starts and shows the window "Step Clock".');
    app.kill();
    process.exit(0);
  }
  const browser = await connect();
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.waitForLoadState('domcontentloaded');
  console.log('window url:', page.url(), '| title:', await page.title());

  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => Boolean(window.__TAURI_INTERNALS__))).toBe(true);
  console.log('OK: app window loaded inside the Tauri runtime');

  // Accounts: the sign-in form and the Google button exist, and a wrong password reaches Firebase and comes back as a normal error
  // (this proves the built-in config, the web view's network access and the security policy).
  await page.evaluate(() => (location.hash = '#/account'));
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Email').fill('ci-check-nobody@example.com');
  await page.getByLabel('Password').fill('not-the-password-123');
  const consoleLines = [];
  page.on('console', (m) => consoleLines.push(`${m.type()}: ${m.text().slice(0, 300)}`));
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  try {
    await expect(page.getByText('The email or password is not correct.')).toBeVisible({ timeout: 20_000 });
  } catch (err) {
    console.error('Account page text:', (await page.locator('main, .body').first().innerText()).slice(0, 800));
    console.error('Console:', consoleLines.join(' | '));
    throw err;
  }
  console.log('OK: Account screen works in the Windows app and reaches Firebase');

  // The live sync needs Firestore: the packaged app's CSP must let the webview reach it. An unsigned request
  // is answered with an HTTP error (any status proves the connection was allowed); a CSP block throws instead.
  const reach = await page.evaluate(async () => {
    try {
      const r = await fetch('https://firestore.googleapis.com/v1/projects/sequential-timer-3e8b8/databases/(default)/documents/csp-check');
      return { status: r.status };
    } catch (e) {
      return { error: String(e) };
    }
  });
  if (reach.error) throw new Error(`Firestore is not reachable from the packaged app (CSP?): ${reach.error}`);
  const cspLines = consoleLines.filter((l) => /content security policy/i.test(l));
  if (cspLines.length > 0) throw new Error(`CSP violations in the console: ${cspLines.join(' | ')}`);
  console.log(`OK: Firestore reachable from the packaged app (HTTP ${reach.status}), no CSP violations`);

  // This device is named "computer" in the shared session (the rule in liveDoc.deviceLabelFromAgent).
  const agent = await page.evaluate(() => navigator.userAgent);
  if (!/Windows NT/.test(agent) || /iPad|Tablet|iPhone|Mobile|Android|Macintosh/i.test(agent)) throw new Error(`User agent would not read as a computer: ${agent}`);
  console.log('OK: the Windows app user agent reads as a computer');

  // Alerts: the packaged webview must offer sound and notifications (who plays them is decided by the shared-session rule).
  const alertApis = await page.evaluate(() => ({
    audio: typeof (window.AudioContext ?? window.webkitAudioContext) === 'function',
    notification: typeof Notification === 'function' ? Notification.permission : 'missing',
  }));
  if (!alertApis.audio || alertApis.notification === 'missing') throw new Error(`Alert APIs missing in the packaged app: ${JSON.stringify(alertApis)}`);
  console.log(`OK: sound and notifications exist in the packaged app (notification permission: ${alertApis.notification})`);

  // Plan one 1-minute step and run it.
  await page.evaluate(() => (location.hash = '#/plan'));
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Smoke');
  await editor.getByLabel('Minutes').fill('1');
  await editor.getByLabel('Seconds').fill('0');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  const timer = page.getByRole('timer').first();
  await expect(timer).toBeVisible();
  const first = await timer.innerText();
  await page.waitForTimeout(3500);
  const second = await timer.innerText();
  expect(second).not.toBe(first);
  console.log(`OK: a session runs (timer ${first.trim()} -> ${second.trim()})`);

  // Settings shows the Windows app label, and no download link inside the app.
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(page.getByText('Windows app', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Download the Windows app/ })).toHaveCount(0);
  console.log('OK: Settings says Windows app and hides the download link');
  // Feedback from the Windows app: one real message, clearly marked as a test (same inbox as the website).
  await page.evaluate(() => (location.hash = '#/'));
  await page.getByRole('button', { name: /Menu/ }).first().click();
  await page.getByRole('button', { name: 'Send feedback' }).click();
  const feedback = page.getByRole('dialog');
  await feedback.getByLabel('Your message').fill('TEST: automatic Windows installer check, please ignore');
  await feedback.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(feedback.getByText('Thank you! Your message was sent.')).toBeVisible({ timeout: 30_000 });
  console.log('OK: feedback sent from the Windows app');
  await browser.close();
} catch (err) {
  failed = true;
  console.error('SMOKE TEST FAILED:', err);
} finally {
  app.kill();
}
process.exit(failed ? 1 : 0);
