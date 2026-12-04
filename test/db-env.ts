type Env = Record<string, string | undefined>;

// Each Neon branch has its own endpoint host; the pooled one adds "-pooler".
const host = (url: string) => new URL(url).hostname.replace("-pooler", "");

/**
 * Returns the test branch URLs as DATABASE_URL / DIRECT_URL, or throws when
 * they are missing or could be the real database. Values are never printed.
 */
export function pickTestDatabase(env: Env) {
  const { DATABASE_URL, DIRECT_URL, DATABASE_URL_TEST, DIRECT_URL_TEST } = env;
  if (!DATABASE_URL_TEST || !DIRECT_URL_TEST) {
    throw new Error("DATABASE_URL_TEST and DIRECT_URL_TEST must be set in .env to run test:db.");
  }
  const real = [DATABASE_URL, DIRECT_URL].filter((u): u is string => !!u);
  for (const test of [DATABASE_URL_TEST, DIRECT_URL_TEST]) {
    if (real.some((r) => r === test || host(r) === host(test))) {
      throw new Error("Refusing to run: a test database URL points at the real database.");
    }
  }
  return { DATABASE_URL: DATABASE_URL_TEST, DIRECT_URL: DIRECT_URL_TEST };
}

export function testDatabaseEnv() {
  process.loadEnvFile(".env");
  return pickTestDatabase(process.env);
}
