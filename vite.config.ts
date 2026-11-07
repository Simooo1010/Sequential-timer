import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

// Step 2: the PWA plugin is only checked for build compatibility.
// injectRegister: false means no page registers the generated service worker.
// Offline caching behavior is designed and enabled in a later step.
export default defineConfig({
  plugins: [
    VitePWA({
      injectRegister: false,
      manifest: false,
    }),
  ],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
