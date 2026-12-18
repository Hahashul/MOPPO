// npm run check: types, lint, unit tests, database tests and stock check, in order.
// npm run check:fast (--fast): the same without the two database steps.
// Stops at the first failure. Database steps run on the Neon test branch only.
import { spawnSync } from "node:child_process";
import { testDatabaseEnv } from "../test/db-env";

const steps: [string, string][] = [
  ["types", "npm run typecheck"],
  ["lint", "npm run lint"],
  ["unit tests", "npm test"],
  ["db tests", "npm run test:db"],
  ["stock check", "npm run stock:check"],
];

const fast = process.argv.includes("--fast");
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const t0 = Date.now();

function finish(ok: boolean): never {
  console.log(`${ok ? "PASS" : "FAIL"} total ${secs(Date.now() - t0)}`);
  process.exit(ok ? 0 : 1);
}

try {
  testDatabaseEnv(); // refuses before anything runs if the test URLs are missing or real
  console.log("PASS test database guard");
} catch (e) {
  console.log(`FAIL test database guard: ${e instanceof Error ? e.message : e}`);
  finish(false);
}

for (const [name, cmd] of fast ? steps.slice(0, 3) : steps) {
  const t = Date.now();
  const r = spawnSync(cmd, { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"} ${name} (${secs(Date.now() - t)})`);
  if (!ok) {
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n");
    console.log(out.slice(-40).join("\n"));
    finish(false);
  }
}
finish(true);
