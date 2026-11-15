import { defineConfig } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Browser tests for the main client journeys (e2e/*.spec.ts). They start the
 * dev server on a fresh demo database and a fake Zarinpal gateway, and use the
 * installed Google Chrome (no browser download). Run: npm run test:e2e
 */
const APP_PORT = 3979;
const GATEWAY_PORT = 3980;
// Workers load this file again; they inherit the run's directory through the env.
if (!process.env.E2E_DATA_DIR) process.env.E2E_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-e2e-'));
const dbDir = process.env.E2E_DATA_DIR;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
    locale: 'fa-IR',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npx tsx e2e/fake-zarinpal.ts',
      url: `http://127.0.0.1:${GATEWAY_PORT}/health`,
      env: { FAKE_ZARINPAL_PORT: String(GATEWAY_PORT) },
      reuseExistingServer: false,
    },
    {
      command: 'npx tsx server.ts',
      url: `http://127.0.0.1:${APP_PORT}/api/payments/vip`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        PORT: String(APP_PORT),
        NODE_ENV: 'development',
        DB_PATH: path.join(dbDir, 'e2e.db'),
        UPLOAD_ROOT: path.join(dbDir, 'uploads'),
        SMS_PROVIDER: 'log-only',
        OTP_DEV_CODE: '12345',
        ZARINPAL_MERCHANT_ID: '',
        ZARINPAL_TEST_HOST: `http://127.0.0.1:${GATEWAY_PORT}`,
        GEMINI_API_KEY: '',
      },
    },
  ],
});
