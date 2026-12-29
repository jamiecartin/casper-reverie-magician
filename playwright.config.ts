import { defineConfig, devices } from "@playwright/test";

/** Expects the API (port 4000) and the console (port 3000) to be running with the demo data. See the README. */
export default defineConfig({
  testDir: "e2e",
  // The tests share one support team, so they take turns.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
