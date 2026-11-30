// Playwright 設定：測試主 session 建置好的 dist/，由 scripts/serve.mjs 提供（/europa-map/ 前綴）
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 8799);
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${PORT}/europa-map/`, trace: 'retain-on-failure' },
  webServer: {
    command: `node scripts/serve.mjs --dir ${process.env.E2E_DIST || 'dist'} --port ${PORT}`,
    url: `http://localhost:${PORT}/europa-map/`,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 375, height: 812 } } },
  ],
});
