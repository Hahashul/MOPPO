import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { getItemLedger, getOnHand, postAdjustment, postStockCount, reverseMovement } from "./service";

// Batch 15: stock count. Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}

let owner: Ctx;
let tape: string;
let glue: string;

beforeAll(async () => {
  const companyId = (await prisma.company.create({ data: { name: `QA count ${tag}` } })).id;
  const user = await prisma.user.create({ data: { name: "QA owner", email: `${tag}-sc@moppo.test`, passwordHash: "x" } });
  await prisma.membership.create({ data: { userId: user.id, companyId, role: "OWNER" } });
  owner = { companyId, userId: user.id, source: "USER" };
  await prisma.warehouse.create({ data: { companyId, name: "QA store", isDefault: true } });
  const kindId = (await prisma.itemKind.create({ data: { companyId, name: "Goods", tracksStock: true } })).id;
  const unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
  const item = async (name: string) => (await prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: name, name } })).id;
  tape = await item("QA tape");
  glue = await item("QA glue");
  ok(await postAdjustment(owner, { itemId: tape, direction: "IN", quantity: "15", note: "QA start", requestId: randomUUID() }));
});

const onHand = async () => ok(await getOnHand(owner, [tape, glue]));

describe("stock count", () => {
  it("refuses a row whose stock moved, saves nothing, then posts the difference once", async () => {
    const rows = [{ itemId: tape, counted: "15", seen: "15" }, { itemId: glue, counted: "4", seen: "0" }];
    ok(await postAdjustment(owner, { itemId: tape, direction: "OUT", quantity: "2", note: "QA sold", requestId: randomUUID() }));
    const stale = await postStockCount(owner, { rows, requestId: randomUUID() });
    expect(stale.ok ? null : [stale.error.code, stale.error.field]).toEqual(["STOCK_CHANGED", "0"]);
    expect(await onHand()).toEqual({ [tape]: "13", [glue]: "0" });

    const input = { rows: [{ itemId: tape, counted: "12", seen: "13" }, { itemId: glue, counted: "0", seen: "0" }], note: "QA shelf", requestId: randomUUID() };
    expect(ok(await postStockCount(owner, input))).toEqual({ changed: 1, matched: 1, replayed: false });
    expect(ok(await postStockCount(owner, input))).toEqual({ changed: 1, matched: 1, replayed: true });
    expect((await onHand())[tape]).toBe("12");

    const [line] = ok(await getItemLedger(owner, { itemId: tape })).lines;
    expect([line.entry, line.quantity, line.note, line.reversible]).toEqual(["COUNT", "-1", "QA shelf", true]);
    ok(await reverseMovement(owner, { movementId: line.id }));
    expect((await onHand())[tape]).toBe("13");
  });

  it("refuses half a piece", async () => {
    const r = await postStockCount(owner, { rows: [{ itemId: glue, counted: "1.5", seen: "0" }], requestId: randomUUID() });
    expect(r.ok ? null : r.error.code).toBe("WHOLE_NUMBER_REQUIRED");
  });
});
