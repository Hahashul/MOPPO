import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { canSeeCosts, isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText } from "@/backend/lib/filters";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import type { StockTx } from "@/backend/modules/stock/service";
import { dueOf, onAccountOf, openDocuments, settledOn, type DocKind } from "./due";
import {
  allocateInput,
  balanceInput,
  cancelInput,
  idInput,
  invalidFrom,
  keys,
  listPaymentsInput,
  MAX_ALLOCATIONS,
  moneyOf,
  MODES,
  netOf,
  openDocsInput,
  PAYMENT_PAGE_SIZE,
  PaymentRefusal,
  recordInput,
  refuse,
  removeInput,
  SERIES,
  todayIst,
  type AllocationInput,
  type AllocationView,
  type BalanceSide,
  type ContactBalance,
  type Direction,
  type Mode,
  type OpenDocument,
  type OpenDocuments,
  type PaymentChange,
  type PaymentError,
  type PaymentList,
  type PaymentPreview,
  type PaymentResult,
  type PaymentView,
} from "./schema";

// Payments (T10). Every function takes ctx and returns { ok, data } or
// { ok: false, error }. A payment never touches stock or an invoice's total; what
// an invoice or bill still owes ("due") is worked out from the active allocations,
// never stored. Lock order: contact (share) -> invoices or bills (id order) ->
// payment row -> number sequence. Sale and bill cancel and amend lock their own row first.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, PaymentError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const ZERO = new Decimal(0);
const text = (d: Decimal) => d.toString();
const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const unique = <T>(xs: T[]) => [...new Set(xs)];
const lockClause = (lock: boolean, mode: "UPDATE" | "SHARE" = "UPDATE") => (lock ? Prisma.raw(`FOR ${mode}`) : Prisma.empty);
const sum = (xs: Decimal[]) => xs.reduce((a, b) => a.plus(b), ZERO);
const kindOf = (d: Direction): DocKind => (d === "RECEIVED" ? "SALE" : "PURCHASE");

// ---------- Loading and locking ----------

type ContactRow = { id: string; name: string; type: "CUSTOMER" | "SUPPLIER" | "BOTH" };

/** The contact; `share` holds off a delete or type change until the transaction ends. Archived contacts still settle their dues. */
async function loadContact(tx: StockTx, companyId: string, contactId: string, share: boolean): Promise<ContactRow> {
  const [row] = await tx.$queryRaw<ContactRow[]>`
    SELECT id, name, type::text AS type FROM "Contact"
    WHERE id = ${contactId} AND "companyId" = ${companyId} ${lockClause(share, "SHARE")}`;
  if (!row) throw new PaymentRefusal(refuse.contactNotFound());
  return row;
}

const fitsDirection = (c: ContactRow, d: Direction) => c.type === "BOTH" || c.type === (d === "RECEIVED" ? "CUSTOMER" : "SUPPLIER");

type DocRow = { id: string; kind: DocKind; number: string | null; status: string; contactId: string; total: Decimal; date: Date };

/** The invoices (receipt) or bills (payment), and opening dues the same way round, by id; locked in that order, by id, on a real write. */
async function loadDocuments(tx: StockTx, companyId: string, d: Direction, ids: string[], lock: boolean): Promise<Map<string, DocRow>> {
  const rows =
    d === "RECEIVED"
      ? await tx.$queryRaw<DocRow[]>`
          SELECT id, number, status::text AS status, "contactId", total, "invoiceDate" AS date FROM "Sale"
          WHERE "companyId" = ${companyId} AND id = ANY(${ids}) ORDER BY id ${lockClause(lock)}`
      : await tx.$queryRaw<DocRow[]>`
          SELECT id, number, status::text AS status, "supplierId" AS "contactId", total, "billDate" AS date FROM "Purchase"
          WHERE "companyId" = ${companyId} AND id = ANY(${ids}) ORDER BY id ${lockClause(lock)}`;
  const old = await tx.$queryRaw<DocRow[]>`
    SELECT id, "billNo" AS number, status::text AS status, "contactId", amount AS total, "billDate" AS date FROM "OpeningDue"
    WHERE "companyId" = ${companyId} AND direction = ${d}::"PaymentDirection" AND id = ANY(${ids}) ORDER BY id ${lockClause(lock)}`;
  return new Map([...rows.map((r) => ({ ...r, kind: kindOf(d) })), ...old.map((r) => ({ ...r, kind: "OPENING" as const }))].map((r) => [r.id, r]));
}

const isOpen = (d: Direction, doc: DocRow) => doc.status === (doc.kind === "OPENING" ? "ACTIVE" : d === "RECEIVED" ? "ISSUED" : "RECEIVED");

/** What is settled on invoices or bills and opening dues together; their ids never clash. */
const settledFor = async (tx: StockTx, co: string, d: Direction, ids: string[]) =>
  new Map([...(await settledOn(tx, co, kindOf(d), ids)), ...(await settledOn(tx, co, "OPENING", ids))]);

type PaymentRow = Prisma.PaymentGetPayload<{ include: { allocations: true } }>;

/** The payment, with its row locked on a real write: two edits take turns. */
async function lockPayment(tx: StockTx, companyId: string, id: string, lock: boolean): Promise<PaymentRow> {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Payment" WHERE id = ${id} AND "companyId" = ${companyId} ${lockClause(lock)}`;
  const row = hit && (await tx.payment.findFirst({ where: { id }, include: { allocations: true } }));
  if (!row) throw new PaymentRefusal(refuse.notFound());
  return row;
}

const activeOf = (p: PaymentRow) => p.allocations.filter((a) => !a.removedAt);
const docIdOf = (a: { saleId: string | null; purchaseId: string | null; openingDueId: string | null }) => (a.saleId ?? a.purchaseId ?? a.openingDueId) as string;

// ---------- Checking allocations ----------

type Slice = { documentId: string; kind: DocKind; number: string | null; amount: Decimal; dueBefore: Decimal };

/**
 * Checks new allocations against the locked documents: each must exist, belong
 * to the payment's contact, be open and have enough due, and with those the
 * payment already holds they may not add up to more than the payment.
 */
async function checkSlices(
  tx: StockTx, co: string, d: Direction, contactId: string, paymentAmount: Decimal, held: { documentId: string; amount: Decimal }[],
  adds: AllocationInput[], docs: Map<string, DocRow>, paidDate: string
): Promise<Slice[]> {
  const settled = await settledFor(tx, co, d, [...docs.keys()]);
  const seen = new Set(held.map((h) => h.documentId));
  const slices: Slice[] = [];
  adds.forEach((a, i) => {
    const amount = moneyOf(a.amount);
    if (!amount) throw new PaymentRefusal(refuse.amount(`allocations.${i}.amount`));
    if (seen.has(a.documentId)) throw new PaymentRefusal(refuse.duplicate(i));
    seen.add(a.documentId);
    const doc = docs.get(a.documentId);
    if (!doc) throw new PaymentRefusal(refuse.documentNotFound(i, d));
    if (doc.contactId !== contactId) throw new PaymentRefusal(refuse.wrongContact(i, d));
    if (!isOpen(d, doc)) throw new PaymentRefusal(refuse.notOpen(i, doc.number, d));
    if (paidDate < day(doc.date)) throw new PaymentRefusal(refuse.beforeDocument(i, doc.number, day(doc.date), d));
    const due = dueOf(doc.total, settled.get(doc.id));
    if (amount.gt(due)) throw new PaymentRefusal(refuse.overDue(i, doc.number as string, due));
    slices.push({ documentId: doc.id, kind: doc.kind, number: doc.number, amount, dueBefore: due });
  });
  const left = paymentAmount.minus(sum(held.map((h) => h.amount)));
  if (sum(slices.map((s) => s.amount)).gt(left)) throw new PaymentRefusal(refuse.exceeds(left));
  return slices;
}

const previewOf = (amount: Decimal, allocated: Decimal, changes: PaymentPreview["changes"]): PaymentPreview => ({
  allocated: text(allocated), onAccount: text(amount.minus(allocated)), changes,
});

const sliceChanges = (slices: Slice[]): PaymentPreview["changes"] =>
  slices.map((s) => ({ documentId: s.documentId, documentNumber: s.number, amount: text(s.amount), dueBefore: text(s.dueBefore), dueAfter: text(s.dueBefore.minus(s.amount)) }));

// ---------- Reading a payment ----------

/** Staff handle money from customers only. Checked before anything about a payment to a supplier is answered, replays too. */
function seeSupplier(role: Role, direction: Direction) {
  if (direction === "PAID" && !canSeeCosts(role)) throw new PaymentRefusal(refuse.supplierClosed());
}

async function viewOf(client: Db, role: Role, id: string): Promise<PaymentView> {
  const p = await client.payment.findFirst({
    where: { id },
    include: {
      allocations: {
        include: { sale: { select: { number: true, total: true } }, purchase: { select: { number: true, total: true } }, openingDue: { select: { billNo: true, amount: true } } },
      },
    },
  });
  if (!p) throw new PaymentRefusal(refuse.notFound());
  seeSupplier(role, p.direction);
  const settled = await settledFor(client, p.companyId, p.direction, unique(p.allocations.map(docIdOf)));
  const userIds = unique([p.createdById, p.cancelledById, ...p.allocations.map((a) => a.removedById)].filter((u): u is string => !!u));
  const users = await client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const names = new Map(users.map((u) => [u.id, u.name]));
  const by = (userId: string | null) => ({ userId, name: userId ? (names.get(userId) ?? null) : null });

  const active = p.allocations.filter((a) => !a.removedAt);
  const allocated = sum(active.map((a) => a.amount));
  const allocations: AllocationView[] = [...p.allocations]
    .sort((a, b) => Number(!!a.removedAt) - Number(!!b.removedAt) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    .map((a) => {
      const doc = a.openingDue ? { number: a.openingDue.billNo, total: a.openingDue.amount } : ((a.sale ?? a.purchase) as { number: string | null; total: Decimal });
      return {
        id: a.id, documentType: a.openingDue ? "OPENING" : kindOf(p.direction), documentId: docIdOf(a), documentNumber: doc.number, documentTotal: text(doc.total),
        documentDue: text(dueOf(doc.total, settled.get(docIdOf(a)))), amount: text(a.amount), createdAt: a.createdAt.toISOString(),
        removedAt: a.removedAt?.toISOString() ?? null, removedBy: a.removedAt ? by(a.removedById) : null,
      };
    });
  const live = p.status === "ACTIVE";
  return {
    id: p.id, number: p.number, direction: p.direction, status: p.status, version: p.version, contactId: p.contactId, contactName: p.contactName,
    amount: text(p.amount), allocated: text(allocated), onAccount: live ? text(p.amount.minus(allocated)) : "0", mode: p.mode, reference: p.reference,
    paidOn: day(p.paidOn), note: p.note, allocations,
    cancelledAt: p.cancelledAt?.toISOString() ?? null, cancelReason: p.cancelReason, cancelledBy: p.cancelledAt ? by(p.cancelledById) : null,
    createdAt: p.createdAt.toISOString(), createdBy: by(p.createdById), source: p.source, agentId: p.agentId,
    can: { allocate: live && p.amount.gt(allocated), removeAllocation: live && active.length > 0 && isManager(role), cancel: live && isManager(role) },
  };
}

// ---------- Record ----------

/**
 * Records money in (RECEIVED, from a customer) or out (PAID, to a supplier), with
 * optional allocations to open invoices or bills in the same save. A retry with
 * the same `requestId` returns the payment it already made. The number is taken
 * last, so a refused save leaves no gap. `dryRun` checks everything and writes nothing.
 */
export async function recordPayment(ctx: Ctx, input: unknown): Promise<PaymentResult<PaymentChange>> {
  const p = recordInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  const amount = moneyOf(v.amount);
  if (!amount) return { ok: false, error: refuse.amount() };
  if (!(MODES as readonly string[]).includes(v.mode)) return { ok: false, error: refuse.mode() };
  if (v.paidOn > todayIst()) return { ok: false, error: refuse.future() };
  if (v.allocations.length > MAX_ALLOCATIONS) return { ok: false, error: refuse.tooMany() };

  return run(ctx, "payment.record", async (ctx, client, role) => {
    const co = ctx.companyId;
    seeSupplier(role, v.direction);
    if (v.dryRun) {
      const { slices } = await checkReceipt(client, co, v, amount, false);
      return { payment: null, preview: previewOf(amount, sum(slices.map((s) => s.amount)), sliceChanges(slices)), replayed: false };
    }

    const saved = await client.$transaction((tx) => writePayment(tx, ctx, keys.newPayment(v.requestId), v, amount));
    return { payment: await viewOf(client, role, saved.id), preview: null, replayed: saved.replayed };
  });
}

type PaymentIn = Pick<ReturnType<typeof recordInput.parse>, "direction" | "contactId" | "mode" | "reference" | "paidOn" | "note" | "allocations">;

/** Loads (and on a real write locks) the contact and documents, and checks the allocations. */
async function checkReceipt(tx: StockTx, co: string, v: PaymentIn, amount: Decimal, lock: boolean) {
  const contact = await loadContact(tx, co, v.contactId, lock);
  if (!fitsDirection(contact, v.direction)) throw new PaymentRefusal(refuse.direction(v.direction));
  const docs = await loadDocuments(tx, co, v.direction, unique(v.allocations.map((a) => a.documentId)), lock);
  const slices = await checkSlices(tx, co, v.direction, contact.id, amount, [], v.allocations, docs, v.paidOn);
  return { contact, slices };
}

/**
 * The write of a new payment inside the caller's transaction: replays by `requestKey`,
 * checks and locks, takes the number last, saves the payment and its allocations and audits it.
 * Recording and "issue and take payment" both use it, so they follow the same rules.
 */
export async function writePayment(tx: StockTx, ctx: Ctx, requestKey: string, v: PaymentIn, amount: Decimal) {
  const co = ctx.companyId;
  // What was asked, in a fixed form: a retry must ask for the same, else the key is being reused.
  const request = JSON.stringify({
    direction: v.direction, contactId: v.contactId, amount: text(amount), mode: v.mode, reference: v.reference || null, paidOn: v.paidOn, note: v.note || null,
    allocations: v.allocations.map((a) => [a.documentId, moneyOf(a.amount)?.toString() ?? a.amount]).sort(),
  });
  const done = await tx.payment.findFirst({ where: { requestKey }, select: { id: true } });
  if (done) {
    const first = await tx.auditLog.findFirst({ where: { entity: "Payment", entityId: done.id, action: "RECORD" }, select: { newValue: true } });
    const was = (first?.newValue as { request?: string } | null)?.request;
    if (was !== undefined && was !== request) throw new PaymentRefusal(refuse.keyReused());
    return { id: done.id, replayed: true };
  }

  const { contact, slices } = await checkReceipt(tx, co, v, amount, true);
  const series = SERIES[v.direction];
  const period = financialYear(dayDate(v.paidOn));
  const number = formatNumber(series.prefix, period, await takeNumber(tx, co, series.docType, period));
  const created = await tx.payment.create({
    data: {
      companyId: co, direction: v.direction, number, contactId: contact.id, contactName: contact.name, amount, mode: v.mode as Mode,
      reference: v.reference || null, paidOn: dayDate(v.paidOn), note: v.note || null, requestKey,
      createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
    },
  });
  await writeSlices(tx, co, created.id, slices, ctx.userId);
  await writeAudit(tx, {
    companyId: co, userId: ctx.userId, entity: "Payment", entityId: created.id, action: "RECORD",
    newValue: {
      number, direction: v.direction, contactId: contact.id, contactName: contact.name, amount: text(amount), mode: v.mode, reference: v.reference || null,
      paidOn: v.paidOn, note: v.note || null, allocations: slices.map((s) => ({ documentId: s.documentId, amount: text(s.amount) })),
      source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null, request,
    },
  });
  return { id: created.id, replayed: false };
}

const writeSlices = (tx: StockTx, co: string, paymentId: string, slices: Slice[], userId: string) =>
  tx.paymentAllocation.createMany({
    data: slices.map((s) => ({
      companyId: co, paymentId, amount: s.amount, createdById: userId,
      ...(s.kind === "SALE" ? { saleId: s.documentId } : s.kind === "PURCHASE" ? { purchaseId: s.documentId } : { openingDueId: s.documentId }),
    })),
  });

// ---------- Allocate, remove, cancel ----------

/** A payment that can still change: cancelled is final, and an old version is STALE. */
function assertEditable(cur: PaymentRow, version: number) {
  if (cur.status === "CANCELLED") throw new PaymentRefusal(refuse.cancelled());
  if (cur.version !== version) throw new PaymentRefusal(refuse.stale());
}

/**
 * Adds allocations to an active payment (any member): what the payment still has
 * on account goes to the chosen open invoices or bills. Nothing is matched automatically.
 */
export async function allocatePayment(ctx: Ctx, input: unknown): Promise<PaymentResult<PaymentChange>> {
  const p = allocateInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.allocations.length > MAX_ALLOCATIONS) return { ok: false, error: refuse.tooMany() };

  return run(ctx, "payment.allocate", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx, lock: boolean) => {
      const first = await lockPayment(tx, co, v.id, false); // its contact and direction never change
      seeSupplier(role, first.direction);
      if (lock) await loadContact(tx, co, first.contactId, true);
      const docs = await loadDocuments(tx, co, first.direction, unique(v.allocations.map((a) => a.documentId)), lock);
      const cur = await lockPayment(tx, co, v.id, lock);
      assertEditable(cur, v.version);
      const held = activeOf(cur).map((a) => ({ documentId: docIdOf(a), amount: a.amount }));
      const slices = await checkSlices(tx, co, cur.direction, cur.contactId, cur.amount, held, v.allocations, docs, day(cur.paidOn));
      return { cur, slices, allocated: sum(held.map((h) => h.amount)).plus(sum(slices.map((s) => s.amount))) };
    };

    if (v.dryRun) {
      const r = await work(client, false);
      return { payment: await viewOf(client, role, v.id), preview: previewOf(r.cur.amount, r.allocated, sliceChanges(r.slices)), replayed: false };
    }
    await client.$transaction(async (tx) => {
      const { cur, slices } = await work(tx, true);
      await writeSlices(tx, co, cur.id, slices, ctx.userId);
      await tx.payment.updateMany({ where: { id: cur.id }, data: { version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Payment", entityId: cur.id, action: "ALLOCATE",
        newValue: { number: cur.number, allocations: slices.map((s) => ({ documentId: s.documentId, amount: text(s.amount) })) },
      });
    });
    return { payment: await viewOf(client, role, v.id), preview: null, replayed: false };
  });
}

/** Takes one allocation off an active payment (owner/admin: it lifts the paid-invoice lock). The row stays, marked removed; the document's due goes up again. */
export async function removeAllocation(ctx: Ctx, input: unknown): Promise<PaymentResult<PaymentChange>> {
  const p = removeInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "payment.unallocate", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx, lock: boolean) => {
      const cur = await lockPayment(tx, co, v.id, lock);
      assertEditable(cur, v.version);
      if (!v.dryRun && v.reason.length < 3) throw new PaymentRefusal(refuse.reason("taking this payment off the document"));
      const a = activeOf(cur).find((x) => x.id === v.allocationId);
      if (!a) throw new PaymentRefusal(refuse.allocationNotFound());
      const doc = (await loadDocuments(tx, co, cur.direction, [docIdOf(a)], false)).get(docIdOf(a)) as DocRow;
      const due = dueOf(doc.total, (await settledFor(tx, co, cur.direction, [doc.id])).get(doc.id));
      return { cur, a, doc, due };
    };

    if (v.dryRun) {
      const { cur, a, doc, due } = await work(client, false);
      const left = sum(activeOf(cur).filter((x) => x.id !== a.id).map((x) => x.amount));
      const change = { documentId: doc.id, documentNumber: doc.number, amount: text(a.amount.neg()), dueBefore: text(due), dueAfter: text(due.plus(a.amount)) };
      return { payment: await viewOf(client, role, v.id), preview: previewOf(cur.amount, left, [change]), replayed: false };
    }
    await client.$transaction(async (tx) => {
      const { cur, a, doc } = await work(tx, true);
      await tx.paymentAllocation.updateMany({ where: { id: a.id }, data: { removedAt: new Date(), removedById: ctx.userId } });
      await tx.payment.updateMany({ where: { id: cur.id }, data: { version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Payment", entityId: cur.id, action: "UNALLOCATE",
        oldValue: { number: cur.number, allocationId: a.id, documentId: doc.id, documentNumber: doc.number, amount: text(a.amount) },
        newValue: { reason: v.reason },
      });
    });
    return { payment: await viewOf(client, role, v.id), preview: null, replayed: false };
  });
}

/**
 * Cancels a payment (owner/admin): all its allocations are taken off and the
 * documents owe again. The payment stays as Cancelled, with its number. A
 * bounced cheque or a wrong entry is cancelled and entered again.
 */
export async function cancelPayment(ctx: Ctx, input: unknown): Promise<PaymentResult<PaymentChange>> {
  const p = cancelInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun, reason } = p.data;

  return run(ctx, "payment.cancel", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx, lock: boolean) => {
      const cur = await lockPayment(tx, co, id, lock);
      assertEditable(cur, p.data.version);
      if (!dryRun && reason.length < 3) throw new PaymentRefusal(refuse.reason());
      return { cur, held: activeOf(cur) };
    };

    if (dryRun) {
      const { cur, held } = await work(client, false);
      const docs = await loadDocuments(client, co, cur.direction, unique(held.map(docIdOf)), false);
      const settled = await settledFor(client, co, cur.direction, [...docs.keys()]);
      const changes = held.map((a) => {
        const doc = docs.get(docIdOf(a)) as DocRow;
        const due = dueOf(doc.total, settled.get(doc.id));
        return { documentId: doc.id, documentNumber: doc.number, amount: text(a.amount.neg()), dueBefore: text(due), dueAfter: text(due.plus(a.amount)) };
      });
      return { payment: await viewOf(client, role, id), preview: previewOf(ZERO, ZERO, changes), replayed: false };
    }
    await client.$transaction(async (tx) => {
      const { cur, held } = await work(tx, true);
      const now = new Date();
      await tx.paymentAllocation.updateMany({ where: { paymentId: cur.id, removedAt: null }, data: { removedAt: now, removedById: ctx.userId } });
      await tx.payment.updateMany({
        where: { id: cur.id },
        data: { status: "CANCELLED", cancelledAt: now, cancelledById: ctx.userId, cancelReason: reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Payment", entityId: cur.id, action: "CANCEL",
        oldValue: { status: "ACTIVE", number: cur.number, amount: text(cur.amount) },
        newValue: { status: "CANCELLED", reason, removed: held.map((a) => ({ documentId: docIdOf(a), amount: text(a.amount) })) },
      });
    });
    return { payment: await viewOf(client, role, id), preview: null, replayed: false };
  });
}

// ---------- Reads ----------

export function getPayment(ctx: Ctx, input: unknown): Promise<PaymentResult<PaymentView>> {
  const p = idInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "payment.read", (_ctx, client, role) => viewOf(client, role, p.data.id));
}

/** What the list's search box matches; global search uses the same. */
export const paymentMatches = (q: string): Prisma.PaymentWhereInput[] => [
  { number: containsText(q) },
  { contactName: containsText(q) },
  { reference: containsText(q) },
];

/** One page of payments, newest first by default; tabs are `direction`, the period is `from` and `to`. */
export function listPayments(ctx: Ctx, input: unknown): Promise<PaymentResult<PaymentList>> {
  const f = listPaymentsInput.parse(input ?? {});
  return run(ctx, "payment.read", async (_ctx, client, role) => {
    const where: Prisma.PaymentWhereInput = {};
    if (f.direction !== "all") {
      seeSupplier(role, f.direction);
      where.direction = f.direction;
    } else if (!canSeeCosts(role)) where.direction = "RECEIVED";
    if (f.status !== "all") where.status = f.status;
    if (f.contactId) where.contactId = f.contactId;
    if (f.from || f.to) where.paidOn = { ...(f.from ? { gte: dayDate(f.from) } : {}), ...(f.to ? { lte: dayDate(f.to) } : {}) };
    if (f.q) where.OR = paymentMatches(f.q);
    const orderBy: Prisma.PaymentOrderByWithRelationInput[] =
      f.sort === "oldest" ? [{ paidOn: "asc" }, { number: "asc" }, { id: "asc" }]
      : f.sort === "amount_desc" ? [{ amount: "desc" }, { id: "desc" }]
      : [{ paidOn: "desc" }, { number: "desc" }, { id: "desc" }];

    const [rows, total] = await Promise.all([
      client.payment.findMany({
        where, orderBy, skip: (f.page - 1) * PAYMENT_PAGE_SIZE, take: PAYMENT_PAGE_SIZE,
        include: { allocations: { where: { removedAt: null }, select: { amount: true } } },
      }),
      client.payment.count({ where }),
    ]);
    return {
      rows: rows.map((r) => {
        const allocated = sum(r.allocations.map((a) => a.amount));
        return {
          id: r.id, number: r.number, direction: r.direction, status: r.status, contactId: r.contactId, contactName: r.contactName, paidOn: day(r.paidOn),
          amount: text(r.amount), allocated: text(allocated), onAccount: r.status === "ACTIVE" ? text(r.amount.minus(allocated)) : "0", mode: r.mode, reference: r.reference,
        };
      }),
      total, page: f.page, pageCount: Math.max(1, Math.ceil(total / PAYMENT_PAGE_SIZE)), can: { cancel: isManager(role) },
    };
  });
}

/** The contact's open invoices (receipt) or bills (payment) that still owe something, oldest first. */
export function listOpenDocuments(ctx: Ctx, input: unknown): Promise<PaymentResult<OpenDocuments>> {
  const p = openDocsInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  const { direction, contactId } = p.data;
  return run(ctx, "payment.read", async (ctx, client, role) => {
    seeSupplier(role, direction);
    const contact = await loadContact(client, ctx.companyId, contactId, false);
    if (!fitsDirection(contact, direction)) throw new PaymentRefusal(refuse.direction(direction));
    const documents: OpenDocument[] = (await openDocuments(client, ctx.companyId, direction, contactId))
      .map((r) => ({
        documentId: r.id, documentType: r.kind, number: r.number, billNo: r.billNo, date: day(r.date),
        total: text(r.total), paid: text(r.paid), credited: text(r.credited), debitNotes: text(r.debits), due: text(dueOf(r.total, { ...r, notes: 0 })),
      }));
    return { contactId, contactName: contact.name, documents };
  });
}

async function sideOf(tx: StockTx, co: string, d: Direction, contactId: string): Promise<BalanceSide> {
  const [rows, onAccounts] = await Promise.all([openDocuments(tx, co, d, contactId), onAccountOf(tx, co, d, contactId)]);
  const { total: onAccount, notes } = onAccounts.get(contactId) ?? { total: ZERO, notes: ZERO };
  const due = sum(rows.map((r) => dueOf(r.total, { ...r, notes: 0 })));
  return { due: text(due), openCount: rows.length, onAccount: text(onAccount), unusedCredit: text(notes), net: text(netOf(due, onAccount)) };
}

/** What a contact owes (receivable) and what we owe them (payable), worked out from the documents and payments, never stored. */
export function contactBalance(ctx: Ctx, input: unknown): Promise<PaymentResult<ContactBalance>> {
  const p = balanceInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "payment.read", async (ctx, client, role) => {
    const co = ctx.companyId;
    const contact = await loadContact(client, co, p.data.contactId, false);
    const [receivable, payable] = await Promise.all([sideOf(client, co, "RECEIVED", contact.id), canSeeCosts(role) ? sideOf(client, co, "PAID", contact.id) : null]);
    return { contactId: contact.id, contactName: contact.name, type: contact.type, receivable, payable };
  });
}
