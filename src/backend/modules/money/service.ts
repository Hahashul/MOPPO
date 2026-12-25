import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import type { Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { invalidFrom } from "@/backend/lib/result";
import { runService } from "@/backend/lib/service-run";
import { todayIst } from "@/backend/modules/payments/schema";
import type { StockTx } from "@/backend/modules/stock/service";
import {
  accountInput, activeInput, BEFORE_OPENING, cancelEntryInput, DAY_BOOK_PAGE_SIZE, dayBookInput, entryInput, MoneyRefusal, refuse,
  type AccountOption, type AccountView, type DayBook, type DayBookRow, type EntryResult, type MoneyError, type MoneyOverview, type MoneyResult,
} from "./schema";

// Cash and bank. A balance is never stored: opening balance + money in - money out,
// counting active payments and entries dated on or after the opening date.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db) => Promise<T>) =>
  runService<T, MoneyError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const ZERO = new Decimal(0);
const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const text = (d: Decimal) => d.toString();

/** Every active movement of money, one row per account it touches; `change` is what it does to that account. */
const moves = (co: string, withCancelled = false) => Prisma.sql`
  SELECT "accountId" AS account, 'PAYMENT' AS source, id, "paidOn" AS date, "createdAt" AS at,
         CASE WHEN "isRefund" THEN 'REFUND' WHEN direction = 'RECEIVED' THEN 'RECEIPT' ELSE 'PAYMENT' END AS type,
         number, "contactName" AS party, NULL::text AS category, note,
         CASE WHEN direction = 'RECEIVED' THEN amount ELSE -amount END AS change, status::text = 'CANCELLED' AS cancelled
    FROM "Payment" WHERE "companyId" = ${co} AND (status = 'ACTIVE' OR ${withCancelled}) AND "accountId" IS NOT NULL
  UNION ALL
  SELECT e."accountId", 'ENTRY', e.id, e.date, e."createdAt",
         CASE e.kind WHEN 'IN' THEN 'MONEY_IN' WHEN 'OUT' THEN 'MONEY_OUT' ELSE 'TRANSFER' END,
         NULL, t.name, e.category, e.note, CASE WHEN e.kind = 'IN' THEN e.amount ELSE -e.amount END, e.status::text = 'CANCELLED'
    FROM "MoneyEntry" e LEFT JOIN "MoneyAccount" t ON t.id = e."toAccountId"
    WHERE e."companyId" = ${co} AND (e.status = 'ACTIVE' OR ${withCancelled})
  UNION ALL
  SELECT e."toAccountId", 'ENTRY', e.id, e.date, e."createdAt", 'TRANSFER', NULL, f.name, NULL, e.note, e.amount, e.status::text = 'CANCELLED'
    FROM "MoneyEntry" e JOIN "MoneyAccount" f ON f.id = e."accountId"
    WHERE e."companyId" = ${co} AND (e.status = 'ACTIVE' OR ${withCancelled}) AND e."toAccountId" IS NOT NULL`;

async function balancesOf(tx: StockTx, co: string): Promise<Map<string, Decimal>> {
  const rows = await tx.$queryRaw<{ id: string; balance: Decimal }[]>`
    SELECT a.id, a."openingBalance" + COALESCE(SUM(m.change) FILTER (WHERE a."openingDate" IS NULL OR m.date >= a."openingDate"), 0) AS balance
    FROM "MoneyAccount" a LEFT JOIN (${moves(co)}) m ON m.account = a.id
    WHERE a."companyId" = ${co} GROUP BY a.id`;
  return new Map(rows.map((r) => [r.id, new Decimal(r.balance)]));
}

/** Accounts with their balances (owner/admin). */
export function moneyOverview(ctx: Ctx): Promise<MoneyResult<MoneyOverview>> {
  return run(ctx, "money.read", async (ctx, client) => {
    const [rows, balances, paymentsWithNoAccount] = await Promise.all([
      client.moneyAccount.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "asc" }, { kind: "asc" }, { id: "asc" }] }),
      balancesOf(client, ctx.companyId),
      client.payment.count({ where: { accountId: null, status: "ACTIVE", mode: { not: "SET_OFF" } } }),
    ]);
    const accounts: AccountView[] = rows.map((a) => {
      const balance = balances.get(a.id) ?? ZERO;
      return {
        id: a.id, name: a.name, kind: a.kind, isActive: a.isActive, version: a.version,
        openingBalance: a.openingDate ? text(a.openingBalance) : null, openingDate: a.openingDate ? day(a.openingDate) : null,
        bankName: a.bankName, accountNumber: a.accountNumber, ifsc: a.ifsc, showOnInvoice: a.showOnInvoice,
        balance: text(balance), belowZero: balance.lt(0),
      };
    });
    const total = accounts.filter((a) => a.isActive).reduce((s, a) => s.plus(a.balance), ZERO);
    return { accounts, total: text(total), paymentsWithNoAccount };
  });
}

/** For the account picker on a payment (any member): names only, never balances or bank details. */
export function pickAccounts(ctx: Ctx): Promise<MoneyResult<AccountOption[]>> {
  return run(ctx, "money.pick", (_ctx, client) =>
    client.moneyAccount.findMany({
      where: { isActive: true }, orderBy: [{ createdAt: "asc" }, { kind: "asc" }, { id: "asc" }], select: { id: true, name: true, kind: true },
    }));
}

/** History keeps only the last 4 digits of an account number. */
const audited = (a: { name: string; kind: string; openingBalance: Decimal; openingDate: Date | null; bankName: string | null; accountNumber: string | null; ifsc: string | null; showOnInvoice: boolean }) => ({
  name: a.name, kind: a.kind, openingBalance: a.openingDate ? text(a.openingBalance) : null, openingDate: a.openingDate ? day(a.openingDate) : null,
  bankName: a.bankName, accountLast4: a.accountNumber?.slice(-4) ?? null, ifsc: a.ifsc, showOnInvoice: a.showOnInvoice,
});

/** Adds or changes an account (owner/admin). Marking one "show on invoice" unmarks the others. */
export async function saveAccount(ctx: Ctx, input: unknown): Promise<MoneyResult<{ id: string }>> {
  const p = accountInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.openingDate > todayIst()) return { ok: false, error: refuse.invalid("The opening date can't be in the future.", "openingDate") };

  return run(ctx, "money.write", (ctx, client) =>
    client.$transaction(async (tx) => {
      const co = ctx.companyId;
      const cur = v.id ? await tx.moneyAccount.findFirst({ where: { id: v.id } }) : null;
      if (v.id) {
        if (!cur) throw new MoneyRefusal(refuse.account("id"));
        if (cur.version !== v.version) throw new MoneyRefusal(refuse.stale());
        if (cur.kind !== v.kind) throw new MoneyRefusal(refuse.invalid("An account can't change between cash and bank. Add a new one.", "kind"));
        if (v.showOnInvoice && !cur.isActive) throw new MoneyRefusal(refuse.invalid("Restore this account before showing it on invoices.", "showOnInvoice"));
      }
      const same = await tx.moneyAccount.findFirst({ where: { name: { equals: v.name, mode: "insensitive" } }, select: { id: true } });
      if (same && same.id !== cur?.id) throw new MoneyRefusal(refuse.nameTaken());

      const bank = v.kind === "BANK";
      const data = {
        name: v.name, kind: v.kind, openingBalance: new Decimal(v.openingBalance || 0), openingDate: v.openingDate ? dayDate(v.openingDate) : null,
        bankName: (bank && v.bankName) || null, accountNumber: (bank && v.accountNumber) || null, ifsc: (bank && v.ifsc) || null, showOnInvoice: v.showOnInvoice,
      };
      if (v.showOnInvoice) await tx.moneyAccount.updateMany({ where: { showOnInvoice: true, ...(cur ? { id: { not: cur.id } } : {}) }, data: { showOnInvoice: false } });
      let id = cur?.id;
      if (id) await tx.moneyAccount.updateMany({ where: { id }, data: { ...data, version: { increment: 1 } } });
      else id = (await tx.moneyAccount.create({ data: { ...data, companyId: co } })).id;
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "MoneyAccount", entityId: id, action: cur ? "UPDATE" : "CREATE",
        oldValue: cur ? audited(cur) : undefined, newValue: audited(data),
      });
      return { id };
    }));
}

/** Archives or restores an account (owner/admin). It keeps its balance and history; the last cash or bank account in use stays. */
export async function setAccountActive(ctx: Ctx, input: unknown): Promise<MoneyResult<{ id: string }>> {
  const p = activeInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, active } = p.data;

  return run(ctx, "money.write", (ctx, client) =>
    client.$transaction(async (tx) => {
      const co = ctx.companyId;
      // Every account of the company, so two archives at once can't take the last two of a kind.
      const all = await tx.$queryRaw<{ id: string; kind: "CASH" | "BANK"; isActive: boolean }[]>`
        SELECT id, kind::text AS kind, "isActive" FROM "MoneyAccount" WHERE "companyId" = ${co} ORDER BY id FOR UPDATE`;
      const cur = all.find((a) => a.id === id);
      if (!cur) throw new MoneyRefusal(refuse.account("id"));
      if (cur.isActive === active) return { id };
      if (!active && !all.some((a) => a.id !== id && a.kind === cur.kind && a.isActive)) throw new MoneyRefusal(refuse.lastAccount(cur.kind));
      await tx.moneyAccount.updateMany({ where: { id }, data: { isActive: active, version: { increment: 1 }, ...(active ? {} : { showOnInvoice: false }) } });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "MoneyAccount", entityId: id, action: active ? "RESTORE" : "ARCHIVE" });
      return { id };
    }));
}

/** Money in, money out, or a transfer between two accounts (owner/admin). A balance below zero is warned about, never refused. */
export async function recordEntry(ctx: Ctx, input: unknown): Promise<MoneyResult<EntryResult>> {
  const p = entryInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.date > todayIst()) return { ok: false, error: refuse.invalid("The date can't be in the future.", "date") };

  return run(ctx, "money.write", async (ctx, client) => {
    const co = ctx.companyId;
    const data = {
      kind: v.kind, accountId: v.accountId, toAccountId: v.toAccountId ?? null, amount: new Decimal(v.amount), date: dayDate(v.date),
      category: v.kind === "TRANSFER" ? null : (v.category as string), note: v.note || null,
    };
    const requestKey = `MONEY:${v.requestId}`;
    const saved = await client.$transaction(async (tx) => {
      const done = await tx.moneyEntry.findFirst({ where: { requestKey } });
      if (done) {
        const asked = done.kind === data.kind && done.accountId === data.accountId && done.toAccountId === data.toAccountId &&
          done.amount.eq(data.amount) && day(done.date) === v.date && done.category === data.category && done.note === data.note;
        if (!asked) throw new MoneyRefusal(refuse.keyReused());
        return { id: done.id, replayed: true };
      }
      const ids = [v.accountId, ...(v.toAccountId ? [v.toAccountId] : [])].sort();
      const open = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "MoneyAccount" WHERE "companyId" = ${co} AND id = ANY(${ids}) AND "isActive" ORDER BY id FOR SHARE`;
      for (const [field, id] of [["accountId", v.accountId], ["toAccountId", v.toAccountId]] as const) {
        if (id && !open.some((a) => a.id === id)) throw new MoneyRefusal(refuse.account(field));
      }
      const made = await tx.moneyEntry.create({
        data: { ...data, companyId: co, requestKey, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "MoneyEntry", entityId: made.id, action: "RECORD",
        newValue: { ...data, amount: text(data.amount), date: v.date, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null },
      });
      return { id: made.id, replayed: false };
    });

    const [accounts, balances] = await Promise.all([
      client.moneyAccount.findMany({ where: { id: { in: [v.accountId, v.toAccountId ?? v.accountId] } }, select: { id: true, name: true, openingDate: true } }),
      balancesOf(client, co),
    ]);
    const warnings = accounts.filter((a) => balances.get(a.id)?.lt(0)).map((a) => `${a.name} is now below zero.`);
    if (accounts.some((a) => a.openingDate && data.date < a.openingDate)) warnings.push(BEFORE_OPENING);
    return { ...saved, warnings };
  });
}

/** Cancels an entry (owner/admin). It stays, marked cancelled, and stops counting. */
export async function cancelEntry(ctx: Ctx, input: unknown): Promise<MoneyResult<{ id: string }>> {
  const p = cancelEntryInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, reason } = p.data;

  return run(ctx, "money.write", (ctx, client) =>
    client.$transaction(async (tx) => {
      const co = ctx.companyId;
      const done = await tx.moneyEntry.updateMany({
        where: { id, status: "ACTIVE" }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: reason },
      });
      if (!done.count) throw new MoneyRefusal((await tx.moneyEntry.findFirst({ where: { id }, select: { id: true } })) ? refuse.cancelled() : refuse.entry());
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "MoneyEntry", entityId: id, action: "CANCEL", newValue: { reason } });
      return { id };
    }));
}

/** One account's movements, oldest first, with the balance after each (owner/admin). */
export async function dayBook(ctx: Ctx, input: unknown): Promise<MoneyResult<DayBook>> {
  const p = dayBookInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "money.read", async (ctx, client) => {
    const co = ctx.companyId;
    const account = await client.moneyAccount.findFirst({ where: { id: v.accountId } });
    if (!account) throw new MoneyRefusal(refuse.account());
    const from = v.from ? dayDate(v.from) : null;
    const to = v.to ? dayDate(v.to) : null;
    const counted = Prisma.sql`(${account.openingDate}::date IS NULL OR date >= ${account.openingDate}::date) AND NOT cancelled`;
    const mine = Prisma.sql`(${moves(co, v.includeCancelled)}) m WHERE account = ${account.id}`;
    const within = Prisma.sql`(${from}::date IS NULL OR date >= ${from}::date) AND (${to}::date IS NULL OR date <= ${to}::date)`;

    const [rows, [sums]] = await Promise.all([
      client.$queryRaw<(Omit<DayBookRow, "date" | "moneyIn" | "moneyOut" | "balance"> & { date: Date; change: Decimal; running: Decimal })[]>`
        SELECT * FROM (
          SELECT source, id, date, at, type, number, party, category, note, change, cancelled, ${counted} AS counted,
                 SUM(CASE WHEN ${counted} THEN change ELSE 0 END) OVER (ORDER BY date, at, id) AS running
          FROM ${mine}
        ) b WHERE ${within} ORDER BY date, at, id LIMIT ${DAY_BOOK_PAGE_SIZE} OFFSET ${(v.page - 1) * DAY_BOOK_PAGE_SIZE}`,
      client.$queryRaw<{ n: number; before: Decimal; upto: Decimal }[]>`
        SELECT (COUNT(*) FILTER (WHERE ${within}))::int AS n,
               COALESCE(SUM(change) FILTER (WHERE ${counted} AND date < ${from}::date), 0) AS before,
               COALESCE(SUM(change) FILTER (WHERE ${counted} AND (${to}::date IS NULL OR date <= ${to}::date)), 0) AS upto
        FROM ${mine}`,
    ]);
    const opening = account.openingBalance;
    const [first] = rows;
    // Past the last page: the closing balance of the range.
    const brought = first
      ? opening.plus(first.running).minus(first.counted ? first.change : ZERO)
      : opening.plus(sums.n ? sums.upto : sums.before);
    return {
      account: { id: account.id, name: account.name, kind: account.kind, openingEntered: !!account.openingDate },
      broughtForward: text(brought),
      rows: rows.map((r) => {
        const change = new Decimal(r.change);
        return {
          source: r.source, id: r.id, date: day(r.date), type: r.type, number: r.number, party: r.party, category: r.category, note: r.note,
          moneyIn: change.gt(0) ? text(change) : "0", moneyOut: change.lt(0) ? text(change.neg()) : "0",
          balance: text(opening.plus(r.running)), counted: r.counted, cancelled: r.cancelled,
        };
      }),
      total: sums.n, page: v.page, pageCount: Math.max(1, Math.ceil(sums.n / DAY_BOOK_PAGE_SIZE)),
    };
  });
}
