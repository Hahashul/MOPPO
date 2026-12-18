// npm run stock:check            compares every stored balance with the sum of its
//                                lines, for every company; changes nothing.
// npm run stock:check -- --fix   rebuilds the ones that differ (one audit row each).
// Runs on the Neon test branch only (DATABASE_URL_TEST); it refuses the real database.
// Exits 1 when a check finds mismatches, so a run can be scripted.
import "./use-test-db";
import { prisma } from "../src/backend/database/db";
import { checkBalances, rebuildBalances } from "../src/backend/modules/stock/service";

async function main() {
  const fix = process.argv.includes("--fix");
  const companies = await prisma.company.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  let total = 0;
  for (const c of companies) {
    const found = fix ? await rebuildBalances(c.id, null) : await checkBalances(c.id);
    total += found.length;
    console.log(`${c.name}: ${found.length} ${fix ? "rebuilt" : "mismatches"}`);
    for (const m of found) console.log(`  item ${m.itemId}, store ${m.warehouseId}: balance ${m.balance}, lines ${m.lines}`);
  }
  console.log(`${companies.length} companies, ${total} ${fix ? "rebuilt" : "mismatches"}.`);
  process.exitCode = !fix && total > 0 ? 1 : 0;
}

main()
  .catch((e) => {
    console.error("stock:check failed:", e instanceof Error ? e.message : e);
    process.exitCode = 2;
  })
  .finally(() => prisma.$disconnect());
