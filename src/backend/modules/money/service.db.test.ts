import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { changePaymentAccount, listPayments, recordPayment, recordRefund, cancelPayment } from "@/backend/modules/payments/service";
import { getSale, issueInvoice, saveSaleDraft } from "@/backend/modules/sales/service";
import { seedMoneyAccounts } from "./accounts";
import { BEFORE_OPENING } from "./schema";
import { cancelEntry, dayBook, moneyOverview, pickAccounts, recordEntry, saveAccount, setAccountActive } from "./service";

// Batch 9: cash and bank. Runs against the Neon test branch only.

const tag = `qa${Date.now()}`;
const today = "2026-12-25";
vi.setSystemTime(new Date("2026-12-25T06:00:00Z"));

function ok<T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
}
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);

let companyId: string;
let owner: Ctx;
let staff: Ctx;
let itemId: string;
let cash: string;
let bank: string;

beforeAll(async () => {
  const company = await prisma.company.create({ data: { name: `QA money ${tag}`, gstRegistration: "REGULAR", taxId: "27AAAAA0000A1Z5", stateCode: "27", addressLine: "1 QA Road", city: "Pune", pincode: "411001" } });
  companyId = company.id;
  const member = async (role: "OWNER" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${role}`, email: `${tag}-mo-${role}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId, role } });
    return { companyId, userId: user.id, source: "USER" };
  };
  owner = await member("OWNER");
  staff = await member("STAFF");
  await prisma.$transaction((tx) => seedMoneyAccounts(tx, companyId));
  const made = ok(await pickAccounts(owner));
  cash = made.find((a) => a.kind === "CASH")!.id;
  bank = made.find((a) => a.kind === "BANK")!.id;
  await prisma.warehouse.create({ data: { companyId, name: "Main Store", isDefault: true } });
  const kindId = (await prisma.itemKind.create({ data: { companyId, name: "Service", tracksStock: false, canBuy: true, canSell: true } })).id;
  const unitId = (await prisma.unit.create({ data: { companyId, name: "Piece", wholeNumbers: true } })).id;
  itemId = (await prisma.item.create({ data: { companyId, kindId, unitId, unit: "Piece", sku: "QA-M-1", name: "QA fitting", hsn: "9405", taxRate: "0", salePrice: "100", costPrice: "0" } })).id;
});

const contact = (type: "CUSTOMER" | "SUPPLIER" = "CUSTOMER") => prisma.contact.create({ data: { companyId, type, taxId: "27AAAAA0000A1Z5", name: `QA ${type} ${tag} ${randomUUID().slice(0, 6)}` } });
const balances = async () => {
  const o = ok(await moneyOverview(owner));
  return [o.accounts.find((a) => a.id === cash)!.balance, o.accounts.find((a) => a.id === bank)!.balance];
};
const pay = (ctx: Ctx, contactId: string, amount: string, mode: string, extra: Record<string, unknown> = {}) =>
  recordPayment(ctx, { requestId: randomUUID(), direction: "RECEIVED", contactId, amount, mode, paidOn: today, ...extra });
const entry = (extra: Record<string, unknown>) => ({ requestId: randomUUID(), kind: "OUT", accountId: cash, amount: "10", date: today, category: "RENT", ...extra });

describe("cash and bank", () => {
  it("moves the right account for each receipt, payment, refund, entry and cancel", async () => {
    const c = await contact();
    const s = await contact("SUPPLIER");
    const received = ok(await pay(staff, c.id, "1000", "CASH")).payment!;
    expect(received.account).toEqual({ id: cash, name: "Cash" });
    expect(await balances()).toEqual(["1000", "0"]);
    const upi = ok(await pay(owner, c.id, "500", "UPI")).payment!;
    expect(await balances()).toEqual(["1000", "500"]);
    ok(await pay(owner, s.id, "200", "BANK_TRANSFER", { direction: "PAID" }));
    expect(await balances()).toEqual(["1000", "300"]);
    // Money back to the customer goes out; money back from the supplier comes in.
    ok(await recordRefund(owner, { requestId: randomUUID(), paymentId: received.id, amount: "100", mode: "CASH", paidOn: today }));
    expect(await balances()).toEqual(["900", "300"]);
    const advance = ok(await pay(owner, s.id, "50", "CASH", { direction: "PAID", accountId: bank })).payment!;
    ok(await recordRefund(owner, { requestId: randomUUID(), paymentId: advance.id, amount: "20", mode: "CASH", paidOn: today }));
    expect(await balances()).toEqual(["920", "250"]);

    const out = entry({});
    const rent = ok(await recordEntry(owner, out));
    expect(ok(await recordEntry(owner, out))).toMatchObject({ id: rent.id, replayed: true });
    expect(code(await recordEntry(owner, { ...out, amount: "11" }))).toBe("KEY_REUSED");
    ok(await recordEntry(owner, entry({ kind: "IN", category: "OWNER", accountId: bank, amount: "5" })));
    const moved = ok(await recordEntry(owner, entry({ kind: "TRANSFER", category: undefined, toAccountId: bank, amount: "300" })));
    expect(await balances()).toEqual(["610", "555"]);
    ok(await cancelEntry(owner, { id: moved.id, reason: "qa wrong" }));
    expect(code(await cancelEntry(owner, { id: moved.id, reason: "qa wrong" }))).toBe("ALREADY_CANCELLED");
    ok(await cancelPayment(owner, { id: upi.id, version: upi.version, reason: "qa bounced" }));
    expect(await balances()).toEqual(["910", "-245"]);

    const over = ok(await recordEntry(owner, entry({ amount: "1000" })));
    expect(over.warnings).toEqual(["Cash is now below zero."]);
    ok(await cancelEntry(owner, { id: over.id, reason: "qa wrong" }));

    const changed = ok(await changePaymentAccount(owner, { id: advance.id, version: advance.version + 1, accountId: cash })).payment!;
    expect(changed.account?.id).toBe(cash);
    expect(await balances()).toEqual(["860", "-195"]);
  });

  it("counts from the opening date, allows an overdraft and continues the day book across pages", async () => {
    const account = ok(await saveAccount(owner, {
      name: "QA Current", kind: "BANK", openingBalance: "-100", openingDate: "2026-12-10", bankName: "QA Bank", accountNumber: "123456789012", ifsc: "qaab0001234", showOnInvoice: true,
    }));
    const c = await contact();
    const before = ok(await pay(owner, c.id, "7", "UPI", { accountId: account.id, paidOn: "2026-12-09" })).payment!;
    expect(before.accountNote).toBe(BEFORE_OPENING);
    ok(await pay(owner, c.id, "40", "UPI", { accountId: account.id, paidOn: "2026-12-10" }));
    const view = ok(await moneyOverview(owner)).accounts.find((a) => a.id === account.id)!;
    expect(view).toMatchObject({ openingBalance: "-100", balance: "-60", belowZero: true, ifsc: "QAAB0001234" });

    const rows = Array.from({ length: 50 }, (_, i) => ({
      companyId, kind: "IN" as const, accountId: account.id, amount: "1", date: new Date("2026-12-11"), category: "OTHER",
      requestKey: `qa-${tag}-${i}`, createdById: owner.userId,
    }));
    await prisma.moneyEntry.createMany({ data: rows });
    const one = ok(await dayBook(owner, { accountId: account.id }));
    expect(one).toMatchObject({ broughtForward: "-100", total: 52, pageCount: 2 });
    expect(one.rows[0]).toMatchObject({ counted: false, moneyIn: "7", balance: "-100" });
    const two = ok(await dayBook(owner, { accountId: account.id, page: 2 }));
    expect(two.broughtForward).toBe(one.rows.at(-1)!.balance);
    expect(two.rows.at(-1)!.balance).toBe("-10");
    expect(ok(await dayBook(owner, { accountId: account.id, from: "2026-12-11" })).broughtForward).toBe("-60");
    expect(ok(await dayBook(owner, { accountId: account.id, from: "2026-12-20" }))).toMatchObject({ broughtForward: "-10", rows: [] });

    // Staff print the invoice, so it carries this account's details and no balance.
    const draft = ok(await saveSaleDraft(staff, { contactId: c.id, invoiceDate: today, lines: [{ itemId, quantity: "1" }], requestId: randomUUID(), note: "" })).sale!;
    expect(ok(await getSale(staff, draft.id)).bank).toEqual({ name: "QA Current", bankName: "QA Bank", accountNumber: "123456789012", ifsc: "QAAB0001234" });
    ok(await issueInvoice(owner, { id: draft.id, version: draft.version, payment: { amount: "100", mode: "UPI", accountId: account.id } }));
    expect(ok(await dayBook(owner, { accountId: account.id, page: 2 })).rows.at(-1)).toMatchObject({ type: "RECEIPT", balance: "90" });
    const history = await prisma.auditLog.findMany({ where: { companyId, entity: "MoneyAccount" } });
    expect(JSON.stringify(history)).not.toContain("123456789012");
  });

  it("lists cancelled rows only when asked, and they move no balance", async () => {
    const account = ok(await saveAccount(owner, { name: "QA Cancelled", kind: "BANK", openingBalance: "0", openingDate: "2026-12-01" }));
    const enter = async (amount: string, date: string) =>
      ok(await recordEntry(owner, { kind: "IN", accountId: account.id, amount, date, category: "OTHER", requestId: randomUUID() })).id;
    const gone = await enter("5", "2026-12-02");
    await enter("20", "2026-12-03");
    ok(await cancelEntry(owner, { id: gone, reason: "QA mistake" }));
    const c = await contact();
    const paid = ok(await pay(owner, c.id, "7", "UPI", { accountId: account.id, paidOn: "2026-12-04" })).payment!;
    ok(await cancelPayment(owner, { id: paid.id, version: paid.version, reason: "QA mistake" }));

    expect(ok(await dayBook(owner, { accountId: account.id }))).toMatchObject({ total: 1, rows: [{ balance: "20", cancelled: false }] });
    const all = ok(await dayBook(owner, { accountId: account.id, includeCancelled: true }));
    expect(all.total).toBe(3);
    expect(all.rows.map((r) => [r.moneyIn, r.balance, r.cancelled, r.counted])).toEqual([
      ["5", "0", true, false], ["20", "20", false, true], ["7", "20", true, false],
    ]);
    expect(ok(await dayBook(owner, { accountId: account.id, includeCancelled: true, from: "2026-12-03" })).broughtForward).toBe("0");
    expect(ok(await moneyOverview(owner)).accounts.find((a) => a.id === account.id)!.balance).toBe("20");
  });

  it("keeps one cash and one bank account, names unique, and staff out", async () => {
    expect(code(await saveAccount(owner, { name: "cash", kind: "CASH" }))).toBe("NAME_TAKEN");
    expect(code(await setAccountActive(owner, { id: cash, active: false }))).toBe("LAST_ACCOUNT");
    const spare = ok(await saveAccount(owner, { name: "QA Spare", kind: "CASH" }));
    ok(await setAccountActive(owner, { id: spare.id, active: false }));
    expect(ok(await pickAccounts(staff)).map((a) => Object.keys(a).sort())).toContainEqual(["id", "kind", "name"]);
    expect(ok(await pickAccounts(staff)).some((a) => a.id === spare.id)).toBe(false);
    expect(code(await pay(owner, (await contact()).id, "1", "CASH", { accountId: spare.id }))).toBe("ACCOUNT_NOT_FOUND");
    for (const r of [
      await moneyOverview(staff), await dayBook(staff, { accountId: cash }), await saveAccount(staff, { name: "QA x", kind: "CASH" }),
      await setAccountActive(staff, { id: cash, active: false }), await recordEntry(staff, entry({})), await cancelEntry(staff, { id: "x", reason: "qa no" }),
    ]) expect(code(r)).toBe("FORBIDDEN");
    const lost = ok(await pay(owner, (await contact()).id, "3", "CASH")).payment!;
    await prisma.payment.update({ where: { id: lost.id }, data: { accountId: null } });
    expect(ok(await moneyOverview(owner)).paymentsWithNoAccount).toBe(1);
    expect(ok(await listPayments(owner, { noAccount: "1" })).rows.map((p) => p.id)).toEqual([lost.id]);
  });

  it("migration gives every company two accounts and maps old payments by mode", async () => {
    const old = await prisma.company.create({ data: { name: `QA money old ${tag}` } });
    const c = await prisma.contact.create({ data: { companyId: old.id, type: "CUSTOMER", name: "QA old" } });
    const modes = ["CASH", "BANK_TRANSFER", "UPI", "CHEQUE", "OTHER", "SET_OFF"] as const;
    await prisma.payment.createMany({
      data: modes.map((mode, i) => ({
        companyId: old.id, direction: "RECEIVED" as const, number: `QA-${i}`, contactId: c.id, contactName: "QA", amount: "1", mode,
        status: mode === "UPI" ? ("CANCELLED" as const) : ("ACTIVE" as const), cancelledAt: mode === "UPI" ? new Date() : null, paidOn: new Date("2026-12-01"), requestKey: `qa-old-${i}`, createdById: owner.userId,
      })),
    });
    const sql = readFileSync("prisma/migrations/20261226130000_money_accounts/migration.sql", "utf8").split("-- BACKFILL")[1];
    // Only this company: the same statements, narrowed.
    const [accounts, payments] = sql.split(";").filter((s) => s.trim());
    await prisma.$executeRawUnsafe(accounts.replace("ON CONFLICT", `WHERE c."id" = '${old.id}' ON CONFLICT`));
    await prisma.$executeRawUnsafe(`${payments} AND p."companyId" = '${old.id}'`);
    const after = await prisma.payment.findMany({ where: { companyId: old.id }, include: { account: true }, orderBy: { number: "asc" } });
    expect(after.map((p) => p.account?.name ?? null)).toEqual(["Cash", "Bank", "Bank", "Bank", "Bank", null]);
  });
});
