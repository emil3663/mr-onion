import { defineConfig } from "@playwright/test";
import { RUN_CONTEXT_OPTIONS } from "./src/lib/run/browser-context";
import { setting } from "./src/lib/settings";

export default defineConfig({
  testDir: ".playwright-runs",
  timeout: 30_000,
  retries: 0,
  // TFP-319 (planning session, 2026-12-11): a `.only` fails the run loudly, never quietly runs the focused tests alone.
  forbidOnly: true,
  workers: process.env.CI ? 1 : 2,
  use: {
    headless: true,
    // TFP-092: set by the executor to this run's own login state when the run
    // asked for a login, otherwise removed from the environment - so every
    // test in an authenticated run starts signed in, and nothing else does.
    storageState: setting("STORAGE_STATE") || undefined,
    // TFP-292 (hardening of the model-written test check): no downloads in any run. The template's own checks read
    // a download link's address and never download it.
    acceptDownloads: false,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  reporter: "line",
  projects: [
    {
      name: "chromium",
      // Shared with the run's login (src/lib/run/auth.ts) on purpose - see
      // browser-context.ts.
      use: {
        ...RUN_CONTEXT_OPTIONS,
      },
    },
  ],
});
