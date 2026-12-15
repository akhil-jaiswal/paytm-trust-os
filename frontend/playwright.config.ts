import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  timeout: 45_000,
  use: {
    baseURL: 'http://127.0.0.1:5179',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command:
        'cd ../backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8011',
      url: 'http://127.0.0.1:8011/api/v1/health',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        CORS_ORIGINS: '["http://127.0.0.1:5179","http://localhost:5179"]',
      },
    },
    {
      command:
        'VITE_API_PROXY_TARGET=http://127.0.0.1:8011 npm run dev -- --host 127.0.0.1 --port 5179',
      url: 'http://127.0.0.1:5179',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
