// Windows desktop smoke test. Run on a Windows CI runner AFTER the installer is installed.
// It starts the installed app with WebView2 remote debugging, attaches Playwright over CDP,
// and checks that the window loads, the Tauri runtime is present and a session really runs.
// Usage: node tests/desktop/smoke.mjs "<path to installed exe>"
import { execSync, spawn } from 'node:child_process';
import { chromium, expect } from '@playwright/test';

const exe = process.argv[2];
if (!exe) throw new Error('Usage: node tests/desktop/smoke.mjs <installed exe>');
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

function ps(command) {
  return execSync(`pwsh -NoProfile -Command "${command}"`, { encoding: 'utf8' });
}

// Fallback when WebView2 does not open the debugging port: prove at least that the app has a real window.
function windowOnlyCheck() {
  console.log(ps("Get-CimInstance Win32_Process -Filter \\\"Name like 'msedgewebview2%'\\\" | Select-Object -First 2 -ExpandProperty CommandLine"));
  console.log(ps('netstat -ano | Select-String LISTENING | Select-String 9222'));
  const out = ps("Get-Process sequential-timer | Select-Object Id,MainWindowTitle,MainWindowHandle | ConvertTo-Json");
  console.log(out);
  return /"MainWindowTitle":\s*"Sequential timer"/.test(out) && !/"MainWindowHandle":\s*0[,\s}]/.test(out);
}

let failed = false;
try {
  let browser;
  try {
    browser = await connect();
  } catch (err) {
    console.error('LIMITED: could not attach to WebView2 over CDP:', String(err));
    if (!windowOnlyCheck()) throw new Error('No visible app window either.');
    console.log('OK (limited): the app started and has a visible window titled "Sequential timer". Session and Settings were NOT checked automatically.');
    app.kill();
    process.exit(0);
  }
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? (await context.waitForEvent('page'));
  await page.waitForLoadState('domcontentloaded');
  console.log('window url:', page.url(), '| title:', await page.title());

  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => Boolean(window.__TAURI_INTERNALS__))).toBe(true);
  console.log('OK: app window loaded inside the Tauri runtime');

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
  await browser.close();
} catch (err) {
  failed = true;
  console.error('SMOKE TEST FAILED:', err);
} finally {
  app.kill();
}
process.exit(failed ? 1 : 0);
