import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import { db } from "@/backend/database/db";
import { containsText, isActiveWhere, sameText, sortOrderBy } from "@/backend/lib/filters";
import { sameJson } from "@/backend/lib/json";
import { lockRecipes } from "@/backend/modules/production/lock";
import { guardCustomValues, validateCustomValues } from "@/backend/modules/custom-fields/service";
import { itemSchema, type ItemFormValues, type ItemResult } from "./schema";

export const PAGE_SIZE = 25;

export type ItemFilters = {
  q?: string;
  kindId?: string;
  status?: string; // "active" (default) | "archived" | "all"
  sort?: string; // "name_asc" (default) | "name_desc" | "newest" | "oldest"
  page?: number;
};

/** What the list's search box matches; global search uses the same. */
export const itemMatches = (q: string): Prisma.ItemWhereInput[] => [
  { name: containsText(q) },
  { sku: containsText(q) },
  { hsn: containsText(q) },
];

/** `showCosts` is canSeeCosts(role). Left out, no cost leaves the server. */
export async function listItems(companyId: string, f: ItemFilters, showCosts = false) {
  const where: Prisma.ItemWhereInput = isActiveWhere(f.status);

  const q = f.q?.trim();
  if (q) {
    where.OR = itemMatches(q);
  }

  if (f.kindId) where.kindId = f.kindId;

  const page = Math.max(1, Math.floor(f.page ?? 1));
  const client = db(companyId);

  // Each row carries its type name and its custom field values.
  const [items, total] = await Promise.all([
    client.item.findMany({
      where,
      orderBy: sortOrderBy(f.sort, "name"),
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { kind: { select: { id: true, name: true, tracksStock: true } } },
    }),
    client.item.count({ where }),
  ]);

  // On hand from the stock balance rows, for the whole page in one query.
  const sums = await client.stockBalance.groupBy({
    by: ["itemId"],
    where: { itemId: { in: items.map((i) => i.id) } },
    _sum: { quantity: true },
  });
  const onHand = new Map(sums.map((s) => [s.itemId, s._sum.quantity?.toString() ?? "0"]));

  return {
    items: items.map((i) => ({ ...i, costPrice: showCosts ? i.costPrice : null, onHand: onHand.get(i.id) ?? "0" })),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function getItem(companyId: string, id: string, showCosts = false) {
  const client = db(companyId);
  const [item, stock] = await Promise.all([
    client.item.findFirst({ where: { id }, include: { kind: { select: { id: true, name: true, tracksStock: true } } } }),
    client.stockBalance.aggregate({ where: { itemId: id }, _sum: { quantity: true } }),
  ]);
  if (!item) return null;
  return {
    ...item,
    costPrice: showCosts ? item.costPrice : null,
    customValues: item.customFields,
    onHand: stock._sum.quantity?.toString() ?? "0",
  };
}

type Parsed = ReturnType<typeof itemSchema.parse>;

// Money and quantities are stored at the column's scale, never as floats.
function toData(p: Parsed, unitName: string) {
  return {
    name: p.name,
    sku: p.sku,
    hsn: p.hsn || null,
    kindId: p.kindId,
    unitId: p.unitId,
    unit: unitName,
    taxRate: new Prisma.Decimal(p.taxRate).toDecimalPlaces(2),
    salePrice: new Prisma.Decimal(p.salePrice).toDecimalPlaces(2),
    costPrice: new Prisma.Decimal(p.costPrice).toDecimalPlaces(2),
    reorderLevel: new Prisma.Decimal(p.reorderLevel).toDecimalPlaces(3),
  };
}

// Audit rows keep plain strings, so the log stays readable and stable.
type SnapshotRow = {
  id: string;
  name: string;
  sku: string;
  hsn: string | null;
  kindId: string;
  unitId: string;
  unit: string;
  taxRate: Prisma.Decimal;
  salePrice: Prisma.Decimal;
  costPrice: Prisma.Decimal;
  reorderLevel: Prisma.Decimal;
  isActive: boolean;
  customFields?: unknown;
};

function asJson(v: unknown): Prisma.InputJsonValue {
  return (v ?? {}) as Prisma.InputJsonValue;
}

function snapshot(item: SnapshotRow) {
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    hsn: item.hsn,
    kindId: item.kindId,
    unitId: item.unitId,
    unit: item.unit,
    taxRate: item.taxRate.toString(),
    salePrice: item.salePrice.toString(),
    costPrice: item.costPrice.toString(),
    reorderLevel: item.reorderLevel.toString(),
    isActive: item.isActive,
    customFields: asJson(item.customFields),
  };
}

type ParsedRefs =
  | {
      ok: true;
      kind: { id: string; name: string };
      unit: { id: string; name: string };
    }
  | { ok: false; error: string };

/**
 * Both references must exist in this company. Hidden (archived) types and units
 * are refused, except the one an item already points at, so an old item can
 * still be saved after its type or unit was hidden.
 */
// Inside the write transaction: FOR SHARE holds off a switch to whole numbers
// until this save commits, and waits for one in progress.
async function checkWholeNumbers(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  companyId: string,
  unitId: string,
  reorderLevel: Prisma.Decimal
) {
  const [unit] = await tx.$queryRaw<{ name: string; wholeNumbers: boolean }[]>`
    SELECT name, "wholeNumbers" FROM "Unit"
    WHERE id = ${unitId} AND "companyId" = ${companyId} FOR SHARE
  `;
  if (unit?.wholeNumbers && !reorderLevel.isInteger()) {
    throw new Error(`Reorder level must be a whole number for ${unit.name}.`);
  }
}

async function checkRefs(
  companyId: string,
  kindId: string,
  unitId: string,
  keep: { kindId?: string; unitId?: string } = {}
): Promise<ParsedRefs> {
  const client = db(companyId);
  const [kind, unit] = await Promise.all([
    client.itemKind.findFirst({
      where: { id: kindId },
      select: { id: true, name: true, isActive: true },
    }),
    client.unit.findFirst({
      where: { id: unitId },
      select: { id: true, name: true, isActive: true },
    }),
  ]);
  if (!kind) return { ok: false, error: "Choose a valid item type." };
  if (!kind.isActive && kind.id !== keep.kindId) {
    return { ok: false, error: "Choose a valid item type." };
  }
  if (!unit) return { ok: false, error: "Choose a valid unit." };
  if (!unit.isActive && unit.id !== keep.unitId) {
    return { ok: false, error: "Choose a valid unit." };
  }
  return { ok: true, kind, unit };
}

export async function createItem(
  companyId: string,
  input: ItemFormValues,
  custom: Record<string, unknown>,
  userId: string,
  showCosts = false // without it the cost sent is ignored: 0 on create, left alone on update
): Promise<ItemResult> {
  const parsed = itemSchema.safeParse(showCosts ? input : { ...input, costPrice: "0" });
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => i.message) };
  }
  const p = parsed.data;

  const client = db(companyId);
  const [refs, nameTaken, skuTaken] = await Promise.all([
    checkRefs(companyId, p.kindId, p.unitId),
    client.item.findFirst({
      where: { name: sameText(p.name) },
      select: { id: true },
    }),
    // @@unique is case-sensitive at the database level; this check is the real
    // guard. A P2002 from a race between two creates reaches the action, which
    // shows the same SKU message.
    client.item.findFirst({
      where: { sku: sameText(p.sku) },
      select: { id: true },
    }),
  ]);
  if (!refs.ok) return { errors: [refs.error] };
  if (nameTaken) return { errors: ["An item with this name already exists."] };
  if (skuTaken) return { errors: ["That SKU is already used by another item."] };

  // Validated just before the write, as contacts does; reads field definitions.
  const cv = await validateCustomValues(companyId, "ITEM", custom);
  if (!cv.ok) return { errors: cv.errors };

  const data = {
    ...toData(p, refs.unit.name),
    customFields: cv.values as Prisma.InputJsonObject,
  };

  const created = await client.$transaction(async (tx) => {
    await guardCustomValues(tx, companyId, "ITEM", cv.values);
    await checkWholeNumbers(tx, companyId, data.unitId, data.reorderLevel);
    const item = await tx.item.create({ data: { companyId, ...data } });
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Item",
      entityId: item.id,
      action: "CREATE",
      newValue: snapshot(item),
    });
    return item;
  });
  return { ok: true, id: created.id };
}

export async function updateItem(
  companyId: string,
  id: string,
  input: ItemFormValues,
  custom: Record<string, unknown>,
  userId: string,
  showCosts = false // without it the cost sent is ignored: 0 on create, left alone on update
): Promise<ItemResult> {
  const parsed = itemSchema.safeParse(showCosts ? input : { ...input, costPrice: "0" });
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => i.message) };
  }
  const p = parsed.data;

  const client = db(companyId);
  const existing = await client.item.findFirst({ where: { id } });
  if (!existing) return { errors: ["Item not found."] };

  const [refs, nameTaken, skuTaken] = await Promise.all([
    checkRefs(companyId, p.kindId, p.unitId, {
      kindId: existing.kindId,
      unitId: existing.unitId,
    }),
    client.item.findFirst({
      where: {
        name: sameText(p.name),
        NOT: { id },
      },
      select: { id: true },
    }),
    client.item.findFirst({
      where: { sku: sameText(p.sku), NOT: { id } },
      select: { id: true },
    }),
  ]);
  if (!refs.ok) return { errors: [refs.error] };
  if (nameTaken) return { errors: ["An item with this name already exists."] };
  if (skuTaken) return { errors: ["That SKU is already used by another item."] };

  // Values of hidden fields are kept as they are.
  const cv = await validateCustomValues(
    companyId,
    "ITEM",
    custom,
    (existing.customFields ?? {}) as Record<string, unknown>
  );
  if (!cv.ok) return { errors: cv.errors };

  // Left out of the write, so a bill received meanwhile is not overwritten with an old cost.
  const { costPrice, ...rest } = toData(p, refs.unit.name);
  const data = {
    ...rest,
    ...(showCosts ? { costPrice } : {}),
    customFields: cv.values as Prisma.InputJsonObject,
  };

  // Nothing changed: report success and write no audit row.
  const unchanged =
    existing.name === data.name &&
    existing.sku === data.sku &&
    existing.hsn === data.hsn &&
    existing.kindId === data.kindId &&
    existing.unitId === data.unitId &&
    existing.unit === data.unit &&
    existing.taxRate.equals(data.taxRate) &&
    existing.salePrice.equals(data.salePrice) &&
    (!showCosts || existing.costPrice.equals(costPrice)) &&
    existing.reorderLevel.equals(data.reorderLevel) &&
    sameJson(existing.customFields, cv.values);
  if (unchanged) return { ok: true, id };

  await client.$transaction(async (tx) => {
    if (existing.kindId !== data.kindId) {
      // An item with an active recipe must stay in a type that can be made in production.
      await lockRecipes(tx, companyId);
      const to = await tx.itemKind.findFirst({ where: { id: data.kindId }, select: { canBeProduced: true } });
      if (!to?.canBeProduced && (await tx.recipe.count({ where: { outputItemId: id, isActive: true } }))) {
        throw new Error(`Archive the recipe for ${existing.name} first.`);
      }
    }
    await guardCustomValues(tx, companyId, "ITEM", cv.values);
    await checkWholeNumbers(tx, companyId, data.unitId, data.reorderLevel);
    const res = await tx.item.updateMany({
      where: { id, companyId },
      data,
    });
    if (res.count === 0) throw new Error("Item not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Item",
      entityId: id,
      action: "UPDATE",
      oldValue: snapshot(existing),
      newValue: snapshot({ ...existing, ...data }),
    });
  });
  return { ok: true, id };
}

// Archiving hides an item but keeps it for old records; deleteItem removes it.
export async function setItemActive(
  companyId: string,
  id: string,
  isActive: boolean,
  userId: string
): Promise<ItemResult> {
  const client = db(companyId);
  const existing = await client.item.findFirst({ where: { id } });
  if (!existing) return { errors: ["Item not found."] };
  if (existing.isActive === isActive) return { ok: true, id };

  await client.$transaction(async (tx) => {
    const res = await tx.item.updateMany({
      where: { id, companyId },
      data: { isActive },
    });
    if (res.count === 0) throw new Error("Item not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Item",
      entityId: id,
      action: isActive ? "ACTIVATE" : "ARCHIVE",
      oldValue: snapshot(existing),
      newValue: snapshot({ ...existing, isActive }),
    });
  });
  return { ok: true, id };
}

// Permanent, for active and archived items alike. Refused once the item has
// stock movements (the ledger is append-only) or is on a purchase bill; archive it instead. The
// foreign key also blocks a movement written between the check and the delete.
export async function deleteItem(
  companyId: string,
  id: string,
  userId: string
): Promise<ItemResult> {
  const client = db(companyId);
  const existing = await client.item.findFirst({ where: { id } });
  if (!existing) return { errors: ["Item not found."] };
  if (await client.stockMovement.count({ where: { itemId: id } })) {
    return { errors: ["This item has stock movements. Archive it instead."] };
  }
  if (await client.purchaseLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is on purchase bills. Archive it instead."] };
  }
  if (await client.saleLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is on sales invoices. Archive it instead."] };
  }
  if (await client.noteLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is on credit or debit notes. Archive it instead."] };
  }
  if (await client.quotationLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is on quotations. Archive it instead."] };
  }
  if (await client.purchaseOrderLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is on purchase orders. Archive it instead."] };
  }
  if (await client.challanLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is on delivery challans. Archive it instead."] };
  }
  if (
    (await client.recipeLine.count({ where: { componentItemId: id } })) ||
    (await client.recipe.count({ where: { outputItemId: id } }))
  ) {
    return { errors: ["This item is in a recipe. Archive it instead."] };
  }
  if (await client.productionOrderLine.count({ where: { itemId: id } })) {
    return { errors: ["This item is in a production order. Archive it instead."] };
  }

  await client.$transaction(async (tx) => {
    const res = await tx.item.deleteMany({ where: { id } });
    if (res.count === 0) throw new Error("Item not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Item",
      entityId: id,
      action: "DELETE",
      oldValue: snapshot(existing),
    });
  });
  return { ok: true, id };
}
