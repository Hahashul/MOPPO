import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText } from "@/backend/lib/filters";
import { closedReason, closedUpTo } from "@/backend/lib/gst-lock";
import { perUnit } from "@/backend/lib/money";
import { costBase } from "@/backend/lib/gst";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { invalidFrom } from "@/backend/lib/result";
import { dueOf, NOTHING, settledOn } from "@/backend/modules/payments/due";
import { todayIst } from "@/backend/modules/payments/schema";
import { lineNoOfKey, MAX_MONEY, wholeNumberMessage } from "@/backend/modules/sales/schema";
import { StockRefusal } from "@/backend/modules/stock/schema";
import { getDefaultWarehouse, postMovements, type MovementLine, type StockTx } from "@/backend/modules/stock/service";
import {
  cancelNoteInput,
  createSupplierReturnInput,
  keys,
  leftPerLine,
  listSupplierReturnsInput,
  NOTE_PAGE_SIZE,
  NOTE_REF,
  NoteRefusal,
  noteIdInput,
  refuse,
  SERIES,
  shareOf,
  supplierCreditInput,
  supplierFormInput,
  type CancelSupplierReturnResult,
  type CreateSupplierReturnResult,
  type Left,
  type NoteResult,
  type SupplierReturnForm,
  type SupplierReturnList,
  type SupplierReturnPreview,
  type SupplierReturnView,
} from "./schema";
import { companyOf, day, dayDate, inr, run, setting, shortDate, stateName, sum, text, unique, unitsOf, ZERO } from "./service";

// Supplier returns (SR/...): goods sent back, price corrections, and goods billed
// but not received ("Short", made by receiving a bill). Owner and admin only.
// Lock order: contact (share) -> bill -> note -> units and items -> number.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;
type BillRow = Prisma.PurchaseGetPayload<{ include: typeof withLines }>;
type NoteWithLines = Prisma.NoteGetPayload<{ include: typeof withLines }>;
type Company = Awaited<ReturnType<typeof companyOf>>;

/** The bill; on a real write its supplier is locked (share) and then the bill itself. */
async function loadBill(tx: StockTx, co: string, id: string, lock: boolean): Promise<BillRow> {
  const [hit] = await tx.$queryRaw<{ supplierId: string }[]>`SELECT "supplierId" FROM "Purchase" WHERE id = ${id} AND "companyId" = ${co}`;
  if (!hit) throw refuse("PURCHASE_NOT_FOUND", "That bill was not found.");
  if (lock) {
    await tx.$queryRaw`SELECT id FROM "Contact" WHERE id = ${hit.supplierId} AND "companyId" = ${co} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id} AND "companyId" = ${co} FOR UPDATE`;
  }
  const bill = await tx.purchase.findFirst({ where: { id }, include: withLines });
  if (!bill) throw refuse("PURCHASE_NOT_FOUND", "That bill was not found.");
  return bill;
}

const activeReturns = (tx: StockTx, purchaseId: string) => tx.note.findMany({ where: { purchaseId, status: "ACTIVE" }, include: withLines });

/**
 * The bill lines whose goods are in stock, by line number, with the cost a return takes out. A line "already in
 * the opening stock" has no movement of its own, so its cost is worked out from the bill; the return still takes stock.
 */
async function receivedByLine(tx: StockTx, bill: BillRow) {
  const moved = await tx.stockMovement.findMany({ where: { refType: "PURCHASE", refId: bill.id } });
  return new Map<number, { unitCost: Decimal | null }>([
    ...moved.map((m) => [lineNoOfKey(m.idempotencyKey), m] as const),
    ...bill.lines.filter((l) => l.stockAlreadyCounted).map((l) => {
      const amounts = { taxable: l.taxableAmount, cgst: l.cgst, sgst: l.sgst, igst: l.igst, total: l.lineTotal } as Parameters<typeof costBase>[0];
      return [l.lineNo, { unitCost: perUnit(costBase(amounts, bill.companyGstRegistration!, l.gstNotClaimable), l.quantity, 4) }] as const;
    }),
  ]);
}

/** Pieces of a bill line that can still be sent back: received, less already sent back, and never more than is uncredited. */
function returnable(bill: BillRow, notes: NoteWithLines[], left: Map<number, Left>, lineNo: number): Decimal {
  const line = bill.lines.find((l) => l.lineNo === lineNo)!;
  const sent = sum(notes.flatMap((n) => n.lines.filter((l) => l.originalLineNo === lineNo && l.condition === "GOOD").map((l) => l.quantity)));
  return Decimal.max(Decimal.min((line.receivedQuantity ?? line.quantity).minus(sent), left.get(lineNo)!.quantity), ZERO);
}

// ---------- Working out a return ----------

type BillLine = Left & { lineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; rate: Decimal; taxRate: Decimal };
export type Pick = { lineNo: number; condition: "GOOD" | "SHORT" | "NO_GOODS"; quantity: Decimal; amount: Decimal; unitCost: Decimal | null };

/** Takes each pick from what is left of its line. The return that empties the bill takes its round off too. */
function buildReturn(billLines: BillLine[], billRoundOff: Decimal, notes: NoteWithLines[], picks: Pick[]) {
  const left = leftPerLine(billLines, notes);
  const lines = picks.map((p) => {
    const line = billLines.find((l) => l.lineNo === p.lineNo)!;
    const x = left.get(p.lineNo)!;
    const value = p.condition === "NO_GOODS" ? shareOf(x, p.amount, x.taxableAmount) : shareOf(x, p.quantity, x.quantity);
    left.set(p.lineNo, {
      quantity: x.quantity.minus(p.quantity), taxableAmount: x.taxableAmount.minus(value.taxableAmount),
      cgst: x.cgst.minus(value.cgst), sgst: x.sgst.minus(value.sgst), igst: x.igst.minus(value.igst),
    });
    return {
      originalLineNo: line.lineNo, itemId: line.itemId, itemName: line.itemName, hsn: line.hsn, unitName: line.unitName, quantity: p.quantity,
      unitPrice: line.rate, taxRate: line.taxRate, condition: p.condition, ...value,
      lineTotal: value.taxableAmount.plus(value.cgst).plus(value.sgst).plus(value.igst), unitCost: p.unitCost,
    };
  });
  const emptied = [...left.values()].every((x) => [x.taxableAmount, x.cgst, x.sgst, x.igst].every((v) => v.lte(0)));
  const roundOff = emptied ? billRoundOff.minus(sum(notes.map((n) => n.roundOff))) : ZERO;
  const totals = {
    subtotal: sum(lines.map((l) => l.taxableAmount)),
    cgst: sum(lines.map((l) => l.cgst)),
    sgst: sum(lines.map((l) => l.sgst)),
    igst: sum(lines.map((l) => l.igst)),
    roundOff,
    total: Decimal.max(sum(lines.map((l) => l.lineTotal)).plus(roundOff), ZERO),
  };
  return { lines, totals };
}

type Built = ReturnType<typeof buildReturn>;
const totalsText = (t: Built["totals"]) => ({
  subtotal: text(t.subtotal), cgst: text(t.cgst), sgst: text(t.sgst), igst: text(t.igst), roundOff: text(t.roundOff), total: text(t.total),
});

/** The month a supplier's credit note counts in: its own, or the first open one when that is closed (D11). */
function gstMonthOf(company: Company, date: string): string {
  if (!closedReason(company, date)) return date.slice(0, 7);
  const next = dayDate(closedUpTo(company));
  next.setUTCDate(next.getUTCDate() + 1);
  return day(next).slice(0, 7);
}

function checkSupplierCredit(date: string, billDate: Date) {
  if (date > todayIst()) throw refuse("DATE_IN_FUTURE", "The date can't be in the future.", "supplierNoteDate");
  if (date < day(billDate)) throw refuse("DATE_BEFORE_INVOICE", `Can't be before the bill date, ${shortDate(day(billDate))}.`, "supplierNoteDate");
}

/** Writes the return, takes its credit off the bill, numbers it and records it. */
async function writeReturn(
  tx: StockTx, ctx: Ctx, id: string, bill: { id: string; supplierId: string; number: string | null }, built: Built,
  head: {
    date: string; reason: string; requestKey: string; used: Decimal;
    party: { partyName: string; partyGstin: string | null; partyStateCode: string | null; partyAddress: Prisma.InputJsonValue | undefined };
    company: { companyGstin: string | null; companyStateCode: string | null; companyGstRegistration: "REGULAR" | "COMPOSITION" | "UNREGISTERED" | null };
    supplyType: "INTRA" | "INTER";
    supplierNote: { supplierNoteNo: string; supplierNoteDate: Date; gstMonth: string } | null;
    request?: string;
  }
): Promise<string> {
  const co = ctx.companyId;
  const series = SERIES.PURCHASE_RETURN;
  const period = financialYear(dayDate(head.date));
  const number = formatNumber(series.prefix, period, await takeNumber(tx, co, series.docType, period));
  if (number.length > 16) throw refuse("NUMBER_LIMIT", "No more return numbers are left for this year.");
  await tx.note.create({
    data: {
      id, companyId: co, kind: "PURCHASE_RETURN", number, date: dayDate(head.date), contactId: bill.supplierId, purchaseId: bill.id,
      ...head.party, ...head.company, supplyType: head.supplyType, ...built.totals, reason: head.reason, requestKey: head.requestKey,
      ...head.supplierNote, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
    },
  });
  await tx.noteLine.createMany({ data: built.lines.map((l, i) => ({ ...l, companyId: co, noteId: id, lineNo: i + 1 })) });
  if (head.used.gt(0)) await tx.paymentAllocation.create({ data: { companyId: co, noteId: id, purchaseId: bill.id, amount: head.used, createdById: ctx.userId } });
  await writeAudit(tx, {
    companyId: co, userId: ctx.userId, entity: "Note", entityId: id, action: "CREATE",
    newValue: {
      kind: "PURCHASE_RETURN", number, date: head.date, purchaseId: bill.id, billNumber: bill.number, reason: head.reason, total: text(built.totals.total),
      lines: built.lines.map((l) => ({ lineNo: l.originalLineNo, condition: l.condition, quantity: text(l.quantity), taxableAmount: text(l.taxableAmount) })),
      ...(head.request ? { request: head.request } : {}),
    },
  });
  return number;
}

export const shortKey = (purchaseId: string) => keys.newNote(`SHORT:${purchaseId}`);

/**
 * The "Short" return a receipt makes for goods billed but not received, inside
 * the receive transaction. No stock moves. With dryRun it only works out the value.
 */
export async function shortReturn(
  tx: StockTx,
  ctx: Ctx,
  bill: {
    id: string; supplierId: string; number: string | null; supplierName: string; supplierGstin: string | null; supplierStateCode: string | null;
    supplyType: "INTRA" | "INTER"; roundOff: Decimal; total: Decimal;
    companyGstin: string | null; companyStateCode: string | null; companyGstRegistration: "REGULAR" | "COMPOSITION" | "UNREGISTERED";
    lines: BillLine[];
  },
  short: { lineNo: number; quantity: Decimal }[],
  dryRun: boolean
) {
  const built = buildReturn(bill.lines, bill.roundOff, [], short.map((s) => ({ ...s, condition: "SHORT" as const, amount: ZERO, unitCost: null })));
  const result = { total: text(built.totals.total), youWillOwe: text(Decimal.max(bill.total.minus(built.totals.total), ZERO)) };
  if (dryRun) return { id: null, number: null, ...result };
  const contact = await tx.contact.findFirst({ where: { id: bill.supplierId }, select: { address: true } });
  const id = crypto.randomUUID();
  const number = await writeReturn(tx, ctx, id, bill, built, {
    date: todayIst(), reason: "Short delivery", requestKey: shortKey(bill.id), used: Decimal.min(built.totals.total, bill.total),
    party: {
      partyName: bill.supplierName, partyGstin: bill.supplierGstin, partyStateCode: bill.supplierStateCode,
      partyAddress: (contact?.address ?? undefined) as Prisma.InputJsonValue | undefined,
    },
    company: { companyGstin: bill.companyGstin, companyStateCode: bill.companyStateCode, companyGstRegistration: bill.companyGstRegistration },
    supplyType: bill.supplyType,
    supplierNote: null,
  });
  return { id, number, ...result };
}

// ---------- The form ----------

export function getSupplierReturnForm(ctx: Ctx, input: unknown): Promise<NoteResult<SupplierReturnForm>> {
  const p = supplierFormInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "return.save", async (ctx, client) => {
    const co = ctx.companyId;
    const bill = await loadBill(client, co, p.data.purchaseId, false);
    if (bill.status !== "RECEIVED") throw refuse("NOT_RECEIVED", "Only a received bill can have a return.");
    const itemIds = unique(bill.lines.map((l) => l.itemId));
    const [notes, got, company, whole, settled, warehouse] = await Promise.all([
      activeReturns(client, bill.id),
      receivedByLine(client, bill),
      companyOf(client, co),
      unitsOf(client, itemIds),
      settledOn(client, co, "PURCHASE", [bill.id]),
      getDefaultWarehouse(client),
    ]);
    const balances = warehouse
      ? await client.stockBalance.findMany({ where: { itemId: { in: itemIds }, warehouseId: warehouse.id }, select: { itemId: true, quantity: true } })
      : [];
    const onHand = new Map(balances.map((b) => [b.itemId, b.quantity]));
    const left = leftPerLine(bill.lines, notes);
    const today = todayIst();
    const open = dayDate(closedUpTo(company, today));
    open.setUTCDate(open.getUTCDate() + 1);
    return {
      purchaseId: bill.id,
      purchaseVersion: bill.version,
      number: bill.number as string,
      billNo: bill.billNo,
      billDate: day(bill.billDate),
      supplierName: bill.supplierName,
      supplyType: bill.supplyType,
      due: text(dueOf(bill.total, settled.get(bill.id))),
      minDate: day(open > bill.billDate ? open : bill.billDate),
      maxDate: today,
      lines: bill.lines.map((l) => {
        const x = left.get(l.lineNo)!;
        return {
          lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, wholeNumbers: whole.get(l.itemId) ?? false,
          goods: got.has(l.lineNo), quantity: text(l.quantity), leftOnBill: text(got.has(l.lineNo) ? returnable(bill, notes, left, l.lineNo) : ZERO),
          onHand: text(onHand.get(l.itemId) ?? ZERO), leftAmount: text(x.taxableAmount), leftTotal: text(x.taxableAmount.plus(x.cgst).plus(x.sgst).plus(x.igst)),
          unitPrice: text(l.rate), taxRate: text(l.taxRate),
        };
      }),
    };
  });
}

// ---------- Create ----------

type In = ReturnType<typeof createSupplierReturnInput.parse>;

function picksOf(v: In, bill: BillRow, notes: NoteWithLines[], got: Map<number, { unitCost: Decimal | null }>, whole: Map<string, boolean>): Pick[] {
  const left = leftPerLine(bill.lines, notes);
  const seen = new Set<number>();
  const out: Pick[] = [];
  v.lines.forEach((input, i) => {
    const line = bill.lines.find((l) => l.lineNo === input.lineNo);
    if (!line || seen.has(input.lineNo)) throw refuse("INVALID_INPUT", "Choose each bill line once.", `lines.${i}.amount`);
    seen.add(input.lineNo);
    const quantity = new Decimal(input.quantity || 0);
    const amount = new Decimal(input.amount || 0);
    if (quantity.isZero() && amount.isZero()) return;
    if (quantity.gt(0) && amount.gt(0)) throw refuse("INVALID_INPUT", "Enter pieces or an amount on a line, not both.", `lines.${i}.amount`);
    if (quantity.gt(0)) {
      const field = `lines.${i}.quantity`;
      if (!got.has(line.lineNo)) throw refuse("INVALID_INPUT", "No goods came in on this line. Enter an amount instead.", field);
      if (whole.get(line.itemId) && !quantity.isInteger()) throw refuse("WHOLE_NUMBER_REQUIRED", wholeNumberMessage(line.unitName), field);
      const most = returnable(bill, notes, left, line.lineNo);
      if (quantity.gt(most)) throw refuse("OVER_LEFT", `Only ${text(most)} left on this bill.`, field);
      out.push({ lineNo: line.lineNo, condition: "GOOD", quantity, amount: ZERO, unitCost: got.get(line.lineNo)!.unitCost });
    } else {
      const x = left.get(line.lineNo)!;
      if (amount.gt(x.taxableAmount)) throw refuse("OVER_LEFT", `Only ${inr(x.taxableAmount)} left to credit on this line.`, `lines.${i}.amount`);
      out.push({ lineNo: line.lineNo, condition: "NO_GOODS", quantity: ZERO, amount, unitCost: null });
    }
  });
  if (!out.length) throw refuse("NOTHING_TO_SAVE", "Enter what to send back on at least one line.");
  return out;
}

const requestOf = (v: In) =>
  JSON.stringify({
    purchaseId: v.purchaseId, date: v.date, reason: v.reason, supplierNoteNo: v.supplierNoteNo, supplierNoteDate: v.supplierNoteDate,
    lines: v.lines.map((l) => [l.lineNo, l.quantity || "0", l.amount || "0"]),
  });

/**
 * Sends goods back to a supplier, or records a price correction. With dryRun:
 * the same checks and figures, no locks or writes. A retry with the same
 * requestId returns the return it already made.
 */
export async function createSupplierReturn(ctx: Ctx, input: unknown): Promise<NoteResult<CreateSupplierReturnResult>> {
  const p = createSupplierReturnInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "return.save", async (ctx, client) => {
    const co = ctx.companyId;
    if (!v.dryRun && !v.requestId) throw refuse("INVALID_INPUT", "Send a requestId.", "requestId");

    const work = async (tx: StockTx): Promise<{ id: string | null; preview: SupplierReturnPreview | null; replayed: boolean }> => {
      const lock = !v.dryRun;
      const bill = await loadBill(tx, co, v.purchaseId, lock);
      if (lock) {
        const done = await tx.note.findFirst({ where: { requestKey: keys.newNote(v.requestId as string) }, select: { id: true } });
        if (done) {
          const first = await tx.auditLog.findFirst({ where: { entity: "Note", entityId: done.id, action: "CREATE" }, select: { newValue: true } });
          const was = (first?.newValue as { request?: string } | null)?.request;
          if (was !== requestOf(v)) throw refuse("KEY_REUSED", "This form was already saved. Reload and try again.");
          return { id: done.id, preview: null, replayed: true };
        }
      }
      if (bill.status !== "RECEIVED") throw refuse("NOT_RECEIVED", "Only a received bill can have a return.");
      if (bill.version !== v.purchaseVersion) throw refuse("STALE", "This bill changed. Reload to see what is left.");

      const company = await companyOf(tx, co);
      const today = todayIst();
      if (v.date < day(bill.billDate)) throw refuse("DATE_BEFORE_INVOICE", `Can't be before the bill date, ${shortDate(day(bill.billDate))}.`, "date");
      if (v.date > today) throw refuse("DATE_IN_FUTURE", "The date can't be in the future.", "date");
      const closed = closedReason(company, v.date, today);
      if (closed) throw refuse("MONTH_CLOSED", `${closed} Use a later date.`, "date");
      if (!v.dryRun && v.reason.length < 3) throw refuse("REASON_REQUIRED", "Say why, in at least 3 characters.", "reason");
      if (v.supplierNoteDate) checkSupplierCredit(v.supplierNoteDate, bill.billDate);

      const [notes, got, whole, settledMap, contact] = await Promise.all([
        activeReturns(tx, bill.id),
        receivedByLine(tx, bill),
        unitsOf(tx, unique(bill.lines.map((l) => l.itemId))),
        settledOn(tx, co, "PURCHASE", [bill.id]),
        tx.contact.findFirst({ where: { id: bill.supplierId }, select: { address: true } }),
      ]);
      const picks = picksOf(v, bill, notes, got, whole);
      const built = buildReturn(bill.lines, bill.roundOff, notes, picks);
      if (built.totals.total.gt(MAX_MONEY) || built.totals.subtotal.gt(MAX_MONEY)) throw refuse("INVALID_INPUT", "That amount is too large.");
      const settled = settledMap.get(bill.id) ?? NOTHING;
      const dueBefore = dueOf(bill.total, settled);
      const used = Decimal.min(built.totals.total, dueBefore);

      const id = crypto.randomUUID();
      const moves: MovementLine[] = [];
      const moveLine: number[] = []; // moves[k] takes out bill line moveLine[k]
      built.lines.forEach((l, i) => {
        if (l.condition !== "GOOD") return;
        moveLine.push(l.originalLineNo);
        moves.push({
          itemId: l.itemId, quantity: l.quantity.neg(), type: "RETURN_OUT", refType: NOTE_REF.NOTE, refId: id,
          idempotencyKey: keys.stock(id, i + 1), note: "Sent back to supplier", unitCost: l.unitCost,
        });
      });
      await postMovements(tx, ctx, moves, { dryRun: v.dryRun, reversing: true }).catch((e) => {
        if (!(e instanceof StockRefusal)) throw e;
        const at = v.lines.findIndex((l) => l.lineNo === moveLine[e.index]);
        const have = e.error.details?.onHand;
        if (e.error.code === "INSUFFICIENT_STOCK") throw refuse("INSUFFICIENT_STOCK", `Only ${have ?? "less"} on hand.`, `lines.${at}.quantity`);
        throw refuse("INVALID_INPUT", e.error.message, `lines.${at}.quantity`);
      });

      if (v.dryRun) {
        const out = new Map<string, { itemId: string; itemName: string; unit: string; quantity: Decimal }>();
        for (const l of built.lines) {
          if (l.condition !== "GOOD") continue;
          const n = out.get(l.itemId) ?? { itemId: l.itemId, itemName: l.itemName, unit: l.unitName, quantity: ZERO };
          out.set(l.itemId, { ...n, quantity: n.quantity.plus(l.quantity) });
        }
        const preview: SupplierReturnPreview = {
          lines: built.lines.map((l) => ({
            lineNo: l.originalLineNo, condition: l.condition as "GOOD" | "NO_GOODS", quantity: text(l.quantity), taxableAmount: text(l.taxableAmount),
            cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), total: text(l.lineTotal),
          })),
          totals: totalsText(built.totals),
          dueBefore: text(dueBefore),
          dueAfter: text(dueBefore.minus(used)),
          supplierCredit: text(built.totals.total.minus(used)),
          outOfStock: [...out.values()].map((n) => ({ ...n, quantity: text(n.quantity) })),
        };
        return { id: null, preview, replayed: false };
      }

      await writeReturn(tx, ctx, id, bill, built, {
        date: v.date, reason: v.reason, requestKey: keys.newNote(v.requestId as string), used,
        party: {
          partyName: bill.supplierName, partyGstin: bill.supplierGstin, partyStateCode: bill.supplierStateCode,
          partyAddress: (contact?.address ?? undefined) as Prisma.InputJsonValue | undefined,
        },
        company: { companyGstin: bill.companyGstin, companyStateCode: bill.companyStateCode, companyGstRegistration: bill.companyGstRegistration },
        supplyType: bill.supplyType,
        supplierNote: v.supplierNoteNo
          ? { supplierNoteNo: v.supplierNoteNo, supplierNoteDate: dayDate(v.supplierNoteDate), gstMonth: gstMonthOf(company, v.supplierNoteDate) }
          : null,
        request: requestOf(v),
      });
      return { id, preview: null, replayed: false };
    };

    const done = v.dryRun ? await work(client) : await client.$transaction(work);
    return { note: done.id ? await viewOf(client, done.id) : null, preview: done.preview, replayed: done.replayed };
  });
}

// ---------- The supplier's credit note ----------

const loadReturn = async (tx: StockTx, id: string): Promise<NoteWithLines & { purchaseId: string }> => {
  const note = await tx.note.findFirst({ where: { id, kind: "PURCHASE_RETURN" }, include: withLines });
  if (!note?.purchaseId) throw refuse("NOT_FOUND", "That supplier return was not found.");
  return note as NoteWithLines & { purchaseId: string };
};

/** Records (or corrects, while its GST month is open) the supplier's credit note. It sets the GST month (D11). */
export async function setSupplierCreditNote(ctx: Ctx, input: unknown): Promise<NoteResult<SupplierReturnView>> {
  const p = supplierCreditInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "return.save", async (ctx, client) => {
    const co = ctx.companyId;
    await client.$transaction(async (tx) => {
      const found = await loadReturn(tx, v.id);
      const bill = await loadBill(tx, co, found.purchaseId, true);
      await tx.$queryRaw`SELECT id FROM "Note" WHERE id = ${v.id} AND "companyId" = ${co} FOR UPDATE`;
      const note = await loadReturn(tx, v.id);
      if (note.status === "CANCELLED") throw refuse("ALREADY_CANCELLED", "This return was cancelled.");
      // The same values again: a double click.
      if (note.supplierNoteNo === v.supplierNoteNo && note.supplierNoteDate && day(note.supplierNoteDate) === v.supplierNoteDate) return;
      if (note.version !== v.version) throw refuse("STALE", "This return changed. Reload and try again.");
      const company = await companyOf(tx, co);
      const closed = note.gstMonth && closedReason(company, `${note.gstMonth}-01`);
      if (closed) throw refuse("MONTH_CLOSED", closed);
      checkSupplierCredit(v.supplierNoteDate, bill.billDate);
      const after = { supplierNoteNo: v.supplierNoteNo, gstMonth: gstMonthOf(company, v.supplierNoteDate) };
      await tx.note.updateMany({ where: { id: v.id }, data: { ...after, supplierNoteDate: dayDate(v.supplierNoteDate), version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Note", entityId: v.id, action: "UPDATE",
        oldValue: { supplierNoteNo: note.supplierNoteNo, gstMonth: note.gstMonth }, newValue: { ...after, supplierNoteDate: v.supplierNoteDate },
      });
    });
    return viewOf(client, v.id);
  });
}

// ---------- Cancel ----------

/** Cancels a supplier return: sent-back goods come into stock again and the bill owes again. It keeps its number. */
export async function cancelSupplierReturn(ctx: Ctx, input: unknown): Promise<NoteResult<CancelSupplierReturnResult>> {
  const p = cancelNoteInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "return.save", async (ctx, client) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !v.dryRun;
      const found = await loadReturn(tx, v.id);
      await loadBill(tx, co, found.purchaseId, lock);
      if (lock) await tx.$queryRaw`SELECT id FROM "Note" WHERE id = ${v.id} AND "companyId" = ${co} FOR UPDATE`;
      const note = await loadReturn(tx, v.id);
      const none = [] as { itemId: string; quantity: Decimal; onHandAfter: string | null }[];
      if (note.status === "CANCELLED") return { replayed: true, back: none };
      if (note.version !== v.version) throw refuse("STALE", "This return changed. Reload and try again.");
      // Without the supplier's credit note it is in no GST month, so there is nothing closed to protect.
      const closed = note.gstMonth && closedReason(await companyOf(tx, co), `${note.gstMonth}-01`);
      if (closed) throw refuse("MONTH_CLOSED", closed);
      if (!v.dryRun && v.reason.length < 3) throw refuse("REASON_REQUIRED", "Say why, in at least 3 characters.", "reason");
      const usedElsewhere = await tx.paymentAllocation.count({
        where: { noteId: note.id, removedAt: null, OR: [{ purchaseId: null }, { purchaseId: { not: note.purchaseId } }] },
      });
      if (usedElsewhere) throw refuse("CREDIT_USED", "Its credit is already used on another bill or refunded. Take that off first.");

      const sent = note.lines.filter((l) => l.condition === "GOOD");
      const moves: MovementLine[] = sent.map((l) => ({
        itemId: l.itemId, quantity: l.quantity, type: "RETURN_OUT", refType: NOTE_REF.NOTE_CANCEL, refId: note.id,
        idempotencyKey: keys.stockCancel(note.id, l.lineNo), note: `Cancelled ${note.number}`, unitCost: l.unitCost,
      }));
      const posted = await postMovements(tx, ctx, moves, { dryRun: v.dryRun, reversing: true }).catch((e) => {
        throw e instanceof StockRefusal ? refuse("INVALID_INPUT", e.error.message) : e;
      });
      const back = sent.map((l, k) => ({ itemId: l.itemId, quantity: l.quantity, onHandAfter: posted[k]?.onHandAfter ?? null }));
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
      note: await viewOf(client, v.id),
      stock: done.back.map((b) => ({
        itemId: b.itemId, itemName: byId.get(b.itemId)?.name ?? "", unit: byId.get(b.itemId)?.unitRelation.name ?? "",
        quantity: text(b.quantity), onHandAfter: b.onHandAfter,
      })),
      replayed: done.replayed,
    };
  });
}

// ---------- Reads ----------

async function viewOf(client: Db, id: string): Promise<SupplierReturnView> {
  const n = await client.note.findFirst({
    where: { id, kind: "PURCHASE_RETURN" },
    include: { ...withLines, purchase: true, allocations: { where: { removedAt: null }, include: { purchase: { select: { number: true } } } } },
  });
  if (!n?.purchase) throw refuse("NOT_FOUND", "That supplier return was not found.");
  const bill = n.purchase;
  const [company, moves, users, contact] = await Promise.all([
    companyOf(client, n.companyId),
    client.stockMovement.findMany({ where: { refId: n.id, refType: { in: Object.values(NOTE_REF) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    client.user.findMany({ where: { id: { in: [n.createdById, n.cancelledById].filter((u): u is string => !!u) } }, select: { id: true, name: true } }),
    client.contact.findFirst({ where: { id: n.contactId }, select: { phone: true } }),
  ]);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const by = (userId: string | null) => ({ userId, name: userId ? (names.get(userId) ?? null) : null });
  const active = n.status === "ACTIVE";
  const closed = active && n.gstMonth ? closedReason(company, `${n.gstMonth}-01`) : null;
  return {
    id: n.id,
    status: n.status,
    number: n.number,
    version: n.version,
    date: day(n.date),
    reason: n.reason,
    short: n.lines.every((l) => l.condition === "SHORT"),
    purchaseId: bill.id,
    purchaseNumber: bill.number as string,
    billNo: bill.billNo,
    billDate: day(bill.billDate),
    supplierId: n.contactId,
    party: {
      name: n.partyName, gstin: n.partyGstin, stateCode: n.partyStateCode, stateName: stateName(n.partyStateCode),
      address: n.partyAddress as Record<string, string> | null,
      phone: contact?.phone ?? null,
    },
    seller: {
      name: company.name, gstin: n.companyGstin, stateCode: n.companyStateCode, stateName: stateName(n.companyStateCode),
      registration: n.companyGstRegistration, addressLine: company.addressLine, city: company.city, pincode: company.pincode,
      phone: company.phone, email: company.email, footer: setting(company.settings, "invoiceFooter"),
    },
    supplyType: n.supplyType as "INTRA" | "INTER",
    totals: totalsText(n),
    lines: n.lines.map((l) => ({
      lineNo: l.lineNo, originalLineNo: l.originalLineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName,
      quantity: text(l.quantity), unitPrice: text(l.unitPrice), taxRate: text(l.taxRate), condition: l.condition as "GOOD" | "SHORT" | "NO_GOODS",
      taxableAmount: text(l.taxableAmount), cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), total: text(l.lineTotal),
      unitCost: l.unitCost ? text(l.unitCost) : null,
    })),
    usedOnBill: text(sum(n.allocations.filter((a) => a.purchaseId === bill.id).map((a) => a.amount))),
    usedElsewhere: n.allocations
      .filter((a) => a.purchaseId && a.purchaseId !== bill.id)
      .map((a) => ({ allocationId: a.id, purchaseId: a.purchaseId as string, number: a.purchase?.number ?? "", amount: text(a.amount) })),
    refunded: text(sum(n.allocations.filter((a) => a.refundId).map((a) => a.amount))),
    unused: text(active ? n.total.minus(sum(n.allocations.map((a) => a.amount))) : ZERO),
    stock: moves.map((m) => {
      const line = n.lines.find((l) => l.lineNo === lineNoOfKey(m.idempotencyKey));
      return { itemId: m.itemId, itemName: line?.itemName ?? "", unit: line?.unitName ?? "", quantity: text(m.quantity), createdAt: m.createdAt.toISOString() };
    }),
    supplierNoteNo: n.supplierNoteNo,
    supplierNoteDate: n.supplierNoteDate ? day(n.supplierNoteDate) : null,
    gstMonth: n.gstMonth,
    waiting: active && !n.supplierNoteNo,
    history: [
      { event: "CREATED" as const, at: n.createdAt.toISOString(), by: by(n.createdById) },
      ...(n.cancelledAt ? [{ event: "CANCELLED" as const, at: n.cancelledAt.toISOString(), by: by(n.cancelledById) }] : []),
    ],
    createdBy: by(n.createdById),
    source: n.source,
    agentId: n.agentId,
    cancelReason: n.cancelReason,
    closed,
    can: { cancel: active && !closed, supplierNote: active && !closed },
  };
}

export function getSupplierReturn(ctx: Ctx, input: unknown): Promise<NoteResult<SupplierReturnView>> {
  const p = noteIdInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: new NoteRefusal({ code: "NOT_FOUND", message: "That supplier return was not found." }).error });
  return run(ctx, "purchase.read", (_ctx, client) => viewOf(client, p.data.id));
}

/** Supplier returns, 25 per page, newest first. `waiting`: no credit note from the supplier yet. */
export function listSupplierReturns(ctx: Ctx, input: unknown): Promise<NoteResult<SupplierReturnList>> {
  const f = listSupplierReturnsInput.parse(input ?? {}); // lenient: bad values fall back to defaults
  return run(ctx, "purchase.read", async (_ctx, client) => {
    const where: Prisma.NoteWhereInput = {
      kind: "PURCHASE_RETURN",
      ...(f.waiting ? { status: "ACTIVE", supplierNoteNo: null } : {}),
      ...(f.supplierId ? { contactId: f.supplierId } : {}),
      ...(f.from || f.to ? { date: { ...(f.from ? { gte: dayDate(f.from) } : {}), ...(f.to ? { lte: dayDate(f.to) } : {}) } } : {}),
      ...(f.q
        ? { OR: [{ number: containsText(f.q) }, { partyName: containsText(f.q) }, { purchase: { number: containsText(f.q) } }, { purchase: { billNo: containsText(f.q) } }] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      client.note.findMany({
        where,
        include: {
          purchase: { select: { number: true, billNo: true } },
          lines: { select: { condition: true } },
          allocations: { where: { removedAt: null }, select: { amount: true } },
        },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: (f.page - 1) * NOTE_PAGE_SIZE,
        take: NOTE_PAGE_SIZE,
      }),
      client.note.count({ where }),
    ]);
    return {
      rows: rows.map((n) => ({
        id: n.id, number: n.number, status: n.status, supplierId: n.contactId, supplierName: n.partyName,
        purchaseId: n.purchaseId as string, purchaseNumber: n.purchase?.number ?? "", billNo: n.purchase?.billNo ?? "", date: day(n.date),
        total: text(n.total), short: n.lines.every((l) => l.condition === "SHORT"), supplierNoteNo: n.supplierNoteNo,
        waiting: n.status === "ACTIVE" && !n.supplierNoteNo,
        creditLeft: text(n.status === "ACTIVE" ? n.total.minus(sum(n.allocations.map((a) => a.amount))) : ZERO),
      })),
      total,
      page: f.page,
      pageCount: Math.max(1, Math.ceil(total / NOTE_PAGE_SIZE)),
    };
  });
}
