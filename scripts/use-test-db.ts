// Import this first: points DATABASE_URL / DIRECT_URL at the Neon test branch
// (from DATABASE_URL_TEST / DIRECT_URL_TEST) and refuses if that is the real database.
import { testDatabaseEnv } from "../test/db-env";

Object.assign(process.env, testDatabaseEnv());
