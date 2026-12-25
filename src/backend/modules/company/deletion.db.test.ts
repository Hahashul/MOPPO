import { randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cron/wipe/route";
import { signLink } from "@/backend/auth/link";
import { getSession } from "@/backend/auth/session";
import { prisma } from "@/backend/database/db";
import { authorize } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { loginAction, signupAction } from "@/backend/modules/auth/actions";
import { setPassword } from "@/backend/modules/team/service";
import { deleteCompanyAction, getDeletedCompany, restoreCompanyAction } from "./actions";
import { deleteCompany } from "./deletion";
import { wipeCompany } from "./wipe";

// Runs against the Neon test branch only (test/db-setup.ts). Every test makes its own QA companies.

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

beforeEach(() => jar.clear());

const PASSWORD = "qa-pass-1234";
const DAY = 24 * 60 * 60 * 1000;

async function makeCompany() {
  const tag = `qa-${randomUUID()}`;
  const company = await prisma.company.create({ data: { name: `QA delete ${tag}` } });
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const member = async (key: string, role: "OWNER" | "ADMIN" | "STAFF") => {
    const user = await prisma.user.create({ data: { name: `QA ${key}`, email: `${tag}-${key}@moppo.test`, passwordHash } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" as const, email: user.email };
  };
  return { company, owner: await member("owner", "OWNER"), owner2: await member("owner2", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF") };
}
type Co = Awaited<ReturnType<typeof makeCompany>>;
const ctxOf = ({ companyId, userId }: { companyId: string; userId: string }): Ctx => ({ companyId, userId, source: "USER" });

/** One row in every table that carries companyId. */
async function fill({ company, owner }: Co) {
  const companyId = company.id, createdById = owner.userId, day = new Date("2026-12-01");
  const warehouse = await prisma.warehouse.create({ data: { companyId, name: "QA store" } });
  const kind = await prisma.itemKind.create({ data: { companyId, name: "QA kind" } });
  const unit = await prisma.unit.create({ data: { companyId, name: "QA unit" } });
  await prisma.customFieldDefinition.create({ data: { companyId, entity: "ITEM", key: "qa", label: "QA", type: "TEXT" } });
  await prisma.numberSequence.create({ data: { companyId, docType: "QA", period: "2026-27" } });
  const item = await prisma.item.create({ data: { companyId, kindId: kind.id, unitId: unit.id, sku: "QA-1", name: "QA item" } });
  const contact = await prisma.contact.create({ data: { companyId, type: "CUSTOMER", name: "QA contact" } });
  const at = { companyId, itemId: item.id, warehouseId: warehouse.id };
  await prisma.stockMovement.create({ data: { ...at, type: "ADJUSTMENT", quantity: "1" } });
  await prisma.stockBalance.create({ data: { ...at, quantity: "1", lastMovementAt: day } });
  const money = { quantity: "1", taxRate: "0", taxableAmount: "1", lineTotal: "1" };
  const line = { companyId, lineNo: 1, itemId: item.id, itemName: "QA item", unitName: "QA unit" };
  const sale = await prisma.sale.create({ data: { companyId, contactId: contact.id, buyerName: "QA", invoiceDate: day, requestKey: "qa-sale", createdById } });
  await prisma.saleLine.create({ data: { ...line, ...money, saleId: sale.id, unitPrice: "1" } });
  const quote = await prisma.quotation.create({ data: { companyId, number: "QA-1", contactId: contact.id, buyerName: "QA", quoteDate: day, requestKey: "qa-quote", createdById } });
  await prisma.quotationLine.create({ data: { ...line, ...money, quotationId: quote.id, unitPrice: "1" } });
  await prisma.sale.update({ where: { id: sale.id }, data: { quotationId: quote.id } });
  const challan = await prisma.challan.create({ data: { companyId, number: "QA-1", purpose: "SAMPLE", contactId: contact.id, buyerName: "QA", challanDate: day, requestKey: "qa-challan", createdById } });
  await prisma.challanLine.create({ data: { ...line, ...money, challanId: challan.id, unitPrice: "1" } });
  await prisma.sale.update({ where: { id: sale.id }, data: { challanId: challan.id } });
  const purchase = await prisma.purchase.create({
    data: { companyId, supplierId: contact.id, supplierName: "QA", billNo: "QA-1", billDate: day, requestKey: "qa-purchase", createdById },
  });
  const po = await prisma.purchaseOrder.create({ data: { companyId, number: "QA-1", supplierId: contact.id, supplierName: "QA", orderDate: day, requestKey: "qa-po", createdById } });
  const ordered = await prisma.purchaseOrderLine.create({ data: { ...line, ...money, orderId: po.id, rate: "1" } });
  await prisma.purchaseLine.create({ data: { ...line, ...money, purchaseId: purchase.id, rate: "1", orderLineId: ordered.id } });
  const account = await prisma.moneyAccount.create({ data: { companyId, name: "QA cash", kind: "CASH" } });
  await prisma.moneyEntry.create({ data: { companyId, kind: "IN", accountId: account.id, amount: "1", date: day, category: "OTHER", requestKey: "qa-money", createdById } });
  const payment = await prisma.payment.create({
    data: { companyId, accountId: account.id, direction: "RECEIVED", number: "QA-1", contactId: contact.id, contactName: "QA", amount: "1", mode: "CASH", paidOn: day, requestKey: "qa-pay", createdById },
  });
  await prisma.paymentAllocation.create({ data: { companyId, paymentId: payment.id, saleId: sale.id, amount: "1", createdById } });
  const note = await prisma.note.create({
    data: {
      companyId, kind: "SALE_CREDIT", number: "QA-1", date: day, contactId: contact.id, saleId: sale.id, partyName: "QA",
      supplyType: "INTRA", subtotal: "1", total: "1", reason: "QA", requestKey: "qa-note", createdById,
    },
  });
  await prisma.noteLine.create({
    data: { ...line, noteId: note.id, originalLineNo: 1, quantity: "1", unitPrice: "1", taxRate: "0", condition: "GOOD", taxableAmount: "1", lineTotal: "1" },
  });
  await prisma.paymentAllocation.create({ data: { companyId, noteId: note.id, saleId: sale.id, amount: "1", createdById } });
  const old = await prisma.openingDue.create({
    data: { companyId, contactId: contact.id, direction: "RECEIVED", billNo: "QA-1", billDate: day, amount: "1", requestKey: "qa-old", createdById },
  });
  await prisma.paymentAllocation.create({ data: { companyId, paymentId: payment.id, openingDueId: old.id, amount: "1", createdById } });
  const recipe = await prisma.recipe.create({ data: { companyId, outputItemId: item.id, outputQuantity: "1", requestKey: "qa-recipe", createdById } });
  await prisma.recipeLine.create({ data: { companyId, recipeId: recipe.id, lineNo: 1, componentItemId: item.id, quantity: "1" } });
  const order = await prisma.productionOrder.create({
    data: {
      companyId, recipeId: recipe.id, recipeVersion: 1, recipeOutputQuantity: "1", outputItemId: item.id, outputItemName: "QA item",
      outputUnitName: "QA unit", quantity: "1", requestKey: "qa-order", createdById,
    },
  });
  await prisma.productionOrderLine.create({ data: { ...line, orderId: order.id, role: "CONSUME", quantity: "1" } });
  await prisma.productionRun.create({ data: { companyId, orderId: order.id, runNo: 1, goodQuantity: "1", rejectedQuantity: "0", materialCost: "1", date: new Date(), requestKey: "qa-run", createdById } });
  await prisma.auditLog.create({ data: { companyId, entity: "Item", action: "CREATE" } });
}

// Read from the schema, so a new table with companyId is counted (and fails until it is filled and erased).
const tables = Prisma.dmmf.datamodel.models.filter((m) => m.name !== "CompanyWipe" && m.fields.some((f) => f.name === "companyId"));
async function counts(companyId: string) {
  const out: Record<string, number> = {};
  for (const { name } of tables) {
    const model = (prisma as unknown as Record<string, { count: (a: object) => Promise<number> }>)[name[0].toLowerCase() + name.slice(1)];
    out[name] = await model.count({ where: { companyId } });
  }
  return out;
}

async function signIn(email: string, password = PASSWORD) {
  const form = new FormData();
  form.set("email", email);
  form.set("password", password);
  return loginAction(undefined, form).catch((e: Error) => e.message);
}

const age = (companyId: string, days: number) => prisma.company.update({ where: { id: companyId }, data: { deletedAt: new Date(Date.now() - days * DAY) } });
const exists = async (companyId: string) => !!(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }));

describe("signup", () => {
  it("starts the company with a Cash and a Bank account", async () => {
    const tag = `qa-${randomUUID()}`;
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: "QA owner", email: `${tag}@moppo.test`, password: PASSWORD, companyName: `QA signup ${tag}` })) form.set(k, v);
    expect(await signupAction(undefined, form).catch((e: Error) => e.message)).toBe("redirect /dashboard");
    const accounts = await prisma.moneyAccount.findMany({ where: { company: { name: `QA signup ${tag}` } }, orderBy: { kind: "asc" } });
    expect(accounts.map((a) => [a.name, a.kind])).toEqual([["Cash", "CASH"], ["Bank", "BANK"]]);
  });
});

describe("delete and restore", () => {
  it("lets only a person who is an owner delete, with the exact name; delete ends sessions; any owner restores", async () => {
    const a = await makeCompany();
    await fill(a);
    const before = await counts(a.company.id);
    const confirmName = a.company.name;
    for (const ctx of [ctxOf(a.admin), ctxOf(a.staff), { ...ctxOf(a.owner), source: "AGENT" as const, agentId: "moppo" }]) {
      expect(await deleteCompany(ctx, { confirmName })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    }
    expect(await signIn(a.owner.email)).toBe("redirect /dashboard");
    expect(await deleteCompanyAction({ confirmName: confirmName.toUpperCase() })).toMatchObject({ ok: false, error: { code: "NAME_MISMATCH" } });
    expect(await getDeletedCompany()).toBeNull();

    const ownerCookie = [...jar][0];
    const done = await deleteCompanyAction({ confirmName: ` ${confirmName} ` });
    expect(done.ok).toBe(true);
    expect(jar.size).toBe(0);
    jar.set(...ownerCookie); // another browser still holding its cookie
    expect(await getSession()).toBeNull();
    await expect(authorize(ctxOf(a.owner), "company.read")).rejects.toThrow("not a member");

    jar.clear();
    expect(await signIn(a.staff.email)).toEqual({ error: "This company was deleted. Ask its owner if this is a mistake." });
    expect(await signIn(a.admin.email)).toEqual({ error: "This company was deleted. Ask its owner if this is a mistake." });
    expect(await signIn(a.admin.email, "wrong-password")).toEqual({ error: "Wrong email or password." });
    expect(jar.size).toBe(0);
    expect(await getDeletedCompany()).toBeNull();
    expect(await restoreCompanyAction()).toMatchObject({ ok: false });

    const { token } = await signLink({ userId: a.staff.userId, companyId: a.company.id, authVersion: 0 });
    expect(await setPassword({ token, password: "qa-new-pass-1" })).toMatchObject({ ok: false });

    expect(await signIn(a.owner2.email)).toBe("redirect /restore");
    expect(await getDeletedCompany()).toMatchObject({ name: a.company.name, restoreUntil: done.ok ? done.data.restoreUntil : "" });
    expect(await restoreCompanyAction()).toEqual({ ok: true, data: { done: true } });
    expect((await getSession())?.userId).toBe(a.owner2.userId);
    const after = await counts(a.company.id);
    expect(after).toEqual({ ...before, AuditLog: before.AuditLog + 2 }); // DELETE and RESTORE
  });
});

describe("erase", () => {
  it("erases everything of a company deleted over 30 days ago, and nothing else", async () => {
    const [a, b] = [await makeCompany(), await makeCompany()];
    await fill(a);
    await fill(b);
    const other = await counts(b.company.id);
    expect(Object.entries(other).filter(([, n]) => !n)).toEqual([]); // every table is covered
    await prisma.membership.create({ data: { userId: a.admin.userId, companyId: b.company.id, role: "STAFF" } });
    const full = await counts(b.company.id);

    const lines = { where: { companyId: a.company.id } };
    expect(await wipeCompany(a.company.id)).toBe(false); // not deleted
    await expect(prisma.stockMovement.deleteMany(lines)).rejects.toThrow("append-only");
    await age(a.company.id, 29);
    expect(await wipeCompany(a.company.id)).toBe(false);
    await expect(prisma.stockMovement.deleteMany(lines)).rejects.toThrow("append-only");
    await expect(prisma.stockMovement.updateMany({ ...lines, data: { note: "qa" } })).rejects.toThrow("append-only");

    await age(a.company.id, 31);
    await expect(prisma.stockMovement.updateMany({ ...lines, data: { note: "qa" } })).rejects.toThrow("append-only");
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('TRUNCATE "StockMovement"');
        throw new Error("truncate was allowed"); // rolls back
      })
    ).rejects.toThrow("append-only");

    expect(await wipeCompany(a.company.id)).toBe(true);
    expect(await exists(a.company.id)).toBe(false);
    expect(Object.values(await counts(a.company.id)).every((n) => n === 0)).toBe(true);
    const left = await prisma.user.findMany({ where: { id: { in: [a.owner.userId, a.owner2.userId, a.admin.userId, a.staff.userId] } }, select: { id: true } });
    expect(left).toEqual([{ id: a.admin.userId }]); // also in b
    await prisma.user.create({ data: { name: "QA again", email: a.owner.email, passwordHash: "x" } }); // the email is free
    expect(await prisma.companyWipe.findMany({ where: { companyId: a.company.id } })).toHaveLength(1);
    expect(await wipeCompany(a.company.id)).toBe(false);
    expect(await counts(b.company.id)).toEqual(full);
  });

  it("cannot be restored after 30 days", async () => {
    const a = await makeCompany();
    expect(await signIn(a.owner.email)).toBe("redirect /dashboard");
    await age(a.company.id, 31);
    expect(await getDeletedCompany()).toBeNull();
    expect(await restoreCompanyAction()).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await wipeCompany(a.company.id)).toBe(true);
    expect(await restoreCompanyAction()).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("runs from the daily job only with the right secret", async () => {
    const a = await makeCompany();
    await age(a.company.id, 31);
    const call = (auth?: string) => GET(new Request("http://qa/api/cron/wipe", auth ? { headers: { authorization: auth } } : undefined));
    vi.stubEnv("CRON_SECRET", "");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer ")).status).toBe(401);
    const secret = randomBytes(32).toString("hex"); // made for this test only
    vi.stubEnv("CRON_SECRET", secret);
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(await exists(a.company.id)).toBe(true);
    expect((await call(`Bearer ${secret}`)).status).toBe(200);
    expect(await exists(a.company.id)).toBe(false);
    vi.unstubAllEnvs();
  });
});
