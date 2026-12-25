import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { canSeeCosts, isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { dueDayOf, isOverdue } from "@/backend/lib/due";
import { invalidFrom } from "@/backend/lib/result";
import { runService } from "@/backend/lib/service-run";
import { creditsOn, dueOf, NOTHING, paymentsOn, settledOn } from "@/backend/modules/payments/due";
import { moneyOf, todayIst } from "@/backend/modules/payments/schema";
import type { StockTx } from "@/backend/modules/stock/service";
import {
  cancelInput,
  listInput,
  OpeningRefusal,
  PAGE_SIZE,
  refuse,
  saveInput,
  updateInput,
  type OpeningDueView,
  type OpeningError,
  type OpeningList,
  type OpeningResult,
  type SaveResult,
} from "./schema";

// Old balances. Every write is owner/admin; staff read only what customers owe.
// Lock order: contact -> opening due (payments take the contact first too).

type Db = ReturnType<typeof db>;
type Direction = "RECEIVED" | "PAID";

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, OpeningError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

type Row = Prisma.OpeningDueGetPayload<{ include: { contact: { select: { name: true } } } }>;
const withContact = { contact: { select: { name: true } } } as const;

async function views(client: StockTx, co: string, role: Role, rows: Row[]): Promise<OpeningDueView[]> {
  const settled = await settledOn(client, co, "OPENING", rows.map((r) => r.id));
  const today = todayIst();
  return rows.map((r) => {
    const s = settled.get(r.id) ?? NOTHING;
    const active = r.status === "ACTIVE";
    const due = active ? dueOf(r.amount, s) : new Prisma.Decimal(0);
    const dueDay = dueDayOf(day(r.billDate), r.dueDate ? day(r.dueDate) : null);
    const free = active && isManager(role) && s.paid.isZero() && s.credited.isZero();
    return {
      id: r.id, version: r.version, contactId: r.contactId, contactName: r.contact.name, direction: r.direction, status: r.status,
      billNo: r.billNo, billDate: day(r.billDate), dueDate: r.dueDate ? day(r.dueDate) : null, dueDay,
      overdue: isOverdue({ dueDay, open: due.gt(0), today }), amount: r.amount.toString(), paid: s.paid.toString(), due: due.toString(),
      cancelReason: r.cancelReason, can: { change: free, cancel: free },
    };
  });
}

/** The contact, held until the transaction ends: two saves for one contact take turns, so the duplicate check can't race. */
async function lockContact(tx: StockTx, co: string, contactId: string, lock: boolean) {
  const [row] = await tx.$queryRaw<{ id: string; name: string; type: string }[]>`
    SELECT id, name, type::text AS type FROM "Contact" WHERE id = ${contactId} AND "companyId" = ${co} ${lock ? Prisma.raw("FOR UPDATE") : Prisma.empty}`;
  return row;
}

type Entry = { billNo: string; billDate: string; dueDate: string; amount: string };

/** What is wrong with one row's own values, or null. */
function problem(v: Entry): string | null {
  if (!moneyOf(v.amount)) return "Enter an amount above 0 with at most 2 decimals.";
  if (v.billDate > todayIst()) return "The bill date can't be in the future.";
  return null;
}

const duplicate = (tx: StockTx, contactId: string, direction: Direction, billNo: string, self?: string) =>
  tx.openingDue.findFirst({
    where: { contactId, direction, status: "ACTIVE", billNo: { equals: billNo, mode: "insensitive" }, ...(self ? { NOT: { id: self } } : {}) },
    select: { id: true },
  });

const data = (v: Entry) => ({ billNo: v.billNo, billDate: dayDate(v.billDate), dueDate: v.dueDate ? dayDate(v.dueDate) : null, amount: moneyOf(v.amount)! });
const snapshot = (r: { billNo: string; billDate: Date; dueDate: Date | null; amount: Prisma.Decimal }) => ({
  billNo: r.billNo, billDate: day(r.billDate), dueDate: r.dueDate ? day(r.dueDate) : null, amount: r.amount.toString(),
});

/**
 * Adds old balances, up to 25 rows, all or none: every bad row is named in `details`.
 * A retry with the same requestId returns the rows it already made. dryRun writes nothing.
 */
export async function saveOpeningDues(ctx: Ctx, input: unknown): Promise<OpeningResult<SaveResult>> {
  const p = saveInput.safeParse(input);
  if (!p.success) {
    const details: Record<string, string> = {};
    for (const i of p.error.issues) if (i.path[0] === "rows" && i.path.length > 1) details[String(i.path[1])] ??= i.message;
    const error = invalidFrom(p.error.issues);
    return { ok: false, error: Object.keys(details).length ? { ...error, details } : error };
  }
  const { rows, direction, requestId, dryRun } = p.data;
  const key = (i: number) => `OPENING_DUE:${requestId}:${i}`;

  return run(ctx, "opening.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const done = await tx.openingDue.findMany({ where: { requestKey: { startsWith: `OPENING_DUE:${requestId}:` } }, include: withContact });
      if (done.length) {
        const made = new Map(done.map((r) => [r.requestKey, r]));
        const same = done.length === rows.length && rows.every((v, i) => {
          const r = made.get(key(i));
          return r?.contactId === v.contactId && r.direction === direction && r.billNo === v.billNo;
        });
        if (!same) throw new OpeningRefusal(refuse.keyReused());
        return { rows: rows.map((_, i) => made.get(key(i))!), replayed: true };
      }
      const contacts = new Map<string, Awaited<ReturnType<typeof lockContact>>>();
      for (const contactId of [...new Set(rows.map((r) => r.contactId))].sort()) contacts.set(contactId, await lockContact(tx, co, contactId, !dryRun));

      const details: Record<string, string> = {};
      let first: OpeningError | null = null;
      const seen = new Set<string>();
      for (const [i, v] of rows.entries()) {
        const bad = (code: OpeningError["code"], message: string) => {
          details[String(i)] = message;
          first ??= { code, message: `Row ${i + 1}: ${message}`, field: `rows.${i}` };
        };
        const contact = contacts.get(v.contactId);
        const wrong = problem(v);
        const twice = `${v.contactId}\n${v.billNo.toLowerCase()}`;
        if (!contact) bad("NOT_FOUND", "Choose a contact from the list.");
        else if (contact.type !== "BOTH" && contact.type !== (direction === "RECEIVED" ? "CUSTOMER" : "SUPPLIER"))
          bad("WRONG_DIRECTION", direction === "RECEIVED" ? "Choose a customer." : "Choose a supplier.");
        else if (wrong) bad("INVALID_INPUT", wrong);
        else if (seen.has(twice) || (await duplicate(tx, v.contactId, direction, v.billNo))) bad("DUPLICATE_BILL", `Bill ${v.billNo} is already entered for ${contact.name}.`);
        seen.add(twice);
      }
      if (first) throw new OpeningRefusal({ ...(first as OpeningError), details });
      if (dryRun) return { rows: [] as Row[], replayed: false };

      const made: Row[] = [];
      for (const [i, v] of rows.entries()) {
        const row = await tx.openingDue.create({
          data: {
            companyId: co, contactId: v.contactId, direction, ...data(v), requestKey: key(i), createdById: ctx.userId,
            source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
          },
          include: withContact,
        });
        await writeAudit(tx, {
          companyId: co, userId: ctx.userId, entity: "OpeningDue", entityId: row.id, action: "CREATE",
          newValue: { ...snapshot(row), direction, contactId: v.contactId },
        });
        made.push(row);
      }
      return { rows: made, replayed: false };
    };
    const out = dryRun ? await work(client) : await client.$transaction(work);
    return { rows: await views(client, co, role, out.rows), replayed: out.replayed };
  });
}

/** The old balance with its contact and itself locked, at this version, active and with no payment on it. */
async function lockFree(tx: StockTx, co: string, id: string, version: number) {
  const first = await tx.openingDue.findFirst({ where: { id }, select: { contactId: true } });
  if (!first) throw new OpeningRefusal(refuse.notFound());
  await lockContact(tx, co, first.contactId, true);
  await tx.$queryRaw`SELECT id FROM "OpeningDue" WHERE id = ${id} AND "companyId" = ${co} FOR UPDATE`;
  const cur = await tx.openingDue.findFirstOrThrow({ where: { id }, include: withContact });
  if (cur.status === "CANCELLED") throw new OpeningRefusal(refuse.cancelled());
  if (cur.version !== version) throw new OpeningRefusal(refuse.stale());
  const payments = await paymentsOn(tx, co, "OPENING", id);
  const settledBy = [...payments.map((x) => x.number), ...(await creditsOn(tx, co, "OPENING", id))];
  if (settledBy.length) throw new OpeningRefusal(refuse.hasPayments(settledBy));
  return cur;
}

/** Changes an old balance's bill number, dates and amount, while no payment is on it. */
export async function updateOpeningDue(ctx: Ctx, input: unknown): Promise<OpeningResult<OpeningDueView>> {
  const p = updateInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  const wrong = problem(v);
  if (wrong) return { ok: false, error: { code: "INVALID_INPUT", message: wrong } };

  return run(ctx, "opening.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const row = await client.$transaction(async (tx) => {
      const cur = await lockFree(tx, co, v.id, v.version);
      if (await duplicate(tx, cur.contactId, cur.direction, v.billNo, cur.id)) {
        throw new OpeningRefusal({ code: "DUPLICATE_BILL", message: `Bill ${v.billNo} is already entered for ${cur.contact.name}.`, field: "billNo" });
      }
      await tx.openingDue.updateMany({ where: { id: cur.id }, data: { ...data(v), version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "OpeningDue", entityId: cur.id, action: "UPDATE", oldValue: snapshot(cur), newValue: snapshot({ ...cur, ...data(v) }),
      });
      return tx.openingDue.findFirstOrThrow({ where: { id: cur.id }, include: withContact });
    });
    return (await views(client, co, role, [row]))[0];
  });
}

/** Cancels an old balance entered by mistake, while no payment is on it. It stays in the list as Cancelled. */
export async function cancelOpeningDue(ctx: Ctx, input: unknown): Promise<OpeningResult<OpeningDueView>> {
  const p = cancelInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "opening.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const row = await client.$transaction(async (tx) => {
      const cur = await lockFree(tx, co, v.id, v.version);
      await tx.openingDue.updateMany({
        where: { id: cur.id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: v.reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "OpeningDue", entityId: cur.id, action: "CANCEL", oldValue: snapshot(cur), newValue: { reason: v.reason },
      });
      return tx.openingDue.findFirstOrThrow({ where: { id: cur.id }, include: withContact });
    });
    return (await views(client, co, role, [row]))[0];
  });
}

/** Old balances, newest bill first, for the contact page and the list above overdue rows. */
export function listOpeningDues(ctx: Ctx, input: unknown = {}): Promise<OpeningResult<OpeningList>> {
  const p = listInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  const f = p.data;
  return run(ctx, "opening.read", async (ctx, client, role) => {
    if (f.direction === "PAID" && !canSeeCosts(role)) throw new OpeningRefusal(refuse.supplierClosed());
    const where: Prisma.OpeningDueWhereInput = {
      ...(f.contactId ? { contactId: f.contactId } : {}),
      ...(f.direction ? { direction: f.direction } : canSeeCosts(role) ? {} : { direction: "RECEIVED" }),
    };
    const [total, rows] = await Promise.all([
      client.openingDue.count({ where }),
      client.openingDue.findMany({ where, include: withContact, orderBy: [{ billDate: "desc" }, { id: "desc" }], skip: (f.page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    ]);
    return {
      rows: await views(client, ctx.companyId, role, rows), total, page: f.page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
      can: { add: isManager(role) },
    };
  });
}
