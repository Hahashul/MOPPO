import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// `npm test`: pure logic, no database.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    exclude: ["**/*.db.test.ts"],
  },
});
