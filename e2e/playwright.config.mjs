import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: '*.spec.mjs',
  workers: 1,
  reporter: 'list',
  preserveOutput: 'never',
  use: { channel: 'chrome', actionTimeout: 10_000 },
  expect: { timeout: 10_000 },
});
