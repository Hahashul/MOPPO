import { describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import { createItem, updateItem } from "./service";

// Runs against the Neon test branch only (test/db-setup.ts); each run leaves its own QA company there.

const tag = `qa${Date.now()}`;

describe("item name and SKU duplicates", () => {
  it("_ % and \\ are ordinary characters; a real duplicate is still refused, ignoring case", async () => {
    const company = await prisma.company.create({ data: { name: `QA items ${tag}` } });
    const user = await prisma.user.create({ data: { name: "QA items", email: `${tag}-items@moppo.test`, passwordHash: "x" } });
    const kind = await prisma.itemKind.create({ data: { companyId: company.id, name: "Material" } });
    const unit = await prisma.unit.create({ data: { companyId: company.id, name: "Piece" } });
    const form = (name: string, sku: string) => ({
      name, sku, hsn: "", kindId: kind.id, unitId: unit.id, taxRate: "18", salePrice: "0", costPrice: "0", reorderLevel: "0",
    });
    const add = (name: string, sku: string) => createItem(company.id, form(name, sku), {}, user.id);
    const nameTaken = { errors: ["An item with this name already exists."] };
    const skuTaken = { errors: ["That SKU is already used by another item."] };

    expect(await add("LED-9W", "QA-1")).toMatchObject({ ok: true });
    const other = await add("LED_9W", "QA_1");
    expect(other).toMatchObject({ ok: true });
    expect(await add("%", "%")).toMatchObject({ ok: true });
    expect(await add("A\\B", "A\\B")).toMatchObject({ ok: true });

    expect(await add("led-9w", "QA-2")).toEqual(nameTaken);
    expect(await add("led_9w", "QA-2")).toEqual(nameTaken);
    expect(await add("a\\b", "QA-2")).toEqual(nameTaken);
    expect(await add("LED 12W", "qa_1")).toEqual(skuTaken);

    const id = "id" in other ? other.id : "";
    const edit = (name: string, sku: string) => updateItem(company.id, id, form(name, sku), {}, user.id);
    expect(await edit("LED_9W", "QA_1")).toMatchObject({ ok: true }); // itself
    expect(await edit("Led-9w", "QA_1")).toEqual(nameTaken);
    expect(await edit("LED_9W", "qa-1")).toEqual(skuTaken);
  });
});
