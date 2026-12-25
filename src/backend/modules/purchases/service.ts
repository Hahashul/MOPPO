import { randomUUID } from "node:crypto";
import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { byStatus, containsText, sameText } from "@/backend/lib/filters";
import { closedReason } from "@/backend/lib/gst-lock";
import { claimsInputTax, costBase, supplyTypeFor } from "@/backend/lib/gst";
import { GST_STATES, isGstin, stateCodeOf } from "@/backend/lib/gstin";
import { perUnit } from "@/backend/lib/money";
import { dueDayOf, isOverdue } from "@/backend/lib/due";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { isProfileComplete } from "@/backend/modules/company/schema";
import { NOTE_REF } from "@/backend/modules/notes/schema";
import { shortKey, shortReturn } from "@/backend/modules/notes/supplier";
import { creditsOn, openWithDue, paymentSummary, paymentsOn } from "@/backend/modules/payments/due";
import { todayIst } from "@/backend/modules/payments/schema";
import { lockItems, postMovements, type MovementLine, type StockTx } from "@/backend/modules/stock/service";
import { REF as STOCK_REF, StockRefusal } from "@/backend/modules/stock/schema";
import {
  cancelInput,
  copyInput,
  discardInput,
  invalidFrom,
  isMismatch,
  keys,
  listPurchasesInput,
  lookupInput,
  MAX_LINES,
  MAX_MONEY,
  priceBill,
  PURCHASE_ERROR_CODES,
  PURCHASE_PAGE_SIZE,
  PurchaseRefusal,
  receiveInput,
  receiveNewInput,
  REF,
  refuse,
  saveDraftInput,
  wholeNumberMessage,
  type CancelResult,
  type DraftPreview,
  type EnteredTax,
  type ItemOption,
  type PricedBill,
  type PurchaseError,
  type PurchaseList,
  type PurchaseResult,
  type PurchaseView,
  type ReceiveResult,
  type SaveResult,
  type SupplierOption,
  type SupplierSummary,
} from "./schema";

// Supplier bills (T07). Every function takes ctx and returns { ok, data } or
// { ok: false, error }. Stock goes in and out only through the stock ledger's
// postMovements. Lock order: document row -> company -> supplier contact -> units
// (id order) -> items (id order) -> number sequence.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, PurchaseError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const text = (d: Decimal) => d.toString();
const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const unique = <T>(xs: T[]) => [...new Set(xs)];
const lockClause = (lock: boolean, mode: "UPDATE" | "SHARE" = "UPDATE") => (lock ? Prisma.raw(`FOR ${mode}`) : Prisma.empty);

// ---------- Loading ----------

export type CompanyRow = { taxId: string | null; gstRegistration: "REGULAR" | "COMPOSITION" | "UNREGISTERED" | null; stateCode: string | null };

export async function loadCompany(tx: StockTx, companyId: string, lock: boolean): Promise<CompanyRow> {
  const [row] = await tx.$queryRaw<CompanyRow[]>`
    SELECT "taxId", "gstRegistration", "stateCode" FROM "Company" WHERE id = ${companyId} ${lockClause(lock, "SHARE")}`;
  return row;
}

export type SupplierRow = { id: string; name: string; taxId: string | null; type: string; isActive: boolean };

/**
 * The supplier contact. A save locks it FOR UPDATE: saves for one supplier queue
 * up, so the duplicate-bill check can't race. Receive only needs to hold saves
 * off (SHARE), so receives from one supplier don't wait for each other.
 */
export async function loadSupplier(tx: StockTx, companyId: string, supplierId: string, lock: boolean, mode: "UPDATE" | "SHARE" = "UPDATE"): Promise<SupplierRow> {
  const [row] = await tx.$queryRaw<SupplierRow[]>`
    SELECT id, name, "taxId", type::text AS type, "isActive" FROM "Contact"
    WHERE id = ${supplierId} AND "companyId" = ${companyId} ${lockClause(lock, mode)}`;
  if (!row || !row.isActive || row.type === "CUSTOMER") throw new PurchaseRefusal(refuse.supplier());
  return row;
}

/** The supplier's GSTIN and state as the bill keeps them; null when the contact has no valid GSTIN. */
export function supplierSnapshot(s: SupplierRow) {
  const gstin = s.taxId?.trim().toUpperCase() ?? "";
  return isGstin(gstin) ? { gstin, stateCode: stateCodeOf(gstin) } : { gstin: null, stateCode: null };
}

export type ItemRow = {
  id: string; name: string; hsn: string | null; taxRate: Decimal; costPrice: Decimal; isActive: boolean;
  canBuy: boolean; tracksStock: boolean; unitName: string; wholeNumbers: boolean;
};

export async function loadItems(tx: StockTx, companyId: string, ids: string[]): Promise<Map<string, ItemRow>> {
  const rows = await tx.$queryRaw<ItemRow[]>`
    SELECT i.id, i.name, i.hsn, i."taxRate", i."costPrice", i."isActive", k."canBuy", k."tracksStock", u.name AS "unitName", u."wholeNumbers"
    FROM "Item" i
    JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${companyId}
    JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${companyId}
    WHERE i."companyId" = ${companyId} AND i.id = ANY(${ids})`;
  return new Map(rows.map((r) => [r.id, r]));
}

const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;
type PurchaseRow = Prisma.PurchaseGetPayload<{ include: typeof withLines }>;

/** The bill, with its row locked on a real write: two clicks on Receive take turns. */
async function lockPurchase(tx: StockTx, companyId: string, id: string, lock: boolean): Promise<PurchaseRow> {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Purchase" WHERE id = ${id} AND "companyId" = ${companyId} ${lockClause(lock)}`;
  const row = hit && (await tx.purchase.findFirst({ where: { id }, include: withLines }));
  if (!row) throw new PurchaseRefusal(refuse.notFound());
  return row;
}

/** `self` is the bill being written: a retried create must not find itself. */
async function assertNoDuplicate(tx: StockTx, supplierId: string, billNo: string, self?: Prisma.PurchaseWhereInput) {
  if (!billNo) return;
  const clash = await tx.purchase.findFirst({
    where: {
      supplierId,
      billNo: sameText(billNo),
      status: { not: "CANCELLED" },
      ...(self ? { NOT: self } : {}),
    },
    select: { id: true },
  });
  if (clash) throw new PurchaseRefusal(refuse.duplicate(billNo));
}

// ---------- Checking and pricing lines ----------

type LineIn = { itemId: string; quantity: Decimal; rate: Decimal; discountPercent: Decimal; taxRate: Decimal | null; gstNotClaimable: boolean };

/** Every line's item must exist, be active and buyable, and fit its unit; one refusal names all bad lines. */
export function checkLines(lines: LineIn[], items: Map<string, ItemRow>, named: boolean) {
  const details: Record<string, string> = {};
  let first: PurchaseError | null = null;
  lines.forEach((l, i) => {
    const it = items.get(l.itemId);
    const say = (code: PurchaseError["code"], name: string, message: string) => {
      const field = `lines.${i}.${name}`;
      const full = named ? `Line ${i + 1}: ${message}` : message;
      details[field] = full;
      first ??= { code, message: full, field };
    };
    if (!it) say("INVALID_INPUT", "itemId", "Choose an item from the list.");
    else if (!it.isActive) say("ITEM_ARCHIVED", "itemId", "This item is archived.");
    else if (!it.canBuy) say("ITEM_NOT_BUYABLE", "itemId", "This item's type can't be bought. Change it in Item types and units.");
    else if (it.wholeNumbers && !l.quantity.isInteger()) {
      say("WHOLE_NUMBER_REQUIRED", "quantity", wholeNumberMessage(it.unitName));
    }
  });
  if (first) throw new PurchaseRefusal({ ...(first as PurchaseError), details });
}

type Priced = {
  supply: "INTRA" | "INTER";
  derived: boolean;
  bill: PricedBill;
  registration: CompanyRow["gstRegistration"];
};

export function price(lines: LineIn[], items: Map<string, ItemRow>, company: CompanyRow, gstin: string | null, chosen: "INTRA" | "INTER", printed: Decimal | null, entered: EnteredTax): Priced {
  const derivedSupply = supplyTypeFor(company.stateCode, gstin);
  const supply = derivedSupply ?? chosen;
  const bill = priceBill(
    lines.map((l) => ({ ...l, taxRate: l.taxRate ?? (items.get(l.itemId) as ItemRow).taxRate })),
    supply,
    printed,
    entered
  );
  if (isMismatch(bill)) {
    const { computed, printed: typed, tax } = bill.mismatch;
    throw new PurchaseRefusal(tax ? refuse.gstMismatch(tax, computed, typed) : refuse.mismatch(computed, typed));
  }
  const biggest = [bill.total, bill.subtotal, ...bill.lines.map((l) => l.total)].reduce((a, b) => (b.gt(a) ? b : a));
  if (biggest.gt(MAX_MONEY)) throw new PurchaseRefusal(refuse.tooLarge());
  return { supply, derived: derivedSupply !== null, bill, registration: company.gstRegistration };
}

/** How much of the bill's GST is claimed back and how much becomes cost. */
function gstSplit(lines: { cgst: Decimal; sgst: Decimal; igst: Decimal; gstNotClaimable: boolean }[], registration: CompanyRow["gstRegistration"]) {
  let total = new Decimal(0);
  let credit = new Decimal(0);
  for (const l of lines) {
    const gst = l.cgst.plus(l.sgst).plus(l.igst);
    total = total.plus(gst);
    if (registration && claimsInputTax(registration) && !l.gstNotClaimable) credit = credit.plus(gst);
  }
  return { gstTotal: text(total), inputTaxCredit: text(credit), gstAddedToCost: text(total.minus(credit)) };
}

export const totalsOf = (b: PricedBill, registration: CompanyRow["gstRegistration"]) => ({
  subtotal: text(b.subtotal), cgst: text(b.cgst), sgst: text(b.sgst), igst: text(b.igst),
  roundOff: text(b.roundOff), total: text(b.total), ...gstSplit(b.lines, registration),
});

export const previewOf = (p: Priced): DraftPreview => ({
  supplyType: p.supply,
  supplyTypeDerived: p.derived,
  registration: p.registration,
  claimsInputTax: p.registration ? claimsInputTax(p.registration) : false,
  lines: p.bill.lines.map((l, i) => ({
    lineNo: i + 1, taxRate: text(l.taxRate), taxableAmount: text(l.taxable),
    cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), lineTotal: text(l.total),
  })),
  totals: totalsOf(p.bill, p.registration),
});

// ---------- Reading a bill ----------

async function viewOf(client: Db, role: Role, id: string): Promise<PurchaseView> {
  const p = await client.purchase.findFirst({ where: { id }, include: withLines });
  if (!p) throw new PurchaseRefusal(refuse.notFound());
  const linked = p.lines.find((l) => l.orderLineId)?.orderLineId;
  const [notes, orderLine, pay] = await Promise.all([
    client.note.findMany({ where: { purchaseId: p.id }, include: { lines: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    linked ? client.purchaseOrderLine.findFirst({ where: { id: linked }, select: { order: { select: { id: true, number: true } } } }) : null,
    paymentSummary(client, p.companyId, "PURCHASE", p.id, p.total),
  ]);
  const noteLineOf = new Map(notes.flatMap((n) => n.lines.map((l) => [`${n.id}:${l.lineNo}`, l.originalLineNo] as const)));
  const itemIds = unique(p.lines.map((l) => l.itemId));
  const userIds = unique([p.createdById, p.receivedById, p.cancelledById, ...notes.flatMap((n) => [n.createdById, n.cancelledById])].filter((u): u is string => !!u));
  const [company, items, moves, users] = await Promise.all([
    client.company.findUnique({ where: { id: p.companyId }, select: { taxId: true, gstRegistration: true, stateCode: true } }),
    client.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, kind: { select: { tracksStock: true } }, unitRelation: { select: { wholeNumbers: true } } } }),
    client.stockMovement.findMany({
      where: {
        OR: [
          { refId: p.id, refType: { in: [REF.PURCHASE, REF.CANCEL] } },
          { refId: { in: notes.map((n) => n.id) }, refType: { in: Object.values(NOTE_REF) } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
  ]);
  if (!company) throw new PurchaseRefusal(refuse.notFound());
  const flags = new Map(items.map((i) => [i.id, i]));
  const names = new Map(users.map((u) => [u.id, u.name]));
  const by = (userId: string | null) => ({ userId, name: userId ? (names.get(userId) ?? null) : null });
  const received = p.companyGstRegistration !== null; // frozen on receive
  const registration = p.companyGstRegistration ?? company.gstRegistration;
  const stateCode = received ? p.companyStateCode : company.stateCode;
  const complete = isProfileComplete(company);
  const draft = p.status === "DRAFT";
  const lineOf = new Map(p.lines.map((l) => [l.lineNo, l]));
  const order = orderLine?.order ?? null;
  const dueDay = dueDayOf(day(p.billDate), p.dueDate ? day(p.dueDate) : null); // no due date: 30 days after the bill date
  return {
    id: p.id,
    status: p.status,
    number: p.number,
    version: p.version,
    billNo: p.billNo,
    billDate: day(p.billDate),
    dueDate: p.dueDate ? day(p.dueDate) : null,
    supplyType: p.supplyType,
    supplyTypeDerived: supplyTypeFor(stateCode, p.supplierGstin) !== null,
    note: p.note,
    supplier: {
      id: p.supplierId,
      name: p.supplierName,
      gstin: p.supplierGstin,
      stateCode: p.supplierStateCode,
      stateName: p.supplierStateCode ? (GST_STATES[p.supplierStateCode] ?? null) : null,
    },
    registration,
    claimsInputTax: registration ? claimsInputTax(registration) : false,
    companyStateCode: stateCode,
    totals: {
      subtotal: text(p.subtotal), cgst: text(p.cgst), sgst: text(p.sgst), igst: text(p.igst),
      roundOff: text(p.roundOff), total: text(p.total), ...gstSplit(p.lines, registration),
    },
    ...pay,
    dueDay,
    overdue: isOverdue({ dueDay, open: p.status === "RECEIVED" && new Prisma.Decimal(pay.due).gt(0), today: todayIst() }),
    billCgst: p.billCgst && text(p.billCgst),
    billSgst: p.billSgst && text(p.billSgst),
    billIgst: p.billIgst && text(p.billIgst),
    lines: p.lines.map((l) => ({
      lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName,
      quantity: text(l.quantity), rate: text(l.rate), discountPercent: text(l.discountPercent), taxRate: text(l.taxRate),
      taxableAmount: text(l.taxableAmount), cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), lineTotal: text(l.lineTotal),
      gstNotClaimable: l.gstNotClaimable, alreadyCounted: l.stockAlreadyCounted,
      tracksStock: flags.get(l.itemId)?.kind.tracksStock ?? false,
      wholeNumbers: flags.get(l.itemId)?.unitRelation.wholeNumbers ?? false,
      received: text(l.receivedQuantity ?? l.quantity),
      returned: text(
        notes
          .filter((n) => n.status === "ACTIVE")
          .flatMap((n) => n.lines.filter((x) => x.originalLineNo === l.lineNo && x.condition === "GOOD"))
          .reduce((a, x) => a.plus(x.quantity), new Decimal(0))
      ),
    })),
    returns: notes.map((n) => ({
      id: n.id, number: n.number, date: day(n.date), total: text(n.total), short: n.lines.every((l) => l.condition === "SHORT"), cancelled: n.status === "CANCELLED",
    })),
    stock: moves.map((m) => {
      const keyed = Number(m.idempotencyKey?.split(":")[2] ?? 0);
      const lineNo = noteLineOf.get(`${m.refId}:${keyed}`) ?? keyed; // a return's key counts its own lines
      const line = lineOf.get(lineNo);
      return {
        lineNo, itemId: m.itemId, itemName: line?.itemName ?? "", unit: line?.unitName ?? "",
        kind: ({ [REF.CANCEL]: "CANCELLED", [NOTE_REF.NOTE]: "RETURNED", [NOTE_REF.NOTE_CANCEL]: "RETURN_CANCELLED" } as const)[m.refType as "NOTE"] ?? ("RECEIVED" as const),
        quantity: text(m.quantity), unitCost: m.unitCost ? text(m.unitCost) : null, createdAt: m.createdAt.toISOString(),
      };
    }),
    history: [
      { event: "CREATED" as const, at: p.createdAt.toISOString(), by: by(p.createdById), detail: null },
      ...(p.receivedAt ? [{ event: "RECEIVED" as const, at: p.receivedAt.toISOString(), by: by(p.receivedById), detail: p.number }] : []),
      ...(p.cancelledAt
        ? [{ event: p.number ? ("CANCELLED" as const) : ("DISCARDED" as const), at: p.cancelledAt.toISOString(), by: by(p.cancelledById), detail: p.cancelReason }]
        : []),
      ...notes.flatMap((n) => [
        { event: "SUPPLIER_RETURN" as const, at: n.createdAt.toISOString(), by: by(n.createdById), detail: n.number },
        ...(n.cancelledAt ? [{ event: "RETURN_CANCELLED" as const, at: n.cancelledAt.toISOString(), by: by(n.cancelledById), detail: n.number }] : []),
      ]),
    ].sort((a, b) => a.at.localeCompare(b.at)),
    cancelReason: p.cancelReason,
    createdBy: by(p.createdById),
    order,
    source: p.source,
    agentId: p.agentId,
    companyComplete: complete,
    can: {
      edit: draft,
      receive: draft && complete,
      discard: draft,
      cancel: p.status === "RECEIVED" && isManager(role),
      copy: true,
      pay: p.status === "RECEIVED",
      return: p.status === "RECEIVED" && isManager(role),
    },
  };
}

// ---------- Saving a draft ----------

type Header = {
  supplierId: string; supplierName: string; supplierGstin: string | null; supplierStateCode: string | null;
  billNo: string; billDate: Date; dueDate: Date | null; supplyType: "INTRA" | "INTER";
  subtotal: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; roundOff: Decimal; total: Decimal; note: string | null;
  billCgst: Decimal | null; billSgst: Decimal | null; billIgst: Decimal | null;
};
type LineRow = {
  lineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: Decimal; rate: Decimal;
  discountPercent: Decimal; taxableAmount: Decimal; taxRate: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; lineTotal: Decimal; gstNotClaimable: boolean;
};

/** The saved values as plain JSON: for the audit row and to see whether a save changed anything. */
const snapshotOf = (h: Header, lines: LineRow[]) => ({
  supplierId: h.supplierId, supplierName: h.supplierName, supplierGstin: h.supplierGstin, supplierStateCode: h.supplierStateCode,
  billNo: h.billNo, billDate: day(h.billDate), dueDate: h.dueDate ? day(h.dueDate) : null, supplyType: h.supplyType,
  subtotal: text(h.subtotal), cgst: text(h.cgst), sgst: text(h.sgst), igst: text(h.igst), roundOff: text(h.roundOff), total: text(h.total),
  note: h.note,
  billCgst: h.billCgst && text(h.billCgst), billSgst: h.billSgst && text(h.billSgst), billIgst: h.billIgst && text(h.billIgst),
  lines: lines.map((l) => ({
    lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, quantity: text(l.quantity),
    rate: text(l.rate), discountPercent: text(l.discountPercent), taxableAmount: text(l.taxableAmount), taxRate: text(l.taxRate),
    cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), lineTotal: text(l.lineTotal), gstNotClaimable: l.gstNotClaimable,
  })),
});

const headerOf = (p: PurchaseRow): Header => ({
  supplierId: p.supplierId, supplierName: p.supplierName, supplierGstin: p.supplierGstin, supplierStateCode: p.supplierStateCode,
  billNo: p.billNo, billDate: p.billDate, dueDate: p.dueDate, supplyType: p.supplyType,
  subtotal: p.subtotal, cgst: p.cgst, sgst: p.sgst, igst: p.igst, roundOff: p.roundOff, total: p.total, note: p.note,
  billCgst: p.billCgst, billSgst: p.billSgst, billIgst: p.billIgst,
});

/** The bill's lines as stored: the item's name, HSN and unit now, with the priced amounts. */
export const lineRows = (bill: PricedBill, lines: LineIn[], items: Map<string, ItemRow>): LineRow[] =>
  bill.lines.map((l, i) => {
    const line = lines[i];
    const item = items.get(line.itemId) as ItemRow;
    return {
      lineNo: i + 1, itemId: item.id, itemName: item.name, hsn: item.hsn, unitName: item.unitName, quantity: line.quantity, rate: line.rate,
      discountPercent: line.discountPercent, taxableAmount: l.taxable, taxRate: l.taxRate, cgst: l.cgst, sgst: l.sgst, igst: l.igst, lineTotal: l.total, gstNotClaimable: l.gstNotClaimable,
    };
  });

export const inLines = (v: { lines: { itemId: string; quantity: string; rate: string; discountPercent: string; taxRate?: string; gstNotClaimable: boolean }[] }): LineIn[] =>
  v.lines.map((l) => ({
    itemId: l.itemId, quantity: new Decimal(l.quantity), rate: new Decimal(l.rate),
    discountPercent: new Decimal(l.discountPercent), taxRate: l.taxRate === undefined ? null : new Decimal(l.taxRate), gstNotClaimable: l.gstNotClaimable,
  }));

/** The checks and the write of one draft save. Saving and "save and receive" both use it, so they follow the same rules. */
function drafting(ctx: Ctx, v: ReturnType<typeof saveDraftInput.parse>) {
  const co = ctx.companyId;
  const typed = (s: string) => (s ? new Decimal(s) : null);
  const printed = typed(v.printedTotal);
  const entered = { cgst: typed(v.billCgst), sgst: typed(v.billSgst), igst: typed(v.billIgst) };

  // Everything a save checks, in lock order; `lock` is false for a preview.
  const check = async (tx: StockTx, lock: boolean) => {
    const supplier = v.supplierId ? await loadSupplier(tx, co, v.supplierId, lock) : null; // null: a preview only
    const company = await loadCompany(tx, co, false);
    const self = v.id ? { id: v.id } : v.requestId ? { requestKey: keys.newPurchase(v.requestId) } : undefined;
    await assertNoDuplicate(tx, v.supplierId, v.billNo, self);
    const lines = inLines(v);
    const ids = unique(lines.map((l) => l.itemId));
    if (lock) await lockItems(tx, co, ids);
    const items = await loadItems(tx, co, ids);
    checkLines(lines, items, false);
    const snap = supplier ? supplierSnapshot(supplier) : { gstin: null, stateCode: null };
    return { supplier, snap, items, lines, priced: price(lines, items, company, snap.gstin, v.supplyType ?? "INTRA", printed, entered) };
  };

  const write = async (tx: StockTx) => {
    let current: PurchaseRow | null = null;
    if (v.id) {
      current = await lockPurchase(tx, co, v.id, true);
      if (current.status !== "DRAFT") throw new PurchaseRefusal(refuse.wrongStatus("This bill is no longer a draft."));
      if (current.version !== v.version) throw new PurchaseRefusal(refuse.stale());
    } else {
      const done = await tx.purchase.findFirst({ where: { requestKey: keys.newPurchase(v.requestId as string) }, select: { id: true } });
      if (done) return { id: done.id, changed: false, replayed: true };
    }

    const c = await check(tx, true);
    const { bill } = c.priced;
    const header: Header = {
      supplierId: v.supplierId, supplierName: c.supplier!.name, supplierGstin: c.snap.gstin, supplierStateCode: c.snap.stateCode,
      billNo: v.billNo, billDate: dayDate(v.billDate), dueDate: v.dueDate ? dayDate(v.dueDate) : null, supplyType: c.priced.supply,
      subtotal: bill.subtotal, cgst: bill.cgst, sgst: bill.sgst, igst: bill.igst, roundOff: bill.roundOff, total: bill.total, note: v.note || null,
      billCgst: entered.cgst, billSgst: entered.sgst, billIgst: entered.igst,
    };
    const rows = lineRows(bill, c.lines, c.items);
    const after = snapshotOf(header, rows);

    if (current) {
      const before = snapshotOf(headerOf(current), current.lines);
      if (JSON.stringify(before) === JSON.stringify(after)) return { id: current.id, changed: false, replayed: false };
      await tx.purchase.updateMany({ where: { id: current.id }, data: { ...header, version: { increment: 1 } } });
      // The purchase order link stays with its item while the supplier stays the same (the form doesn't send it).
      const links = current.supplierId === v.supplierId ? current.lines.filter((l) => l.orderLineId) : [];
      const linkFor = (itemId: string) => {
        const k = links.findIndex((l) => l.itemId === itemId);
        return k < 0 ? null : links.splice(k, 1)[0].orderLineId;
      };
      await tx.purchaseLine.deleteMany({ where: { purchaseId: current.id } });
      await tx.purchaseLine.createMany({ data: rows.map((r) => ({ ...r, orderLineId: linkFor(r.itemId), companyId: co, purchaseId: (current as PurchaseRow).id })) });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Purchase", entityId: current.id, action: "UPDATE", oldValue: before, newValue: after });
      return { id: current.id, changed: true, replayed: false };
    }

    const created = await tx.purchase.create({
      data: {
        companyId: co, ...header, requestKey: keys.newPurchase(v.requestId as string), createdById: ctx.userId,
        source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
      },
    });
    await tx.purchaseLine.createMany({ data: rows.map((r) => ({ ...r, companyId: co, purchaseId: created.id })) });
    await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Purchase", entityId: created.id, action: "CREATE", newValue: after });
    return { id: created.id, changed: true, replayed: false };
  };
  return { check, write };
}

/**
 * Saves a draft, or with dryRun works out its totals without locks or writes.
 * New: send `requestId` (a retry returns the draft it already made). Existing:
 * send `id` and the `version` you loaded (an old one gives STALE). The same
 * values again change nothing.
 */
export async function savePurchaseDraft(ctx: Ctx, input: unknown): Promise<PurchaseResult<SaveResult>> {
  const p = saveDraftInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.lines.length > MAX_LINES) return { ok: false, error: refuse.tooManyLines() };

  return run(ctx, "purchase.save", async (ctx, client, role) => {
    const { check, write } = drafting(ctx, v);
    if (v.dryRun) {
      const c = await check(client, false);
      return { purchase: null, preview: previewOf(c.priced), changed: true, replayed: false };
    }

    const saved = await client.$transaction(write);
    return { purchase: await viewOf(client, role, saved.id), preview: null, changed: saved.changed, replayed: saved.replayed };
  });
}

// ---------- Receive ----------

/** The India day each item's opening stock was entered (one not reversed). Items without one are not in the map. */
async function openingDays(tx: StockTx, co: string, itemIds: string[]): Promise<Map<string, string>> {
  const rows = await tx.$queryRaw<{ itemId: string; at: string }[]>`
    SELECT m."itemId", to_char(MIN(m."createdAt") + interval '330 minutes', 'YYYY-MM-DD') AS at
    FROM "StockMovement" m
    WHERE m."companyId" = ${co} AND m."itemId" = ANY(${itemIds}) AND m."refType" = ${STOCK_REF.OPENING}
      AND NOT EXISTS (SELECT 1 FROM "StockMovement" r WHERE r."companyId" = ${co} AND r."refType" = ${STOCK_REF.REVERSAL} AND r."refId" = m.id)
    GROUP BY m."itemId"`;
  return new Map(rows.map((r) => [r.itemId, r.at]));
}

type StockChange = { lineNo: number; itemId: string; itemName: string; unit: string; tracksStock: boolean; onHandBefore: string | null; onHandAfter: string | null };

/** A stock refusal as a bill refusal on line i: "Line 3: ..." unless `message` replaces the whole text. */
function lineRefusal(e: StockRefusal, i: number, message?: string): PurchaseRefusal {
  const code = (PURCHASE_ERROR_CODES as readonly string[]).includes(e.error.code) ? (e.error.code as PurchaseError["code"]) : "INVALID_INPUT";
  const field = `lines.${i}.quantity`;
  const full = message ?? `Line ${i + 1}: ${e.error.message}`;
  return new PurchaseRefusal({ code, message: full, field, details: { [field]: full } });
}

const asLineIn = (l: PurchaseRow["lines"][number]): LineIn => ({
  itemId: l.itemId, quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxRate: l.taxRate, gstNotClaimable: l.gstNotClaimable,
});

/**
 * Receives a draft in one transaction: gives it a number, posts stock in for
 * every line whose item tracks stock, sets each item's cost price from the bill
 * and freezes the company and supplier details it was filed under. With dryRun
 * it checks everything and shows each line's stock and cost price change.
 */
export async function receivePurchase(ctx: Ctx, input: unknown): Promise<PurchaseResult<ReceiveResult>> {
  const p = receiveInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "purchase.receive", async (ctx, client, role) => {
    const work = (tx: StockTx) => receiveIn(tx, ctx, v);
    const done = v.dryRun ? await work(client) : await client.$transaction(work);
    return { purchase: await viewOf(client, role, v.id), ...done };
  });
}

/** Undoes the transaction of a "save and receive" preview, carrying its answer out. */
class Preview extends Error {
  constructor(readonly result: Pick<ReceiveResult, "lines" | "shortReturn" | "replayed">) {
    super("preview");
  }
}

/**
 * Saves a new bill and receives it in one transaction, so a refused receive
 * leaves no draft behind. With dryRun nothing is written and `purchase` is null.
 * A retry with the same requestId returns the bill already received.
 */
export async function receiveNewPurchase(ctx: Ctx, input: unknown): Promise<PurchaseResult<Omit<ReceiveResult, "purchase"> & { purchase: PurchaseView | null }>> {
  const p = receiveNewInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { draft, dryRun, received, alreadyCounted } = p.data;
  // A preview saves under a throwaway key and is rolled back.
  const d = saveDraftInput.safeParse({ ...draft, id: undefined, version: undefined, dryRun: false, ...(dryRun ? { requestId: randomUUID() } : {}) });
  if (!d.success) return { ok: false, error: invalidFrom(d.error.issues) };
  if (d.data.lines.length > MAX_LINES) return { ok: false, error: refuse.tooManyLines() };

  return run(ctx, "purchase.receive", async (ctx, client, role) => {
    const work = async (tx: StockTx) => {
      const saved = await drafting(ctx, d.data).write(tx);
      const { version, status } = await tx.purchase.findFirstOrThrow({ where: { id: saved.id }, select: { version: true, status: true } });
      if (saved.replayed && status === "DRAFT") throw new PurchaseRefusal(refuse.wrongStatus("This bill is already saved as a draft. Open it to receive it."));
      const done = await receiveIn(tx, ctx, { id: saved.id, version, received, alreadyCounted, dryRun });
      if (dryRun) throw new Preview(done);
      return { id: saved.id, ...done };
    };
    try {
      const { id, ...done } = await client.$transaction(work);
      return { purchase: await viewOf(client, role, id), ...done };
    } catch (e) {
      if (e instanceof Preview) return { purchase: null, ...e.result };
      throw e;
    }
  });
}

async function receiveIn(tx: StockTx, ctx: Ctx, v: ReturnType<typeof receiveInput.parse>) {
  const { id, dryRun } = v;
  const co = ctx.companyId;
  const lock = !dryRun;
  const cur = await lockPurchase(tx, co, id, lock);
  if (cur.status === "RECEIVED") {
    const made = await tx.note.findFirst({ where: { requestKey: shortKey(cur.id) }, select: { id: true, number: true, total: true } });
    const short = made && { id: made.id, number: made.number, total: text(made.total), youWillOwe: text(Decimal.max(cur.total.minus(made.total), 0)) };
    return { replayed: true, lines: [], shortReturn: short };
  }
  if (cur.status === "CANCELLED") throw new PurchaseRefusal(refuse.wrongStatus("This bill was cancelled, so it can't be received."));
  if (cur.version !== v.version) throw new PurchaseRefusal(refuse.stale());

  const company = await loadCompany(tx, co, lock);
  if (!isProfileComplete(company)) throw new PurchaseRefusal(refuse.profileMissing());
  const registration = company.gstRegistration as NonNullable<CompanyRow["gstRegistration"]>;
  const supplier = await loadSupplier(tx, co, cur.supplierId, lock, "SHARE");
  await assertNoDuplicate(tx, cur.supplierId, cur.billNo, { id: cur.id });
  if (cur.lines.length === 0) throw new PurchaseRefusal(refuse.noLines());
  // A bill made from a purchase order starts without the supplier's number.
  if (!cur.billNo) throw new PurchaseRefusal(refuse.invalid("Enter the supplier's bill number, then receive it.", "billNo"));

  const lines = cur.lines.map(asLineIn);
  const itemIds = unique(lines.map((l) => l.itemId));
  if (lock) await lockItems(tx, co, itemIds);
  const items = await loadItems(tx, co, itemIds);
  checkLines(lines, items, true);

  // What came: a line left out came in full.
  const came = new Map<number, Decimal>();
  v.received.forEach((r, i) => {
    const line = cur.lines.find((l) => l.lineNo === r.lineNo);
    const quantity = new Decimal(r.quantity);
    const bad = (message: string) => new PurchaseRefusal(refuse.invalid(message, `received.${i}.quantity`));
    if (!line || came.has(r.lineNo)) throw bad("Choose each bill line once.");
    if (quantity.gt(line.quantity)) throw bad(`Line ${r.lineNo}: only ${text(line.quantity)} on the bill.`);
    const item = items.get(line.itemId) as ItemRow;
    if (item.wholeNumbers && !quantity.isInteger()) throw bad(`Line ${r.lineNo}: ${wholeNumberMessage(item.unitName)}`);
    came.set(r.lineNo, quantity);
  });
  const gotOf = (l: PurchaseRow["lines"][number]) => came.get(l.lineNo) ?? l.quantity;
  const short = cur.lines.flatMap((l) => (gotOf(l).lt(l.quantity) ? [{ lineNo: l.lineNo, quantity: l.quantity.minus(gotOf(l)) }] : []));

  // A line dated on or before its item's opening stock may already be in that count: the person says, per line.
  const opened = await openingDays(tx, co, itemIds);
  const openingDate = new Map<number, string>();
  for (const l of cur.lines) {
    const at = opened.get(l.itemId);
    if (at && (items.get(l.itemId) as ItemRow).tracksStock && gotOf(l).gt(0) && day(cur.billDate) <= at) openingDate.set(l.lineNo, at);
  }
  const answers = new Map<number, boolean>();
  v.alreadyCounted.forEach((r, i) => {
    const bad = (message: string) => new PurchaseRefusal(refuse.invalid(message, `alreadyCounted.${i}.counted`));
    if (!cur.lines.some((l) => l.lineNo === r.lineNo) || answers.has(r.lineNo)) throw bad("Choose each bill line once.");
    if (r.counted && !openingDate.has(r.lineNo)) throw bad(`Line ${r.lineNo}: it is not from before the opening stock, so it adds stock.`);
    answers.set(r.lineNo, r.counted);
  });
  const unanswered = cur.lines.flatMap((l, i) => (openingDate.has(l.lineNo) && !answers.has(l.lineNo) ? [[`lines.${i}.alreadyCounted`, `Line ${i + 1}: are these goods already in your opening stock?`]] : []));
  if (!dryRun && unanswered.length) throw new PurchaseRefusal(refuse.answerNeeded(Object.fromEntries(unanswered)));
  const counted = (l: PurchaseRow["lines"][number]) => answers.get(l.lineNo) === true;

  // Redo the maths with what is true now. A bill entered with a printed total keeps that total.
  const snap = supplierSnapshot(supplier);
  const priced = price(lines, items, company, snap.gstin, cur.supplyType, cur.roundOff.isZero() ? null : cur.total, { cgst: cur.billCgst, sgst: cur.billSgst, igst: cur.billIgst });
  const { bill } = priced;

  const note = `Bill ${cur.billNo} from ${supplier.name}`;
  const newCost = new Map<string, Decimal>();
  const moves: MovementLine[] = [];
  const moveLine: number[] = []; // moves[k] is bill line moveLine[k]
  for (const [i, l] of cur.lines.entries()) {
    const item = items.get(l.itemId) as ItemRow;
    const base = costBase(bill.lines[i], registration, l.gstNotClaimable);
    const got = gotOf(l);
    if (got.isZero() || counted(l)) continue; // nothing came, or it is in the opening stock: no stock, and the cost price stays
    newCost.set(item.id, perUnit(base, l.quantity, 2)); // the last line of an item wins
    if (!item.tracksStock) continue;
    moveLine.push(i);
    moves.push({
      itemId: item.id, quantity: got, type: "PURCHASE_IN", refType: REF.PURCHASE, refId: cur.id,
      idempotencyKey: keys.stockIn(cur.id, l.lineNo), note, unitCost: perUnit(base, l.quantity, 4),
    });
  }
  const posted = await postMovements(tx, ctx, moves, { dryRun }).catch((e) => {
    throw e instanceof StockRefusal ? lineRefusal(e, moveLine[e.index]) : e;
  });
  const changes = cur.lines.map((l, i) => {
    const item = items.get(l.itemId) as ItemRow;
    const k = moveLine.indexOf(i);
    return {
      lineNo: l.lineNo, itemId: item.id, itemName: item.name, unit: item.unitName, tracksStock: item.tracksStock,
      onHandBefore: posted[k]?.onHandBefore ?? null, onHandAfter: posted[k]?.onHandAfter ?? null,
      unitCost: k < 0 ? null : text(moves[k].unitCost!),
      costPriceBefore: text(item.costPrice), costPriceAfter: text(newCost.get(item.id) ?? item.costPrice),
      openingDate: openingDate.get(l.lineNo) ?? null, alreadyCounted: counted(l),
    };
  });
  const header: Header = {
    ...headerOf(cur), supplierName: supplier.name, supplierGstin: snap.gstin, supplierStateCode: snap.stateCode, supplyType: priced.supply,
    subtotal: bill.subtotal, cgst: bill.cgst, sgst: bill.sgst, igst: bill.igst, roundOff: bill.roundOff, total: bill.total,
  };
  const rows = lineRows(bill, lines, items);
  const makeShort = (number: string | null) =>
    short.length
      ? shortReturn(tx, ctx, { ...header, id, number, companyGstin: company.taxId, companyStateCode: company.stateCode, companyGstRegistration: registration, lines: rows }, short, dryRun)
      : null;
  if (dryRun) return { replayed: false, lines: changes, shortReturn: await makeShort(null) };

  // Cost prices first (the items are locked), then the number as late as possible: its row lock lasts to commit.
  const priceChanges = [...newCost].filter(([itemId, cost]) => !cost.equals((items.get(itemId) as ItemRow).costPrice));
  if (priceChanges.length) {
    await tx.$executeRaw`
      UPDATE "Item" i SET "costPrice" = c.cost, "updatedAt" = now() AT TIME ZONE 'UTC'
      FROM unnest(${priceChanges.map(([itemId]) => itemId)}::text[], ${priceChanges.map(([, cost]) => text(cost))}::numeric[]) AS c(id, cost)
      WHERE i."companyId" = ${co} AND i.id = c.id`;
  }
  await tx.purchaseLine.deleteMany({ where: { purchaseId: id } });
  await tx.purchaseLine.createMany({
    data: rows.map((r, i) => ({ ...r, orderLineId: cur.lines[i].orderLineId, companyId: co, purchaseId: id, stockAlreadyCounted: counted(cur.lines[i]), receivedQuantity: came.has(cur.lines[i].lineNo) && gotOf(cur.lines[i]).lt(cur.lines[i].quantity) ? gotOf(cur.lines[i]) : null })),
  });

  const now = new Date();
  const period = financialYear(now);
  const number = formatNumber("PUR", period, await takeNumber(tx, co, "PURCHASE", period));
  await tx.purchase.updateMany({
    where: { id },
    data: {
      ...header, status: "RECEIVED", number, receivedAt: now, receivedById: ctx.userId, version: { increment: 1 },
      companyGstin: company.taxId, companyStateCode: company.stateCode, companyGstRegistration: registration,
    },
  });
  await tx.auditLog.createMany({
    data: [
      {
        companyId: co, userId: ctx.userId, entity: "Purchase", entityId: id, action: "RECEIVE",
        oldValue: { status: "DRAFT" }, newValue: { ...snapshotOf(header, rows), status: "RECEIVED", number, short: short.map((s) => ({ lineNo: s.lineNo, quantity: text(s.quantity) })) },
      },
      ...priceChanges.map(([itemId, cost]) => ({
        companyId: co, userId: ctx.userId, entity: "Item", entityId: itemId, action: "UPDATE",
        oldValue: { costPrice: text((items.get(itemId) as ItemRow).costPrice) }, newValue: { costPrice: text(cost), reason: `cost price from ${number}` },
      })),
    ],
  });
  return { replayed: false, lines: changes, shortReturn: await makeShort(number) };
}

// ---------- Cancel and discard ----------

/**
 * Cancels a received bill (owner/admin): posts the stock back out, line by line,
 * and keeps the bill as Cancelled. Refused with INSUFFICIENT_STOCK, changing
 * nothing, when some of that stock has been used.
 */
export async function cancelPurchase(ctx: Ctx, input: unknown): Promise<PurchaseResult<CancelResult>> {
  const p = cancelInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun, reason } = p.data;

  return run(ctx, "purchase.cancel", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !dryRun;
      const cur = await lockPurchase(tx, co, id, lock);
      if (cur.status === "CANCELLED") return { replayed: true, lines: [] as StockChange[] };
      if (cur.status === "DRAFT") throw new PurchaseRefusal(refuse.wrongStatus("Only a received bill can be cancelled. Discard the draft instead."));
      if (cur.version !== p.data.version) throw new PurchaseRefusal(refuse.stale());
      const returns = await tx.note.findMany({ where: { purchaseId: id, status: "ACTIVE" }, select: { number: true }, orderBy: { number: "asc" } });
      if (returns.length) throw new PurchaseRefusal(refuse.hasReturns(returns.map((n) => n.number)));
      const payments = await paymentsOn(tx, co, "PURCHASE", id);
      const settledBy = [...payments.map((x) => x.number), ...(await creditsOn(tx, co, "PURCHASE", id))]; // another return's credit counts too
      if (settledBy.length) throw new PurchaseRefusal(refuse.hasPayments(settledBy));

      // The lines that put stock in are the ones to take out, whatever the item's type says now.
      const posted = await tx.stockMovement.findMany({ where: { refType: REF.PURCHASE, refId: cur.id } });
      const byLine = new Map(posted.map((m) => [Number(m.idempotencyKey?.split(":")[2]), m]));

      const back = cur.lines.flatMap((l, i) => {
        const m = byLine.get(l.lineNo);
        return m ? [{ l, i, m }] : [];
      });
      const moves: MovementLine[] = back.map(({ l, m }) => ({
        itemId: m.itemId, quantity: m.quantity.neg(), type: "PURCHASE_IN", refType: REF.CANCEL, refId: cur.id,
        idempotencyKey: keys.stockOut(cur.id, l.lineNo), note: `Cancelled bill ${cur.number}`, unitCost: m.unitCost,
      }));
      const out = await postMovements(tx, ctx, moves, { dryRun, reversing: true }).catch((e) => {
        if (!(e instanceof StockRefusal)) throw e;
        const { l, i, m } = back[e.index];
        const d = e.error.details;
        throw lineRefusal(e, i, e.error.code === "INSUFFICIENT_STOCK" && d
          ? `Can't cancel: only ${d.onHand} of the ${m.quantity} ${l.unitName} of ${l.itemName} from this bill are still in stock.`
          : undefined);
      });
      const lines: StockChange[] = cur.lines.map((l) => {
        const k = back.findIndex((b) => b.l.lineNo === l.lineNo);
        return {
          lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, unit: l.unitName, tracksStock: k >= 0,
          onHandBefore: out[k]?.onHandBefore ?? null, onHandAfter: out[k]?.onHandAfter ?? null,
        };
      });
      if (dryRun) return { replayed: false, lines };

      await tx.purchase.updateMany({
        where: { id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Purchase", entityId: id, action: "CANCEL",
        oldValue: { ...snapshotOf(headerOf(cur), cur.lines), status: "RECEIVED", number: cur.number }, newValue: { status: "CANCELLED", reason },
      });
      return { replayed: false, lines };
    };

    const done = dryRun ? await work(client) : await client.$transaction(work);
    const [bill, company] = await Promise.all([viewOf(client, role, id), client.company.findUnique({ where: { id: co }, select: { settings: true } })]);
    const closed = done.replayed ? null : closedReason(company ?? {}, bill.billDate);
    return { purchase: bill, lines: done.lines, replayed: done.replayed, warning: closed && `${closed} Check with your accountant before cancelling this bill.` };
  });
}

/** Discards a draft (any member): it stays in the list as Cancelled, with no number and no stock effect. */
export async function discardDraft(ctx: Ctx, input: unknown): Promise<PurchaseResult<{ purchase: PurchaseView; replayed: boolean }>> {
  const p = discardInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id } = p.data;

  return run(ctx, "purchase.discard", async (ctx, client, role) => {
    const co = ctx.companyId;
    const replayed = await client.$transaction(async (tx) => {
      const cur = await lockPurchase(tx, co, id, true);
      if (cur.status === "CANCELLED" && !cur.number) return true;
      if (cur.status !== "DRAFT") throw new PurchaseRefusal(refuse.wrongStatus("Only a draft can be discarded. Cancel a received bill instead."));
      if (cur.version !== p.data.version) throw new PurchaseRefusal(refuse.stale());
      await tx.purchase.updateMany({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, version: { increment: 1 } } });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Purchase", entityId: id, action: "DISCARD", oldValue: { ...snapshotOf(headerOf(cur), cur.lines), status: "DRAFT" }, newValue: { status: "CANCELLED" } });
      return false;
    });
    return { purchase: await viewOf(client, role, id), replayed };
  });
}

// ---------- Copy ----------

/**
 * A new draft with the same supplier, bill number, dates, lines and note. It is
 * not checked for a duplicate bill number here: saving or receiving it is, so
 * a copy of a bill that is still active needs a new number (or the original
 * cancelled) first. A retry with the same requestId returns the same draft.
 */
export async function copyPurchase(ctx: Ctx, input: unknown): Promise<PurchaseResult<{ purchase: PurchaseView; replayed: boolean }>> {
  const p = copyInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };

  return run(ctx, "purchase.copy", async (ctx, client, role) => {
    const co = ctx.companyId;
    const out = await client.$transaction(async (tx) => {
      const requestKey = keys.newPurchase(p.data.requestId);
      const done = await tx.purchase.findFirst({ where: { requestKey }, select: { id: true } });
      if (done) return { id: done.id, replayed: true };
      const src = await lockPurchase(tx, co, p.data.id, false);
      const bill = priceBill(src.lines.map((l) => ({ ...l })), src.supplyType, null) as PricedBill; // no printed figures: never a mismatch
      const header: Header = {
        ...headerOf(src), billCgst: null, billSgst: null, billIgst: null,
        cgst: bill.cgst, sgst: bill.sgst, igst: bill.igst, total: bill.computed.plus(src.roundOff),
      };
      const rows = src.lines.map((l, i) => ({ ...l, cgst: bill.lines[i].cgst, sgst: bill.lines[i].sgst, igst: bill.lines[i].igst, lineTotal: bill.lines[i].total }));
      const created = await tx.purchase.create({
        data: { companyId: co, ...header, requestKey, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null },
      });
      await lockItems(tx, co, src.lines.map((l) => l.itemId));
      await tx.purchaseLine.createMany({
        data: rows.map((l) => ({
          companyId: co, purchaseId: created.id, lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName,
          quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxableAmount: l.taxableAmount, taxRate: l.taxRate,
          cgst: l.cgst, sgst: l.sgst, igst: l.igst, lineTotal: l.lineTotal, gstNotClaimable: l.gstNotClaimable,
        })),
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Purchase", entityId: created.id, action: "CREATE",
        newValue: { ...snapshotOf(header, rows), copiedFrom: src.id },
      });
      return { id: created.id, replayed: false };
    });
    return { purchase: await viewOf(client, role, out.id), replayed: out.replayed };
  });
}

// ---------- Reads ----------

export function getPurchase(ctx: Ctx, id: unknown): Promise<PurchaseResult<PurchaseView>> {
  return run(ctx, "purchase.read", (_ctx, client, role) => {
    if (typeof id !== "string" || !id || id.length > 40) throw new PurchaseRefusal(refuse.notFound());
    return viewOf(client, role, id);
  });
}

/** A contact's bills in figures, over all of them. Cancelled and discarded bills count nowhere. */
export function getSupplierSummary(ctx: Ctx, supplierId: unknown): Promise<PurchaseResult<SupplierSummary>> {
  return run(ctx, "purchase.read", async (_ctx, client) => {
    const contact =
      typeof supplierId === "string" && supplierId && supplierId.length <= 40
        ? await client.contact.findFirst({ where: { id: supplierId }, select: { id: true } })
        : null;
    if (!contact) throw new PurchaseRefusal(refuse.contactNotFound());
    const groups = await client.purchase.groupBy({
      by: ["status"],
      where: { supplierId: contact.id, status: { in: ["RECEIVED", "DRAFT"] } },
      _count: { _all: true },
      _sum: { total: true },
      _max: { billDate: true },
    });
    const received = groups.find((g) => g.status === "RECEIVED");
    return {
      billsReceived: received?._count._all ?? 0,
      valueReceived: received?._sum.total ? text(received._sum.total) : "0",
      lastBillDate: received?._max.billDate ? day(received._max.billDate) : null,
      draftCount: groups.find((g) => g.status === "DRAFT")?._count._all ?? 0,
    };
  });
}

/** What the list's search box matches; global search uses the same. */
export const purchaseMatches = (q: string): Prisma.PurchaseWhereInput[] => [
  { number: containsText(q) },
  { billNo: containsText(q) },
  { supplierName: containsText(q) },
];

/** Bills, 25 per page: stored totals and snapshots, one query plus one count. */
export function listPurchases(ctx: Ctx, input: unknown): Promise<PurchaseResult<PurchaseList>> {
  const f = listPurchasesInput.parse(input ?? {}); // lenient: bad values fall back to defaults
  return run(ctx, "purchase.read", async (ctx, client, role) => {
    const q = f.q;
    const upTo = new Date(Date.parse(todayIst()) + (f.due === "week" ? 7 : -1) * 86_400_000).toISOString().slice(0, 10);
    const dueDocs = f.due ? await openWithDue(client, ctx.companyId, "PAID", upTo) : null;
    const where: Prisma.PurchaseWhereInput = {
      ...(dueDocs ? { id: { in: dueDocs.map((d) => d.id) } } : {}),
      ...byStatus(f.status),
      ...(f.supplierId ? { supplierId: f.supplierId } : {}),
      ...(f.from || f.to ? { billDate: { ...(f.from ? { gte: dayDate(f.from) } : {}), ...(f.to ? { lte: dayDate(f.to) } : {}) } } : {}),
      ...(q ? { OR: purchaseMatches(q) } : {}),
    };
    const orderBy: Prisma.PurchaseOrderByWithRelationInput[] = {
      newest: [{ billDate: "desc" as const }, { id: "desc" as const }],
      oldest: [{ billDate: "asc" as const }, { id: "asc" as const }],
      total_desc: [{ total: "desc" as const }, { id: "desc" as const }],
    }[f.sort];
    const [rows, total] = await Promise.all([
      client.purchase.findMany({ where, orderBy, skip: (f.page - 1) * PURCHASE_PAGE_SIZE, take: PURCHASE_PAGE_SIZE }),
      client.purchase.count({ where }),
    ]);
    return {
      rows: rows.map((r) => ({
        id: r.id, status: r.status, number: r.number, supplierId: r.supplierId, supplierName: r.supplierName, billNo: r.billNo,
        billDate: day(r.billDate), dueDate: r.dueDate ? day(r.dueDate) : null, total: text(r.total),
      })),
      total,
      page: f.page,
      pageCount: Math.max(1, Math.ceil(total / PURCHASE_PAGE_SIZE)),
      can: { cancel: isManager(role) },
      oldBalances: dueDocs?.filter((d) => d.kind === "OPENING" && (!f.supplierId || d.contactId === f.supplierId)).length ?? 0,
    };
  });
}

/** Active suppliers (and customers who are also suppliers) for the supplier picker. */
export function searchSuppliers(ctx: Ctx, input: unknown): Promise<PurchaseResult<SupplierOption[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "purchase.read", async (_ctx, client) => {
    const rows = await client.contact.findMany({
      where: { isActive: true, type: { in: ["SUPPLIER", "BOTH"] }, ...(f.q ? { name: containsText(f.q) } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      select: { id: true, name: true, taxId: true },
    });
    return rows.map((r) => {
      const snap = supplierSnapshot({ ...r, type: "SUPPLIER", isActive: true });
      return { id: r.id, name: r.name, gstin: snap.gstin, stateCode: snap.stateCode, stateName: snap.stateCode ? (GST_STATES[snap.stateCode] ?? null) : null };
    });
  });
}

/** Active items whose type can be bought, for the line item picker. */
export function searchPurchaseItems(ctx: Ctx, input: unknown): Promise<PurchaseResult<ItemOption[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "purchase.read", async (_ctx, client) => {
    const rows = await client.item.findMany({
      where: {
        isActive: true,
        kind: { canBuy: true, isActive: true },
        ...(f.q ? { OR: [{ name: containsText(f.q) }, { sku: containsText(f.q) }] } : {}),
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      include: { kind: { select: { tracksStock: true } }, unitRelation: { select: { name: true, wholeNumbers: true } } },
    });
    return rows.map((r) => ({
      id: r.id, name: r.name, sku: r.sku, unit: r.unitRelation.name, wholeNumbers: r.unitRelation.wholeNumbers,
      taxRate: text(r.taxRate), costPrice: text(r.costPrice), tracksStock: r.kind.tracksStock,
    }));
  });
}
