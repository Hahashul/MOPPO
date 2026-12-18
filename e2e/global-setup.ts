import { seedE2e } from "./seed";

// Runs once before the tests: a fresh QA company and users on the test branch.
export default async function globalSetup() {
  await seedE2e();
}
