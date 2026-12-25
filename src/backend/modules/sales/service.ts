import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { byStatus, containsText } from "@/backend/lib/filters";
import { chargesGst } from "@/backend/lib/gst";
import { closedReason } from "@/backend/lib/gst-lock";
import { ewayLimit, ewayMayBeNeeded } from "@/backend/lib/eway";
import { GST_STATES, isGstin, stateCodeOf } from "@/backend/lib/gstin";
import { dueDayOf, isOverdue } from "@/backend/lib/due";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { isProfileComplete } from "@/backend/modules/company/schema";
import { createContact } from "@/backend/modules/contacts/service";
import { NOTE_REF } from "@/backend/modules/notes/schema";
import { creditsOn, dueOf, NOTHING, openWithDue, payStateOf, paymentSummary, paymentsOn, salesByPayment, settledOn, type Settled } from "@/backend/modules/payments/due";
import { keys as paymentKeys, moneyOf, MODES, PaymentRefusal, todayIst } from "@/backend/modules/payments/schema";
import { receivableNet, writePayment } from "@/backend/modules/payments/service";
import { currentCosts, getDefaultWarehouse, lockItems, postMovements, type MovementLine, type StockTx } from "@/backend/modules/stock/service";
import { StockRefusal } from "@/backend/modules/stock/schema";
import {
  amendInput,
  cancelInput,
  discardInput,
  idInput,
  invalidFrom,
  issueInput,
  keys,
  lineNoOfKey,
  listSalesInput,
  lookupInput,
  MAX_LINES,
  MAX_MONEY,
  priceSale,
  REF,
  refuse,
  SALE_ERROR_CODES,
  SALE_PAGE_SIZE,
  SaleRefusal,
  saveDraftInput,
  wholeNumberMessage,
  type AmendPreview,
  type AmendResult,
  type CancelResult,
  buyerWarnings,
  type CustomerOption,
  type PostalAddress,
  type IssuePreview,
  type OverLimit,
  type IssueResult,
  type PricedSale,
  type Registration,
  type SaleError,
  type SaleList,
  type SalePreview,
  type SaleResult,
  type WalkIn,
  type SaleView,
  type SaveResult,
  type SellableItemOption,
  type StockCheckLine,
  type SupplyKind,
  type Totals,
} from "./schema";

// Sales invoices (T09). Every function takes ctx and returns { ok, data } or
// { ok: false, error }. Stock goes out and back only through the stock ledger's
// postMovements. Lock order: sale row -> company -> buyer contact -> units (id
// order) -> items (id order) -> number sequence.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, SaleError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const text = (d: Decimal) => d.toString();
const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const dayBefore = (s: string) => day(new Date(dayDate(s).getTime() - 86_400_000));
const unique = <T>(xs: T[]) => [...new Set(xs)];
const lockClause = (lock: boolean, mode: "UPDATE" | "SHARE" = "UPDATE") => (lock ? Prisma.raw(`FOR ${mode}`) : Prisma.empty);
const ZERO = new Decimal(0);

// ---------- Loading ----------

export type CompanyRow = {
  name: string; taxId: string | null; gstRegistration: Registration | null; stateCode: string | null;
  addressLine: string | null; city: string | null; pincode: string | null; phone: string | null; email: string | null; settings: unknown;
};

export async function loadCompany(tx: StockTx, companyId: string, lock: boolean): Promise<CompanyRow> {
  const [row] = await tx.$queryRaw<CompanyRow[]>`
    SELECT name, "taxId", "gstRegistration", "stateCode", "addressLine", city, pincode, phone, email, settings
    FROM "Company" WHERE id = ${companyId} ${lockClause(lock, "SHARE")}`;
  return row;
}

export const setting = (settings: unknown, key: string): string | null => {
  const v = (settings as Record<string, unknown> | null)?.[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
/** GST allows 16 characters in an invoice number, e.g. INV/2026-27/0001. */
const MAX_NUMBER_LENGTH = 16;

/** The number's prefix: Settings' invoicePrefix (1 to 8 letters or digits), else INV. */
const prefixOf = (c: CompanyRow) => {
  const p = setting(c.settings, "invoicePrefix");
  return p && /^[A-Za-z0-9]{1,8}$/.test(p) ? p.toUpperCase() : "INV";
};

export type ContactRow = { id: string; name: string; taxId: string | null; type: string; isActive: boolean; address: unknown; phone: string | null };

/**
 * Locks the buyers before their invoice (lock order: contact, then sale). One with a
 * credit limit is locked for writing, so two invoices can't both slip under it.
 */
async function lockBuyers(tx: StockTx, companyId: string, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) {
    const [c] = await tx.$queryRaw<{ limited: boolean }[]>`SELECT "creditLimit" > 0 AS limited FROM "Contact" WHERE id = ${id} AND "companyId" = ${companyId}`;
    if (c) await tx.$queryRaw`SELECT id FROM "Contact" WHERE id = ${id} AND "companyId" = ${companyId} ${Prisma.raw(c.limited ? "FOR NO KEY UPDATE" : "FOR SHARE")}`;
  }
}

/** How far `adding` would take the customer past their credit limit (dues less unused credit); null within it, or with no limit. */
async function overLimit(tx: StockTx, companyId: string, contactId: string, adding: Decimal): Promise<OverLimit | null> {
  const c = await tx.contact.findFirst({ where: { id: contactId }, select: { creditLimit: true } });
  if (!c?.creditLimit.gt(0) || adding.lte(0)) return null;
  const over = (await receivableNet(tx, companyId, contactId)).plus(adding).minus(c.creditLimit);
  return over.gt(0) ? { limit: c.creditLimit.toString(), over: over.toString() } : null;
}

/** Staff are stopped; an owner or admin may continue by saying so. */
function checkLimit(found: OverLimit | null, role: Role, accepted: boolean) {
  if (found && !(accepted && isManager(role))) throw new SaleRefusal(refuse.creditLimit(found, isManager(role)));
}

/** The buyer contact; `share` holds off an archive until the transaction ends. */
export async function loadContact(tx: StockTx, companyId: string, contactId: string, share: boolean): Promise<ContactRow> {
  const [row] = await tx.$queryRaw<ContactRow[]>`
    SELECT id, name, "taxId", type::text AS type, "isActive", address, phone FROM "Contact"
    WHERE id = ${contactId} AND "companyId" = ${companyId} ${lockClause(share, "SHARE")}`;
  if (!row || row.type === "SUPPLIER") throw new SaleRefusal(refuse.contactNotFound());
  return row;
}

const NAME_TO_CODE = new Map(Object.entries(GST_STATES).map(([code, name]) => [name.toLowerCase(), code]));
export const addressState = (address: unknown): string | null => {
  const s = (address as { state?: unknown } | null)?.state;
  return typeof s === "string" ? (NAME_TO_CODE.get(s.trim().toLowerCase()) ?? null) : null;
};
export const gstinOf = (taxId: string | null) => {
  const g = taxId?.trim().toUpperCase() ?? "";
  return isGstin(g) ? g : null;
};
/** The state a contact is in: its GSTIN decides, else the state in its address. */
const contactState = (c: Pick<ContactRow, "taxId" | "address">) => stateCodeOf(gstinOf(c.taxId)) ?? addressState(c.address);

/** A saved or typed address with its keys in one order (jsonb reorders them); null when all blank. */
function addressOf(value: unknown): PostalAddress | null {
  const a = (value ?? {}) as Partial<Record<keyof PostalAddress, unknown>>;
  const part = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const out = { line1: part(a.line1), city: part(a.city), state: part(a.state), pincode: part(a.pincode) };
  return out.line1 || out.city || out.state || out.pincode ? out : null;
}

/** The buyer's address worth printing: a state on its own (filled from the invoice) is not one. */
function streetOf(value: unknown): PostalAddress | null {
  const a = addressOf(value);
  return a && (a.line1 || a.city || a.pincode) ? a : null;
}

/** The delivery address: what was sent, else the saved one while the customer stays the same. */
const deliveryOf = (sent: PostalAddress | null | undefined, saved: { contactId: string; deliveryAddress: unknown } | null, contactId: string) =>
  sent !== undefined ? addressOf(sent) : saved?.contactId === contactId ? addressOf(saved.deliveryAddress) : null;

const warningsFor = (gstin: string | null, address: unknown, subtotal: Decimal, stateCode: string | null, delivery: unknown) =>
  buyerWarnings({ gstin, address: addressOf(address), subtotal, stateCode, deliveryStateCode: addressState(delivery) });

export type Buyer = { contactId: string; name: string; gstin: string | null; stateCode: string | null };

/**
 * The buyer as the invoice keeps it. A valid GSTIN decides the state, then the state the
 * person chose, then the contact's address. `keep` is an invoice's own frozen buyer: unchanged on an edit.
 */
function buyerOf(c: ContactRow, chosenState: string | undefined, keep?: Buyer): Buyer {
  const gstin = keep ? keep.gstin : gstinOf(c.taxId);
  const chosen = chosenState && chosenState in GST_STATES ? chosenState : null;
  const state = stateCodeOf(gstin) ?? chosen ?? (keep ? keep.stateCode : addressState(c.address));
  return { contactId: c.id, name: keep ? keep.name : c.name, gstin, stateCode: state };
}

type ItemRow = {
  id: string; name: string; hsn: string | null; taxRate: Decimal; salePrice: Decimal; isActive: boolean;
  canSell: boolean; tracksStock: boolean; unitName: string; wholeNumbers: boolean;
};

async function loadItems(tx: StockTx, companyId: string, ids: string[]): Promise<Map<string, ItemRow>> {
  const rows = await tx.$queryRaw<ItemRow[]>`
    SELECT i.id, i.name, i.hsn, i."taxRate", i."salePrice", i."isActive", k."canSell", k."tracksStock", u.name AS "unitName", u."wholeNumbers"
    FROM "Item" i
    JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${companyId}
    JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${companyId}
    WHERE i."companyId" = ${companyId} AND i.id = ANY(${ids})`;
  return new Map(rows.map((r) => [r.id, r]));
}

const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;
type SaleRow = Prisma.SaleGetPayload<{ include: typeof withLines }>;

/** The invoice, with its row locked on a real write: two clicks on Issue take turns. */
async function lockSale(tx: StockTx, companyId: string, id: string, lock: boolean): Promise<SaleRow> {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Sale" WHERE id = ${id} AND "companyId" = ${companyId} ${lockClause(lock)}`;
  const row = hit && (await tx.sale.findFirst({ where: { id }, include: withLines, relationLoadStrategy: "join" }));
  if (!row) throw new SaleRefusal(refuse.notFound());
  return row;
}

// ---------- Checking and pricing lines ----------

type LineIn = { itemId: string; quantity: Decimal; unitPrice: Decimal | null; taxRate: Decimal | null };

/** Every line's item must exist, be active and sellable, and fit its unit; one refusal names all bad lines. */
function checkLines(lines: LineIn[], items: Map<string, ItemRow>, anyItem = false) {
  const details: Record<string, string> = {};
  let first: SaleError | null = null;
  lines.forEach((l, i) => {
    const it = items.get(l.itemId);
    const say = (code: SaleError["code"], name: string, message: string) => {
      const field = `lines.${i}.${name}`;
      details[field] = message;
      first ??= { code, message, field };
    };
    if (!it) say("ITEM_NOT_FOUND", "itemId", "Choose an item from the list.");
    else if (!it.isActive) say("ITEM_ARCHIVED", "itemId", `${it.name} is archived.`);
    else if (!it.canSell && !anyItem) say("NOT_SELLABLE", "itemId", `${it.name}'s type can't be sold. Change it in Item types and units.`);
    else if (it.wholeNumbers && !l.quantity.isInteger()) say("WHOLE_NUMBER_REQUIRED", "quantity", wholeNumberMessage(it.unitName));
  });
  if (first) throw new SaleRefusal({ ...(first as SaleError), details });
}

type CompanyTax = { gstRegistration: Registration | null; stateCode: string | null };

/** A bill of supply (NONE), CGST + SGST, or IGST. `known` false: a Regular business with no buyer state yet. */
function supplyOf(company: CompanyTax, buyerState: string | null): { supply: SupplyKind; known: boolean } {
  if (company.gstRegistration && !chargesGst(company.gstRegistration)) return { supply: "NONE", known: true };
  if (!company.stateCode || !buyerState) return { supply: "INTRA", known: false };
  return { supply: company.stateCode === buyerState ? "INTRA" : "INTER", known: true };
}

export const totalsOf = (p: { subtotal: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; total: Decimal }): Totals => ({
  subtotal: text(p.subtotal), cgst: text(p.cgst), sgst: text(p.sgst), igst: text(p.igst), total: text(p.total),
});

export const linePreviews = (priced: PricedSale): SalePreview["lines"] =>
  priced.lines.map((l, i) => ({
    lineNo: i + 1, unitPrice: text(l.unitPrice), taxRate: text(l.taxRate), taxableAmount: text(l.taxable),
    cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), lineTotal: text(l.total),
  }));

type Prepared = { items: Map<string, ItemRow>; lines: LineIn[]; buyer: Buyer | null; supply: SupplyKind; known: boolean; priced: PricedSale };

/** Checks and prices the lines for a buyer. `company` is the registration and state the invoice is (or will be) filed under. */
export async function prepare(
  tx: StockTx, co: string, lines: LineIn[], contact: ContactRow | null, chosenState: string | undefined, company: CompanyTax, keep?: Buyer,
  anyItem = false // a challan also carries goods that are never sold (job work material)
): Promise<Prepared> {
  const items = await loadItems(tx, co, unique(lines.map((l) => l.itemId)));
  checkLines(lines, items, anyItem);
  const buyer = contact ? buyerOf(contact, chosenState, keep) : null;
  const { supply, known } = supplyOf(company, buyer ? buyer.stateCode : (chosenState ?? null));
  const priced = priceSale(
    lines.map((l) => {
      const it = items.get(l.itemId) as ItemRow;
      return { quantity: l.quantity, unitPrice: l.unitPrice ?? it.salePrice, taxRate: l.taxRate ?? it.taxRate };
    }),
    supply
  );
  const biggest = [priced.total, priced.subtotal, ...priced.lines.map((l) => l.total)].reduce((a, b) => (b.gt(a) ? b : a), ZERO);
  if (biggest.gt(MAX_MONEY)) throw new SaleRefusal(refuse.tooLarge());
  return { items, lines, buyer, supply, known, priced };
}

export const inLines = (lines: { itemId: string; quantity: string; unitPrice?: string; taxRate?: string }[]): LineIn[] =>
  lines.map((l) => ({
    itemId: l.itemId, quantity: new Decimal(l.quantity),
    unitPrice: l.unitPrice === undefined ? null : new Decimal(l.unitPrice), taxRate: l.taxRate === undefined ? null : new Decimal(l.taxRate),
  }));

const asLineIn = (l: SaleRow["lines"][number]): LineIn => ({ itemId: l.itemId, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate });

// ---------- Stock ----------

/** Net stock an item needs across the invoice (negative: stock coming back). */
type Need = { itemName: string; unit: string; lineNos: number[]; net: Decimal };

/** Each item's stock in the default store before and after, and its shortage. */
async function stockCheck(tx: StockTx, needs: Map<string, Need>): Promise<StockCheckLine[]> {
  if (!needs.size) return [];
  const wh = await getDefaultWarehouse(tx);
  const balances = wh
    ? await tx.stockBalance.findMany({ where: { itemId: { in: [...needs.keys()] }, warehouseId: wh.id }, select: { itemId: true, quantity: true } })
    : [];
  const onHand = new Map(balances.map((b) => [b.itemId, b.quantity]));
  return [...needs].map(([itemId, n]) => {
    const have = onHand.get(itemId) ?? ZERO;
    const after = have.minus(n.net);
    return {
      itemId, itemName: n.itemName, unit: n.unit, lineNos: n.lineNos, needed: text(n.net), onHand: text(have), onHandAfter: text(after),
      shortBy: text(after.isNegative() ? after.neg() : ZERO),
    };
  });
}

const shortOf = (lines: StockCheckLine[]) => lines.filter((l) => !new Decimal(l.shortBy).isZero());

/** One refusal naming every short item. */
function insufficient(short: StockCheckLine[], change: boolean): SaleRefusal {
  const details: Record<string, string> = {};
  for (const l of short) {
    if (l.lineNos.length) details[`lines.${l.lineNos[0] - 1}.quantity`] = `Short of ${l.itemName}: need ${l.needed} ${l.unit}, have ${l.onHand}.`;
  }
  const message = change
    ? `Not enough stock for this change: ${short.map((l) => `${l.itemName} is short by ${l.shortBy} ${l.unit}`).join("; ")}.`
    : `Not enough stock to issue this invoice: ${short.map((l) => `${l.itemName} (short by ${l.shortBy} ${l.unit})`).join(", ")}.`;
  return new SaleRefusal({ code: "INSUFFICIENT_STOCK", message, details });
}

/** A stock refusal as an invoice refusal on line i. */
function lineRefusal(e: StockRefusal, i: number): SaleRefusal {
  const code = (SALE_ERROR_CODES as readonly string[]).includes(e.error.code) ? (e.error.code as SaleError["code"]) : "INVALID_INPUT";
  const field = `lines.${i}.quantity`;
  const full = `Line ${i + 1}: ${e.error.message}`;
  return new SaleRefusal({ code, message: full, field, details: { [field]: full } });
}

const activeNoteNumbers = async (tx: StockTx, saleId: string) =>
  (await tx.note.findMany({ where: { saleId, status: "ACTIVE" }, select: { number: true }, orderBy: { number: "asc" } })).map((n) => n.number);

/** The stock the invoice holds now: its current generation (the original issue, or the latest edit). */
export function currentMovements(tx: StockTx, sale: { id: string; amendCount: number }) {
  return tx.stockMovement.findMany({
    where:
      sale.amendCount === 0
        ? { refType: REF.SALE, refId: sale.id }
        : { refType: REF.AMEND, refId: sale.id, idempotencyKey: { startsWith: `${REF.AMEND}:${sale.id}:${sale.amendCount}:` } },
    orderBy: { idempotencyKey: "asc" },
  });
}

/** What the lines that move stock need: tracked items, summed per item. */
function needsOf(lines: LineIn[], items: Map<string, ItemRow>): Map<string, Need> {
  const needs = new Map<string, Need>();
  lines.forEach((l, i) => {
    const it = items.get(l.itemId) as ItemRow;
    if (!it.tracksStock) return;
    const n = needs.get(it.id) ?? { itemName: it.name, unit: it.unitName, lineNos: [], net: ZERO };
    n.lineNos.push(i + 1);
    n.net = n.net.plus(l.quantity);
    needs.set(it.id, n);
  });
  return needs;
}

// ---------- Rows and snapshots ----------

type Header = {
  contactId: string; buyerName: string; buyerGstin: string | null; buyerStateCode: string | null;
  buyerAddress: PostalAddress | null; buyerPhone: string | null; deliveryAddress: PostalAddress | null; // the buyer's two stay null on a draft
  invoiceDate: Date; dueDate: Date | null; supplyType: SupplyKind; subtotal: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; total: Decimal; note: string | null;
};
type LineRow = {
  lineNo: number; itemId: string; itemName: string; hsn: string | null; unitName: string; quantity: Decimal; unitPrice: Decimal;
  taxRate: Decimal; taxableAmount: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; lineTotal: Decimal;
};

export const snapshotOf = (h: Header, lines: LineRow[]) => ({
  contactId: h.contactId, buyerName: h.buyerName, buyerGstin: h.buyerGstin, buyerStateCode: h.buyerStateCode,
  buyerAddress: h.buyerAddress, buyerPhone: h.buyerPhone, deliveryAddress: h.deliveryAddress,
  invoiceDate: day(h.invoiceDate), dueDate: h.dueDate ? day(h.dueDate) : null, supplyType: h.supplyType,
  subtotal: text(h.subtotal), cgst: text(h.cgst), sgst: text(h.sgst), igst: text(h.igst), total: text(h.total), note: h.note,
  lines: lines.map((l) => ({
    lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, quantity: text(l.quantity),
    unitPrice: text(l.unitPrice), taxRate: text(l.taxRate), taxableAmount: text(l.taxableAmount),
    cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), lineTotal: text(l.lineTotal),
  })),
});

export const headerOf = (s: SaleRow): Header => ({
  contactId: s.contactId, buyerName: s.buyerName, buyerGstin: s.buyerGstin, buyerStateCode: s.buyerStateCode,
  buyerAddress: addressOf(s.buyerAddress), buyerPhone: s.buyerPhone, deliveryAddress: addressOf(s.deliveryAddress),
  invoiceDate: s.invoiceDate, dueDate: s.dueDate, supplyType: s.supplyType, subtotal: s.subtotal, cgst: s.cgst, sgst: s.sgst, igst: s.igst, total: s.total, note: s.note,
});

/** The header as Prisma writes it: an empty Json column is DbNull. */
export const columns = (h: Header) => ({ ...h, buyerAddress: h.buyerAddress ?? Prisma.DbNull, deliveryAddress: h.deliveryAddress ?? Prisma.DbNull });

export const lineRows = (p: Prepared): LineRow[] =>
  p.priced.lines.map((l, i) => {
    const it = p.items.get(p.lines[i].itemId) as ItemRow;
    return {
      lineNo: i + 1, itemId: it.id, itemName: it.name, hsn: it.hsn, unitName: it.unitName, quantity: p.lines[i].quantity, unitPrice: l.unitPrice,
      taxRate: l.taxRate, taxableAmount: l.taxable, cgst: l.cgst, sgst: l.sgst, igst: l.igst, lineTotal: l.total,
    };
  });

export const writeLines = (tx: StockTx, co: string, saleId: string, rows: LineRow[]) =>
  tx.saleLine.createMany({ data: rows.map((r) => ({ ...r, companyId: co, saleId })) });

/** What counts as a change to an issued invoice: the buyer, the note and each line's item, quantity, price and tax rate. */
const essence = (s: ReturnType<typeof snapshotOf>) =>
  JSON.stringify({
    contactId: s.contactId, buyerStateCode: s.buyerStateCode, note: s.note, dueDate: s.dueDate,
    buyerAddress: s.buyerAddress, deliveryAddress: s.deliveryAddress,
    lines: s.lines.map((l) => [l.itemId, l.quantity, l.unitPrice, l.taxRate]),
  });

// ---------- Reading an invoice ----------

/** Due day, overdue and what money and notes on the invoice still allow. One rule for the view and the list. */
function paymentState(s: { status: string; invoiceDate: Date; dueDate: Date | null; total: Decimal }, role: Role, settled: Settled, company: { settings?: unknown }) {
  const due = dueOf(s.total, settled);
  const noted = settled.notes > 0; // an invoice with an active note is not edited or cancelled
  const dueDay = dueDayOf(day(s.invoiceDate), s.dueDate ? day(s.dueDate) : null);
  const issued = s.status === "ISSUED";
  const closed = s.status === "CANCELLED" ? null : closedReason(company, day(s.invoiceDate));
  return {
    dueDay,
    overdue: isOverdue({ dueDay, open: issued && due.gt(0), today: todayIst() }),
    can: {
      amend: issued && !closed && !noted && !(settled.paid.plus(settled.credited).gt(0) && due.isZero()), // a fully paid invoice is locked
      cancel: issued && !closed && !noted && isManager(role) && settled.paid.plus(settled.credited).isZero(), // any payment or credit blocks it
    },
  };
}

const KIND_OF = { [REF.SALE]: "SOLD", [REF.AMEND]: "AMENDED_OUT", [REF.AMEND_REVERSE]: "AMENDED_BACK", [REF.CANCEL]: "CANCELLED", [NOTE_REF.NOTE]: "RETURNED", [NOTE_REF.NOTE_CANCEL]: "RETURN_CANCELLED" } as const;

async function viewOf(client: Db, role: Role, id: string): Promise<SaleView> {
  const s = await client.sale.findFirst({ where: { id }, include: withLines, relationLoadStrategy: "join" });
  if (!s) throw new SaleRefusal(refuse.notFound());
  const draft = s.status === "DRAFT";
  // Everything that only needs the invoice itself is read together.
  const [challan, notes, amendRows, company, wh, contact, bank, pay] = await Promise.all([
    s.challanId ? client.challan.findFirst({ where: { id: s.challanId }, select: { id: true, number: true } }) : null,
    client.note.findMany({ where: { saleId: s.id }, include: { lines: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    client.auditLog.findMany({ where: { entity: "Sale", entityId: s.id, action: "AMEND" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    client.company.findUnique({ where: { id: s.companyId } }),
    draft ? getDefaultWarehouse(client) : null,
    client.contact.findFirst({ where: { id: s.contactId }, select: { address: true, phone: true } }),
    // Staff print invoices, so they get this one account's details and nothing else about money.
    client.moneyAccount.findFirst({ where: { showOnInvoice: true, isActive: true }, select: { name: true, bankName: true, accountNumber: true, ifsc: true } }),
    paymentSummary(client, s.companyId, "SALE", s.id, s.total),
  ]);
  if (!company) throw new SaleRefusal(refuse.notFound());
  const originalLine = new Map(notes.flatMap((n) => n.lines.map((l) => [`${n.id}:${l.lineNo}`, l.originalLineNo] as const)));
  const returned = new Map<number, Decimal>();
  for (const n of notes) {
    if (n.status !== "ACTIVE" || n.kind !== "SALE_CREDIT") continue;
    for (const l of n.lines) returned.set(l.originalLineNo, (returned.get(l.originalLineNo) ?? ZERO).plus(l.quantity));
  }
  const moves = await client.stockMovement.findMany({
    where: {
      OR: [
        { refId: s.id, refType: { in: Object.values(REF) } },
        { refId: { in: notes.map((n) => n.id) }, refType: { in: Object.values(NOTE_REF) } },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const itemIds = unique([...s.lines.map((l) => l.itemId), ...moves.map((m) => m.itemId)]);
  const userIds = unique([s.createdById, s.issuedById, s.cancelledById, s.amendedById, ...notes.flatMap((n) => [n.createdById, n.cancelledById]), ...amendRows.map((a) => a.userId)].filter((u): u is string => !!u));
  const [items, users, balances] = await Promise.all([
    client.item.findMany({
      relationLoadStrategy: "join",
      where: { id: { in: itemIds } },
      select: { id: true, name: true, kind: { select: { tracksStock: true } }, unitRelation: { select: { name: true, wholeNumbers: true } } },
    }),
    client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }),
    wh ? client.stockBalance.findMany({ where: { itemId: { in: itemIds }, warehouseId: wh.id }, select: { itemId: true, quantity: true } }) : [],
  ]);
  const settled = { paid: new Decimal(pay.paid), credited: new Decimal(pay.credited), debits: new Decimal(pay.debitNotes), notes: notes.filter((n) => n.status === "ACTIVE").length };
  const state = paymentState(s, role, settled, company);
  const onHand = new Map(balances.map((b) => [b.itemId, b.quantity]));
  const info = new Map(items.map((i) => [i.id, i]));
  const names = new Map(users.map((u) => [u.id, u.name]));
  const by = (userId: string | null) => ({ userId, name: userId ? (names.get(userId) ?? null) : null });
  const frozen = s.companyGstRegistration !== null; // set when issued
  const registration = (frozen ? s.companyGstRegistration : company.gstRegistration) as Registration | null;
  const stateCode = frozen ? s.companyStateCode : company.stateCode;
  const { known } = supplyOf({ gstRegistration: registration, stateCode }, s.buyerStateCode);
  const complete = isProfileComplete(company);
  const billOfSupply = s.supplyType === "NONE";
  const need = new Map<string, Decimal>();
  for (const l of s.lines) if (info.get(l.itemId)?.kind.tracksStock) need.set(l.itemId, (need.get(l.itemId) ?? ZERO).plus(l.quantity));

  return {
    id: s.id,
    status: s.status,
    number: s.number,
    version: s.version,
    invoiceDate: day(s.invoiceDate),
    supplyType: s.supplyType,
    supplyTypeKnown: known,
    billOfSupply,
    billOfSupplyStatement: !billOfSupply
      ? null
      : registration === "COMPOSITION"
        ? "Composition taxable person, not eligible to collect tax on supplies."
        : "Bill of supply. GST is not charged on this invoice.",
    note: s.note,
    buyer: {
      contactId: s.contactId, name: s.buyerName, gstin: s.buyerGstin, stateCode: s.buyerStateCode,
      stateName: s.buyerStateCode ? (GST_STATES[s.buyerStateCode] ?? null) : null,
      address: draft ? streetOf(contact?.address) : addressOf(s.buyerAddress),
      phone: draft ? (contact?.phone ?? null) : s.buyerPhone,
      contactPhone: contact?.phone ?? null,
    },
    deliveryAddress: addressOf(s.deliveryAddress),
    challan,
    ewayBill: {
      number: s.ewayBillNo,
      date: s.ewayBillDate,
      mayBeNeeded:
        s.status !== "CANCELLED" &&
        ewayMayBeNeeded({
          lines: s.lines, companyStateCode: stateCode, limit: ewayLimit(company.settings, stateCode),
          placeStateCode: addressState(s.deliveryAddress) ?? s.buyerStateCode,
        }),
    },
    reverseCharge: s.reverseCharge,
    bank,
    warnings: draft ? warningsFor(s.buyerGstin, contact?.address, s.subtotal, s.buyerStateCode, s.deliveryAddress) : [],
    seller: {
      name: company.name, gstin: frozen ? s.companyGstin : company.taxId, stateCode, stateName: stateCode ? (GST_STATES[stateCode] ?? null) : null,
      registration, addressLine: company.addressLine, city: company.city, pincode: company.pincode, phone: company.phone, email: company.email,
      footer: setting(company.settings, "invoiceFooter"),
    },
    totals: totalsOf(s),
    ...pay,
    dueDate: s.dueDate ? day(s.dueDate) : null,
    dueDay: state.dueDay,
    overdue: state.overdue,
    closed: s.status === "CANCELLED" ? null : closedReason(company, day(s.invoiceDate)),
    lines: s.lines.map((l) => {
      const have = onHand.get(l.itemId) ?? ZERO;
      const total = need.get(l.itemId);
      const short = total && total.gt(have) ? total.minus(have) : null;
      return {
        lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, quantity: text(l.quantity),
        unitPrice: text(l.unitPrice), taxRate: text(l.taxRate), taxableAmount: text(l.taxableAmount),
        cgst: text(l.cgst), sgst: text(l.sgst), igst: text(l.igst), lineTotal: text(l.lineTotal),
        tracksStock: info.get(l.itemId)?.kind.tracksStock ?? false,
        wholeNumbers: info.get(l.itemId)?.unitRelation.wholeNumbers ?? false,
        returned: text(returned.get(l.lineNo) ?? ZERO),
        onHand: draft && total ? text(have) : null,
        shortBy: draft && short ? text(short) : null,
      };
    }),
    stock: moves.map((m) => ({
      lineNo: originalLine.get(`${m.refId}:${lineNoOfKey(m.idempotencyKey)}`) ?? lineNoOfKey(m.idempotencyKey), itemId: m.itemId, itemName: info.get(m.itemId)?.name ?? "", unit: info.get(m.itemId)?.unitRelation.name ?? "",
      kind: KIND_OF[m.refType as keyof typeof KIND_OF], quantity: text(m.quantity), createdAt: m.createdAt.toISOString(),
    })),
    notes: notes.map((n) => ({
      id: n.id, number: n.number, kind: n.kind as "SALE_CREDIT" | "SALE_DEBIT", date: day(n.date), total: text(n.total), cancelled: n.status === "CANCELLED",
    })),
    history: [
      { event: "CREATED" as const, at: s.createdAt.toISOString(), by: by(s.createdById), detail: null },
      ...(s.issuedAt ? [{ event: "ISSUED" as const, at: s.issuedAt.toISOString(), by: by(s.issuedById), detail: s.number }] : []),
      ...amendRows.map((a) => ({
        event: "AMENDED" as const, at: a.createdAt.toISOString(), by: by(a.userId), detail: (a.newValue as { reason?: string } | null)?.reason ?? null,
      })),
      ...(s.cancelledAt
        ? [{ event: s.number ? ("CANCELLED" as const) : ("DISCARDED" as const), at: s.cancelledAt.toISOString(), by: by(s.cancelledById), detail: s.cancelReason }]
        : []),
      ...notes.flatMap((n) => [
        { event: n.kind === "SALE_DEBIT" ? ("DEBIT_NOTE" as const) : ("CREDIT_NOTE" as const), at: n.createdAt.toISOString(), by: by(n.createdById), detail: n.number },
        ...(n.cancelledAt ? [{ event: "NOTE_CANCELLED" as const, at: n.cancelledAt.toISOString(), by: by(n.cancelledById), detail: n.number }] : []),
      ]),
    ].sort((a, b) => a.at.localeCompare(b.at)),
    amended: s.amendCount > 0 && s.amendedAt ? { count: s.amendCount, at: s.amendedAt.toISOString(), by: by(s.amendedById), reason: s.amendReason } : null,
    cancelReason: s.cancelReason,
    createdBy: by(s.createdById),
    source: s.source,
    agentId: s.agentId,
    companyComplete: complete,
    can: {
      edit: draft,
      issue: draft && complete,
      discard: draft,
      ...state.can,
      print: !draft,
      pay: s.status === "ISSUED",
      correct: s.status === "ISSUED" && isManager(role),
    },
  };
}

// ---------- Saving a draft ----------

/**
 * Saves a draft, or with dryRun works out its totals without locks or writes.
 * New: send `requestId` (a retry returns the draft it already made). Existing:
 * send `id` and the `version` you loaded (an old one gives STALE). The same
 * values again change nothing. A draft has no number and moves no stock.
 */
export async function saveSaleDraft(ctx: Ctx, input: unknown): Promise<SaleResult<SaveResult>> {
  const p = saveDraftInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.lines.length > MAX_LINES) return { ok: false, error: refuse.tooManyLines() };

  return run(ctx, "sale.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    if (!dateAllowed(role, v.invoiceDate)) throw new SaleRefusal(refuse.dateNotAllowed());
    const zero = v.lines.findIndex((l) => l.unitPrice !== undefined && new Decimal(l.unitPrice).isZero());
    if (zero >= 0 && !isManager(role)) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can invoice a line at a price of 0.", `lines.${zero}.unitPrice`));
    const check = async (tx: StockTx, lock: boolean) => {
      const contact = v.contactId ? await loadContact(tx, co, v.contactId, lock) : null; // null: a preview only
      if (contact && !contact.isActive) throw new SaleRefusal(refuse.contactArchived());
      const company = await loadCompany(tx, co, false);
      return { contact, prep: await prepare(tx, co, inLines(v.lines), contact, v.buyerStateCode, company) };
    };

    if (v.dryRun) {
      const c = await check(client, false);
      const preview: SalePreview = {
        supplyType: c.prep.supply, supplyTypeKnown: c.prep.known, buyerStateCode: c.prep.buyer?.stateCode ?? v.buyerStateCode ?? null,
        lines: linePreviews(c.prep.priced), totals: totalsOf(c.prep.priced),
        warnings: c.contact
          ? warningsFor(c.prep.buyer?.gstin ?? null, c.contact.address, c.prep.priced.subtotal, c.prep.buyer?.stateCode ?? null, v.deliveryAddress)
          : [],
      };
      return { sale: null, preview, changed: true, replayed: false };
    }

    const saved = await client.$transaction(async (tx) => {
      let current: SaleRow | null = null;
      if (v.id) {
        current = await lockSale(tx, co, v.id, true);
        if (current.status !== "DRAFT") throw new SaleRefusal(refuse.notDraft());
        if (current.version !== v.version) throw new SaleRefusal(refuse.stale());
      } else {
        const done = await tx.sale.findFirst({ where: { requestKey: keys.newSale(v.requestId as string) }, select: { id: true } });
        if (done) {
          const first = await tx.auditLog.findFirst({ where: { entity: "Sale", entityId: done.id, action: "CREATE" }, select: { newValue: true } });
          const was = (first?.newValue as { request?: string } | null)?.request;
          if (was !== undefined && was !== requestOf(v)) throw new SaleRefusal(refuse.keyReused());
          return { id: done.id, changed: false, replayed: true };
        }
      }

      const c = await check(tx, true);
      const contact = c.contact as ContactRow;
      const buyer = c.prep.buyer as Buyer;
      const priced = c.prep.priced;
      const header: Header = {
        contactId: contact.id, buyerName: buyer.name, buyerGstin: buyer.gstin, buyerStateCode: buyer.stateCode,
        buyerAddress: null, buyerPhone: null, deliveryAddress: deliveryOf(v.deliveryAddress, current, contact.id), invoiceDate: dayDate(v.invoiceDate), dueDate: dueOrKeep(v.dueDate, current),
        supplyType: c.prep.supply, subtotal: priced.subtotal, cgst: priced.cgst, sgst: priced.sgst, igst: priced.igst, total: priced.total, note: v.note || null,
      };
      if (header.dueDate && header.dueDate < header.invoiceDate) throw new SaleRefusal(refuse.dueBeforeInvoice());
      const rows = lineRows(c.prep);
      const after = snapshotOf(header, rows);
      if (v.buyerStateCode && !contactState(contact)) await fillContactState(tx, co, contact, v.buyerStateCode, ctx.userId);

      if (current) {
        const before = snapshotOf(headerOf(current), current.lines);
        if (JSON.stringify(before) === JSON.stringify(after)) return { id: current.id, changed: false, replayed: false };
        await tx.sale.updateMany({ where: { id: current.id }, data: { ...columns(header), version: { increment: 1 } } });
        await tx.saleLine.deleteMany({ where: { saleId: current.id } });
        await writeLines(tx, co, current.id, rows);
        await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Sale", entityId: current.id, action: "UPDATE", oldValue: before, newValue: after });
        return { id: current.id, changed: true, replayed: false };
      }

      const created = await tx.sale.create({
        data: {
          companyId: co, ...columns(header), requestKey: keys.newSale(v.requestId as string), createdById: ctx.userId,
          source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
        },
      });
      await writeLines(tx, co, created.id, rows);
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Sale", entityId: created.id, action: "CREATE", newValue: { ...after, request: requestOf(v) } });
      return { id: created.id, changed: true, replayed: false };
    });
    return { sale: await viewOf(client, role, saved.id), preview: null, changed: saved.changed, replayed: saved.replayed };
  });
}

// ---------- Issue ----------

/** The draft as it would be issued today: current buyer, company registration and items. */
async function prepareIssue(tx: StockTx, co: string, cur: SaleRow, lock: boolean) {
  const company = await loadCompany(tx, co, lock);
  if (!isProfileComplete(company)) throw new SaleRefusal(refuse.profileMissing());
  const contact = await loadContact(tx, co, cur.contactId, lock);
  if (!contact.isActive) throw new SaleRefusal(refuse.contactArchived());
  if (cur.lines.length === 0) throw new SaleRefusal(refuse.noLines());
  const lines = cur.lines.map(asLineIn);
  if (lock) await lockItems(tx, co, unique(lines.map((l) => l.itemId)));
  const prep = await prepare(tx, co, lines, contact, cur.buyerStateCode ?? undefined, company);
  if (!prep.known) throw new SaleRefusal(refuse.buyerState());
  return { ...prep, company, contact, buyer: prep.buyer as Buyer };
}

/** What issuing would do, without locks or writes: each item's stock before and after, and every shortage. */
export function previewIssue(ctx: Ctx, input: unknown): Promise<SaleResult<IssuePreview>> {
  const p = idInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  return run(ctx, "sale.read", async (ctx, client) => {
    const co = ctx.companyId;
    const cur = await lockSale(client, co, p.data.id, false);
    if (cur.status !== "DRAFT") throw new SaleRefusal(cur.status === "ISSUED" ? refuse.alreadyIssued() : refuse.notDraft());
    const prep = await prepareIssue(client, co, cur, false);
    const lines = await stockCheck(client, needsOf(prep.lines, prep.items));
    const creditLimit = await overLimit(client, co, prep.buyer.contactId, prep.priced.total);
    const warnings = warningsFor(prep.buyer.gstin, prep.contact.address, prep.priced.subtotal, prep.buyer.stateCode, cur.deliveryAddress);
    return { ok: shortOf(lines).length === 0, lines, shortages: shortOf(lines), totals: totalsOf(prep.priced), creditLimit, warnings };
  });
}

/**
 * Issues a draft in one transaction: checks every line, posts the stock out for
 * tracked items, freezes the buyer and company details and gives the invoice its
 * number. A shortage refuses the whole invoice naming every short item. Issuing
 * again returns the same result (replayed). With dryRun it checks only.
 */
export async function issueInvoice(ctx: Ctx, input: unknown): Promise<SaleResult<IssueResult>> {
  const p = issueInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun } = p.data;
  const pay = p.data.payment;
  const amount = pay ? moneyOf(pay.amount) : null;
  if (pay) {
    if (!amount) return { ok: false, error: refuse.payment({ code: "AMOUNT_INVALID", message: "Enter an amount above 0 with at most 2 decimals.", field: "amount" }) };
    if (!(MODES as readonly string[]).includes(pay.mode)) return { ok: false, error: refuse.payment({ code: "MODE_INVALID", message: `Choose how it was paid: ${MODES.join(", ")}.`, field: "mode" }) };
    if ((pay.paidOn ?? todayIst()) > todayIst()) return { ok: false, error: refuse.payment({ code: "DATE_IN_FUTURE", message: "The payment date can't be in the future.", field: "paidOn" }) };
  }

  return run(ctx, "sale.issue", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !dryRun;
      if (lock) await lockBuyers(tx, co, [(await lockSale(tx, co, id, false)).contactId]);
      const cur = await lockSale(tx, co, id, lock);
      if (cur.status === "ISSUED") return { replayed: true, lines: [] as StockCheckLine[] };
      if (cur.status === "CANCELLED") throw new SaleRefusal(refuse.notDraft());
      if (cur.version !== p.data.version) throw new SaleRefusal(refuse.stale());
      if (!dateAllowed(role, day(cur.invoiceDate))) throw new SaleRefusal(refuse.dateNotAllowed());
      const closed = closedReason(await loadCompany(tx, co, lock), day(cur.invoiceDate));
      if (closed) throw new SaleRefusal(refuse.monthClosed(`${closed} Choose a later invoice date.`));

      const prep = await prepareIssue(tx, co, cur, lock);
      const stock = await stockCheck(tx, needsOf(prep.lines, prep.items));
      if (shortOf(stock).length) throw insufficient(shortOf(stock), false);
      // "Paid now" never adds to what is owed.
      const credit = await overLimit(tx, co, prep.buyer.contactId, prep.priced.total.minus(amount ?? ZERO));
      checkLimit(credit, role, p.data.overLimit);

      const moves: MovementLine[] = [];
      const moveLine: number[] = []; // moves[k] is invoice line moveLine[k]
      const costs = await currentCosts(tx, co, prep.lines.map((l) => l.itemId)); // saved for gross profit
      prep.lines.forEach((l, i) => {
        if (!(prep.items.get(l.itemId) as ItemRow).tracksStock) return;
        moveLine.push(i);
        moves.push({
          itemId: l.itemId, quantity: l.quantity.neg(), type: "SALE_OUT", refType: REF.SALE, refId: cur.id,
          idempotencyKey: keys.stockOut(cur.id, i + 1), note: `Invoice to ${prep.buyer.name}`, unitCost: costs.get(l.itemId) ?? null,
        });
      });
      await postMovements(tx, ctx, moves, { dryRun }).catch((e) => {
        throw e instanceof StockRefusal ? lineRefusal(e, moveLine[e.index]) : e;
      });
      if (dryRun) {
        if (pay?.paidOn && pay.paidOn < day(cur.invoiceDate)) throw new SaleRefusal(refuse.payment({ code: "DATE_BEFORE_DOCUMENT", message: `The invoice is dated ${day(cur.invoiceDate)}. The payment can't be dated before it.`, field: "paidOn" }));
        if (amount && amount.gt(prep.priced.total)) throw new SaleRefusal(refuse.payment({ code: "OVER_DUE", message: `The invoice is only ${prep.priced.total.toString()}. Take at most that now.`, field: "amount" }));
        return { replayed: false, lines: stock };
      }

      const priced = prep.priced;
      const header: Header = {
        ...headerOf(cur), contactId: prep.buyer.contactId, buyerName: prep.buyer.name, buyerGstin: prep.buyer.gstin, buyerStateCode: prep.buyer.stateCode,
        buyerAddress: streetOf(prep.contact.address), buyerPhone: prep.contact.phone,
        supplyType: prep.supply, subtotal: priced.subtotal, cgst: priced.cgst, sgst: priced.sgst, igst: priced.igst, total: priced.total,
      };
      const rows = lineRows(prep);
      await tx.saleLine.deleteMany({ where: { saleId: id } });
      await writeLines(tx, co, id, rows);

      // The number last: its row lock lasts to commit, so numbers have no gaps.
      const period = financialYear(cur.invoiceDate);
      const prefix = prefixOf(prep.company);
      const number = formatNumber(prefix, period, await takeNumber(tx, co, "SALE", period));
      // The 10,000th invoice of a year would make a 17-character number with a 3-letter prefix: refused here,
      // and the rollback gives the number back. A 2-letter prefix still fits.
      if (number.length > MAX_NUMBER_LENGTH) throw new SaleRefusal(refuse.numberLimit(prefix.length > 2));
      await tx.sale.updateMany({
        where: { id },
        data: {
          ...columns(header), status: "ISSUED", number, issuedAt: new Date(), issuedById: ctx.userId, version: { increment: 1 },
          companyGstin: prep.company.taxId, companyStateCode: prep.company.stateCode, companyGstRegistration: prep.company.gstRegistration,
        },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Sale", entityId: id, action: "ISSUE",
        oldValue: { status: "DRAFT" },
        newValue: { ...snapshotOf(header, rows), status: "ISSUED", number, stock: stock.map((l) => ({ itemId: l.itemId, quantity: l.needed })), ...(credit ? { creditLimitOverride: credit } : {}) },
      });
      if (pay && amount) {
        // The receipt in the same transaction: if it is refused the invoice is not issued either.
        // Its key is per invoice, so a second try can never make a second receipt.
        const receipt: Parameters<typeof writePayment>[3] = { direction: "RECEIVED", contactId: header.contactId, mode: pay.mode, reference: pay.reference, paidOn: pay.paidOn ?? todayIst(), accountId: pay.accountId, note: `Taken with invoice ${number}`, allocations: [{ documentId: id, amount: pay.amount }] };
        await writePayment(tx, ctx, paymentKeys.issuePayment(id), receipt, amount).catch((e) => {
          throw e instanceof PaymentRefusal ? new SaleRefusal(refuse.payment(e.error)) : e;
        });
      }
      return { replayed: false, lines: stock };
    };

    const done = dryRun ? await work(client) : await client.$transaction(work);
    return { sale: await viewOf(client, role, id), lines: done.lines, replayed: done.replayed };
  });
}

// ---------- Edit an issued invoice ----------

type AmendIn = ReturnType<typeof amendInput.parse>;

/** Everything an edit needs, worked out once: the new invoice, the stock it holds now and the net change. */
async function prepareAmend(tx: StockTx, co: string, v: AmendIn, cur: SaleRow, lock: boolean, role: Role) {
  // A fully paid invoice is locked; a partly paid one stays editable under the rules below.
  // An edit keeps the invoice date, so this covers the old and the new one.
  const closed = closedReason(await loadCompany(tx, co, lock), day(cur.invoiceDate));
  if (closed) throw new SaleRefusal(refuse.monthClosed(closed));
  const settled = (await settledOn(tx, co, "SALE", [cur.id])).get(cur.id);
  if (settled?.notes) throw new SaleRefusal(refuse.hasNotes(await activeNoteNumbers(tx, cur.id)));
  const applied = settled?.paid.plus(settled.credited); // credit here is from another document's note
  const paid = applied?.gt(0) ? applied : undefined;
  if (paid && dueOf(cur.total, settled).isZero()) throw new SaleRefusal(refuse.fullyPaid());
  const contact = await loadContact(tx, co, v.contactId, lock);
  const same = contact.id === cur.contactId;
  if (!same && !contact.isActive) throw new SaleRefusal(refuse.contactArchived());
  const keep = same ? { contactId: cur.contactId, name: cur.buyerName, gstin: cur.buyerGstin, stateCode: cur.buyerStateCode } : undefined;
  const old = await currentMovements(tx, cur);
  const lines = inLines(v.lines);
  if (lines.length === 0) throw new SaleRefusal(refuse.noLines());
  if (lock) await lockItems(tx, co, unique([...lines.map((l) => l.itemId), ...old.map((m) => m.itemId)]));
  const prep = await prepare(tx, co, lines, contact, v.buyerStateCode, { gstRegistration: cur.companyGstRegistration, stateCode: cur.companyStateCode }, keep);
  if (!prep.known) throw new SaleRefusal(refuse.buyerState());
  const buyer = prep.buyer as Buyer;

  // Staff may change quantities, lines and the note; the customer, a price or a GST rate that
  // isn't what the invoice or the item list already has is for an owner or admin.
  if (!isManager(role)) {
    if (!same) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can change the customer on an issued invoice.", "contactId"));
    if (buyer.stateCode !== cur.buyerStateCode) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can change the customer's state on an issued invoice.", "buyerStateCode"));
    prep.lines.forEach((l, i) => {
      const it = prep.items.get(l.itemId) as ItemRow;
      const price = l.unitPrice ?? it.salePrice;
      const rate = l.taxRate ?? it.taxRate;
      const known = cur.lines.some((o) => o.itemId === l.itemId && o.unitPrice.eq(price) && o.taxRate.eq(rate)) || (it.salePrice.eq(price) && it.taxRate.eq(rate));
      if (!known) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can change a line's price or GST rate on an issued invoice.", `lines.${i}.unitPrice`));
    });
  }

  // Paid money stays with this customer and can't exceed the new total.
  if (paid) {
    if (!same) {
      const settledBy = [...(await paymentsOn(tx, co, "SALE", cur.id)).map((p) => p.number), ...(await creditsOn(tx, co, "SALE", cur.id))];
      throw new SaleRefusal(refuse.hasPayments(settledBy, "Take them off before changing the customer."));
    }
    if (prep.priced.total.lt(paid)) throw new SaleRefusal(refuse.belowPaid(paid, prep.priced.total));
  }

  const header: Header = {
    ...headerOf(cur), contactId: buyer.contactId, buyerName: buyer.name, buyerGstin: buyer.gstin, buyerStateCode: buyer.stateCode,
    // The same customer keeps what the invoice froze; what it has none of is taken now.
    buyerAddress: (same ? addressOf(cur.buyerAddress) : null) ?? streetOf(contact.address),
    buyerPhone: (same ? cur.buyerPhone : null) ?? contact.phone,
    deliveryAddress: deliveryOf(v.deliveryAddress, cur, contact.id),
    supplyType: prep.supply, subtotal: prep.priced.subtotal, cgst: prep.priced.cgst, sgst: prep.priced.sgst, igst: prep.priced.igst,
    total: prep.priced.total, note: v.note || null, dueDate: dueOrKeep(v.dueDate, cur),
  };
  if (header.dueDate && header.dueDate < header.invoiceDate) throw new SaleRefusal(refuse.dueBeforeInvoice());
  const rows = lineRows(prep);
  const before = snapshotOf(headerOf(cur), cur.lines);
  const after = snapshotOf(header, rows);

  // Net per item: what the new lines need less what this invoice holds now.
  const needs = needsOf(prep.lines, prep.items);
  const oldInfo = old.length ? await loadItems(tx, co, unique(old.map((m) => m.itemId))) : new Map<string, ItemRow>();
  for (const m of old) {
    const it = oldInfo.get(m.itemId);
    const n = needs.get(m.itemId) ?? { itemName: it?.name ?? "", unit: it?.unitName ?? "", lineNos: [], net: ZERO };
    n.net = n.net.plus(m.quantity); // the stored quantity is negative: it comes back
    needs.set(m.itemId, n);
  }
  return { buyer, prep, header, rows, before, after, old, noChange: essence(before) === essence(after), stock: await stockCheck(tx, needs) };
}

function checkAmendable(cur: SaleRow, version: number) {
  if (cur.status === "DRAFT") throw new SaleRefusal(refuse.notIssued());
  if (cur.status === "CANCELLED") throw new SaleRefusal(refuse.cancelled());
  if (cur.version !== version) throw new SaleRefusal(refuse.stale());
}

/** What an edit would change, without locks or writes: totals before and after, the stock effect per item and any shortage. */
export function previewAmend(ctx: Ctx, input: unknown): Promise<SaleResult<AmendPreview>> {
  const p = amendInput.safeParse(input);
  if (!p.success) return Promise.resolve({ ok: false, error: invalidFrom(p.error.issues) });
  if (p.data.lines.length > MAX_LINES) return Promise.resolve({ ok: false, error: refuse.tooManyLines() });
  return run(ctx, "sale.amend", async (ctx, client, role) => {
    const cur = await lockSale(client, ctx.companyId, p.data.id, false);
    checkAmendable(cur, p.data.version);
    const a = await prepareAmend(client, ctx.companyId, p.data, cur, false, role);
    const stock = a.stock.filter((l) => !new Decimal(l.needed).isZero());
    return {
      ok: !a.noChange && shortOf(stock).length === 0,
      noChange: a.noChange,
      supplyTypeBefore: cur.supplyType,
      supplyTypeAfter: a.prep.supply,
      totalsBefore: totalsOf(cur),
      totalsAfter: totalsOf(a.prep.priced),
      lines: linePreviews(a.prep.priced),
      stock,
      shortages: shortOf(stock),
      creditLimit: await overLimit(client, ctx.companyId, a.header.contactId, addedBy(cur, a.header)),
      warnings: warningsFor(a.header.buyerGstin, a.header.buyerAddress, a.header.subtotal, a.header.buyerStateCode, a.header.deliveryAddress),
    };
  });
}

/** What an edit adds to the customer's dues: the increase, or the whole total for a new customer. */
const addedBy = (cur: SaleRow, next: Header) => (next.contactId === cur.contactId ? next.total.minus(cur.total) : next.total);

/**
 * Edits an issued invoice (any member): buyer, lines and note change; the number
 * and date stay. In one transaction the stock of the old lines goes back and the
 * new lines go out, then the invoice is re-priced, its version goes up and an
 * AMEND audit row records before, after and the reason. Any shortage refuses
 * the whole edit, naming every short item.
 */
export async function amendInvoice(ctx: Ctx, input: unknown): Promise<SaleResult<AmendResult>> {
  const p = amendInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.lines.length > MAX_LINES) return { ok: false, error: refuse.tooManyLines() };

  return run(ctx, "sale.amend", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !v.dryRun;
      // An edit that changes the customer locks both.
      if (lock) await lockBuyers(tx, co, [(await lockSale(tx, co, v.id, false)).contactId, v.contactId]);
      const cur = await lockSale(tx, co, v.id, lock);
      checkAmendable(cur, v.version);
      if (!v.dryRun && v.reason.length < 3) throw new SaleRefusal(refuse.amendReason());
      const a = await prepareAmend(tx, co, v, cur, lock, role);
      if (a.noChange) throw new SaleRefusal(refuse.noChange());
      const stock = a.stock.filter((l) => !new Decimal(l.needed).isZero());
      if (shortOf(stock).length) throw insufficient(shortOf(stock), true);
      const credit = await overLimit(tx, co, a.header.contactId, addedBy(cur, a.header));
      checkLimit(credit, role, v.overLimit);

      const newNo = cur.amendCount + 1;
      const note = `Invoice ${cur.number} edited`;
      const back: MovementLine[] = a.old.map((m) => ({
        itemId: m.itemId, quantity: m.quantity.neg(), type: "SALE_OUT", refType: REF.AMEND_REVERSE, refId: cur.id,
        idempotencyKey: keys.amendBack(cur.id, newNo, lineNoOfKey(m.idempotencyKey)), note, unitCost: m.unitCost,
      }));
      const out: MovementLine[] = [];
      const outLine: number[] = [];
      // An item already on the invoice keeps the cost first saved (none before this was saved); an added one gets today's.
      const kept = new Map(a.old.map((m) => [m.itemId, m.unitCost]));
      const costs = await currentCosts(tx, co, a.prep.lines.map((l) => l.itemId).filter((id) => !kept.has(id)));
      a.prep.lines.forEach((l, i) => {
        if (!(a.prep.items.get(l.itemId) as ItemRow).tracksStock) return;
        outLine.push(i);
        out.push({
          itemId: l.itemId, quantity: l.quantity.neg(), type: "SALE_OUT", refType: REF.AMEND, refId: cur.id,
          idempotencyKey: keys.amendOut(cur.id, newNo, i + 1), note, unitCost: kept.has(l.itemId) ? kept.get(l.itemId) : (costs.get(l.itemId) ?? null),
        });
      });
      // Reversals first: the running balance is checked in order, so stock that comes back can be sold again.
      await postMovements(tx, ctx, [...back, ...out], { dryRun: v.dryRun, reversing: true }).catch((e) => {
        if (!(e instanceof StockRefusal)) throw e;
        throw e.index >= back.length ? lineRefusal(e, outLine[e.index - back.length]) : new SaleRefusal({ code: "INVALID_INPUT", message: e.error.message });
      });
      const result = { totalsBefore: totalsOf(cur), totalsAfter: totalsOf(a.prep.priced), stock, replayed: false as const };
      if (v.dryRun) return result;

      await tx.saleLine.deleteMany({ where: { saleId: cur.id } });
      await writeLines(tx, co, cur.id, a.rows);
      await tx.sale.updateMany({
        where: { id: cur.id },
        data: { ...columns(a.header), version: { increment: 1 }, amendCount: newNo, amendedAt: new Date(), amendedById: ctx.userId, amendReason: v.reason },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Sale", entityId: cur.id, action: "AMEND",
        oldValue: { ...a.before, number: cur.number, amendCount: cur.amendCount },
        newValue: {
          ...a.after, number: cur.number, amendCount: newNo, reason: v.reason, ...(credit ? { creditLimitOverride: credit } : {}), source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
          stock: [...back, ...out].map((m) => ({ itemId: m.itemId, quantity: text(m.quantity), key: m.idempotencyKey })),
        },
      });
      return result;
    };
    const done = v.dryRun ? await work(client) : await client.$transaction(work);
    return { sale: await viewOf(client, role, v.id), ...done };
  });
}

// ---------- Cancel and discard ----------

type Back = { itemId: string; quantity: Decimal; onHandAfter: string | null };

/**
 * Cancels an issued invoice (owner/admin): the stock of its current lines goes
 * back in, and the invoice stays as Cancelled with its number. Goods coming back
 * can't short anything, so this never fails for stock.
 */
export async function cancelInvoice(ctx: Ctx, input: unknown): Promise<SaleResult<CancelResult>> {
  const p = cancelInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id, dryRun, reason } = p.data;

  return run(ctx, "sale.cancel", async (ctx, client, role) => {
    const co = ctx.companyId;
    const work = async (tx: StockTx) => {
      const lock = !dryRun;
      const cur = await lockSale(tx, co, id, lock);
      if (cur.status === "CANCELLED" && cur.number) return { replayed: true, back: [] as Back[] };
      if (cur.status !== "ISSUED") throw new SaleRefusal(refuse.notIssuedCancel());
      if (cur.version !== p.data.version) throw new SaleRefusal(refuse.stale());
      const closed = closedReason(await loadCompany(tx, co, lock), day(cur.invoiceDate));
      if (closed) throw new SaleRefusal(refuse.monthClosed(closed));
      if (!dryRun && reason.length < 3) throw new SaleRefusal(refuse.reason());
      const notes = await activeNoteNumbers(tx, id);
      if (notes.length) throw new SaleRefusal(refuse.hasNotes(notes));
      const payments = await paymentsOn(tx, co, "SALE", id);
      const settledBy = [...payments.map((p) => p.number), ...(await creditsOn(tx, co, "SALE", id))]; // another note's credit counts too
      if (settledBy.length) throw new SaleRefusal(refuse.hasPayments(settledBy, "Take them off the invoice first."));

      const held = await currentMovements(tx, cur);
      const moves: MovementLine[] = held.map((m) => ({
        itemId: m.itemId, quantity: m.quantity.neg(), type: "SALE_OUT", refType: REF.CANCEL, refId: cur.id,
        idempotencyKey: keys.cancelBack(cur.id, cur.amendCount, lineNoOfKey(m.idempotencyKey)), note: `Cancelled invoice ${cur.number}`, unitCost: m.unitCost,
      }));
      const posted = await postMovements(tx, ctx, moves, { dryRun, reversing: true }).catch((e) => {
        throw e instanceof StockRefusal ? new SaleRefusal({ code: "INVALID_INPUT", message: e.error.message }) : e;
      });
      const back: Back[] = held.map((m, k) => ({ itemId: m.itemId, quantity: m.quantity.neg(), onHandAfter: posted[k]?.onHandAfter ?? null }));
      if (dryRun) return { replayed: false, back };

      await tx.sale.updateMany({
        where: { id },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, cancelReason: reason, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Sale", entityId: id, action: "CANCEL",
        oldValue: { ...snapshotOf(headerOf(cur), cur.lines), status: "ISSUED", number: cur.number, amendCount: cur.amendCount },
        newValue: { status: "CANCELLED", reason },
      });
      return { replayed: false, back };
    };

    const done = dryRun ? await work(client) : await client.$transaction(work);
    const info = done.back.length
      ? await client.item.findMany({ where: { id: { in: done.back.map((b) => b.itemId) } }, select: { id: true, name: true, unitRelation: { select: { name: true } } } })
      : [];
    const byId = new Map(info.map((i) => [i.id, i]));
    return {
      sale: await viewOf(client, role, id),
      stock: done.back.map((b) => ({
        itemId: b.itemId, itemName: byId.get(b.itemId)?.name ?? "", unit: byId.get(b.itemId)?.unitRelation.name ?? "",
        quantity: text(b.quantity), onHandAfter: b.onHandAfter,
      })),
      replayed: done.replayed,
    };
  });
}

/** Discards a draft (any member): it stays in the list as Cancelled, with no number and no stock effect. */
export async function discardSaleDraft(ctx: Ctx, input: unknown): Promise<SaleResult<{ sale: SaleView; replayed: boolean }>> {
  const p = discardInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { id } = p.data;

  return run(ctx, "sale.discard", async (ctx, client, role) => {
    const co = ctx.companyId;
    const replayed = await client.$transaction(async (tx) => {
      const cur = await lockSale(tx, co, id, true);
      if (cur.status === "CANCELLED" && !cur.number) return true;
      if (cur.status !== "DRAFT") throw new SaleRefusal({ code: "NOT_DRAFT", message: "Only a draft can be discarded. Cancel an issued invoice instead." });
      if (cur.version !== p.data.version) throw new SaleRefusal(refuse.stale());
      await tx.sale.updateMany({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: ctx.userId, version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Sale", entityId: id, action: "DISCARD",
        oldValue: { ...snapshotOf(headerOf(cur), cur.lines), status: "DRAFT" }, newValue: { status: "CANCELLED" },
      });
      return false;
    });
    return { sale: await viewOf(client, role, id), replayed };
  });
}

// ---------- Reads ----------

export function getSale(ctx: Ctx, id: unknown): Promise<SaleResult<SaleView>> {
  return run(ctx, "sale.read", (_ctx, client, role) => {
    if (typeof id !== "string" || !id || id.length > 40) throw new SaleRefusal(refuse.notFound());
    return viewOf(client, role, id);
  });
}

/** What the list's search box matches; global search uses the same. */
export const saleMatches = (q: string): Prisma.SaleWhereInput[] => [{ number: containsText(q) }, { buyerName: containsText(q) }];

/** Invoices, 25 per page: stored totals and snapshots, plus one query for what is paid on the page. */
export function listSales(ctx: Ctx, input: unknown): Promise<SaleResult<SaleList>> {
  const f = listSalesInput.parse(input ?? {}); // lenient: bad values fall back to defaults
  return run(ctx, "sale.read", async (ctx, client, role) => {
    const q = f.q;
    const late = f.due ? await openWithDue(client, ctx.companyId, "RECEIVED", dayBefore(todayIst())) : null;
    const byPayment = f.payment ? await salesByPayment(client, ctx.companyId, f.payment) : null;
    const where: Prisma.SaleWhereInput = {
      AND: [late?.map((d) => d.id), byPayment].flatMap((ids) => (ids ? [{ id: { in: ids } }] : [])),
      ...(f.mine ? { createdById: ctx.userId } : {}),
      ...byStatus(f.status),
      ...(f.contactId ? { contactId: f.contactId } : {}),
      ...(f.from || f.to ? { invoiceDate: { ...(f.from ? { gte: dayDate(f.from) } : {}), ...(f.to ? { lte: dayDate(f.to) } : {}) } } : {}),
      ...(q ? { OR: saleMatches(q) } : {}),
    };
    const orderBy: Prisma.SaleOrderByWithRelationInput[] = {
      newest: [{ invoiceDate: "desc" as const }, { id: "desc" as const }],
      oldest: [{ invoiceDate: "asc" as const }, { id: "asc" as const }],
      total_desc: [{ total: "desc" as const }, { id: "desc" as const }],
    }[f.sort];
    const [rows, total] = await Promise.all([
      client.sale.findMany({ where, orderBy, skip: (f.page - 1) * SALE_PAGE_SIZE, take: SALE_PAGE_SIZE }),
      client.sale.count({ where }),
    ]);
    const today = todayIst();
    const [settledOf, company, phones] = await Promise.all([
      settledOn(client, ctx.companyId, "SALE", rows.map((r) => r.id)),
      loadCompany(client, ctx.companyId, false),
      client.contact.findMany({ where: { id: { in: unique(rows.map((r) => r.contactId)) } }, select: { id: true, phone: true } }),
    ]);
    const phoneOf = new Map(phones.map((c) => [c.id, c.phone]));
    return {
      rows: rows.map((r) => {
        const settled = settledOf.get(r.id) ?? NOTHING;
        const state = paymentState(r, role, settled, company);
        return {
          id: r.id, status: r.status, number: r.number, contactId: r.contactId, buyerName: r.buyerName,
          invoiceDate: day(r.invoiceDate), total: text(r.total), amended: r.amendCount > 0,
          paid: text(settled.paid), due: text(dueOf(r.total, settled)), ...state,
          payment: r.status !== "ISSUED" ? null : payStateOf(r.total, settled),
          daysLate: state.overdue ? (dayDate(today).getTime() - dayDate(state.dueDay).getTime()) / 86_400_000 : 0,
          buyerPhone: phoneOf.get(r.contactId) || null,
        };
      }),
      total,
      page: f.page,
      pageCount: Math.max(1, Math.ceil(total / SALE_PAGE_SIZE)),
      can: { cancel: isManager(role) },
      oldBalances: late?.filter((d) => d.kind === "OPENING" && (!f.contactId || d.contactId === f.contactId)).length ?? 0,
    };
  });
}

/** Active customers (and suppliers who are also customers) for the buyer picker. */
export function searchCustomers(ctx: Ctx, input: unknown): Promise<SaleResult<CustomerOption[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "sale.read", async (_ctx, client) => {
    const rows = await client.contact.findMany({
      where: { isActive: true, type: { in: ["CUSTOMER", "BOTH"] }, ...(f.q ? { name: containsText(f.q) } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      select: { id: true, name: true, taxId: true, address: true },
    });
    return rows.map((r) => {
      const state = contactState(r);
      return { id: r.id, name: r.name, gstin: gstinOf(r.taxId), stateCode: state, stateName: state ? (GST_STATES[state] ?? null) : null, address: addressOf(r.address) };
    });
  });
}

/** A due date from the form: undefined keeps the saved one (none when new), "" clears it. */
const dueOrKeep = (v: string | undefined, saved: { dueDate: Date | null } | null): Date | null =>
  v === undefined ? (saved?.dueDate ?? null) : v ? dayDate(v) : null;

/** Staff date an invoice today or earlier within the current financial year; an owner or admin may use any date. */
const dateAllowed = (role: Role, date: string) =>
  date === "" || isManager(role) || (date <= todayIst() && financialYear(dayDate(date)) === financialYear(dayDate(todayIst())));

/** What a new draft asked for, in a fixed form, kept in its audit row so a retry with other values is caught. */
const requestOf = (v: { contactId: string; invoiceDate: string; note: string; buyerStateCode?: string; dueDate?: string; deliveryAddress?: PostalAddress | null; lines: { itemId: string; quantity: string; unitPrice?: string; taxRate?: string }[] }) =>
  JSON.stringify({ contactId: v.contactId, invoiceDate: v.invoiceDate, note: v.note, buyerStateCode: v.buyerStateCode ?? null, lines: v.lines.map((l) => [l.itemId, l.quantity, l.unitPrice ?? null, l.taxRate ?? null]), ...(v.dueDate ? { dueDate: v.dueDate } : {}), ...(addressOf(v.deliveryAddress) ? { deliveryAddress: addressOf(v.deliveryAddress) } : {}) });

/** A customer with no state gets the one chosen on the invoice, so it is prefilled next time. Never overwrites a state. */
async function fillContactState(tx: StockTx, co: string, c: ContactRow, code: string, userId: string) {
  const state = GST_STATES[code];
  if (!state) return;
  const old = (c.address ?? null) as Record<string, unknown> | null;
  const address = { line1: "", city: "", pincode: "", ...old, state };
  await tx.contact.updateMany({ where: { id: c.id }, data: { address } });
  await writeAudit(tx, { companyId: co, userId, entity: "Contact", entityId: c.id, action: "UPDATE", oldValue: { address: old as Prisma.InputJsonValue }, newValue: { address: address as Prisma.InputJsonValue } });
}

const WALK_IN_CODE = "WALK-IN";

/**
 * The company's one "Walk-in customer" for counter sales, made on first use through
 * the normal contact rules (a customer with code WALK-IN, in the company's own state).
 */
export function getWalkInCustomer(ctx: Ctx): Promise<SaleResult<WalkIn>> {
  return run(ctx, "sale.save", async (ctx, client) => {
    const co = ctx.companyId;
    const find = () => client.contact.findFirst({ where: { code: WALK_IN_CODE }, select: { id: true, name: true, isActive: true, type: true, address: true } });
    let c = await find();
    if (!c) {
      const [company] = await client.$queryRaw<{ stateCode: string | null }[]>`SELECT "stateCode" FROM "Company" WHERE id = ${co}`;
      const state = company?.stateCode ? (GST_STATES[company.stateCode] ?? "") : "";
      const made = await createContact(co, { type: "CUSTOMER", name: "Walk-in customer", code: WALK_IN_CODE, phone: "", email: "", taxId: "", segment: "", creditLimit: "0", addressLine: "", city: "", state, pincode: "" }, {}, ctx.userId).catch(() => null); // a parallel first use made it already
      if (made && !("ok" in made)) throw new SaleRefusal(refuse.invalid(made.errors[0]));
      c = await find();
    }
    if (!c) throw new SaleRefusal(refuse.invalid("The walk-in customer could not be made. Try again."));
    if (!c.isActive) throw new SaleRefusal(refuse.walkInArchived());
    const state = addressState(c.address);
    return { id: c.id, name: c.name, gstin: null, stateCode: state, stateName: state ? (GST_STATES[state] ?? null) : null };
  });
}

/** Active items whose type can be sold, with price, GST rate and stock on hand, for the line item picker. */
export function searchSellableItems(ctx: Ctx, input: unknown): Promise<SaleResult<SellableItemOption[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "sale.read", async (_ctx, client) => {
    const rows = await client.item.findMany({
      where: {
        isActive: true,
        kind: { canSell: true, isActive: true },
        ...(f.q ? { OR: [{ name: containsText(f.q) }, { sku: containsText(f.q) }] } : {}),
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      include: { kind: { select: { tracksStock: true } }, unitRelation: { select: { name: true, wholeNumbers: true } } },
    });
    const wh = await getDefaultWarehouse(client);
    const balances =
      wh && rows.length
        ? await client.stockBalance.findMany({ where: { itemId: { in: rows.map((r) => r.id) }, warehouseId: wh.id }, select: { itemId: true, quantity: true } })
        : [];
    const have = new Map(balances.map((b) => [b.itemId, b.quantity]));
    return rows.map((r) => ({
      id: r.id, name: r.name, sku: r.sku, unit: r.unitRelation.name, wholeNumbers: r.unitRelation.wholeNumbers,
      salePrice: text(r.salePrice), taxRate: text(r.taxRate), tracksStock: r.kind.tracksStock,
      onHand: r.kind.tracksStock ? text(have.get(r.id) ?? ZERO) : null,
    }));
  });
}
