import { defineConfig, devices } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}/blink/`,
    ...devices['Pixel 7'],
    browserName: 'chromium',
    permissions: ['camera'],
    launchOptions: { args: ['--mute-audio'] },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/blink/`,
    reuseExistingServer: true,
  },
});
