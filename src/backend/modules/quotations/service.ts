import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText } from "@/backend/lib/filters";
import { GST_STATES } from "@/backend/lib/gstin";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { todayIst } from "@/backend/modules/payments/schema";
import { invalidFrom, MAX_LINES, refuse, SaleRefusal, type PostalAddress, type SaleError } from "@/backend/modules/sales/schema";
import { inLines, linePreviews, lineRows, loadCompany, loadContact, prepare, totalsOf } from "@/backend/modules/sales/service";
import type { StockTx } from "@/backend/modules/stock/service";
import {
  listQuotationsInput,
  makeInvoiceInput,
  QUOTATION_PAGE_SIZE,
  quotationStatusInput,
  saveQuotationInput,
  type QuotationList,
  type QuotationResult,
  type QuotationView,
  type SaveQuotationResult,
} from "./schema";

// Batch 12. Lock order: quotation row -> company -> buyer contact -> number sequence.

type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: Action, work: Parameters<typeof runService<T, SaleError>>[3]) =>
  runService<T, SaleError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const LIVE = ["DRAFT", "ISSUED"] as const;
const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;

const notFound = () => new SaleRefusal({ code: "NOT_FOUND", message: "This quotation doesn't exist. Reload the list and try again." });
const stale = () => new SaleRefusal({ code: "STALE", message: "Someone else changed this quotation. Reload and check the changes." });
const invoiced = () => new SaleRefusal({ code: "NOT_DRAFT", message: "An invoice was made from this quotation, so it can't be changed." });

const liveInvoice = (tx: Pick<Db, "sale"> | StockTx, quotationId: string) =>
  tx.sale.findFirst({ where: { quotationId, status: { in: [...LIVE] } }, select: { id: true, number: true, status: true } });

const isExpired = (status: string, validUntil: Date | null, hasInvoice: boolean) =>
  !!validUntil && day(validUntil) < todayIst() && !hasInvoice && (status === "DRAFT" || status === "SENT");

/** The quotation with its row locked: two presses on Make invoice take turns. */
async function lockQuotation(tx: StockTx, co: string, id: string) {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Quotation" WHERE id = ${id} AND "companyId" = ${co} FOR UPDATE`;
  const row = hit && (await tx.quotation.findFirst({ where: { id }, include: withLines }));
  if (!row) throw notFound();
  return row;
}
type QuotationRow = Awaited<ReturnType<typeof lockQuotation>>;

async function viewOf(client: Db, id: string): Promise<QuotationView> {
  const q = await client.quotation.findFirst({ where: { id }, include: withLines });
  if (!q) throw notFound();
  const [company, contact, invoice] = await Promise.all([
    loadCompany(client, q.companyId, false),
    client.contact.findFirst({ where: { id: q.contactId }, select: { phone: true, address: true } }),
    liveInvoice(client, q.id),
  ]);
  const stateName = (code: string | null) => (code ? (GST_STATES[code] ?? null) : null);
  return {
    id: q.id,
    number: q.number,
    status: q.status,
    expired: isExpired(q.status, q.validUntil, !!invoice),
    version: q.version,
    quoteDate: day(q.quoteDate),
    validUntil: q.validUntil ? day(q.validUntil) : null,
    supplyType: q.supplyType,
    note: q.note,
    buyer: {
      contactId: q.contactId, name: q.buyerName, gstin: q.buyerGstin, stateCode: q.buyerStateCode, stateName: stateName(q.buyerStateCode),
      address: (contact?.address ?? null) as PostalAddress | null, contactPhone: contact?.phone ?? null,
    },
    seller: {
      name: company.name, gstin: company.taxId, stateCode: company.stateCode, stateName: stateName(company.stateCode), registration: company.gstRegistration,
      addressLine: company.addressLine, city: company.city, pincode: company.pincode, phone: company.phone, email: company.email,
    },
    lines: q.lines.map((l) => ({
      lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(), taxRate: l.taxRate.toString(), taxableAmount: l.taxableAmount.toString(),
      cgst: l.cgst.toString(), sgst: l.sgst.toString(), igst: l.igst.toString(), lineTotal: l.lineTotal.toString(),
    })),
    totals: totalsOf(q),
    invoice: invoice && { id: invoice.id, number: invoice.number, status: invoice.status as "DRAFT" | "ISSUED" },
    can: { edit: !invoice, setStatus: !invoice, makeInvoice: !invoice && q.status !== "LOST" },
  };
}

const snapshotOf = (q: {
  contactId: string; buyerName: string; buyerGstin: string | null; buyerStateCode: string | null; quoteDate: Date; validUntil: Date | null;
  supplyType: string; subtotal: Prisma.Decimal; cgst: Prisma.Decimal; sgst: Prisma.Decimal; igst: Prisma.Decimal; total: Prisma.Decimal; note: string | null;
}, lines: { itemId: string; quantity: Prisma.Decimal; unitPrice: Prisma.Decimal; taxRate: Prisma.Decimal }[]) => ({
  contactId: q.contactId, buyerName: q.buyerName, buyerGstin: q.buyerGstin, buyerStateCode: q.buyerStateCode,
  quoteDate: day(q.quoteDate), validUntil: q.validUntil ? day(q.validUntil) : null, supplyType: q.supplyType, ...totalsOf(q), note: q.note,
  lines: lines.map((l) => [l.itemId, l.quantity.toString(), l.unitPrice.toString(), l.taxRate.toString()]),
});

/**
 * New: send `requestId` (a retry returns the one already made). Existing: send
 * `id` and `version`. With dryRun it only works out the totals.
 */
export async function saveQuotation(ctx: Ctx, input: unknown): Promise<QuotationResult<SaveQuotationResult>> {
  const p = saveQuotationInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.lines.length > MAX_LINES) return { ok: false, error: { ...refuse.tooManyLines(), message: `A quotation can have up to ${MAX_LINES} lines.` } };
  if (!v.dryRun && !v.lines.length) return { ok: false, error: refuse.noLines() };

  return run(ctx, "quotation.save", async (ctx, client, role) => {
    const co = ctx.companyId;
    const zero = v.lines.findIndex((l) => l.unitPrice !== undefined && Number(l.unitPrice) === 0);
    if (zero >= 0 && !isManager(role)) throw new SaleRefusal(refuse.forbidden("Only an owner or admin can quote a line at a price of 0.", `lines.${zero}.unitPrice`));
    const check = async (tx: StockTx, lock: boolean) => {
      const contact = v.contactId ? await loadContact(tx, co, v.contactId, lock) : null;
      if (contact && !contact.isActive) throw new SaleRefusal(refuse.contactArchived());
      return prepare(tx, co, inLines(v.lines), contact, v.buyerStateCode, await loadCompany(tx, co, false));
    };

    if (v.dryRun) {
      const c = await check(client, false);
      return { quotation: null, preview: { supplyType: c.supply, supplyTypeKnown: c.known, lines: linePreviews(c.priced), totals: totalsOf(c.priced) }, changed: true, replayed: false };
    }

    const key = `QUOTE_NEW:${v.requestId}`;
    const request = JSON.stringify([v.contactId, v.quoteDate, v.validUntil, v.buyerStateCode ?? null, v.note, v.lines.map((l) => [l.itemId, l.quantity, l.unitPrice ?? null, l.taxRate ?? null])]);
    const saved = await client.$transaction(async (tx) => {
      let current: QuotationRow | null = null;
      if (v.id) {
        current = await lockQuotation(tx, co, v.id);
        if (await liveInvoice(tx, current.id)) throw invoiced();
        if (current.version !== v.version) throw stale();
      } else {
        const done = await tx.quotation.findFirst({ where: { requestKey: key }, select: { id: true } });
        if (done) {
          const first = await tx.auditLog.findFirst({ where: { entity: "Quotation", entityId: done.id, action: "CREATE" }, select: { newValue: true } });
          if ((first?.newValue as { request?: string } | null)?.request !== request) {
            throw new SaleRefusal({ ...refuse.keyReused(), message: "This request id was already used for a different quotation. Start a new one." });
          }
          return { id: done.id, changed: false, replayed: true };
        }
      }

      const c = await check(tx, true);
      const buyer = c.buyer!;
      const header = {
        contactId: buyer.contactId, buyerName: buyer.name, buyerGstin: buyer.gstin, buyerStateCode: buyer.stateCode,
        quoteDate: dayDate(v.quoteDate), validUntil: v.validUntil ? dayDate(v.validUntil) : null, supplyType: c.supply,
        subtotal: c.priced.subtotal, cgst: c.priced.cgst, sgst: c.priced.sgst, igst: c.priced.igst, total: c.priced.total, note: v.note || null,
      };
      const rows = lineRows(c);
      const after = snapshotOf(header, rows);

      if (current) {
        const before = snapshotOf(current, current.lines);
        if (JSON.stringify(before) === JSON.stringify(after)) return { id: current.id, changed: false, replayed: false };
        const id = current.id;
        await tx.quotation.updateMany({ where: { id }, data: { ...header, version: { increment: 1 } } });
        await tx.quotationLine.deleteMany({ where: { quotationId: id } });
        await tx.quotationLine.createMany({ data: rows.map((r) => ({ ...r, companyId: co, quotationId: id })) });
        await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Quotation", entityId: id, action: "UPDATE", oldValue: before, newValue: after });
        return { id, changed: true, replayed: false };
      }

      const period = financialYear(dayDate(v.quoteDate));
      const number = formatNumber("QT", period, await takeNumber(tx, co, "QUOTATION", period));
      const created = await tx.quotation.create({
        data: { companyId: co, ...header, number, requestKey: key, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null },
      });
      await tx.quotationLine.createMany({ data: rows.map((r) => ({ ...r, companyId: co, quotationId: created.id })) });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Quotation", entityId: created.id, action: "CREATE", newValue: { ...after, number, request } });
      return { id: created.id, changed: true, replayed: false };
    });
    return { quotation: await viewOf(client, saved.id), preview: null, changed: saved.changed, replayed: saved.replayed };
  });
}

export async function setQuotationStatus(ctx: Ctx, input: unknown): Promise<QuotationResult<{ quotation: QuotationView }>> {
  const p = quotationStatusInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "quotation.save", async (ctx, client) => {
    await client.$transaction(async (tx) => {
      const q = await lockQuotation(tx, ctx.companyId, v.id);
      if (q.status === v.status) return; // a second press
      if (await liveInvoice(tx, q.id)) throw invoiced();
      if (q.version !== v.version) throw stale();
      await tx.quotation.updateMany({ where: { id: q.id }, data: { status: v.status, version: { increment: 1 } } });
      await writeAudit(tx, { companyId: ctx.companyId, userId: ctx.userId, entity: "Quotation", entityId: q.id, action: "UPDATE", oldValue: { status: q.status }, newValue: { status: v.status } });
    });
    return { quotation: await viewOf(client, v.id) };
  });
}

/**
 * Makes a draft invoice dated today with the quoted prices and GST rates, and marks
 * the quotation accepted. Pressing again returns the same invoice (replayed). A
 * discarded draft or cancelled invoice frees the quotation.
 */
export async function makeInvoiceFromQuotation(ctx: Ctx, input: unknown): Promise<QuotationResult<{ saleId: string; replayed: boolean }>> {
  const p = makeInvoiceInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "sale.save", async (ctx, client) => {
    const co = ctx.companyId;
    return client.$transaction(async (tx) => {
      const q = await lockQuotation(tx, co, v.id);
      const live = await liveInvoice(tx, q.id);
      if (live) return { saleId: live.id, replayed: true };
      if (q.version !== v.version) throw stale();
      if (q.status === "LOST") throw new SaleRefusal({ code: "NOT_DRAFT", message: "This quotation is marked lost. Mark it sent or accepted first." });

      const contact = await loadContact(tx, co, q.contactId, true);
      if (!contact.isActive) throw new SaleRefusal(refuse.contactArchived());
      const lines = q.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate }));
      const c = await prepare(tx, co, lines, contact, q.buyerStateCode ?? undefined, await loadCompany(tx, co, false));
      const made = await tx.sale.count({ where: { quotationId: q.id } });
      const sale = await tx.sale.create({
        data: {
          companyId: co, quotationId: q.id, contactId: contact.id, buyerName: c.buyer!.name, buyerGstin: c.buyer!.gstin, buyerStateCode: c.buyer!.stateCode,
          invoiceDate: dayDate(todayIst()), supplyType: c.supply,
          subtotal: c.priced.subtotal, cgst: c.priced.cgst, sgst: c.priced.sgst, igst: c.priced.igst, total: c.priced.total, note: q.note,
          requestKey: `SALE_QUOTE:${q.id}:${made + 1}`, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
        },
      });
      await tx.saleLine.createMany({ data: lineRows(c).map((r) => ({ ...r, companyId: co, saleId: sale.id })) });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Sale", entityId: sale.id, action: "CREATE", newValue: { fromQuotation: q.number, total: c.priced.total.toString() } });
      await tx.quotation.updateMany({ where: { id: q.id }, data: { status: "ACCEPTED", version: { increment: 1 } } });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Quotation", entityId: q.id, action: "UPDATE", oldValue: { status: q.status }, newValue: { status: "ACCEPTED", saleId: sale.id } });
      return { saleId: sale.id, replayed: false };
    });
  });
}

export function getQuotation(ctx: Ctx, id: unknown): Promise<QuotationResult<QuotationView>> {
  return run(ctx, "quotation.read", (_ctx, client) => viewOf(client, String(id ?? "")));
}

export function listQuotations(ctx: Ctx, input: unknown): Promise<QuotationResult<QuotationList>> {
  const v = listQuotationsInput.parse(input ?? {});
  return run(ctx, "quotation.read", async (_ctx, client) => {
    const where: Prisma.QuotationWhereInput = {
      ...(v.q ? { OR: [{ number: containsText(v.q) }, { buyerName: containsText(v.q) }] } : {}),
      ...(v.contactId ? { contactId: v.contactId } : {}),
      ...(v.status === "expired"
        ? { status: { in: ["DRAFT", "SENT"] }, validUntil: { lt: dayDate(todayIst()) }, sales: { none: { status: { in: [...LIVE] } } } }
        : v.status === "all" ? {} : { status: v.status }),
    };
    const [total, rows] = await Promise.all([
      client.quotation.count({ where }),
      client.quotation.findMany({
        where,
        orderBy: [{ quoteDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        skip: (v.page - 1) * QUOTATION_PAGE_SIZE,
        take: QUOTATION_PAGE_SIZE,
        include: { sales: { where: { status: { in: [...LIVE] } }, select: { id: true } } },
      }),
    ]);
    return {
      total, page: v.page, pageSize: QUOTATION_PAGE_SIZE,
      rows: rows.map((q) => ({
        id: q.id, number: q.number, status: q.status, expired: isExpired(q.status, q.validUntil, q.sales.length > 0),
        quoteDate: day(q.quoteDate), validUntil: q.validUntil ? day(q.validUntil) : null,
        contactId: q.contactId, buyerName: q.buyerName, total: q.total.toString(), invoiced: q.sales.length > 0,
      })),
    };
  });
}
