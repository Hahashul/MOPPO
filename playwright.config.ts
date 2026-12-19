import { defineConfig, devices } from "@playwright/test";
import { testDatabaseEnv } from "./test/db-env";

// `npm run e2e`: browser tests against the Neon test branch only, on their own port.
// The app is started with the test URLs as DATABASE_URL / DIRECT_URL; the guard throws
// before anything starts if they are missing or point at the real database.
const PORT = 3101;
const db = testDatabaseEnv();

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  // The dev server is slow on a busy machine; the 5 s default fails on actions that only need a moment longer.
  expect: { timeout: 20_000 },
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { ...db, NODE_ENV: "development" } as Record<string, string>,
  },
});
