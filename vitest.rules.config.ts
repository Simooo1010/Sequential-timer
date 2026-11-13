import { defineConfig } from 'vitest/config';

// Firestore security rule tests. They need the Firebase emulators:
// `npm run test:rules` starts them with `firebase emulators:exec`.
// No real Firebase project is contacted (demo-style local emulator only).
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
