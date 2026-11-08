import { defineConfig, devices } from '@playwright/test';

// Browser tests run against the production build served by `vite preview`.
// `npm run test:browser` builds first; the web server only serves dist/.
// Only Chromium is tested here. WebView2 (Windows app) and Safari on iPhone
// are NOT covered and stay pending for the owner's real devices.
// Read CI without Node type definitions (@types/node is not an approved dependency).
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const isCI = Boolean(env['CI']);
// Optional: a preinstalled Chromium binary (used in the cloud build session,
// where the preinstalled browser revision differs from this Playwright version).
const chromiumPath = env['PW_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
      },
    },
  ],
  webServer: [
    {
      command: 'npx vite preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
    {
      // Dev server for test-only harness pages (tests/browser/harness/), not part of the build.
      command: 'npx vite --port 5173 --strictPort',
      url: 'http://localhost:5173/tests/browser/harness/storage.html',
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
  ],
});
