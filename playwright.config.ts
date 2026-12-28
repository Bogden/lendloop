import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  retries: 0,
  timeout: 100000,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3000",
    browserName: "chromium",
    timezoneId: "America/Los_Angeles",
    reducedMotion: "reduce",
    locale: "en-US",
    actionTimeout: 7500,
    trace: "off",
  },
});
