// In-app update test (Windows CI). The OLD test build is installed and has a saved sequence.
// This script serves a fake update server on 127.0.0.1, then drives the old app:
// Settings -> "Check for updates" -> "Install and restart". The installer (signed with the real update key)
// replaces the app. The caller then checks the new version and the saved data with upgrade.mjs verify.
// node tests/desktop/update.mjs <old exe> <new setup.exe> <new setup.exe.sig> <new version> [old version]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium, expect } from '@playwright/test';

const [exe, installer, sigFile, newVersion, oldVersion = '0.2.1'] = process.argv.slice(2);
if (!exe || !installer || !sigFile || !newVersion) throw new Error('Usage: update.mjs <old exe> <setup.exe> <setup.exe.sig> <new version> [old version]');
const serverPort = 8765;
const debugPort = 9222;
const setup = readFileSync(installer);
const signature = readFileSync(sigFile, 'utf8').trim();
const requests = [];
const server = createServer((req, res) => {
  requests.push(req.url);
  if (req.url === '/latest.json') {
    const body = JSON.stringify({
      version: newVersion,
      notes: 'CI test update',
      pub_date: new Date().toISOString(),
      platforms: { 'windows-x86_64': { signature, url: `http://127.0.0.1:${serverPort}/setup.exe` } },
    });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(body);
  } else if (req.url === '/setup.exe') {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': setup.length }).end(setup);
  } else {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(serverPort, '127.0.0.1', resolve));

const app = spawn(exe, [], { stdio: 'ignore' });
let exited = false;
app.on('exit', () => (exited = true));
let failed = false;
try {
  let browser;
  const deadline = Date.now() + 90_000;
  for (;;) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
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
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(page.getByText(`Version ${oldVersion}`)).toBeVisible();

  await page.getByRole('button', { name: 'Check for updates' }).click();
  await expect(page.getByText(`Version ${newVersion} is available`).first()).toBeVisible({ timeout: 30_000 });
  console.log(`OK: the old app found version ${newVersion}`);

  // Guard: with a session running, "Install and restart" must be refused and the session must stay intact.
  await page.evaluate(() => (location.hash = '#/plan'));
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Guard');
  await editor.getByLabel('Minutes').fill('5');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  const timer = page.getByRole('timer').first();
  await expect(timer).toBeVisible();
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.getByRole('button', { name: 'Install and restart' }).first().click();
  await expect(page.getByText('A session is in progress.').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(4000);
  if (exited) throw new Error('The app closed for the update while a session was running.');
  if (requests.includes('/setup.exe')) throw new Error('The installer was downloaded while a session was running.');
  await page.evaluate(() => (location.hash = '#/session'));
  await expect(timer).toBeVisible();
  const before = await timer.innerText();
  await page.waitForTimeout(2500);
  expect(await timer.innerText()).not.toBe(before);
  console.log('OK: with a session running the install was refused and the session kept running');
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(timer).toBeHidden({ timeout: 15_000 });
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(page.getByRole('button', { name: 'Install and restart' }).first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Install and restart' }).first().click();
  // The app closes itself and the installer runs; wait until it is gone.
  const gone = Date.now() + 120_000;
  while (!exited && Date.now() < gone) await new Promise((r) => setTimeout(r, 1000));
  if (!exited) throw new Error('The app did not close for the update.');
  console.log('OK: the app closed to install the update. Requests:', requests.join(', '));
  if (!requests.includes('/setup.exe')) throw new Error('The installer was never downloaded.');
} catch (err) {
  failed = true;
  console.error('UPDATE TEST FAILED:', err);
} finally {
  server.close();
  app.kill();
}
process.exit(failed ? 1 : 0);
