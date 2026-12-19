import { defineConfig, devices } from "@playwright/test";

/**
 * Browsertests tegen WordPress in wp-env (pnpm env:start, poort 8891).
 * global-setup.ts maakt daar de pagina's met de shortcode aan; Google Photos is
 * nep (tests/e2e/mu-plugin/nep-google.php), behalve in echt.spec.ts.
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:8891",
    ...devices["Desktop Chrome"],
  },
});
