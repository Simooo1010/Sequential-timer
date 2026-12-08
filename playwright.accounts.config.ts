import { defineConfig, devices } from '@playwright/test';

// Account tests (build step 5) against the Firebase Auth and Firestore
// emulators. Run with `npm run test:accounts`, which starts the emulators.
// The app runs on the Vite dev server in `emulator` mode (.env.emulator), so
// it talks only to the local emulators, never to the real project.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const isCI = Boolean(env['CI']);
const chromiumPath = env['PW_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'tests/accounts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: 0,
  reporter: 'list',
  use: { baseURL: 'http://localhost:5180', trace: 'off' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(chromiumPath ? { launchOptions: { executablePath: chromiumPath } } : {}),
      },
    },
  ],
  webServer: {
    command: 'npx vite --mode emulator --port 5180 --strictPort',
    url: 'http://localhost:5180',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
