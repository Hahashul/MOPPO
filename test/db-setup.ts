import { testDatabaseEnv } from "./db-env";

// Runs in each test worker before any test file imports Prisma.
Object.assign(process.env, testDatabaseEnv());
