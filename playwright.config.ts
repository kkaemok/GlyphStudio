import { defineConfig } from '@playwright/test'

const port = Number(process.env.GLYPH_TEST_PORT ?? 4173)
const baseURL = `http://127.0.0.1:${port}`
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 2,
  use: { baseURL, browserName: 'chromium', launchOptions: executablePath ? { executablePath } : {} },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL, reuseExistingServer: false,
  },
})
