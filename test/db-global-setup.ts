import { execSync } from "node:child_process";
import { testDatabaseEnv } from "./db-env";

// Brings the test branch's schema up to date before the service tests run.
export default function setup() {
  const env = { ...process.env, ...testDatabaseEnv() };
  try {
    execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  } catch (e) {
    // Prisma's output names the database host, so only the exit code is shown.
    throw new Error(`prisma migrate deploy on the test branch failed (exit ${(e as { status?: number }).status}).`);
  }
}
