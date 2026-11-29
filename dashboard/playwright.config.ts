import { defineConfig, devices } from "@playwright/test";

// Runs against the real stack: payments-api on :8000 (docker compose), with the built
// dashboard served by `vite preview`, which proxies /api like nginx does in the container.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:4173",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npm run build && npm run preview", url: "http://localhost:4173", timeout: 120_000 },
});
