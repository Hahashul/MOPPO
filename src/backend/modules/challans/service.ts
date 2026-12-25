import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { ewayLimit, ewayMayBeNeeded } from "@/backend/lib/eway";
import { containsText } from "@/backend/lib/filters";
import { GST_STATES, stateCodeOf } from "@/backend/lib/gstin";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { todayIst } from "@/backend/modules/payments/schema";
import {
  invalidFrom, lookupInput, MAX_LINES, refuse, SaleRefusal, type CustomerOption, type PostalAddress, type SaleError, type SellableItemOption,
} from "@/backend/modules/sales/schema";
import { addressState, gstinOf, inLines, linePreviews, lineRows, loadCompany, loadContact, prepare, totalsOf, type ContactRow } from "@/backend/modules/sales/service";
import { getDefaultWarehouse, type StockTx } from "@/backend/modules/stock/service";
import {
  CHALLAN_PAGE_SIZE,
  challanReturnInput,
  challanStepInput,
  ewayBillInput,
  listChallansInput,
  saveChallanInput,
  type ChallanList,
  type ChallanResult,
  type ChallanStatus,
  type ChallanView,
  type EwayBill,
  type SaveChallanResult,
} from "./schema";

// Batch 14. Lock order: challan row -> company -> contact -> number sequence.

type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: Parameters<typeof runService<T, SaleError>>[3]) =>
  runService<T, SaleError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ZERO = new Prisma.Decimal(0);
const LIVE = ["DRAFT", "ISSUED"] as const;
const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;

const notFound = () => new SaleRefusal({ code: "NOT_FOUND", message: "This challan doesn't exist. Reload the list and try again." });
const stale = () => new SaleRefusal({ code: "STALE", message: "Someone else changed this challan. Reload and check the changes." });
const closed = (message: string) => new SaleRefusal({ code: "NOT_DRAFT", message });
const invoiced = () => closed("An invoice was made from this challan, so it can't be changed.");

const liveInvoice = (tx: Pick<Db, "sale"> | StockTx, challanId: string) =>
  tx.sale.findFirst({ where: { challanId, status: { in: [...LIVE] } }, select: { id: true, number: true, status: true } });

const statusOf = (stored: "OPEN" | "RETURNED" | "CANCELLED", hasInvoice: boolean): ChallanStatus => (hasInvoice ? "INVOICED" : stored);

/** The challan with its row locked: two presses take turns. */
async function lockChallan(tx: StockTx, co: string, id: string) {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Challan" WHERE id = ${id} AND "companyId" = ${co} FOR UPDATE`;
  const row = hit && (await tx.challan.findFirst({ where: { id }, include: withLines }));
  if (!row) throw notFound();
  return row;
}
type ChallanRow = Awaited<ReturnType<typeof lockChallan>>;

/** Customers and suppliers both take goods; only an "invoice later" challan must go to a customer. */
async function loadParty(tx: StockTx, co: string, contactId: string, customerOnly: boolean, lock: boolean): Promise<ContactRow> {
  if (customerOnly) return loadContact(tx, co, contactId, lock);
  const row = await tx.contact.findFirst({
    where: { id: contactId },
    select: { id: true, name: true, taxId: true, type: true, isActive: true, address: true, phone: true },
  });
  if (!row) throw new SaleRefusal(refuse.contactNotFound());
  return row;
}

const hint = (
  company: { settings: unknown; stateCode: string | null },
  c: { purpose: string; buyerStateCode: string | null },
  lines: { hsn: string | null; lineTotal: Prisma.Decimal }[]
) =>
  ewayMayBeNeeded({
    lines, companyStateCode: company.stateCode, placeStateCode: c.buyerStateCode,
    limit: ewayLimit(company.settings, company.stateCode), jobWork: c.purpose === "JOB_WORK",
  });

async function viewOf(client: Db, id: string): Promise<ChallanView> {
  const c = await client.challan.findFirst({ where: { id }, include: withLines });
  if (!c) throw notFound();
  const [company, contact, invoice] = await Promise.all([
    loadCompany(client, c.companyId, false),
    client.contact.findFirst({ where: { id: c.contactId }, select: { phone: true } }),
    liveInvoice(client, c.id),
  ]);
  const stateName = (code: string | null) => (code ? (GST_STATES[code] ?? null) : null);
  const status = statusOf(c.status, !!invoice);
  const untouched = status === "OPEN" && c.lines.every((l) => l.returnedQuantity.isZero());
  return {
    id: c.id,
    number: c.number,
    purpose: c.purpose,
    status,
    version: c.version,
    challanDate: day(c.challanDate),
    supplyType: c.supplyType,
    vehicle: c.vehicle,
    transporter: c.transporter,
    note: c.note,
    buyer: {
      contactId: c.contactId, name: c.buyerName, gstin: c.buyerGstin, stateCode: c.buyerStateCode, stateName: stateName(c.buyerStateCode),
      address: c.buyerAddress as PostalAddress | null, contactPhone: contact?.phone ?? null,
    },
    seller: {
      name: company.name, gstin: company.taxId, stateCode: company.stateCode, stateName: stateName(company.stateCode), registration: company.gstRegistration,
      addressLine: company.addressLine, city: company.city, pincode: company.pincode, phone: company.phone, email: company.email,
    },
    lines: c.lines.map((l) => ({
      lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, quantity: l.quantity.toString(),
      returned: l.returnedQuantity.toString(), unitPrice: l.unitPrice.toString(), taxRate: l.taxRate.toString(),
      taxableAmount: l.taxableAmount.toString(), cgst: l.cgst.toString(), sgst: l.sgst.toString(), igst: l.igst.toString(), lineTotal: l.lineTotal.toString(),
    })),
    totals: totalsOf(c),
    ewayBill: { number: c.ewayBillNo, date: c.ewayBillDate, mayBeNeeded: status !== "CANCELLED" && hint(company, c, c.lines) },
    invoice: invoice && { id: invoice.id, number: invoice.number, status: invoice.status as "DRAFT" | "ISSUED" },
    can: {
      edit: untouched,
      recordReturn: status === "OPEN" || status === "RETURNED",
      cancel: untouched,
      makeInvoice: status === "OPEN" && c.purpose === "INVOICE_LATER",
    },
  };
}

const snapshotOf = (
  c: {
    contactId: string; buyerName: string; buyerGstin: string | null; buyerStateCode: string | null; purpose: string; challanDate: Date;
    supplyType: string; subtotal: Prisma.Decimal; cgst: Prisma.Decimal; sgst: Prisma.Decimal; igst: Prisma.Decimal; total: Prisma.Decimal;
    vehicle: string | null; transporter: string | null; note: string | null;
  },
  lines: { itemId: string; quantity: Prisma.Decimal; unitPrice: Prisma.Decimal; taxRate: Prisma.Decimal }[]
) => ({
  contactId: c.contactId, buyerName: c.buyerName, buyerGstin: c.buyerGstin, buyerStateCode: c.buyerStateCode, purpose: c.purpose,
  challanDate: day(c.challanDate), supplyType: c.supplyType, ...totalsOf(c), vehicle: c.vehicle, transporter: c.transporter, note: c.note,
  lines: lines.map((l) => [l.itemId, l.quantity.toString(), l.unitPrice.toString(), l.taxRate.toString()]),
});

/**
 * New: send `requestId` (a retry returns the one already made). Existing: send
 * `id` and `version`. With dryRun it only works out the totals and the e-way hint.
 */
export async function saveChallan(ctx: Ctx, input: unknown): Promise<ChallanResult<SaveChallanResult>> {
  const p = saveChallanInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.lines.length > MAX_LINES) return { ok: false, error: { ...refuse.tooManyLines(), message: `A challan can have up to ${MAX_LINES} lines.` } };
  if (!v.dryRun && !v.lines.length) return { ok: false, error: refuse.noLines() };

  return run(ctx, "challan.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const later = v.purpose === "INVOICE_LATER";
    const zero = v.lines.findIndex((l) => l.unitPrice !== undefined && Number(l.unitPrice) === 0);
    // Only an "invoice later" challan turns into money, so only there is a price of 0 the owner's call.
    if (later && zero >= 0 && !isManager(role)) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can enter a price of 0 here.", `lines.${zero}.unitPrice`));
    const check = async (tx: StockTx, lock: boolean) => {
      const contact = v.contactId ? await loadParty(tx, co, v.contactId, later, lock) : null;
      if (contact && !contact.isActive) throw new SaleRefusal(refuse.contactArchived());
      const company = await loadCompany(tx, co, false);
      const prep = await prepare(tx, co, inLines(v.lines), contact, v.buyerStateCode, company, undefined, !later);
      const rows = lineRows(prep);
      const may = hint(company, { purpose: v.purpose, buyerStateCode: prep.buyer?.stateCode ?? v.buyerStateCode ?? null }, rows);
      return { contact, prep, rows, may };
    };

    if (v.dryRun) {
      const c = await check(client, false);
      return {
        challan: null, changed: true, replayed: false,
        preview: { supplyType: c.prep.supply, supplyTypeKnown: c.prep.known, lines: linePreviews(c.prep.priced), totals: totalsOf(c.prep.priced), ewayBillMayBeNeeded: c.may },
      };
    }

    const key = `CHALLAN_NEW:${v.requestId}`;
    const request = JSON.stringify([
      v.contactId, v.purpose, v.challanDate, v.buyerStateCode ?? null, v.vehicle, v.transporter, v.note,
      v.lines.map((l) => [l.itemId, l.quantity, l.unitPrice ?? null, l.taxRate ?? null]),
    ]);
    const saved = await client.$transaction(async (tx) => {
      let current: ChallanRow | null = null;
      if (v.id) {
        current = await lockChallan(tx, co, v.id);
        if (await liveInvoice(tx, current.id)) throw invoiced();
        if (current.status !== "OPEN" || current.lines.some((l) => !l.returnedQuantity.isZero())) {
          throw closed("Goods have come back or the challan is cancelled, so it can't be changed.");
        }
        if (current.version !== v.version) throw stale();
      } else {
        const done = await tx.challan.findFirst({ where: { requestKey: key }, select: { id: true } });
        if (done) {
          const first = await tx.auditLog.findFirst({ where: { entity: "Challan", entityId: done.id, action: "CREATE" }, select: { newValue: true } });
          if ((first?.newValue as { request?: string } | null)?.request !== request) {
            throw new SaleRefusal({ ...refuse.keyReused(), message: "This request id was already used for a different challan. Start a new one." });
          }
          return { id: done.id, changed: false, replayed: true };
        }
      }

      const c = await check(tx, true);
      const buyer = c.prep.buyer!;
      const address = (c.contact!.address ?? null) as Prisma.InputJsonValue | null;
      const header = {
        contactId: buyer.contactId, buyerName: buyer.name, buyerGstin: buyer.gstin, buyerStateCode: buyer.stateCode, purpose: v.purpose,
        challanDate: dayDate(v.challanDate), supplyType: c.prep.supply, subtotal: c.prep.priced.subtotal, cgst: c.prep.priced.cgst,
        sgst: c.prep.priced.sgst, igst: c.prep.priced.igst, total: c.prep.priced.total, vehicle: v.vehicle || null,
        transporter: v.transporter || null, note: v.note || null,
      };
      const after = snapshotOf(header, c.rows);
      const data = { ...header, buyerAddress: address ?? Prisma.DbNull };

      if (current) {
        const before = snapshotOf(current, current.lines);
        if (JSON.stringify(before) === JSON.stringify(after)) return { id: current.id, changed: false, replayed: false };
        const id = current.id;
        await tx.challan.updateMany({ where: { id }, data: { ...data, version: { increment: 1 } } });
        await tx.challanLine.deleteMany({ where: { challanId: id } });
        await tx.challanLine.createMany({ data: c.rows.map((r) => ({ ...r, companyId: co, challanId: id })) });
        await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Challan", entityId: id, action: "UPDATE", oldValue: before, newValue: after });
        return { id, changed: true, replayed: false };
      }

      const period = financialYear(dayDate(v.challanDate));
      const number = formatNumber("DC", period, await takeNumber(tx, co, "CHALLAN", period));
      const created = await tx.challan.create({
        data: { companyId: co, ...data, number, requestKey: key, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null },
      });
      await tx.challanLine.createMany({ data: c.rows.map((r) => ({ ...r, companyId: co, challanId: created.id })) });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Challan", entityId: created.id, action: "CREATE", newValue: { ...after, number, request } });
      return { id: created.id, changed: true, replayed: false };
    });
    return { challan: await viewOf(client, saved.id), preview: null, changed: saved.changed, replayed: saved.replayed };
  });
}

/** Records what has come back (job work can be part returned). RETURNED once every line is back. */
export async function recordChallanReturn(ctx: Ctx, input: unknown): Promise<ChallanResult<{ challan: ChallanView }>> {
  const p = challanReturnInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "challan.save", async (ctx, client) => {
    const co = ctx.companyId;
    await client.$transaction(async (tx) => {
      const c = await lockChallan(tx, co, v.id);
      const next = new Map(c.lines.map((l) => [l.lineNo, l.returnedQuantity]));
      const units = await tx.item.findMany({ where: { id: { in: c.lines.map((l) => l.itemId) } }, select: { id: true, unitRelation: { select: { wholeNumbers: true } } } });
      v.lines.forEach((r, i) => {
        const line = c.lines.find((l) => l.lineNo === r.lineNo);
        const bad = (message: string) => new SaleRefusal({ code: "INVALID_INPUT", message, field: `lines.${i}.returned` });
        if (!line) throw bad("That line is not on this challan.");
        const q = new Prisma.Decimal(r.returned);
        if (q.gt(line.quantity)) throw bad(`Only ${line.quantity} ${line.unitName} of ${line.itemName} went out.`);
        if (!q.isInteger() && units.find((u) => u.id === line.itemId)?.unitRelation.wholeNumbers) throw bad(`${line.unitName} takes whole numbers only.`);
        next.set(r.lineNo, q);
      });
      const changed = c.lines.filter((l) => !next.get(l.lineNo)!.eq(l.returnedQuantity));
      if (!changed.length) return; // a second press
      if (c.status === "CANCELLED") throw closed("This challan is cancelled.");
      if (await liveInvoice(tx, c.id)) throw invoiced();
      if (c.version !== v.version) throw stale();
      for (const l of changed) await tx.challanLine.updateMany({ where: { id: l.id }, data: { returnedQuantity: next.get(l.lineNo) } });
      const status = c.lines.every((l) => next.get(l.lineNo)!.eq(l.quantity)) ? "RETURNED" : "OPEN";
      await tx.challan.updateMany({ where: { id: c.id }, data: { status, version: { increment: 1 } } });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: "Challan", entityId: c.id, action: "UPDATE",
        oldValue: { returned: changed.map((l) => [l.lineNo, l.returnedQuantity.toString()]) },
        newValue: { returned: changed.map((l) => [l.lineNo, next.get(l.lineNo)!.toString()]), status },
      });
    });
    return { challan: await viewOf(client, v.id) };
  });
}

export async function cancelChallan(ctx: Ctx, input: unknown): Promise<ChallanResult<{ challan: ChallanView }>> {
  const p = challanStepInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "challan.save", async (ctx, client) => {
    await client.$transaction(async (tx) => {
      const c = await lockChallan(tx, ctx.companyId, v.id);
      if (c.status === "CANCELLED") return; // a second press
      if (await liveInvoice(tx, c.id)) throw invoiced();
      if (c.lines.some((l) => !l.returnedQuantity.isZero())) throw closed("Some goods have already come back, so it can't be cancelled.");
      if (c.version !== v.version) throw stale();
      await tx.challan.updateMany({ where: { id: c.id }, data: { status: "CANCELLED", version: { increment: 1 } } });
      await writeAudit(tx, { companyId: ctx.companyId, userId: ctx.userId, entity: "Challan", entityId: c.id, action: "UPDATE", oldValue: { status: c.status }, newValue: { status: "CANCELLED" } });
    });
    return { challan: await viewOf(client, v.id) };
  });
}

/**
 * "Invoice later" only: a draft invoice dated today for what has not come back, at the
 * challan's prices and GST rates. Pressing again returns the same invoice (replayed).
 */
export async function makeInvoiceFromChallan(ctx: Ctx, input: unknown): Promise<ChallanResult<{ saleId: string; replayed: boolean }>> {
  const p = challanStepInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "sale.save", async (ctx, client) => {
    const co = ctx.companyId;
    return client.$transaction(async (tx) => {
      const ch = await lockChallan(tx, co, v.id);
      const live = await liveInvoice(tx, ch.id);
      if (live) return { saleId: live.id, replayed: true };
      if (ch.version !== v.version) throw stale();
      if (ch.purpose !== "INVOICE_LATER") throw closed("Only an \"invoice later\" challan can be turned into an invoice.");
      if (ch.status !== "OPEN") throw closed("This challan is cancelled or everything has come back.");

      const contact = await loadContact(tx, co, ch.contactId, true);
      if (!contact.isActive) throw new SaleRefusal(refuse.contactArchived());
      const lines = ch.lines
        .map((l) => ({ itemId: l.itemId, quantity: l.quantity.minus(l.returnedQuantity), unitPrice: l.unitPrice, taxRate: l.taxRate }))
        .filter((l) => l.quantity.gt(ZERO));
      const c = await prepare(tx, co, lines, contact, ch.buyerStateCode ?? undefined, await loadCompany(tx, co, false));
      const made = await tx.sale.count({ where: { challanId: ch.id } });
      const sale = await tx.sale.create({
        data: {
          companyId: co, challanId: ch.id, contactId: contact.id, buyerName: c.buyer!.name, buyerGstin: c.buyer!.gstin, buyerStateCode: c.buyer!.stateCode,
          invoiceDate: dayDate(todayIst()), supplyType: c.supply,
          subtotal: c.priced.subtotal, cgst: c.priced.cgst, sgst: c.priced.sgst, igst: c.priced.igst, total: c.priced.total, note: ch.note,
          ewayBillNo: ch.ewayBillNo, ewayBillDate: ch.ewayBillDate,
          requestKey: `SALE_CHALLAN:${ch.id}:${made + 1}`, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
        },
      });
      await tx.saleLine.createMany({ data: lineRows(c).map((r) => ({ ...r, companyId: co, saleId: sale.id })) });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Sale", entityId: sale.id, action: "CREATE", newValue: { fromChallan: ch.number, total: c.priced.total.toString() } });
      await tx.challan.updateMany({ where: { id: ch.id }, data: { version: { increment: 1 } } });
      return { saleId: sale.id, replayed: false };
    });
  });
}

/** Keeps the e-way bill number typed in from the government portal. The same value again changes nothing. */
export async function setEwayBill(ctx: Ctx, input: unknown): Promise<ChallanResult<EwayBill>> {
  const p = ewayBillInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "eway.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const data = { ewayBillNo: v.ewayBillNo || null, ewayBillDate: v.ewayBillNo ? v.ewayBillDate || null : null };
    await client.$transaction(async (tx) => {
      const where = { where: { id: v.id }, select: { ewayBillNo: true, ewayBillDate: true, status: true } };
      const note = v.doc === "NOTE" ? await tx.note.findFirst({ where: { id: v.id }, select: { ewayBillNo: true, ewayBillDate: true, status: true, kind: true } }) : null;
      if (note?.kind === "PURCHASE_RETURN" && !isManager(role)) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can open purchases.", "id"));
      const doc = v.doc === "SALE" ? await tx.sale.findFirst(where) : v.doc === "CHALLAN" ? await tx.challan.findFirst(where) : note;
      if (!doc) throw new SaleRefusal({ code: "NOT_FOUND", message: "That document was not found. Reload and try again." });
      if (doc.status === "CANCELLED") throw closed("It is cancelled, so it can't take an e-way bill number.");
      if (doc.ewayBillNo === data.ewayBillNo && doc.ewayBillDate === data.ewayBillDate) return;
      if (v.doc === "SALE") await tx.sale.updateMany({ where: { id: v.id }, data });
      else if (v.doc === "CHALLAN") await tx.challan.updateMany({ where: { id: v.id }, data });
      else await tx.note.updateMany({ where: { id: v.id }, data });
      await writeAudit(tx, {
        companyId: co, userId: ctx.userId, entity: v.doc === "SALE" ? "Sale" : v.doc === "CHALLAN" ? "Challan" : "Note", entityId: v.id, action: "UPDATE",
        oldValue: { ewayBillNo: doc.ewayBillNo, ewayBillDate: doc.ewayBillDate }, newValue: data,
      });
    });
    return { number: data.ewayBillNo, date: data.ewayBillDate };
  });
}

export function getChallan(ctx: Ctx, id: unknown): Promise<ChallanResult<ChallanView>> {
  return run(ctx, "challan.read", (_ctx, client) => viewOf(client, String(id ?? "")));
}

export function listChallans(ctx: Ctx, input: unknown): Promise<ChallanResult<ChallanList>> {
  const v = listChallansInput.parse(input ?? {});
  return run(ctx, "challan.read", async (_ctx, client) => {
    const live = { status: { in: [...LIVE] } };
    const where: Prisma.ChallanWhereInput = {
      ...(v.q ? { OR: [{ number: containsText(v.q) }, { buyerName: containsText(v.q) }] } : {}),
      ...(v.contactId ? { contactId: v.contactId } : {}),
      ...(v.purpose ? { purpose: v.purpose } : {}),
      ...(v.status === "all" ? {} : v.status === "INVOICED" ? { sales: { some: live } } : { status: v.status, sales: { none: live } }),
    };
    const [total, rows] = await Promise.all([
      client.challan.count({ where }),
      client.challan.findMany({
        where,
        orderBy: [{ challanDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: (v.page - 1) * CHALLAN_PAGE_SIZE,
        take: CHALLAN_PAGE_SIZE,
        include: { sales: { where: live, select: { id: true } } },
      }),
    ]);
    return {
      total, page: v.page, pageSize: CHALLAN_PAGE_SIZE,
      rows: rows.map((c) => ({
        id: c.id, number: c.number, purpose: c.purpose, status: statusOf(c.status, c.sales.length > 0), challanDate: day(c.challanDate),
        contactId: c.contactId, buyerName: c.buyerName, total: c.total.toString(),
      })),
    };
  });
}

/** Anyone goods can be sent to, suppliers included (job work, return to supplier). */
export function searchChallanParties(ctx: Ctx, input: unknown): Promise<ChallanResult<(CustomerOption & { type: string })[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "challan.read", async (_ctx, client) => {
    const rows = await client.contact.findMany({
      where: { isActive: true, ...(f.q ? { name: containsText(f.q) } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      select: { id: true, name: true, type: true, taxId: true, address: true },
    });
    return rows.map((r) => {
      const gstin = gstinOf(r.taxId);
      const state = stateCodeOf(gstin) ?? addressState(r.address);
      return {
        id: r.id, name: r.name, type: r.type, gstin, stateCode: state, stateName: state ? (GST_STATES[state] ?? null) : null,
        address: r.address as PostalAddress | null,
      };
    });
  });
}

/** Every active item, sellable or not (raw material goes out for job work). `canSell` false: not on "invoice later". */
export function searchChallanItems(ctx: Ctx, input: unknown): Promise<ChallanResult<(SellableItemOption & { canSell: boolean })[]>> {
  const f = lookupInput.parse(input ?? {});
  return run(ctx, "challan.read", async (_ctx, client) => {
    const rows = await client.item.findMany({
      where: { isActive: true, ...(f.q ? { OR: [{ name: containsText(f.q) }, { sku: containsText(f.q) }] } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: f.limit,
      include: { kind: { select: { tracksStock: true, canSell: true } }, unitRelation: { select: { name: true, wholeNumbers: true } } },
    });
    const wh = await getDefaultWarehouse(client);
    const balances =
      wh && rows.length
        ? await client.stockBalance.findMany({ where: { itemId: { in: rows.map((r) => r.id) }, warehouseId: wh.id }, select: { itemId: true, quantity: true } })
        : [];
    const have = new Map(balances.map((b) => [b.itemId, b.quantity]));
    return rows.map((r) => ({
      id: r.id, name: r.name, sku: r.sku, unit: r.unitRelation.name, wholeNumbers: r.unitRelation.wholeNumbers,
      salePrice: r.salePrice.toString(), taxRate: r.taxRate.toString(), tracksStock: r.kind.tracksStock, canSell: r.kind.canSell,
      onHand: r.kind.tracksStock ? (have.get(r.id) ?? ZERO).toString() : null,
    }));
  });
}
