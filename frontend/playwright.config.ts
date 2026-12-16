import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  use: {
    baseURL: 'http://localhost:5179',
    trace: 'retain-on-failure',
    video: { mode: 'on', size: { width: 1280, height: 800 } },
  },
  webServer: [
    {
      command:
        'cd ../backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8011',
      url: 'http://127.0.0.1:8011/api/v1/health',
      reuseExistingServer: true,
      timeout: 30_000,
      env: {
        CORS_ORIGINS: '["http://127.0.0.1:5179","http://localhost:5179"]',
      },
    },
    {
      command:
        'VITE_API_PROXY_TARGET=http://127.0.0.1:8011 npm run dev -- --port 5179 --strictPort',
      url: 'http://localhost:5179',
      reuseExistingServer: true,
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
