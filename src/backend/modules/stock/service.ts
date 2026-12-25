import { Prisma, type MovementType, type Role } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/backend/database/audit";
import { db } from "@/backend/database/db";
import { canSeeCosts, isManager, type Action } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { escapeLike } from "@/backend/lib/filters";
import { runService } from "@/backend/lib/service-run";
import {
  adjustInput,
  countInput,
  decodeCursor,
  encodeCursor,
  entryOf,
  invalidFrom,
  keys,
  ledgerInput,
  MAX_QUANTITY,
  listStockInput,
  openingInput,
  REF,
  refuse,
  REVERSIBLE_REFS,
  reverseInput,
  runningBalances,
  signed,
  STOCK_PAGE_SIZE,
  StockRefusal,
  type CountResult,
  type Ledger,
  type LinePreview,
  type OnHand,
  type OpeningResult,
  type StockCan,
  type StockError,
  type StockList,
  type StockResult,
  type WriteResult,
} from "./schema";

// The stock ledger: the only code that writes StockMovement and StockBalance.
// Every function takes ctx and returns { ok, data } or { ok: false, error }.

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;
const ZERO = new Decimal(0);

type Db = ReturnType<typeof db>;
/** A db(companyId) client or one of its transactions; both are scoped to ctx.companyId. */
export type StockTx = Omit<Db, "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends">;

/** One stock line to post. T07–T09 build these for their own documents. */
export type MovementLine = {
  itemId: string;
  quantity: Decimal; // signed, never 0
  type: MovementType;
  refType: string;
  refId: string | null;
  idempotencyKey: string;
  note: string | null;
  unitCost?: Decimal | null;
};

type PostOptions = {
  dryRun?: boolean;
  /** Error when the key already exists with a different change (default KEY_REUSED). */
  onKeyClash?: (itemName: string) => StockError;
  /** Taking back a line this module posted (a cancelled bill): an item archived or no longer tracked since is still reversed. */
  reversing?: boolean;
};

const text = (d: Decimal) => d.toString();
/** The store stock is held in. V1 has one per company (owner, Q3). */
export async function getDefaultWarehouse(tx: StockTx) {
  return tx.warehouse.findFirst({
    where: { isDefault: true, isActive: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
}

/**
 * Locks these items' units FOR SHARE (id order), then the items FOR UPDATE (id
 * order): the order every stock write follows, so bills and openings with the
 * same items in any order can't deadlock. Call it first in a multi-item
 * transaction; later locks on them then find them already held. Returns what a
 * posting checks, by item id; ids that aren't this company's items are left out.
 * `lock: false` only reads (a preview).
 */
export async function lockItems(tx: StockTx, companyId: string, itemIds: string[], lock = true) {
  // The raw SQL here is scoped by companyId, the Prisma calls around it by tx: a caller that mixes two companies is a bug.
  if (tx.$companyId() !== companyId) throw new Error("Stock refused: the database client is scoped to another company.");
  const ids = [...new Set(itemIds)];
  // The units too: FOR SHARE holds off a switch to whole numbers until the lines commit.
  const units = await tx.$queryRaw<{ id: string; name: string; wholeNumbers: boolean }[]>`
    SELECT id, name, "wholeNumbers" FROM "Unit" WHERE "companyId" = ${companyId}
      AND id IN (SELECT "unitId" FROM "Item" WHERE id = ANY(${ids}) AND "companyId" = ${companyId})
    ORDER BY id ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`;
  const items = await tx.$queryRaw<{ id: string; name: string; isActive: boolean; tracksStock: boolean; unitId: string }[]>`
    SELECT i.id, i.name, i."isActive", k."tracksStock", i."unitId"
    FROM "Item" i JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${companyId}
    WHERE i.id = ANY(${ids}) AND i."companyId" = ${companyId}
    ORDER BY i.id ${lock ? Prisma.sql`FOR UPDATE OF i` : Prisma.empty}`;
  return new Map(
    items.map((i) => {
      const unit = units.find((u) => u.id === i.unitId);
      if (!unit) throw new StockRefusal(refuse.busy()); // unit changed while we waited
      return [i.id, { ...i, unit }];
    })
  );
}

/** What each item costs now: its cost price, else the cost entered with opening stock. An item with neither is not in the map. */
export async function currentCosts(tx: StockTx, companyId: string, ids: string[]): Promise<Map<string, Prisma.Decimal>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ id: string; cost: Prisma.Decimal | null }[]>`
    SELECT i.id, COALESCE(NULLIF(i."costPrice", 0), (SELECT m."unitCost" FROM "StockMovement" m WHERE m."companyId" = ${companyId} AND m."idempotencyKey" = 'OPENING:' || i.id || ':0')) AS cost
    FROM "Item" i WHERE i."companyId" = ${companyId} AND i.id = ANY(${ids})`;
  return new Map(rows.flatMap((r) => (r.cost ? [[r.id, r.cost] as const] : [])));
}

/**
 * The one write path for stock: a document's lines together, in the same number
 * of queries however many there are. Call it inside a db(ctx.companyId)
 * transaction (T07–T09 inside their document's own); a refusal is thrown as
 * StockRefusal, with the refused line's `index`, so the whole transaction rolls
 * back. With dryRun it runs the same checks without locks or writes.
 *
 * Order: lock units then items (lockItems), replay known keys, check each line
 * against the balance the lines before it leave, refuse below zero, insert the
 * lines, add to the balance rows (or create them).
 */
export async function postMovements(
  tx: StockTx,
  ctx: Ctx,
  lines: MovementLine[],
  opts: PostOptions = {}
): Promise<WriteResult[]> {
  if (!lines.length) return [];
  const co = ctx.companyId;
  const dry = opts.dryRun ?? false;
  const itemIds = [...new Set(lines.map((l) => l.itemId))];

  const items = await lockItems(tx, co, itemIds, !dry);
  const warehouse = await getDefaultWarehouse(tx);
  if (!warehouse) throw new StockRefusal(refuse.noLocation());
  const balances = await tx.stockBalance.findMany({
    where: { itemId: { in: itemIds }, warehouseId: warehouse.id },
    select: { itemId: true, quantity: true },
  });
  const made = await tx.stockMovement.findMany({ where: { idempotencyKey: { in: lines.map((l) => l.idempotencyKey) } } });
  const byKey = new Map(made.map((m) => [m.idempotencyKey, m]));
  const onHand = new Map(balances.map((b) => [b.itemId, b.quantity]));

  const who = { source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null };
  const added = new Map<string, Decimal>(); // per item, what the new lines add
  const fresh: MovementLine[] = [];
  const results = lines.map((line, index): WriteResult => {
    const no = (e: StockError) => new StockRefusal(e, index);
    const item = items.get(line.itemId);
    if (!item) throw no(refuse.itemNotFound());
    const unit = item.unit;
    const before = onHand.get(line.itemId) ?? ZERO;

    // A retry with the same key gets the line it already made.
    const existing = byKey.get(line.idempotencyKey);
    if (existing) {
      if (existing.itemId !== line.itemId || !existing.quantity.equals(line.quantity)) {
        throw no(opts.onKeyClash?.(item.name) ?? refuse.keyReused());
      }
      return { onHandBefore: text(before), onHandAfter: text(before), unit: unit.name, line: previewOf(existing), replayed: true };
    }

    if (!opts.reversing && !item.isActive) throw no(refuse.archived(item.name));
    if (!opts.reversing && !item.tracksStock) throw no(refuse.notTracked(item.name));
    if (unit.wholeNumbers && !line.quantity.isInteger()) throw no(refuse.wholeNumber(unit.name));
    const after = before.plus(line.quantity);
    if (after.isNegative()) throw no(refuse.insufficient(item.name, before, unit.name, line.quantity.abs()));
    if (after.gt(MAX_QUANTITY)) throw no(refuse.tooLarge(unit.name)); // the balance column holds Decimal(14,3)

    onHand.set(line.itemId, after);
    added.set(line.itemId, (added.get(line.itemId) ?? ZERO).plus(line.quantity));
    fresh.push(line);
    return {
      onHandBefore: text(before),
      onHandAfter: text(after),
      unit: unit.name,
      replayed: false,
      line: {
        id: null,
        itemId: line.itemId,
        quantity: text(line.quantity),
        refType: line.refType,
        refId: line.refId,
        note: line.note,
        unitCost: line.unitCost ? text(line.unitCost) : null,
        ...who,
        createdAt: null,
      },
    };
  });
  if (dry || !fresh.length) return results;

  const created = await tx.stockMovement.createManyAndReturn({
    data: fresh.map((line) => ({
      companyId: co,
      itemId: line.itemId,
      warehouseId: warehouse.id,
      type: line.type,
      quantity: line.quantity,
      unitCost: line.unitCost ?? null,
      refType: line.refType,
      refId: line.refId,
      idempotencyKey: line.idempotencyKey,
      note: line.note,
      createdById: ctx.userId,
      ...who,
    })),
  });
  // Not INSERT ... ON CONFLICT: Postgres checks CHECK (quantity >= 0) on the row
  // it would insert, so every removal would fail. The item locks make this safe.
  const at = created[0].createdAt;
  const had = new Set(balances.map((b) => b.itemId));
  const changed = [...added].filter(([itemId]) => had.has(itemId));
  if (changed.length) {
    await tx.$executeRaw`
      UPDATE "StockBalance" b SET quantity = b.quantity + d.delta,
        "lastMovementAt" = ${at.toISOString()}::timestamptz AT TIME ZONE 'UTC', "updatedAt" = now() AT TIME ZONE 'UTC'
      FROM unnest(${changed.map(([itemId]) => itemId)}::text[], ${changed.map(([, q]) => text(q))}::numeric[]) AS d("itemId", delta)
      WHERE b."companyId" = ${co} AND b."warehouseId" = ${warehouse.id} AND b."itemId" = d."itemId"`;
  }
  const first = [...added].filter(([itemId]) => !had.has(itemId));
  if (first.length) {
    await tx.stockBalance.createMany({
      data: first.map(([itemId, quantity]) => ({ companyId: co, itemId, warehouseId: warehouse.id, quantity, lastMovementAt: at })),
    });
  }
  const saved = new Map(created.map((m) => [m.idempotencyKey, m]));
  return results.map((r, i) => (r.replayed ? r : { ...r, line: previewOf(saved.get(lines[i].idempotencyKey)!) }));
}

/** One line through postMovements. */
export async function postMovement(tx: StockTx, ctx: Ctx, line: MovementLine, opts: PostOptions = {}): Promise<WriteResult> {
  const [result] = await postMovements(tx, ctx, [line], opts);
  return result;
}

function previewOf(m: {
  id: string; itemId: string; quantity: Decimal; refType: string | null; refId: string | null; note: string | null;
  unitCost: Decimal | null; source: "USER" | "AGENT"; agentId: string | null; createdAt: Date;
}): LinePreview {
  return {
    id: m.id,
    itemId: m.itemId,
    quantity: text(m.quantity),
    refType: m.refType ?? "",
    refId: m.refId,
    note: m.note,
    unitCost: m.unitCost ? text(m.unitCost) : null,
    source: m.source,
    agentId: m.agentId,
    createdAt: m.createdAt.toISOString(),
  };
}

/** What this role may do on the stock screens. */
const canOf = (role: Role): StockCan => ({ opening: isManager(role), reverse: isManager(role) });

const run = <T>(ctx: Ctx, action: Action, work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, StockError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

// ---------- Writes ----------

/** Add or remove stock by hand, with a note. `requestId` makes a retry safe. */
export async function postAdjustment(ctx: Ctx, input: unknown): Promise<StockResult<WriteResult>> {
  const p = adjustInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const a = p.data;
  return run(ctx, "stock.adjust", (ctx, client) => {
    const line: MovementLine = {
      itemId: a.itemId,
      quantity: signed(a.direction, a.quantity),
      type: "ADJUSTMENT",
      refType: REF.ADJUST,
      refId: null,
      idempotencyKey: keys.adjust(a.requestId),
      note: a.note || null,
      unitCost: null,
    };
    return a.dryRun
      ? postMovement(client, ctx, line, { dryRun: true })
      : client.$transaction((tx) => postMovement(tx, ctx, line));
  });
}

/**
 * Opening stock for up to 25 items: all rows save or none do. A refusal names
 * the first bad row in `field` (its index) and every bad row in `details`
 * (index -> message).
 */
export async function postOpeningStock(ctx: Ctx, input: unknown): Promise<StockResult<OpeningResult>> {
  const p = openingInput.safeParse(input);
  if (!p.success) {
    const err = invalidFrom(p.error.issues);
    const details: Record<string, string> = {};
    for (const i of p.error.issues) if (i.path[0] === "rows" && i.path.length > 1) details[String(i.path[1])] ??= i.message;
    return { ok: false, error: Object.keys(details).length ? { ...err, field: Object.keys(details)[0], details } : err };
  }
  const { rows, dryRun } = p.data;
  const ids = rows.map((r) => r.itemId);

  const write = async (tx: StockTx, ctx: Ctx) => {
    if (!dryRun) await lockItems(tx, ctx.companyId, ids);
    const costs = new Map(
      (await tx.item.findMany({ where: { id: { in: ids } }, select: { id: true, costPrice: true } })).map((i) => [i.id, i.costPrice])
    );
    const out: OpeningResult["rows"] = [];
    const details: Record<string, string> = {};
    let first: StockError | null = null;
    for (const [i, row] of rows.entries()) {
      try {
        out.push(
          await postMovement(
            tx,
            ctx,
            {
              itemId: row.itemId,
              quantity: new Decimal(row.quantity),
              type: "ADJUSTMENT",
              refType: REF.OPENING,
              refId: row.itemId,
              idempotencyKey: keys.opening(row.itemId),
              note: row.note || "Opening stock",
              unitCost: row.unitCost ? new Decimal(row.unitCost) : (costs.get(row.itemId) ?? null),
            },
            { dryRun, onKeyClash: refuse.openingExists }
          )
        );
      } catch (e) {
        if (!(e instanceof StockRefusal)) throw e;
        details[String(i)] = e.error.message;
        first ??= { ...e.error, field: String(i) };
      }
    }
    if (first) throw new StockRefusal({ ...first, details });
    return { rows: out };
  };

  return run(ctx, "stock.opening", (ctx, client) => (dryRun ? write(client, ctx) : client.$transaction((tx) => write(tx, ctx))));
}

/**
 * A shelf count: the difference from the stock at this moment, under the items'
 * locks, one line per item that differs. All rows save or none do. A row whose
 * stock moved since the person saw it is refused (saving the old figure would undo
 * that sale). `requestId` makes a retry safe.
 */
export async function postStockCount(ctx: Ctx, input: unknown): Promise<StockResult<CountResult>> {
  const p = countInput.safeParse(input);
  if (!p.success) {
    const err = invalidFrom(p.error.issues);
    const details: Record<string, string> = {};
    for (const i of p.error.issues) if (i.path[0] === "rows" && i.path.length > 1) details[String(i.path[1])] ??= i.message;
    return { ok: false, error: Object.keys(details).length ? { ...err, field: Object.keys(details)[0], details } : err };
  }
  const { rows, note, requestId } = p.data;
  const ids = rows.map((r) => r.itemId);
  const request = JSON.stringify([note, rows.map((r) => [r.itemId, r.counted, r.seen])]);

  return run(ctx, "stock.adjust", (ctx, client) =>
    client.$transaction(async (tx) => {
      const co = ctx.companyId;
      const items = await lockItems(tx, co, ids);
      const done = await tx.auditLog.findFirst({ where: { entity: "StockCount", entityId: requestId }, select: { newValue: true } });
      if (done) {
        const was = done.newValue as { request: string; changed: number };
        if (was.request !== request) throw new StockRefusal(refuse.keyReused());
        return { changed: was.changed, matched: rows.length - was.changed, replayed: true };
      }
      const warehouse = await getDefaultWarehouse(tx);
      if (!warehouse) throw new StockRefusal(refuse.noLocation());
      const balances = await tx.stockBalance.findMany({ where: { itemId: { in: ids }, warehouseId: warehouse.id }, select: { itemId: true, quantity: true } });
      const onHand = new Map(balances.map((b) => [b.itemId, b.quantity]));

      const lines: MovementLine[] = [];
      const details: Record<string, string> = {};
      let first: StockError | null = null;
      rows.forEach((row, i) => {
        const item = items.get(row.itemId);
        const counted = new Decimal(row.counted);
        const seen = new Decimal(row.seen);
        const now = onHand.get(row.itemId) ?? ZERO;
        const problem = !item
          ? refuse.itemNotFound()
          : !item.isActive
            ? refuse.archived(item.name)
            : !item.tracksStock
              ? refuse.notTracked(item.name)
              : item.unit.wholeNumbers && !counted.isInteger()
                ? refuse.wholeNumber(item.unit.name)
                : !now.eq(seen)
                  ? refuse.changedSinceSeen(seen, now)
                  : null;
        if (problem) {
          details[String(i)] = item ? `${item.name}: ${problem.message}` : problem.message;
          first ??= { ...problem, message: details[String(i)], field: String(i) };
        } else if (!counted.eq(now)) {
          lines.push({
            itemId: row.itemId, quantity: counted.minus(now), type: "ADJUSTMENT", refType: REF.COUNT, refId: requestId,
            idempotencyKey: keys.count(requestId, row.itemId), note: note || null, unitCost: null,
          });
        }
      });
      if (first) throw new StockRefusal({ ...(first as StockError), details });
      await postMovements(tx, ctx, lines);
      await writeAudit(tx, { companyId: co, userId: ctx.userId, entity: "StockCount", entityId: requestId, action: "CREATE", newValue: { request, changed: lines.length, note } });
      return { changed: lines.length, matched: rows.length - lines.length, replayed: false };
    })
  );
}

const dayFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** Posts the opposite of an opening, adjustment or count line, once. */
export async function reverseMovement(ctx: Ctx, input: unknown): Promise<StockResult<WriteResult>> {
  const p = reverseInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { movementId, dryRun } = p.data;

  return run(ctx, "stock.reverse", async (ctx, client) => {
    const original = await client.stockMovement.findFirst({ where: { id: movementId } });
    if (!original) throw new StockRefusal(refuse.lineNotFound());
    if (!REVERSIBLE_REFS.includes(original.refType ?? "")) throw new StockRefusal(refuse.notReversible());
    const key = keys.reversal(original.id);
    if (await client.stockMovement.findFirst({ where: { idempotencyKey: key }, select: { id: true } })) {
      throw new StockRefusal(refuse.alreadyReversed());
    }
    // shortcut: one store in V1, so postMovement posts to the default store; post
    // to original.warehouseId once a company can have more than one.
    const line: MovementLine = {
      itemId: original.itemId,
      quantity: original.quantity.neg(),
      type: "ADJUSTMENT",
      refType: REF.REVERSAL,
      refId: original.id,
      idempotencyKey: key,
      note: `Reverses line of ${dayFormat.format(original.createdAt)}`,
      unitCost: original.unitCost,
    };
    return dryRun
      ? postMovement(client, ctx, line, { dryRun: true })
      : client.$transaction((tx) => postMovement(tx, ctx, line));
  });
}

// ---------- Reads ----------

const onHandInput = z.array(z.string().trim().min(1).max(40)).max(1000);

/** On hand per item from StockBalance; "0" for an item with no stock row. */
export async function getOnHand(ctx: Ctx, itemIds: unknown): Promise<StockResult<OnHand>> {
  const p = onHandInput.safeParse(itemIds);
  if (!p.success) return { ok: false, error: refuse.invalid("Pass a list of item ids.", "itemIds") };
  return run(ctx, "stock.read", async (_ctx, client) => {
    const sums = await client.stockBalance.groupBy({
      by: ["itemId"],
      where: { itemId: { in: p.data } },
      _sum: { quantity: true },
    });
    const found = new Map(sums.map((s) => [s.itemId, text(s._sum.quantity ?? ZERO)]));
    return Object.fromEntries(p.data.map((id) => [id, found.get(id) ?? "0"]));
  });
}

/** Items whose type tracks stock, with on hand from StockBalance; 25 per page. */
export async function listStock(ctx: Ctx, input: unknown): Promise<StockResult<StockList>> {
  const f = listStockInput.parse(input ?? {}); // lenient: bad values fall back to defaults
  return run(ctx, "stock.read", async (ctx, client, role) => {
    const co = ctx.companyId;
    const can = canOf(role);
    const warehouse = await getDefaultWarehouse(client);
    const onHand = Prisma.sql`COALESCE(b.quantity, 0)`;
    const conditions = [Prisma.sql`i."companyId" = ${co}`, Prisma.sql`k."tracksStock"`];
    if (f.status !== "all") conditions.push(Prisma.sql`i."isActive" = ${f.status === "active"}`);
    if (f.kindId) conditions.push(Prisma.sql`i."kindId" = ${f.kindId}`);
    if (f.q) {
      const like = `%${escapeLike(f.q)}%`;
      conditions.push(Prisma.sql`(i.name ILIKE ${like} OR i.sku ILIKE ${like})`);
    }
    // Owner's marker rule: Out at or below 0; Low only with a reorder level set.
    if (f.stock === "out") conditions.push(Prisma.sql`${onHand} <= 0`);
    if (f.stock === "low") conditions.push(Prisma.sql`${onHand} > 0 AND i."reorderLevel" > 0 AND ${onHand} <= i."reorderLevel"`);
    const opening = Prisma.sql`EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."companyId" = ${co} AND m."idempotencyKey" = 'OPENING:' || i.id || ':0')`;
    if (f.openingMissing) conditions.push(Prisma.sql`NOT ${opening}`);

    // shortcut: one store in V1, so one balance row per item; sum per item once there are more stores.
    const from = Prisma.sql`
      FROM "Item" i
      JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${co}
      JOIN "Unit" u ON u.id = i."unitId" AND u."companyId" = ${co}
      LEFT JOIN "StockBalance" b ON b."companyId" = ${co} AND b."itemId" = i.id AND b."warehouseId" = ${warehouse?.id ?? ""}
      WHERE ${Prisma.join(conditions, " AND ")}
    `;
    const order = {
      name_asc: Prisma.sql`i.name ASC, i.id ASC`,
      name_desc: Prisma.sql`i.name DESC, i.id DESC`,
      newest: Prisma.sql`i."createdAt" DESC, i.id DESC`,
      oldest: Prisma.sql`i."createdAt" ASC, i.id ASC`,
      onhand_asc: Prisma.sql`${onHand} ASC, i.name ASC, i.id ASC`,
    }[f.sort];

    const [rows, [{ n }]] = await Promise.all([
      client.$queryRaw<{
        id: string; name: string; sku: string; isActive: boolean; reorderLevel: Decimal; costPrice: Decimal;
        kindId: string; kindName: string; unit: string; wholeNumbers: boolean; onHand: Decimal;
        lastMovementAt: Date | null; hasOpening: boolean;
      }[]>`
        SELECT i.id, i.name, i.sku, i."isActive", i."reorderLevel", i."costPrice",
          k.id AS "kindId", k.name AS "kindName", u.name AS unit, u."wholeNumbers",
          ${onHand} AS "onHand", b."lastMovementAt", ${opening} AS "hasOpening"
        ${from}
        ORDER BY ${order}
        LIMIT ${STOCK_PAGE_SIZE} OFFSET ${(f.page - 1) * STOCK_PAGE_SIZE}
      `,
      client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${from}`,
    ]);

    return {
      can,
      rows: rows.map((r) => ({
        id: r.id,
        name: r.name,
        sku: r.sku,
        kind: { id: r.kindId, name: r.kindName },
        unit: r.unit,
        wholeNumbers: r.wholeNumbers,
        onHand: text(r.onHand),
        reorderLevel: text(r.reorderLevel),
        costPrice: canSeeCosts(role) ? text(r.costPrice) : null,
        lastMovementAt: r.lastMovementAt?.toISOString() ?? null,
        hasOpening: r.hasOpening,
        isActive: r.isActive,
      })),
      total: n,
      page: f.page,
      pageCount: Math.max(1, Math.ceil(n / STOCK_PAGE_SIZE)),
    };
  });
}

/**
 * One page of an item's lines, newest first, with the balance after each line.
 * Keyset paging on (createdAt, id): the page's top balance is the current
 * balance minus the lines newer than it, so no page counts from the start.
 */
export async function getItemLedger(ctx: Ctx, input: unknown): Promise<StockResult<Ledger>> {
  const p = ledgerInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { itemId, cursor, direction, limit } = p.data;

  return run(ctx, "stock.read", async (_ctx, client, role) => {
    const can = canOf(role);
    const item = await client.item.findFirst({
      where: { id: itemId },
      select: {
        id: true, name: true, sku: true, isActive: true, reorderLevel: true,
        unitRelation: { select: { name: true, wholeNumbers: true } },
        kind: { select: { tracksStock: true } },
      },
    });
    if (!item) throw new StockRefusal(refuse.itemNotFound());

    const newerThan = (l: { createdAt: Date; id: string }) => ({
      OR: [{ createdAt: { gt: l.createdAt } }, { createdAt: l.createdAt, id: { gt: l.id } }],
    });
    const olderThan = (l: { createdAt: Date; id: string }) => ({
      OR: [{ createdAt: { lt: l.createdAt } }, { createdAt: l.createdAt, id: { lt: l.id } }],
    });
    const at = cursor ? decodeCursor(cursor) : null;
    const newer = direction === "newer";
    const fetched = await client.stockMovement.findMany({
      where: { itemId, ...(at ? (newer ? newerThan(at) : olderThan(at)) : {}) },
      orderBy: newer ? [{ createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });
    const more = fetched.length > limit;
    const page = newer ? fetched.slice(0, limit).reverse() : fetched.slice(0, limit);

    const billIds = [...new Set(page.filter((l) => l.refId && l.refType?.startsWith("PURCHASE")).map((l) => l.refId as string))];
    const orderIds = [...new Set(page.filter((l) => l.refId && l.refType?.startsWith("PRODUCTION")).map((l) => l.refId as string))];
    const saleIds = [...new Set(page.filter((l) => l.refId && l.refType?.startsWith("SALE")).map((l) => l.refId as string))];
    const noteIds = [...new Set(page.filter((l) => l.refId && l.refType?.startsWith("NOTE")).map((l) => l.refId as string))];
    const [balance, newerSum, opening, reversals, users, bills, orders, sales, notes] = await Promise.all([
      client.stockBalance.aggregate({ where: { itemId }, _sum: { quantity: true } }),
      page.length
        ? client.stockMovement.aggregate({ where: { itemId, ...newerThan(page[0]) }, _sum: { quantity: true }, _count: true })
        : null,
      client.stockMovement.findFirst({ where: { idempotencyKey: keys.opening(itemId) }, select: { id: true } }),
      page.length
        ? client.stockMovement.findMany({ where: { refType: REF.REVERSAL, refId: { in: page.map((l) => l.id) } }, select: { id: true, refId: true } })
        : [],
      client.user.findMany({
        where: { id: { in: [...new Set(page.map((l) => l.createdById).filter((u): u is string => !!u))] } },
        select: { id: true, name: true },
      }),
      billIds.length ? client.purchase.findMany({ where: { id: { in: billIds } }, select: { id: true, number: true } }) : [],
      orderIds.length ? client.productionOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : [],
      saleIds.length ? client.sale.findMany({ where: { id: { in: saleIds } }, select: { id: true, number: true } }) : [],
      noteIds.length ? client.note.findMany({ where: { id: { in: noteIds } }, select: { id: true, number: true } }) : [],
    ]);
    const billNumber = new Map(bills.map((b) => [b.id, b.number]));
    const orderNumber = new Map(orders.map((o) => [o.id, o.number]));
    const saleNumber = new Map(sales.map((s) => [s.id, s.number]));
    const noteNumber = new Map(notes.map((n) => [n.id, n.number]));
    const onHand = balance._sum.quantity ?? ZERO;
    const top = onHand.minus(newerSum?._sum.quantity ?? ZERO);
    const balances = runningBalances(top, page.map((l) => l.quantity));
    const reversedBy = new Map(reversals.map((r) => [r.refId, r.id]));
    const names = new Map(users.map((u) => [u.id, u.name]));

    return {
      item: {
        id: item.id,
        name: item.name,
        sku: item.sku,
        unit: item.unitRelation.name,
        wholeNumbers: item.unitRelation.wholeNumbers,
        reorderLevel: text(item.reorderLevel),
        isActive: item.isActive,
        tracksStock: item.kind.tracksStock,
      },
      onHand: text(onHand),
      hasOpening: !!opening,
      can,
      lines: page.map((l, i) => ({
        id: l.id,
        createdAt: l.createdAt.toISOString(),
        entry: entryOf(l),
        type: l.type,
        refType: l.refType,
        refId: l.refId,
        productionNumber: (l.refId && orderNumber.get(l.refId)) || null,
        purchaseNumber: (l.refId && billNumber.get(l.refId)) || null,
        saleNumber: (l.refId && saleNumber.get(l.refId)) || null,
        noteNumber: (l.refId && noteNumber.get(l.refId)) || null,
        quantity: text(l.quantity),
        balance: text(balances[i]),
        unitCost: l.unitCost && canSeeCosts(role) ? text(l.unitCost) : null,
        // A bill's note names the supplier and their bill number.
        note: !canSeeCosts(role) && (l.refType === "PURCHASE" || l.refType === "PURCHASE_CANCEL") ? null : l.note,
        by: { userId: l.createdById, name: l.createdById ? (names.get(l.createdById) ?? null) : null },
        source: l.source,
        agentId: l.agentId,
        reversible: REVERSIBLE_REFS.includes(l.refType ?? "") && !reversedBy.has(l.id),
        reversedBy: reversedBy.get(l.id) ?? null,
      })),
      newerCursor: page.length && (newerSum?._count ?? 0) > 0 ? encodeCursor(page[0]) : null,
      olderCursor: page.length && (newer ? !!at : more) ? encodeCursor(page[page.length - 1]) : null,
    };
  });
}

// ---------- Check and rebuild (npm run stock:check) ----------

export type BalanceMismatch = { itemId: string; warehouseId: string; balance: string; lines: string };

async function mismatches(client: StockTx, companyId: string, itemIds?: string[]) {
  const only = itemIds ? Prisma.sql`AND "itemId" = ANY(${itemIds})` : Prisma.empty;
  return client.$queryRaw<{ itemId: string; warehouseId: string; balance: Decimal; lines: Decimal; balanceId: string | null; last: Date | null }[]>`
    SELECT COALESCE(b."itemId", m."itemId") AS "itemId", COALESCE(b."warehouseId", m."warehouseId") AS "warehouseId",
      COALESCE(b.quantity, 0) AS balance, COALESCE(m.total, 0) AS lines, b.id AS "balanceId", m.last
    FROM (SELECT id, "itemId", "warehouseId", quantity FROM "StockBalance" WHERE "companyId" = ${companyId} ${only}) b
    FULL JOIN (
      SELECT "itemId", "warehouseId", SUM(quantity) AS total, MAX("createdAt") AS last
      FROM "StockMovement" WHERE "companyId" = ${companyId} ${only}
      GROUP BY "itemId", "warehouseId"
    ) m ON m."itemId" = b."itemId" AND m."warehouseId" = b."warehouseId"
    WHERE COALESCE(b.quantity, 0) <> COALESCE(m.total, 0)
    ORDER BY 1, 2
  `;
}

/** Read-only: every balance row that differs from the sum of its lines. */
export async function checkBalances(companyId: string): Promise<BalanceMismatch[]> {
  const rows = await mismatches(db(companyId), companyId);
  return rows.map((r) => ({ itemId: r.itemId, warehouseId: r.warehouseId, balance: text(r.balance), lines: text(r.lines) }));
}

/**
 * Sets each mismatched balance to the sum of its lines, under the item locks,
 * with one AuditLog row each. `userId` is null when run from the command line.
 */
export async function rebuildBalances(companyId: string, userId: string | null): Promise<BalanceMismatch[]> {
  const found = await checkBalances(companyId);
  if (!found.length) return [];
  const ids = [...new Set(found.map((f) => f.itemId))].sort();
  return db(companyId).$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Item" WHERE id = ANY(${ids}) AND "companyId" = ${companyId} ORDER BY id FOR UPDATE`;
    const fixed: BalanceMismatch[] = [];
    for (const m of await mismatches(tx, companyId, ids)) {
      const row = await tx.stockBalance.upsert({
        where: { companyId_itemId_warehouseId: { companyId, itemId: m.itemId, warehouseId: m.warehouseId } },
        create: { companyId, itemId: m.itemId, warehouseId: m.warehouseId, quantity: m.lines, lastMovementAt: m.last ?? new Date() },
        update: { quantity: m.lines, ...(m.last ? { lastMovementAt: m.last } : {}) },
      });
      await writeAudit(tx, {
        companyId,
        userId,
        entity: "StockBalance",
        entityId: row.id,
        action: "UPDATE",
        oldValue: { itemId: m.itemId, warehouseId: m.warehouseId, quantity: text(m.balance) },
        newValue: { itemId: m.itemId, warehouseId: m.warehouseId, quantity: text(m.lines), reason: "rebuilt from stock lines" },
      });
      fixed.push({ itemId: m.itemId, warehouseId: m.warehouseId, balance: text(m.balance), lines: text(m.lines) });
    }
    return fixed;
  });
}
