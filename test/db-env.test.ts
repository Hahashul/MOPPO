import { describe, expect, it } from "vitest";
import { pickTestDatabase } from "./db-env";

const real = "postgresql://u:p@ep-real-1-pooler.example.tech/db";
const realDirect = "postgresql://u:p@ep-real-1.example.tech/db";
const test = "postgresql://u:p@ep-test-2-pooler.example.tech/db";
const testDirect = "postgresql://u:p@ep-test-2.example.tech/db";

describe("test database guard", () => {
  it("uses the test URLs when they are separate", () => {
    expect(
      pickTestDatabase({ DATABASE_URL: real, DIRECT_URL: realDirect, DATABASE_URL_TEST: test, DIRECT_URL_TEST: testDirect })
    ).toEqual({ DATABASE_URL: test, DIRECT_URL: testDirect });
  });

  it("refuses when a test URL is missing", () => {
    expect(() => pickTestDatabase({ DATABASE_URL: real, DIRECT_URL: realDirect, DATABASE_URL_TEST: test })).toThrow(/must be set/);
  });

  it.each([
    ["equals DATABASE_URL", { DATABASE_URL_TEST: real, DIRECT_URL_TEST: testDirect }],
    ["equals DIRECT_URL", { DATABASE_URL_TEST: test, DIRECT_URL_TEST: realDirect }],
    ["is the real host's direct endpoint", { DATABASE_URL_TEST: realDirect, DIRECT_URL_TEST: testDirect }],
    ["is the real host with other credentials", { DATABASE_URL_TEST: "postgresql://x:y@ep-real-1-pooler.example.tech/other", DIRECT_URL_TEST: testDirect }],
  ])("refuses when a test URL %s", (_, t) => {
    expect(() => pickTestDatabase({ DATABASE_URL: real, DIRECT_URL: realDirect, ...t })).toThrow(/real database/);
  });

  it("never puts a URL in its error", () => {
    try {
      pickTestDatabase({ DATABASE_URL: real, DIRECT_URL: realDirect, DATABASE_URL_TEST: real, DIRECT_URL_TEST: realDirect });
    } catch (e) {
      expect((e as Error).message).not.toMatch(/postgres|ep-real/);
    }
  });
});
