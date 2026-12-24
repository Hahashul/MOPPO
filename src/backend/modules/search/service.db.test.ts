import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import type { SearchType } from "./schema";
import { search } from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Test data is named QA.

const tag = `qa${Date.now()}`;
const day = new Date("2026-12-01");

async function makeCompany(label: string) {
  const company = await prisma.company.create({ data: { name: `QA search ${label} ${tag}` } });
  const companyId = company.id;
  const member = async (role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-${label}-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId, role } });
    return { companyId, userId: user.id, source: "USER" };
  };
  const owner = await member("OWNER");
  const createdById = owner.userId;
  const kind = await prisma.itemKind.create({ data: { companyId, name: "QA kind" } });
  const unit = await prisma.unit.create({ data: { companyId, name: "QA unit" } });
  const name = `QA ${label} ${tag}`;
  const contact = await prisma.contact.create({ data: { companyId, type: "BOTH", name, phone: `ph-${tag}`, taxId: "QA-SECRET-TAXID", email: "qa-secret@moppo.test" } });
  await prisma.item.create({ data: { companyId, kindId: kind.id, unitId: unit.id, sku: `S-${tag}`, name, costPrice: "777.77" } });
  await prisma.sale.create({ data: { companyId, contactId: contact.id, buyerName: name, invoiceDate: day, total: "118", requestKey: "s", createdById } });
  await prisma.purchase.create({
    data: { companyId, supplierId: contact.id, supplierName: name, billNo: `B-${tag}`, billDate: day, requestKey: "p", createdById },
  });
  for (const [number, direction] of [["RCT", "RECEIVED"], ["PMT", "PAID"]] as const) {
    await prisma.payment.create({
      data: { companyId, direction, number: `${number}-${tag}`, contactId: contact.id, contactName: name, amount: "1", mode: "CASH", paidOn: day, requestKey: number, createdById },
    });
  }
  return { companyId, name, owner, staff: await member("STAFF") };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;

let A: Co;
let B: Co;

beforeAll(async () => {
  [A, B] = [await makeCompany("alpha"), await makeCompany("beta")];
});

async function find(ctx: Ctx, q: string) {
  const r = await search(ctx, q);
  if (!r.ok) throw new Error(r.error.message);
  return r.data.groups;
}
const types = async (ctx: Ctx, q: string): Promise<SearchType[]> => (await find(ctx, q)).map((g) => g.type);

describe("global search", () => {
  it("finds all five kinds in the fixed order, in this company only", async () => {
    const groups = await find(A.owner, tag);
    expect(groups.map((g) => g.type)).toEqual(["contact", "item", "sale", "purchase", "payment"]);
    expect(groups.map((g) => g.rows.length)).toEqual([1, 1, 1, 1, 2]);
    expect(groups[2].rows[0]).toMatchObject({ title: "Draft", detail: A.name, date: "2026-12-01", amount: "118", status: "DRAFT" });
    expect(JSON.stringify(groups)).not.toContain("beta");
    expect(await find(A.owner, B.name)).toEqual([]);
  });

  it("gives staff no bills and no payments to suppliers", async () => {
    const groups = await find(A.staff, tag);
    expect(groups.map((g) => g.type)).toEqual(["contact", "item", "sale", "payment"]);
    expect(groups[3].rows.map((r) => r.title)).toEqual([`RCT-${tag}`]);
    expect(await find(A.staff, `B-${tag}`)).toEqual([]);
    expect(await types(A.owner, `B-${tag}`)).toEqual(["purchase"]);
  });

  it("refuses someone who is not a member", async () => {
    const r = await search({ ...A.owner, companyId: B.companyId }, tag);
    expect(r).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("never sends a phone, email, tax ID or cost, even when the phone matched", async () => {
    const groups = await find(A.owner, `ph-${tag}`);
    expect(groups.map((g) => g.type)).toEqual(["contact"]);
    expect(JSON.stringify(await find(A.owner, tag))).not.toMatch(/ph-|SECRET|secret|777/);
  });

  it("needs two characters, and takes % and _ as plain text", async () => {
    for (const q of ["", "q", "  q ", "x".repeat(101), "%%", "__", "%a"]) expect(await find(A.owner, q)).toEqual([]);
  });

  it("sends five rows and says there are more from the sixth match", async () => {
    const companyId = A.companyId;
    const add = (n: number) => prisma.contact.create({ data: { companyId, type: "CUSTOMER", name: `QA many ${n} ${tag}` } });
    for (let n = 1; n <= 5; n++) await add(n);
    expect((await find(A.owner, "QA many"))[0]).toMatchObject({ more: false });
    await add(6);
    const [group] = await find(A.owner, "QA many");
    expect(group.more).toBe(true);
    expect(group.rows.map((r) => r.title.split(" ")[2])).toEqual(["1", "2", "3", "4", "5"]);
  });
});
