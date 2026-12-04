import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// `npm run test:db`: service tests against the Neon test branch, one file at a time.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.db.test.ts", "test/**/*.db.test.ts"],
    globalSetup: ["./test/db-global-setup.ts"],
    setupFiles: ["./test/db-setup.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
