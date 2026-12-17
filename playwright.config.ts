import { defineConfig, devices } from '@playwright/test';

const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const baseURL = process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://localhost:3100';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL,
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
      dependencies: ['setup'],
    },
  ],
  webServer: {
    command: `${pnpmBin} --filter caribbean-web run start:e2e`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
    env: {
      PLAYWRIGHT_TEST: '1',
    },
  },
});
