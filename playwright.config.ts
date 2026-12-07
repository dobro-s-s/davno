import { defineConfig, devices } from '@playwright/test'

const origin = 'http://localhost:4173'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: {
    ...devices['Pixel 7'],
    baseURL: origin + '/davno/',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host localhost --port 4173 --strictPort --base /davno/ --bypass-lock',
    url: origin + '/davno/',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 2000 },
  },
})
