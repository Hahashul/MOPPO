import { describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import { listContacts } from "@/backend/modules/contacts/service";
import { listItems } from "@/backend/modules/items/service";
import { listPurchases, searchPurchaseItems, searchSuppliers } from "@/backend/modules/purchases/service";
import type { Ctx } from "./ctx";

// Runs against the Neon test branch only (test/db-setup.ts); each run leaves its own QA company there.

const tag = `qa${Date.now()}`;
const BACKSLASH = String.fromCharCode(92);
const NAMES = ["x_y", "xzy", "a%b", `c${BACKSLASH}d`, "cd"];

describe("searching with %, _ and backslash", () => {
  it("each matches only itself in the contact, item, bill, supplier and bill-item lists", async () => {
    const company = await prisma.company.create({ data: { name: `QA search ${tag}` } });
    const user = await prisma.user.create({ data: { name: "QA search", email: `${tag}-search@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role: "OWNER" } });
    const kind = await prisma.itemKind.create({ data: { companyId: company.id, name: "Material", canBuy: true } });
    const unit = await prisma.unit.create({ data: { companyId: company.id, name: "Piece" } });
    for (const [n, name] of NAMES.entries()) {
      await prisma.item.create({ data: { companyId: company.id, kindId: kind.id, unitId: unit.id, unit: unit.name, name, sku: name, taxRate: "0" } });
      const supplier = await prisma.contact.create({ data: { companyId: company.id, type: "SUPPLIER", name } });
      await prisma.purchase.create({
        data: {
          companyId: company.id, supplierId: supplier.id, supplierName: name, billNo: name,
          billDate: new Date("2026-12-01"), requestKey: `qa-${n}`, createdById: user.id,
        },
      });
    }
    const ctx: Ctx = { companyId: company.id, userId: user.id, source: "USER" };
    const lists: Record<string, (q: string) => Promise<string[]>> = {
      contacts: async (q) => (await listContacts(company.id, { q })).contacts.map((c) => c.name),
      items: async (q) => (await listItems(company.id, { q })).items.map((i) => i.name),
      bills: async (q) => {
        const r = await listPurchases(ctx, { q });
        return r.ok ? r.data.rows.map((x) => x.billNo) : [];
      },
      suppliers: async (q) => {
        const r = await searchSuppliers(ctx, { q });
        return r.ok ? r.data.map((x) => x.name) : [];
      },
      billItems: async (q) => {
        const r = await searchPurchaseItems(ctx, { q });
        return r.ok ? r.data.map((x) => x.name) : [];
      },
    };
    for (const [list, search] of Object.entries(lists)) {
      for (const [q, only] of [["_", "x_y"], ["x_y", "x_y"], ["%", "a%b"], [BACKSLASH, `c${BACKSLASH}d`]]) {
        expect(await search(q), `${list} searched for ${q}`).toEqual([only]);
      }
    }
  });
});
