import { Prisma, type MovementType, type Role } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "@/backend/database/audit";
import { db } from "@/backend/database/db";
import {
  adjustInput,
  ctxSchema,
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
  type Ctx,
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
};

const text = (d: Decimal) => d.toString();
const isPrismaCode = (e: unknown, ...codes: string[]) =>
  e instanceof Prisma.PrismaClientKnownRequestError && codes.includes(e.code);
// Postgres rolled the transaction back (deadlock 40P01, serialization failure 40001):
// raw queries report it as P2010 with the code in meta, model queries in the message.
const PG_ROLLED_BACK = /\b(40P01|40001)\b/;
const isRolledBack = (e: unknown) =>
  (isPrismaCode(e, "P2010") && PG_ROLLED_BACK.test(String((e as Prisma.PrismaClientKnownRequestError).meta?.code))) ||
  (e instanceof Prisma.PrismaClientUnknownRequestError && PG_ROLLED_BACK.test(e.message));

/** The store stock is held in. V1 has one per company (owner, Q3). */
export async function getDefaultWarehouse(tx: StockTx) {
  return tx.warehouse.findFirst({
    where: { isDefault: true, isActive: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
}

/**
 * The one write path for stock. Call it inside a db(ctx.companyId) transaction
 * (T07–T09 inside their document's own transaction); a refusal is thrown as
 * StockRefusal so the whole transaction rolls back. With dryRun it runs the
 * same checks without locks or writes.
 *
 * Order: lock the unit FOR SHARE, then the item FOR UPDATE (the same order as
 * item saves and renameUnit, so they can't deadlock), replay a known key, check
 * the item, read the balance, refuse below zero, insert the line, add to the
 * balance row (or create it).
 */
export async function postMovement(
  tx: StockTx,
  ctx: Ctx,
  line: MovementLine,
  opts: PostOptions = {}
): Promise<WriteResult> {
  const co = ctx.companyId;
  const dry = opts.dryRun ?? false;

  // The item's unit, FOR SHARE: holds off a switch to whole numbers until this line commits.
  const [unit] = await tx.$queryRaw<{ id: string; name: string; wholeNumbers: boolean }[]>`
    SELECT id, name, "wholeNumbers" FROM "Unit"
    WHERE "companyId" = ${co} AND id = (SELECT "unitId" FROM "Item" WHERE id = ${line.itemId} AND "companyId" = ${co})
    ${dry ? Prisma.empty : Prisma.sql`FOR SHARE`}
  `;
  if (!unit) throw new StockRefusal(refuse.itemNotFound());
  // Postings for one item queue up here; other items are not blocked.
  const [item] = await tx.$queryRaw<{ name: string; isActive: boolean; tracksStock: boolean; unitId: string }[]>`
    SELECT i.name, i."isActive", k."tracksStock", i."unitId"
    FROM "Item" i JOIN "ItemKind" k ON k.id = i."kindId" AND k."companyId" = ${co}
    WHERE i.id = ${line.itemId} AND i."companyId" = ${co}
    ${dry ? Prisma.empty : Prisma.sql`FOR UPDATE OF i`}
  `;
  if (!item) throw new StockRefusal(refuse.itemNotFound());
  if (item.unitId !== unit.id) throw new StockRefusal(refuse.busy()); // unit changed while we waited
  const warehouse = await getDefaultWarehouse(tx);
  if (!warehouse) throw new StockRefusal(refuse.noLocation());
  const balance = await tx.stockBalance.findFirst({
    where: { itemId: line.itemId, warehouseId: warehouse.id },
    select: { quantity: true },
  });
  const before = balance?.quantity ?? ZERO;

  // A retry with the same key gets the line it already made.
  const existing = await tx.stockMovement.findFirst({ where: { idempotencyKey: line.idempotencyKey } });
  if (existing) {
    if (existing.itemId !== line.itemId || !existing.quantity.equals(line.quantity)) {
      throw new StockRefusal(opts.onKeyClash?.(item.name) ?? refuse.keyReused());
    }
    return {
      onHandBefore: text(before),
      onHandAfter: text(before),
      unit: unit.name,
      line: previewOf(existing),
      replayed: true,
    };
  }

  if (!item.isActive) throw new StockRefusal(refuse.archived(item.name));
  if (!item.tracksStock) throw new StockRefusal(refuse.notTracked(item.name));
  if (unit.wholeNumbers && !line.quantity.isInteger()) throw new StockRefusal(refuse.wholeNumber(unit.name));
  const after = before.plus(line.quantity);
  if (after.isNegative()) throw new StockRefusal(refuse.insufficient(item.name, before, unit.name, line.quantity.abs()));
  if (after.gt(MAX_QUANTITY)) throw new StockRefusal(refuse.tooLarge(unit.name)); // the balance column holds Decimal(14,3)

  const who = { source: ctx.source, agentId: ctx.source === "AGENT" ? ctx.agentId : null };
  const result = (l: LinePreview) => ({
    onHandBefore: text(before),
    onHandAfter: text(after),
    unit: unit.name,
    line: l,
    replayed: false,
  });
  if (dry) {
    return result({
      id: null,
      itemId: line.itemId,
      quantity: text(line.quantity),
      refType: line.refType,
      refId: line.refId,
      note: line.note,
      unitCost: line.unitCost ? text(line.unitCost) : null,
      ...who,
      createdAt: null,
    });
  }

  const created = await tx.stockMovement.create({
    data: {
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
    },
  });
  // Not INSERT ... ON CONFLICT: Postgres checks CHECK (quantity >= 0) on the row
  // it would insert, so every removal would fail. The item lock makes this safe.
  if (balance) {
    await tx.stockBalance.updateMany({
      where: { itemId: line.itemId, warehouseId: warehouse.id },
      data: { quantity: { increment: line.quantity }, lastMovementAt: created.createdAt },
    });
  } else {
    await tx.stockBalance.create({
      data: { companyId: co, itemId: line.itemId, warehouseId: warehouse.id, quantity: line.quantity, lastMovementAt: created.createdAt },
    });
  }
  return result(previewOf(created));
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

// Stock roles until T12 (owner, 5 Dec): any member reads and adjusts; opening stock
// and reversals need an owner or admin. Checked here, not only in actions, so the
// Moppo agent acting for a person gets exactly that person's rights (Q8).
// The seed of a shared authorize(ctx, action) for T12's roles matrix.
type StockAction = "read" | "adjust" | "opening" | "reverse";
const MANAGERS: Role[] = ["OWNER", "ADMIN"];
const DENIED = {
  opening: "Only an owner or admin can enter opening stock.",
  reverse: "Only an owner or admin can reverse stock lines.",
};

async function authorize(client: StockTx, ctx: Ctx, action: StockAction): Promise<StockCan> {
  const member = await client.membership.findFirst({
    where: { userId: ctx.userId, user: { isActive: true } },
    select: { role: true },
  });
  if (!member) throw new StockRefusal(refuse.forbidden("You are not a member of this company."));
  const manager = MANAGERS.includes(member.role);
  if ((action === "opening" || action === "reverse") && !manager) throw new StockRefusal(refuse.forbidden(DENIED[action]));
  return { opening: manager, reverse: manager };
}

/**
 * Runs one stock operation: checks ctx and the person's role, turns a refusal into an error result,
 * runs once more after a unique-key race (the second run finds the line the
 * other request made), and reports a dropped connection, a timeout or a
 * rolled-back transaction (deadlock, serialization failure) as RETRY.
 */
async function run<T>(
  ctxIn: Ctx,
  action: StockAction,
  work: (ctx: Ctx, client: Db, can: StockCan) => Promise<T>
): Promise<StockResult<T>> {
  const ctx = ctxSchema.parse(ctxIn); // ctx comes from code, never a form: a bad one is a bug
  const client = db(ctx.companyId);
  for (let attempt = 0; ; attempt++) {
    try {
      const can = await authorize(client, ctx, action);
      return { ok: true, data: await work(ctx, client, can) };
    } catch (e) {
      if (e instanceof StockRefusal) return { ok: false, error: e.error };
      if (attempt === 0 && isPrismaCode(e, "P2002")) continue;
      // P2028: the transaction couldn't start or ran out of time; P2024: no free connection.
      if (isPrismaCode(e, "P2034", "P2028", "P2024") || isRolledBack(e)) return { ok: false, error: refuse.busy() };
      if (isPrismaCode(e, "P1017")) return { ok: false, error: refuse.retry() };
      throw e;
    }
  }
}

// ---------- Writes ----------

/** Add or remove stock by hand, with a note. `requestId` makes a retry safe. */
export async function postAdjustment(ctx: Ctx, input: unknown): Promise<StockResult<WriteResult>> {
  const p = adjustInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const a = p.data;
  return run(ctx, "adjust", (ctx, client) => {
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
    if (!dryRun) {
      // Units then items, each in id order, as postMovement does, so saves can't deadlock.
      const units = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Unit" WHERE "companyId" = ${ctx.companyId}
          AND id IN (SELECT "unitId" FROM "Item" WHERE id = ANY(${ids}) AND "companyId" = ${ctx.companyId})
        ORDER BY id FOR SHARE`;
      const locked = await tx.$queryRaw<{ unitId: string }[]>`
        SELECT "unitId" FROM "Item" WHERE id = ANY(${ids}) AND "companyId" = ${ctx.companyId} ORDER BY id FOR UPDATE`;
      if (locked.some((i) => !units.some((u) => u.id === i.unitId))) throw new StockRefusal(refuse.busy()); // unit changed while we waited
    }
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

  return run(ctx, "opening", (ctx, client) => (dryRun ? write(client, ctx) : client.$transaction((tx) => write(tx, ctx))));
}

const dayFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** Posts the opposite of an opening or adjustment line, once. */
export async function reverseMovement(ctx: Ctx, input: unknown): Promise<StockResult<WriteResult>> {
  const p = reverseInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { movementId, dryRun } = p.data;

  return run(ctx, "reverse", async (ctx, client) => {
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
  return run(ctx, "read", async (_ctx, client) => {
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
  return run(ctx, "read", async (ctx, client, can) => {
    const co = ctx.companyId;
    const warehouse = await getDefaultWarehouse(client);
    const onHand = Prisma.sql`COALESCE(b.quantity, 0)`;
    const conditions = [Prisma.sql`i."companyId" = ${co}`, Prisma.sql`k."tracksStock"`];
    if (f.status !== "all") conditions.push(Prisma.sql`i."isActive" = ${f.status === "active"}`);
    if (f.kindId) conditions.push(Prisma.sql`i."kindId" = ${f.kindId}`);
    if (f.q) {
      const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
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
        costPrice: text(r.costPrice),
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

  return run(ctx, "read", async (_ctx, client, can) => {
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

    const [balance, newerSum, opening, reversals, users] = await Promise.all([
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
    ]);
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
        quantity: text(l.quantity),
        balance: text(balances[i]),
        unitCost: l.unitCost ? text(l.unitCost) : null,
        note: l.note,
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
