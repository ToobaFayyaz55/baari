import { defineConfig, devices } from "@playwright/test";

// Starts a fresh local blockchain, fills it with sample data and opens the app against it.
export default defineConfig({
  testDir: "e2e",
  workers: 1, // all tests share one chain and its clock
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: "http://127.0.0.1:5173", actionTimeout: 10_000, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  globalSetup: "./e2e/seed.ts",
  webServer: [
    { command: "npm run chain", port: 8545, timeout: 120_000 },
    { command: "npm run dev", port: 5173 },
  ],
});
