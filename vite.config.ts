import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// Step 2: the PWA plugin is only checked for build compatibility.
// injectRegister: false means no page registers the generated service worker.
// Offline caching behavior is designed and enabled in a later step.
export default defineConfig({
  // One version number for the web build and the Windows app (src-tauri/tauri.conf.json reads package.json).
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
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
