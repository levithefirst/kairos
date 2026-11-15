import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// Use the sandbox's preinstalled Chromium when present.
const exe = existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined;
const baseURL = process.env.KAIROS_URL || "http://localhost:4173";

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  retries: 0,
  use: { baseURL, trace: "off", launchOptions: exe ? { executablePath: exe } : {} },
  projects: [
    { name: "phone-360", use: { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1280, height: 900 } } },
  ],
});
