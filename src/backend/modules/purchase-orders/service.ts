import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import type { Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { containsText } from "@/backend/lib/filters";
import { financialYear, formatNumber, takeNumber } from "@/backend/lib/numbering";
import { runService } from "@/backend/lib/service-run";
import { todayIst } from "@/backend/modules/payments/schema";
import { invalidFrom, keys, MAX_LINES, PurchaseRefusal, refuse } from "@/backend/modules/purchases/schema";
import {
  checkLines, inLines, lineRows, loadCompany, loadItems, loadSupplier, previewOf, price, supplierSnapshot,
} from "@/backend/modules/purchases/service";
import { lockItems, type StockTx } from "@/backend/modules/stock/service";
import {
  listOrdersInput,
  makeBillInput,
  orderStatusInput,
  PO_PAGE_SIZE,
  saveOrderInput,
  type OnOrder,
  type OrderList,
  type OrderView,
  type PoError,
  type PoResult,
  type SaveOrderResult,
} from "./schema";

// Batch 13. Lock order: order row -> company -> supplier -> items -> number sequence.
// Ordered, received and left are never stored: they come from received bills.

type Db = ReturnType<typeof db>;
const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

const run = <T>(ctx: Ctx, action: Action, work: Parameters<typeof runService<T, PoError>>[3]) =>
  runService<T, PoError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const day = (d: Date) => d.toISOString().slice(0, 10);
const dayDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const withLines = { lines: { orderBy: { lineNo: "asc" } } } as const;

const notFound = () => new PurchaseRefusal({ code: "NOT_FOUND", message: "This purchase order doesn't exist. Reload the list and try again." });
const stale = () => new PurchaseRefusal({ code: "STALE", message: "Someone else changed this order. Reload and check the changes." });
const wrong = (message: string) => new PurchaseRefusal(refuse.wrongStatus(message));

async function lockOrder(tx: StockTx, co: string, id: string) {
  const [hit] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "PurchaseOrder" WHERE id = ${id} AND "companyId" = ${co} FOR UPDATE`;
  const row = hit && (await tx.purchaseOrder.findFirst({ where: { id }, include: withLines }));
  if (!row) throw notFound();
  return row;
}
type OrderRow = Awaited<ReturnType<typeof lockOrder>>;

/** The bills made from these order lines, and how much of each line has come (received bills only). */
async function billed(tx: Db | StockTx, orderLineIds: string[]) {
  const lines = await tx.purchaseLine.findMany({
    where: { orderLineId: { in: orderLineIds } },
    select: { orderLineId: true, quantity: true, receivedQuantity: true, purchase: { select: { id: true, number: true, billNo: true, status: true } } },
    orderBy: { createdAt: "asc" },
  });
  const received = new Map<string, Decimal>();
  for (const l of lines) {
    if (l.purchase.status !== "RECEIVED") continue;
    received.set(l.orderLineId!, (received.get(l.orderLineId!) ?? new Decimal(0)).plus(l.receivedQuantity ?? l.quantity));
  }
  const bills = [...new Map(lines.map((l) => [l.purchase.id, l.purchase])).values()];
  return { received, bills };
}
const leftOf = (l: { id: string; quantity: Decimal }, received: Map<string, Decimal>) =>
  Decimal.max(l.quantity.minus(received.get(l.id) ?? 0), 0);

const isLate = (status: string, expected: Date | null, anyLeft: boolean) => status === "SENT" && !!expected && day(expected) < todayIst() && anyLeft;

async function viewOf(client: Db, id: string): Promise<OrderView> {
  const o = await client.purchaseOrder.findFirst({ where: { id }, include: withLines });
  if (!o) throw notFound();
  const [company, supplier, { received, bills }] = await Promise.all([
    client.company.findUniqueOrThrow({ where: { id: o.companyId }, select: { name: true, taxId: true, addressLine: true, city: true, pincode: true, phone: true, email: true } }),
    client.contact.findFirst({ where: { id: o.supplierId }, select: { phone: true } }),
    billed(client, o.lines.map((l) => l.id)),
  ]);
  const anyLeft = o.lines.some((l) => leftOf(l, received).gt(0));
  const open = o.status === "DRAFT" || o.status === "SENT";
  const { taxId, ...letterhead } = company;
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    late: isLate(o.status, o.expectedDate, anyLeft),
    version: o.version,
    orderDate: day(o.orderDate),
    expectedDate: o.expectedDate ? day(o.expectedDate) : null,
    supplyType: o.supplyType,
    note: o.note,
    supplier: { id: o.supplierId, name: o.supplierName, gstin: o.supplierGstin, phone: supplier?.phone ?? null },
    company: { ...letterhead, gstin: taxId },
    lines: o.lines.map((l) => ({
      lineNo: l.lineNo, itemId: l.itemId, itemName: l.itemName, hsn: l.hsn, unitName: l.unitName, quantity: l.quantity.toString(),
      received: (received.get(l.id) ?? new Decimal(0)).toString(), left: leftOf(l, received).toString(),
      rate: l.rate.toString(), discountPercent: l.discountPercent.toString(), taxRate: l.taxRate.toString(), taxableAmount: l.taxableAmount.toString(),
      cgst: l.cgst.toString(), sgst: l.sgst.toString(), igst: l.igst.toString(), lineTotal: l.lineTotal.toString(), gstNotClaimable: l.gstNotClaimable,
    })),
    totals: {
      subtotal: o.subtotal.toString(), cgst: o.cgst.toString(), sgst: o.sgst.toString(), igst: o.igst.toString(), roundOff: o.roundOff.toString(), total: o.total.toString(),
    },
    bills,
    can: {
      edit: open && bills.every((b) => b.status === "CANCELLED"),
      send: o.status === "DRAFT",
      close: open,
      cancel: open && bills.every((b) => b.status !== "RECEIVED"),
      reopen: !open,
      makeBill: open && anyLeft,
    },
  };
}

const snapshotOf = (
  o: { supplierId: string; supplierName: string; orderDate: Date; expectedDate: Date | null; supplyType: string; total: Decimal; note: string | null },
  lines: { itemId: string; quantity: Decimal; rate: Decimal; discountPercent: Decimal; taxRate: Decimal; gstNotClaimable: boolean }[]
) => ({
  supplierId: o.supplierId, supplierName: o.supplierName, orderDate: day(o.orderDate), expectedDate: o.expectedDate ? day(o.expectedDate) : null,
  supplyType: o.supplyType, total: o.total.toString(), note: o.note,
  lines: lines.map((l) => [l.itemId, l.quantity.toString(), l.rate.toString(), l.discountPercent.toString(), l.taxRate.toString(), l.gstNotClaimable]),
});

/** New: send `requestId`. Existing: send `id` and `version`; refused once a bill is made from it. dryRun works out totals. */
export async function savePurchaseOrder(ctx: Ctx, input: unknown): Promise<PoResult<SaveOrderResult>> {
  const p = saveOrderInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  if (v.lines.length > MAX_LINES) return { ok: false, error: { ...refuse.tooManyLines(), message: `An order can have up to ${MAX_LINES} lines.` } };
  if (!v.dryRun && !v.lines.length) return { ok: false, error: refuse.noLines() };

  return run(ctx, "po.save", async (ctx, client) => {
    const co = ctx.companyId;
    const check = async (tx: StockTx, lock: boolean) => {
      const supplier = v.supplierId ? await loadSupplier(tx, co, v.supplierId, lock, "SHARE") : null;
      const company = await loadCompany(tx, co, false);
      const lines = inLines(v);
      const items = await loadItems(tx, co, lines.map((l) => l.itemId));
      checkLines(lines, items, false);
      const snap = supplier ? supplierSnapshot(supplier) : { gstin: null, stateCode: null };
      return { supplier, snap, items, lines, priced: price(lines, items, company, snap.gstin, v.supplyType ?? "INTRA", null, { cgst: null, sgst: null, igst: null }) };
    };

    if (v.dryRun) {
      const c = await check(client, false);
      return { order: null, preview: previewOf(c.priced), changed: true, replayed: false };
    }

    const key = `PO_NEW:${v.requestId}`;
    const request = JSON.stringify([v.supplierId, v.orderDate, v.expectedDate, v.supplyType ?? null, v.note, v.lines.map((l) => [l.itemId, l.quantity, l.rate, l.discountPercent, l.taxRate ?? null, l.gstNotClaimable])]);
    const saved = await client.$transaction(async (tx) => {
      let current: OrderRow | null = null;
      if (v.id) {
        current = await lockOrder(tx, co, v.id);
        if (current.status !== "DRAFT" && current.status !== "SENT") throw wrong("This order is closed or cancelled. Reopen it to change it.");
        const { bills } = await billed(tx, current.lines.map((l) => l.id));
        if (bills.some((b) => b.status !== "CANCELLED")) throw wrong("A bill was made from this order, so it can't be changed.");
        if (current.version !== v.version) throw stale();
      } else {
        const done = await tx.purchaseOrder.findFirst({ where: { requestKey: key }, select: { id: true } });
        if (done) {
          const first = await tx.auditLog.findFirst({ where: { entity: "PurchaseOrder", entityId: done.id, action: "CREATE" }, select: { newValue: true } });
          if ((first?.newValue as { request?: string } | null)?.request !== request) {
            throw new PurchaseRefusal(refuse.invalid("This request id was already used for a different order. Start a new one.", "requestId"));
          }
          return { id: done.id, changed: false, replayed: true };
        }
      }

      const c = await check(tx, true);
      const { bill } = c.priced;
      const header = {
        supplierId: v.supplierId, supplierName: c.supplier!.name, supplierGstin: c.snap.gstin, supplierStateCode: c.snap.stateCode,
        orderDate: dayDate(v.orderDate), expectedDate: v.expectedDate ? dayDate(v.expectedDate) : null, supplyType: c.priced.supply,
        subtotal: bill.subtotal, cgst: bill.cgst, sgst: bill.sgst, igst: bill.igst, roundOff: bill.roundOff, total: bill.total, note: v.note || null,
      };
      const rows = lineRows(bill, c.lines, c.items);
      const after = snapshotOf(header, rows);

      if (current) {
        const before = snapshotOf(current, current.lines);
        if (JSON.stringify(before) === JSON.stringify(after)) return { id: current.id, changed: false, replayed: false };
        const id = current.id;
        await tx.purchaseOrder.updateMany({ where: { id }, data: { ...header, version: { increment: 1 } } });
        await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
        await tx.purchaseOrderLine.createMany({ data: rows.map((r) => ({ ...r, companyId: co, orderId: id })) });
        await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "PurchaseOrder", entityId: id, action: "UPDATE", oldValue: before, newValue: after });
        return { id, changed: true, replayed: false };
      }

      const period = financialYear(dayDate(v.orderDate));
      const number = formatNumber("PO", period, await takeNumber(tx, co, "PURCHASE_ORDER", period));
      const created = await tx.purchaseOrder.create({
        data: { companyId: co, ...header, number, requestKey: key, createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null },
      });
      await tx.purchaseOrderLine.createMany({ data: rows.map((r) => ({ ...r, companyId: co, orderId: created.id })) });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "PurchaseOrder", entityId: created.id, action: "CREATE", newValue: { ...after, number, request } });
      return { id: created.id, changed: true, replayed: false };
    });
    return { order: await viewOf(client, saved.id), preview: null, changed: saved.changed, replayed: saved.replayed };
  });
}

/** Sent, closed, cancelled, or back to draft/sent (reopen). Cancelling is refused once goods have been received. */
export async function setPurchaseOrderStatus(ctx: Ctx, input: unknown): Promise<PoResult<{ order: OrderView }>> {
  const p = orderStatusInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "po.save", async (ctx, client) => {
    await client.$transaction(async (tx) => {
      const o = await lockOrder(tx, ctx.companyId, v.id);
      if (o.status === v.status) return; // a second press
      if (o.version !== v.version) throw stale();
      if (v.status === "CANCELLED" && (await billed(tx, o.lines.map((l) => l.id))).bills.some((b) => b.status === "RECEIVED")) {
        throw wrong("Goods have been received on this order, so close it instead of cancelling.");
      }
      await tx.purchaseOrder.updateMany({ where: { id: o.id }, data: { status: v.status, version: { increment: 1 } } });
      await writeAudit(tx, { companyId: ctx.companyId, userId: ctx.userId, entity: "PurchaseOrder", entityId: o.id, action: "UPDATE", oldValue: { status: o.status }, newValue: { status: v.status } });
    });
    return { order: await viewOf(client, v.id) };
  });
}

/**
 * A draft bill, dated today, with what is left on the order and no bill number yet.
 * While that draft exists, pressing again returns it (replayed).
 */
export async function makeBillFromOrder(ctx: Ctx, input: unknown): Promise<PoResult<{ purchaseId: string; replayed: boolean }>> {
  const p = makeBillInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;
  return run(ctx, "purchase.save", async (ctx, client) => {
    const co = ctx.companyId;
    return client.$transaction(async (tx) => {
      const o = await lockOrder(tx, co, v.id);
      const { received, bills } = await billed(tx, o.lines.map((l) => l.id));
      const draft = bills.find((b) => b.status === "DRAFT");
      if (draft) return { purchaseId: draft.id, replayed: true };
      if (o.status === "CLOSED" || o.status === "CANCELLED") throw wrong("This order is closed or cancelled. Reopen it first.");
      if (o.version !== v.version) throw stale();
      const left = o.lines.map((l) => ({ l, quantity: leftOf(l, received) })).filter((x) => x.quantity.gt(0));
      if (!left.length) throw wrong("Everything on this order has been received.");

      const supplier = await loadSupplier(tx, co, o.supplierId, true, "SHARE");
      const company = await loadCompany(tx, co, false);
      const lines = left.map(({ l, quantity }) => ({ itemId: l.itemId, quantity, rate: l.rate, discountPercent: l.discountPercent, taxRate: l.taxRate, gstNotClaimable: l.gstNotClaimable }));
      const itemIds = lines.map((l) => l.itemId);
      await lockItems(tx, co, [...new Set(itemIds)]);
      const items = await loadItems(tx, co, itemIds);
      checkLines(lines, items, true);
      const snap = supplierSnapshot(supplier);
      const priced = price(lines, items, company, snap.gstin, o.supplyType, null, { cgst: null, sgst: null, igst: null });
      const { bill } = priced;
      const made = await tx.purchase.create({
        data: {
          companyId: co, supplierId: supplier.id, supplierName: supplier.name, supplierGstin: snap.gstin, supplierStateCode: snap.stateCode,
          billNo: "", billDate: dayDate(todayIst()), supplyType: priced.supply,
          subtotal: bill.subtotal, cgst: bill.cgst, sgst: bill.sgst, igst: bill.igst, roundOff: bill.roundOff, total: bill.total,
          requestKey: keys.newPurchase(randomUUID()), createdById: ctx.userId, source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null,
        },
      });
      await tx.purchaseLine.createMany({
        data: lineRows(bill, lines, items).map((r, i) => ({ ...r, orderLineId: left[i].l.id, companyId: co, purchaseId: made.id })),
      });
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "Purchase", entityId: made.id, action: "CREATE", newValue: { fromOrder: o.number, total: bill.total.toString() } });
      if (o.status === "DRAFT") await tx.purchaseOrder.updateMany({ where: { id: o.id }, data: { status: "SENT", version: { increment: 1 } } });
      return { purchaseId: made.id, replayed: false };
    });
  });
}

export function getPurchaseOrder(ctx: Ctx, id: unknown): Promise<PoResult<OrderView>> {
  return run(ctx, "po.read", (_ctx, client) => viewOf(client, String(id ?? "")));
}

/** Sent orders with something still to come, past their expected date. */
const lateIds = async (client: Db, co: string) =>
  (
    await client.$queryRaw<{ id: string }[]>`
      SELECT o.id FROM "PurchaseOrder" o
      WHERE o."companyId" = ${co} AND o.status = 'SENT' AND o."expectedDate" < ${todayIst()}::date
        AND EXISTS (
          SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId" = o.id AND l.quantity > COALESCE((
            SELECT SUM(COALESCE(b."receivedQuantity", b.quantity)) FROM "PurchaseLine" b
            JOIN "Purchase" p ON p.id = b."purchaseId" AND p.status = 'RECEIVED'
            WHERE b."orderLineId" = l.id), 0))`
  ).map((r) => r.id);

export function listPurchaseOrders(ctx: Ctx, input: unknown): Promise<PoResult<OrderList>> {
  const v = listOrdersInput.parse(input ?? {});
  return run(ctx, "po.read", async (ctx, client) => {
    const late = await lateIds(client, ctx.companyId);
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(v.q ? { OR: [{ number: containsText(v.q) }, { supplierName: containsText(v.q) }] } : {}),
      ...(v.supplierId ? { supplierId: v.supplierId } : {}),
      ...(v.status === "late" ? { id: { in: late } } : v.status === "all" ? {} : { status: v.status }),
    };
    const [total, rows] = await Promise.all([
      client.purchaseOrder.count({ where }),
      client.purchaseOrder.findMany({ where, orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip: (v.page - 1) * PO_PAGE_SIZE, take: PO_PAGE_SIZE }),
    ]);
    return {
      total, page: v.page, pageSize: PO_PAGE_SIZE,
      rows: rows.map((o) => ({
        id: o.id, number: o.number, status: o.status, late: late.includes(o.id), orderDate: day(o.orderDate), expectedDate: o.expectedDate ? day(o.expectedDate) : null,
        supplierId: o.supplierId, supplierName: o.supplierName, total: o.total.toString(),
      })),
    };
  });
}

/** For the item page: what is still to come on sent orders. */
export function getOnOrder(ctx: Ctx, itemId: unknown): Promise<PoResult<OnOrder>> {
  return run(ctx, "po.read", async (_ctx, client) => {
    const lines = await client.purchaseOrderLine.findMany({
      where: { itemId: String(itemId ?? ""), order: { status: "SENT" } },
      include: { order: { select: { id: true, number: true, supplierName: true, expectedDate: true } } },
      orderBy: [{ order: { orderDate: "asc" } }, { lineNo: "asc" }],
    });
    const { received } = await billed(client, lines.map((l) => l.id));
    let total = new Decimal(0);
    const orders = new Map<string, OnOrder["orders"][number]>();
    for (const l of lines) {
      const left = leftOf(l, received);
      if (left.isZero()) continue;
      total = total.plus(left);
      const had = orders.get(l.orderId);
      orders.set(l.orderId, {
        id: l.order.id, number: l.order.number, supplierName: l.order.supplierName,
        expectedDate: l.order.expectedDate ? day(l.order.expectedDate) : null, left: left.plus(had?.left ?? 0).toString(),
      });
    }
    return { quantity: total.toString(), orders: [...orders.values()] };
  });
}
