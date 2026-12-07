import { describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import { seedItemSetup } from "./defaults";

// Runs against the Neon test branch only (test/db-setup.ts); each run leaves its own QA companies there.

const serviceType = (companyId: string) => prisma.itemKind.findFirstOrThrow({ where: { companyId, name: "Service" } });
const seed = (companyId: string) => prisma.$transaction((tx) => seedItemSetup(tx, companyId));

describe("starting item types", () => {
  it("a new company can buy services (freight); a company that already has the type keeps its setting", async () => {
    const fresh = await prisma.company.create({ data: { name: `QA seed qa${Date.now()}` } });
    await seed(fresh.id);
    expect(await serviceType(fresh.id)).toMatchObject({ canBuy: true, canSell: true, tracksStock: false });

    const older = await prisma.company.create({ data: { name: `QA seed older qa${Date.now()}` } });
    await prisma.itemKind.create({ data: { companyId: older.id, name: "Service", tracksStock: false, canBuy: false } });
    await seed(older.id);
    expect(await serviceType(older.id)).toMatchObject({ canBuy: false });
  });
});
