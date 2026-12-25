import { Prisma, type NoteCondition, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { canSeeCosts, isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText } from "@/backend/lib/filters";
import { lineTax } from "@/backend/lib/gst";
import { closedReason, closedUpTo } from "@/backend/lib/gst-lock";
import { GST_STATES } from "@/backend/lib/gstin";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { invalidFrom } from "@/backend/lib/result";
import { runService } from "@/backend/lib/service-run";
import { dueOf, NOTHING, settledOn } from "@/backend/modules/payments/due";
import { todayIst } from "@/backend/modules/payments/schema";
import { lineNoOfKey, MAX_MONEY, wholeNumberMessage } from "@/backend/modules/sales/schema";
import { currentMovements } from "@/backend/modules/sales/service";
import { StockRefusal } from "@/backend/modules/stock/schema";
import { postMovements, type MovementLine, type StockTx } from "@/backend/modules/stock/service";
import {
  cancelNoteInput,
  createNoteInput,
  keys,
  leftPerLine,
  listNotesInput,
  NOTE_PAGE_SIZE,
  NOTE_REF,
  NoteRefusal,
  noteIdInput,
  refuse,
  returnFormInput,
  SERIES,
  shareOf,
  type CancelNoteResult,
  type CreateNoteResult,
  type Left,
  type NoteError,
  type NoteKindText,
  type NoteList,
  type NotePreview,
  type NoteResult,
  type NoteTotals,
  type NoteView,
  type ReturnForm,
} from "./schema";

// Credit and debit notes against an issued invoice. A note never changes the
// invoice: what is due is worked out from notes and allocations (payments/due.ts).
// Lock order: contact (share) -> invoice -> note -> units and items -> number.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

export const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, NoteError>(
    ctx,
    action,
    { busy: { code: "RETRY", message: "Not saved. Try again." }, retry: { code: "RETRY", message: "Not saved. Try again." } },
    work
  );

export const ZERO = new Decimal(0);
export const text = (d: Decimal) => d.toString();
export const day = (d: Date) => d.toISOString().slice(0, 10);
export const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
export const unique = <T>(xs: T[]) => [...new Set(xs)];
export const sum = (xs: Decimal[]) => xs.reduce((a, b) => a.plus(b), ZERO);
export const inr = (d: Decimal) => `₹${d.toNumber().toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const shortDate = (s: string) => dayDate(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const bad = (e: ReturnType<typeof invalidFrom>) => ({ ok: false as const, error: e });

const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;
type SaleRow = Prisma.SaleGetPayload<{ include: typeof withLines }>;
type NoteRowFull = Prisma.NoteGetPayload<{ include: typeof withLines }>;

/** The invoice; on a real write its contact is locked (share) and then the invoice itself. */
async function loadSale(tx: StockTx, co: string, id: string, lock: boolean): Promise<SaleRow> {
  const [hit] = await tx.$queryRaw<{ contactId: string }[]>`SELECT "contactId" FROM "Sale" WHERE id = ${id} AND "companyId" = ${co}`;
  if (!hit) throw refuse("SALE_NOT_FOUND", "That invoice was not found.");
  if (lock) {
    await tx.$queryRaw`SELECT id FROM "Contact" WHERE id = ${hit.contactId} AND "companyId" = ${co} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${id} AND "companyId" = ${co} FOR UPDATE`;
  }
  const sale = await tx.sale.findFirst({ where: { id }, include: withLines });
  if (!sale) throw refuse("SALE_NOT_FOUND", "That invoice was not found.");
  if (sale.contactId !== hit.contactId) throw stale();
  return sale;
}

const stale = () => refuse("STALE", "This invoice changed. Reload to see what is left.");

const activeNotes = (tx: StockTx, saleId: string) => tx.note.findMany({ where: { saleId, status: "ACTIVE" }, include: withLines });

export async function companyOf(tx: StockTx, co: string) {
  const company = await tx.company.findUnique({ where: { id: co } });
  if (!company) throw refuse("NOT_FOUND", "The company was not found.");
  return company;
}

/** Credit notes for a year's invoices stop on 30 November after that financial year. */
const creditDeadline = (invoiceDate: Date) => `${Number(financialYear(invoiceDate).slice(0, 4)) + 1}-11-30`;
const creditClosedMessage = (invoiceDate: Date, today: string) => {
  const last = creditDeadline(invoiceDate);
  return today > last ? `The last day for a credit note on this invoice was ${shortDate(last)}. Ask your accountant.` : null;
};

/** The stock the invoice's current lines took, by invoice line number. Its cost is what a return brings back. */
const soldByLine = async (tx: StockTx, sale: SaleRow) =>
  new Map((await currentMovements(tx, sale)).map((m) => [lineNoOfKey(m.idempotencyKey), m]));

export const unitsOf = async (tx: StockTx, itemIds: string[]) =>
  new Map(
    (await tx.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, unitRelation: { select: { wholeNumbers: true } } } })).map((i) => [
      i.id,
      i.unitRelation.wholeNumbers,
    ])
  );

export function getReturnForm(ctx: Ctx, input: unknown): Promise<NoteResult<ReturnForm>> {
  const p = returnFormInput.safeParse(input);
  if (!p.success) return Promise.resolve(bad(invalidFrom(p.error.issues)));
  return run(ctx, "note.save", async (ctx, client) => {
    const co = ctx.companyId;
    const sale = await loadSale(client, co, p.data.saleId, false);
    if (sale.status !== "ISSUED") throw refuse("NOT_ISSUED", "Only an issued invoice can be returned or corrected.");
    const [notes, sold, company, whole, settled] = await Promise.all([
      activeNotes(client, sale.id),
      soldByLine(client, sale),
      companyOf(client, co),
      unitsOf(client, unique(sale.lines.map((l) => l.itemId))),
      settledOn(client, co, "SALE", [sale.id]),
    ]);
    const left = leftPerLine(sale.lines, notes);
    const today = todayIst();
    const open = dayDate(closedUpTo(company, today));
    open.setUTCDate(open.getUTCDate() + 1);
    const lines = sale.lines.map((l) => {
      const x = left.get(l.lineNo) as Left;
      return {
        lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, wholeNumbers: whole.get(l.itemId) ?? false,
        goods: sold.has(l.lineNo), quantity: text(l.quantity), leftQuantity: text(x.quantity), leftAmount: text(x.taxableAmount),
        leftTotal: text(x.taxableAmount.plus(x.cgst).plus(x.sgst).plus(x.igst)), unitPrice: text(l.unitPrice), taxRate: text(l.taxRate),
      };
    });
    return {
      saleId: sale.id,
      saleVersion: sale.version,
      number: sale.number as string,
      invoiceDate: day(sale.invoiceDate),
      buyerName: sale.buyerName,
      supplyType: sale.supplyType,
      due: text(dueOf(sale.total, settled.get(sale.id))),
      minDate: day(open > sale.invoiceDate ? open : sale.invoiceDate),
      maxDate: today,
      creditClosed: creditClosedMessage(sale.invoiceDate, today),
      nothingToCredit: [...left.values()].every((x) => x.quantity.lte(0) && x.taxableAmount.lte(0)),
      lines,
    };
  });
}

// ---------- Working out the lines ----------

type NewLine = {
  originalLineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: Decimal; unitPrice: Decimal;
  taxRate: Decimal; condition: NoteCondition; taxableAmount: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; lineTotal: Decimal;
  unitCost: Decimal | null;
};

type In = ReturnType<typeof createNoteInput.parse>;

/** Turns what was typed into note lines, taking each from what is left on the invoice line. */
function noteLines(
  v: In, sale: SaleRow, left: Map<number, Left>, sold: Map<number, { unitCost: Decimal | null }>, whole: Map<string, boolean>
): NewLine[] {
  const out: NewLine[] = [];
  const seen = new Set<number>();
  v.lines.forEach((input, i) => {
    const line = sale.lines.find((l) => l.lineNo === input.lineNo);
    const x = left.get(input.lineNo);
    if (!line || !x || seen.has(input.lineNo)) throw refuse("INVALID_INPUT", "Choose each invoice line once.", `lines.${i}.amount`);
    seen.add(input.lineNo);
    const good = new Decimal(input.good || 0);
    const damaged = new Decimal(input.damaged || 0);
    const amount = new Decimal(input.amount || 0);
    const pieces = good.plus(damaged);
    const field = `lines.${i}.${good.gt(0) ? "good" : damaged.gt(0) ? "damaged" : "amount"}`;
    if (pieces.isZero() && amount.isZero()) return;
    if (v.kind === "SALE_DEBIT" && pieces.gt(0)) throw refuse("INVALID_INPUT", "A debit note adds an amount, not pieces.", field);
    if (pieces.gt(0) && amount.gt(0)) throw refuse("INVALID_INPUT", "Enter pieces or an amount on a line, not both.", `lines.${i}.amount`);

    const add = (condition: NoteCondition, quantity: Decimal, taxableAmount: Decimal, tax: { cgst: Decimal; sgst: Decimal; igst: Decimal }) => {
      const lineTotal = taxableAmount.plus(tax.cgst).plus(tax.sgst).plus(tax.igst);
      out.push({
        originalLineNo: line.lineNo, itemId: line.itemId, itemName: line.itemName, hsn: line.hsn, unitName: line.unitName, quantity,
        unitPrice: line.unitPrice, taxRate: line.taxRate, condition, ...tax, taxableAmount, lineTotal,
        unitCost: condition === "GOOD" ? (sold.get(line.lineNo)?.unitCost ?? null) : null,
      });
    };

    if (pieces.gt(0)) {
      if (!sold.has(line.lineNo)) throw refuse("INVALID_INPUT", "No goods went out on this line. Enter an amount instead.", field);
      if (whole.get(line.itemId) && !(good.isInteger() && damaged.isInteger())) throw refuse("WHOLE_NUMBER_REQUIRED", wholeNumberMessage(line.unitName), field);
      if (pieces.gt(x.quantity)) throw refuse("OVER_LEFT", `Only ${text(x.quantity)} left on this invoice.`, field);
      // Each share comes out of what is left, so the one taking the last piece takes the last paise.
      let rest: Left = { ...x };
      for (const [condition, q] of [["GOOD", good], ["DAMAGED", damaged]] as const) {
        if (q.isZero()) continue;
        const took = shareOf(rest, q, rest.quantity);
        add(condition, q, took.taxableAmount, took);
        rest = {
          quantity: rest.quantity.minus(q), taxableAmount: rest.taxableAmount.minus(took.taxableAmount),
          cgst: rest.cgst.minus(took.cgst), sgst: rest.sgst.minus(took.sgst), igst: rest.igst.minus(took.igst),
        };
      }
    } else if (v.kind === "SALE_CREDIT") {
      if (amount.gt(x.taxableAmount)) throw refuse("OVER_LEFT", `Only ${inr(x.taxableAmount)} left to credit on this line.`, field);
      add("NO_GOODS", ZERO, amount, shareOf(x, amount, x.taxableAmount));
    } else {
      const tax = sale.supplyType === "NONE" ? { cgst: ZERO, sgst: ZERO, igst: ZERO } : lineTax(amount, line.taxRate, sale.supplyType);
      add("NO_GOODS", ZERO, amount, tax);
    }
  });
  if (!out.length) {
    const nothing = v.kind === "SALE_CREDIT" && [...left.values()].every((x) => x.quantity.lte(0) && x.taxableAmount.lte(0));
    throw refuse("NOTHING_TO_SAVE", nothing ? "Everything on this invoice is already credited." : "Enter what to correct on at least one line.");
  }
  return out;
}

const sumsOf = (lines: NewLine[]) => ({
  subtotal: sum(lines.map((l) => l.taxableAmount)),
  cgst: sum(lines.map((l) => l.cgst)),
  sgst: sum(lines.map((l) => l.sgst)),
  igst: sum(lines.map((l) => l.igst)),
  total: sum(lines.map((l) => l.lineTotal)),
});

const totalsText = (s: ReturnType<typeof sumsOf>): NoteTotals => ({
  subtotal: text(s.subtotal), cgst: text(s.cgst), sgst: text(s.sgst), igst: text(s.igst), total: text(s.total),
});

const requestOf = (v: In) =>
  JSON.stringify({ saleId: v.saleId, kind: v.kind, date: v.date, reason: v.reason, lines: v.lines.map((l) => [l.lineNo, l.good || "0", l.damaged || "0", l.amount || "0"]) });

/**
 * Makes a credit or debit note (owner/admin). With dryRun: the same checks and
 * figures, no locks or writes, and no reason or requestId needed. A retry with
 * the same requestId returns the note it already made.
 */
export async function createNote(ctx: Ctx, input: unknown): Promise<NoteResult<CreateNoteResult>> {
  const p = createNoteInput.safeParse(input);
  if (!p.success) return bad(invalidFrom(p.error.issues));
  const v = p.data;

  return run(ctx, "note.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    if (!v.dryRun && !v.requestId) throw refuse("INVALID_INPUT", "Send a requestId.", "requestId");

    const work = async (tx: StockTx): Promise<{ id: string | null; preview: NotePreview | null; replayed: boolean }> => {
      const lock = !v.dryRun;
      const sale = await loadSale(tx, co, v.saleId, lock);
      if (lock) {
        // Looked up after the invoice lock, so a double click finds the first one's note.
        const done = await tx.note.findFirst({ where: { requestKey: keys.newNote(v.requestId as string) }, select: { id: true } });
        if (done) {
          const first = await tx.auditLog.findFirst({ where: { entity: "Note", entityId: done.id, action: "CREATE" }, select: { newValue: true } });
          const was = (first?.newValue as { request?: string } | null)?.request;
          if (was !== requestOf(v)) throw refuse("KEY_REUSED", "This form was already saved. Reload and try again.");
          return { id: done.id, preview: null, replayed: true };
        }
      }
      if (sale.status !== "ISSUED") throw refuse("NOT_ISSUED", "Only an issued invoice can be returned or corrected.");
      if (sale.version !== v.saleVersion) throw stale();

      const company = await companyOf(tx, co);
      const today = todayIst();
      if (v.date < day(sale.invoiceDate)) throw refuse("DATE_BEFORE_INVOICE", `Can't be before the invoice date, ${shortDate(day(sale.invoiceDate))}.`, "date");
      if (v.date > today) throw refuse("DATE_IN_FUTURE", "The date can't be in the future.", "date");
      const closed = closedReason(company, v.date, today);
      if (closed) throw refuse("MONTH_CLOSED", `${closed} Use a later date.`, "date");
      if (v.kind === "SALE_CREDIT") {
        const late = creditClosedMessage(sale.invoiceDate, v.date);
        if (late) throw refuse("TOO_LATE", late, "date");
      }
      if (!v.dryRun && v.reason.length < 3) throw refuse("REASON_REQUIRED", "Say why, in at least 3 characters.", "reason");

      const [notes, sold, whole, settledMap, contact] = await Promise.all([
        activeNotes(tx, sale.id),
        soldByLine(tx, sale),
        unitsOf(tx, unique(sale.lines.map((l) => l.itemId))),
        settledOn(tx, co, "SALE", [sale.id]),
        tx.contact.findFirst({ where: { id: sale.contactId }, select: { address: true } }),
      ]);
      const lines = noteLines(v, sale, leftPerLine(sale.lines, notes), sold, whole);
      const totals = sumsOf(lines);
      if (totals.total.gt(MAX_MONEY) || totals.subtotal.gt(MAX_MONEY)) throw refuse("INVALID_INPUT", "That amount is too large.");
      const settled = settledMap.get(sale.id) ?? NOTHING;
      const dueBefore = dueOf(sale.total, settled);
      const credit = v.kind === "SALE_CREDIT";
      const used = credit ? Decimal.min(totals.total, dueBefore) : ZERO;
      const dueAfter = dueOf(sale.total, credit ? { ...settled, credited: settled.credited.plus(used) } : { ...settled, debits: settled.debits.plus(totals.total) });

      // Stock: only goods that came back good. The note's id is in each key, so it is made first.
      const id = crypto.randomUUID();
      const moves: MovementLine[] = [];
      const moveLine: number[] = [];
      lines.forEach((l, i) => {
        if (l.condition !== "GOOD") return;
        moveLine.push(l.originalLineNo);
        moves.push({
          itemId: l.itemId, quantity: l.quantity, type: "RETURN_IN", refType: NOTE_REF.NOTE, refId: id,
          idempotencyKey: keys.stock(id, i + 1), note: `Returned by ${sale.buyerName}`, unitCost: l.unitCost,
        });
      });
      await postMovements(tx, ctx, moves, { dryRun: v.dryRun, reversing: true }).catch((e) => {
        if (!(e instanceof StockRefusal)) throw e;
        const at = v.lines.findIndex((l) => l.lineNo === moveLine[e.index]);
        throw refuse("INVALID_INPUT", e.error.message, `lines.${at}.good`);
      });

      if (v.dryRun) {
        const names = new Map<string, { itemId: string; itemName: string; unit: string; quantity: Decimal }>();
        for (const l of lines) {
          if (l.condition !== "GOOD") continue;
          const n = names.get(l.itemId) ?? { itemId: l.itemId, itemName: l.itemName, unit: l.unitName, quantity: ZERO };
          names.set(l.itemId, { ...n, quantity: n.quantity.plus(l.quantity) });
        }
        const preview: NotePreview = {
          lines: lines.map((l) => ({
            lineNo: l.originalLineNo, condition: l.condition as "GOOD" | "DAMAGED" | "NO_GOODS", quantity: text(l.quantity), taxableAmount: text(l.taxableAmount),
            cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), total: text(l.lineTotal),
          })),
          totals: totalsText(totals),
          dueBefore: text(dueBefore),
          dueAfter: text(dueAfter),
          customerCredit: text(credit ? totals.total.minus(used) : ZERO),
          backToStock: [...names.values()].map((n) => ({ ...n, quantity: text(n.quantity) })),
        };
        return { id: null, preview, replayed: false };
      }

      // The number last: its row lock lasts to commit, so numbers have no gaps.
      const series = SERIES[v.kind];
      const period = financialYear(dayDate(v.date));
      const number = formatNumber(series.prefix, period, await takeNumber(tx, co, series.docType, period));
      if (number.length > 16) throw refuse("NUMBER_LIMIT", "No more note numbers are left for this year.");
      await tx.note.create({
        data: {
          id, companyId: co, kind: v.kind, number, date: dayDate(v.date), contactId: sale.contactId, saleId: sale.id,
          partyName: sale.buyerName, partyGstin: sale.buyerGstin, partyStateCode: sale.buyerStateCode,
          partyAddress: (contact?.address ?? undefined) as Prisma.InputJsonValue | undefined,
          companyGstin: sale.companyGstin, companyStateCode: sale.companyStateCode, companyGstRegistration: sale.companyGstRegistration,
          supplyType: sale.supplyType, ...totals, reason: v.reason, requestKey: keys.newNote(v.requestId as string),
          createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
        },
      });
      await tx.noteLine.createMany({ data: lines.map((l, i) => ({ ...l, companyId: co, noteId: id, lineNo: i + 1 })) });
      if (used.gt(0)) await tx.paymentAllocation.create({ data: { companyId: co, noteId: id, saleId: sale.id, amount: used, createdById: ctx.userId } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Note", entityId: id, action: "CREATE",
        newValue: {
          kind: v.kind, number, date: v.date, saleId: sale.id, invoiceNumber: sale.number, reason: v.reason, total: text(totals.total),
          lines: lines.map((l) => ({ lineNo: l.originalLineNo, condition: l.condition, quantity: text(l.quantity), taxableAmount: text(l.taxableAmount) })),
          request: requestOf(v),
        },
      });
      return { id, preview: null, replayed: false };
    };

    const done = v.dryRun ? await work(client) : await client.$transaction(work);
    return { note: done.id ? await viewOf(client, role, done.id) : null, preview: done.preview, replayed: done.replayed };
  });
}

// ---------- Cancel ----------

/** Cancels a note (owner/admin): its stock goes back out and its credit comes off the invoice. It keeps its number. */
export async function cancelNote(ctx: Ctx, input: unknown): Promise<NoteResult<CancelNoteResult>> {
  const p = cancelNoteInput.safeParse(input);
  if (!p.success) return bad(invalidFrom(p.error.issues));
  const v = p.data;

  return run(ctx, "note.cancel", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !v.dryRun;
      const found = await tx.note.findFirst({ where: { id: v.id }, select: { saleId: true } });
      if (!found?.saleId) throw refuse("NOT_FOUND", "That note was not found.");
      const sale = await loadSale(tx, co, found.saleId, lock);
      if (lock) await tx.$queryRaw`SELECT id FROM "Note" WHERE id = ${v.id} AND "companyId" = ${co} FOR UPDATE`;
      const note = (await tx.note.findFirst({ where: { id: v.id }, include: withLines })) as NoteRowFull;
      if (note.status === "CANCELLED") return { replayed: true, back: [] as { itemId: string; quantity: Decimal; onHandAfter: string | null }[] };
      if (note.version !== v.version) throw refuse("STALE", "This note changed. Reload and try again.");
      const closed = closedReason(await companyOf(tx, co), day(note.date));
      if (closed) throw refuse("MONTH_CLOSED", closed);
      if (!v.dryRun && v.reason.length < 3) throw refuse("REASON_REQUIRED", "Say why, in at least 3 characters.", "reason");

      const usedElsewhere = await tx.paymentAllocation.count({ where: { noteId: note.id, removedAt: null, OR: [{ saleId: null }, { saleId: { not: sale.id } }] } });
      if (usedElsewhere) throw refuse("CREDIT_USED", "Its credit is already used on another invoice or refunded. Take that off first.");
      if (note.kind === "SALE_DEBIT") {
        const others = (await activeNotes(tx, sale.id)).filter((n) => n.id !== note.id);
        if ([...leftPerLine(sale.lines, others).values()].some((x) => x.taxableAmount.lt(0))) {
          throw refuse("WOULD_OVERPAY", "A credit note already uses this amount. Cancel that credit note first.");
        }
        const s = (await settledOn(tx, co, "SALE", [sale.id])).get(sale.id) ?? NOTHING;
        if (sale.total.plus(s.debits).minus(s.paid).minus(s.credited).minus(note.total).lt(0)) {
          throw refuse("WOULD_OVERPAY", "The invoice would be overpaid. Take a payment off it first.");
        }
      }

      const good = note.lines.filter((l) => l.condition === "GOOD");
      const moves: MovementLine[] = good.map((l) => ({
        itemId: l.itemId, quantity: l.quantity.neg(), type: "RETURN_IN", refType: NOTE_REF.NOTE_CANCEL, refId: note.id,
        idempotencyKey: keys.stockCancel(note.id, l.lineNo), note: `Cancelled ${note.number}`, unitCost: l.unitCost,
      }));
      const posted = await postMovements(tx, ctx, moves, { dryRun: v.dryRun, reversing: true }).catch((e) => {
        if (!(e instanceof StockRefusal)) throw e;
        if (e.error.code === "INSUFFICIENT_STOCK") throw refuse("SOLD_AGAIN", "These goods were sold again, so stock would go below zero.");
        throw refuse("INVALID_INPUT", e.error.message);
      });
      const back = good.map((l, k) => ({ itemId: l.itemId, quantity: l.quantity.neg(), onHandAfter: posted[k]?.onHandAfter ?? null }));
      if (v.dryRun) return { replayed: false, back };

      await tx.paymentAllocation.updateMany({ where: { noteId: note.id, removedAt: null }, data: { removedAt: new Date(), removedById: ctx.userId } });
      await tx.note.updateMany({
        where: { id: note.id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: v.reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Note", entityId: note.id, action: "CANCEL",
        oldValue: { status: "ACTIVE", number: note.number, total: text(note.total) },
        newValue: { status: "CANCELLED", reason: v.reason },
      });
      return { replayed: false, back };
    };

    const done = v.dryRun ? await work(client) : await client.$transaction(work);
    const info = done.back.length
      ? await client.item.findMany({ where: { id: { in: done.back.map((b) => b.itemId) } }, select: { id: true, name: true, unitRelation: { select: { name: true } } } })
      : [];
    const byId = new Map(info.map((i) => [i.id, i]));
    return {
      note: await viewOf(client, role, v.id),
      stock: done.back.map((b) => ({
        itemId: b.itemId, itemName: byId.get(b.itemId)?.name ?? "", unit: byId.get(b.itemId)?.unitRelation.name ?? "",
        quantity: text(b.quantity), onHandAfter: b.onHandAfter,
      })),
      replayed: done.replayed,
    };
  });
}

// ---------- Reads ----------

export const setting = (settings: unknown, key: string): string | null => {
  const v = (settings as Record<string, unknown> | null)?.[key];
  return typeof v === "string" && v ? v : null;
};
export const stateName = (code: string | null) => (code ? (GST_STATES[code] ?? null) : null);

async function viewOf(client: Db, role: Role, id: string): Promise<NoteView> {
  const n = await client.note.findFirst({ where: { id }, include: { ...withLines, sale: true, allocations: { where: { removedAt: null } } } });
  if (!n?.sale) throw refuse("NOT_FOUND", "That note was not found.");
  const sale = n.sale;
  const otherIds = unique(n.allocations.flatMap((a) => (a.saleId && a.saleId !== sale.id ? [a.saleId] : [])));
  const [company, moves, users, others, contact] = await Promise.all([
    companyOf(client, n.companyId),
    client.stockMovement.findMany({ where: { refId: n.id, refType: { in: Object.values(NOTE_REF) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    client.user.findMany({ where: { id: { in: [n.createdById, n.cancelledById].filter((u): u is string => !!u) } }, select: { id: true, name: true } }),
    otherIds.length ? client.sale.findMany({ where: { id: { in: otherIds } }, select: { id: true, number: true } }) : [],
    client.contact.findFirst({ where: { id: n.contactId }, select: { phone: true } }),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const by = (userId: string | null) => ({ userId, name: userId ? (names.get(userId) ?? null) : null });
  const active = n.status === "ACTIVE";
  const costs = canSeeCosts(role);
  const closed = active ? closedReason(company, day(n.date)) : null;
  const used = sum(n.allocations.map((a) => a.amount));
  const numberOf = new Map(others.map((s) => [s.id, s.number as string]));
  return {
    id: n.id,
    kind: n.kind as NoteKindText,
    status: n.status,
    number: n.number,
    version: n.version,
    date: day(n.date),
    reason: n.reason,
    saleId: sale.id,
    invoiceNumber: sale.number as string,
    invoiceDate: day(sale.invoiceDate),
    contactId: n.contactId,
    party: {
      name: n.partyName, gstin: n.partyGstin, stateCode: n.partyStateCode, stateName: stateName(n.partyStateCode),
      address: n.partyAddress as Record<string, string> | null,
      phone: contact?.phone ?? null, // as saved now, for WhatsApp
    },
    seller: {
      name: company.name, gstin: n.companyGstin, stateCode: n.companyStateCode, stateName: stateName(n.companyStateCode),
      registration: n.companyGstRegistration, addressLine: company.addressLine, city: company.city, pincode: company.pincode,
      phone: company.phone, email: company.email, footer: setting(company.settings, "invoiceFooter"),
    },
    supplyType: n.supplyType,
    totals: { subtotal: text(n.subtotal), cgst: text(n.cgst), sgst: text(n.sgst), igst: text(n.igst), total: text(n.total) },
    lines: n.lines.map((l) => ({
      lineNo: l.lineNo, originalLineNo: l.originalLineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName,
      quantity: text(l.quantity), unitPrice: text(l.unitPrice), taxRate: text(l.taxRate), condition: l.condition as "GOOD" | "DAMAGED" | "NO_GOODS",
      taxableAmount: text(l.taxableAmount), cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), total: text(l.lineTotal),
      unitCost: l.unitCost && costs ? text(l.unitCost) : null,
    })),
    usedOnInvoice: text(sum(n.allocations.filter((a) => a.saleId === sale.id).map((a) => a.amount))),
    usedElsewhere: n.allocations
      .filter((a) => a.saleId && a.saleId !== sale.id)
      .map((a) => ({ allocationId: a.id, saleId: a.saleId as string, number: numberOf.get(a.saleId as string) ?? "", amount: text(a.amount) })),
    refunded: text(sum(n.allocations.filter((a) => a.refundId).map((a) => a.amount))),
    unused: text(active && n.kind === "SALE_CREDIT" ? n.total.minus(used) : ZERO),
    stock: moves.map((m) => {
      const line = n.lines.find((l) => l.lineNo === lineNoOfKey(m.idempotencyKey));
      return { itemId: m.itemId, itemName: line?.itemName ?? "", unit: line?.unitName ?? "", quantity: text(m.quantity), createdAt: m.createdAt.toISOString() };
    }),
    history: [
      { event: "CREATED" as const, at: n.createdAt.toISOString(), by: by(n.createdById) },
      ...(n.cancelledAt ? [{ event: "CANCELLED" as const, at: n.cancelledAt.toISOString(), by: by(n.cancelledById) }] : []),
    ],
    createdBy: by(n.createdById),
    source: n.source,
    agentId: n.agentId,
    cancelReason: n.cancelReason,
    closed,
    ewayBill: { number: n.ewayBillNo, date: n.ewayBillDate },
    can: { cancel: active && !closed && isManager(role) },
  };
}

export function getNote(ctx: Ctx, input: unknown): Promise<NoteResult<NoteView>> {
  const p = noteIdInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: new NoteRefusal({ code: "NOT_FOUND", message: "That note was not found." }).error });
  return run(ctx, "note.read", (_ctx, client, role) => viewOf(client, role, p.data.id));
}

/** Notes, 25 per page, newest first. */
export function listNotes(ctx: Ctx, input: unknown): Promise<NoteResult<NoteList>> {
  const f = listNotesInput.parse(input ?? {}); // lenient: bad values fall back to defaults
  return run(ctx, "note.read", async (_ctx, client) => {
    const where: Prisma.NoteWhereInput = {
      kind: f.kind === "all" ? { in: ["SALE_CREDIT", "SALE_DEBIT"] } : f.kind,
      ...(f.contactId ? { contactId: f.contactId } : {}),
      ...(f.from || f.to ? { date: { ...(f.from ? { gte: dayDate(f.from) } : {}), ...(f.to ? { lte: dayDate(f.to) } : {}) } } : {}),
      ...(f.q ? { OR: [{ number: containsText(f.q) }, { partyName: containsText(f.q) }, { sale: { number: containsText(f.q) } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      client.note.findMany({
        where,
        include: { sale: { select: { number: true } }, allocations: { where: { removedAt: null }, select: { amount: true } } },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: (f.page - 1) * NOTE_PAGE_SIZE,
        take: NOTE_PAGE_SIZE,
      }),
      client.note.count({ where }),
    ]);
    return {
      rows: rows.map((n) => ({
        id: n.id, number: n.number, kind: n.kind as NoteKindText, status: n.status, contactId: n.contactId, contactName: n.partyName,
        saleId: n.saleId as string, invoiceNumber: n.sale?.number ?? "", date: day(n.date), total: text(n.total),
        creditLeft: text(n.status === "ACTIVE" && n.kind === "SALE_CREDIT" ? n.total.minus(sum(n.allocations.map((a) => a.amount))) : ZERO),
      })),
      total,
      page: f.page,
      pageCount: Math.max(1, Math.ceil(total / NOTE_PAGE_SIZE)),
    };
  });
}
