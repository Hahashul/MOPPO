import { writeAudit } from "@/backend/database/audit";
import { db } from "@/backend/database/db";
import { lockRecipes } from "@/backend/modules/production/lock";
import {
  kindSchema,
  unitSchema,
  type KindInput,
  type UnitInput,
} from "./schema";
import { GST_CODES } from "./defaults";

const kindSnap = (k: { name: string; tracksStock: boolean; canBuy: boolean; canSell: boolean; canBeInBom: boolean; canBeProduced: boolean; isActive: boolean }) => ({
  name: k.name,
  tracksStock: k.tracksStock,
  canBuy: k.canBuy,
  canSell: k.canSell,
  canBeInBom: k.canBeInBom,
  canBeProduced: k.canBeProduced,
  isActive: k.isActive,
});
const unitSnap = (u: { name: string; gstCode: string | null; wholeNumbers: boolean; isActive: boolean }) => ({
  gstCode: u.gstCode,
  name: u.name,
  wholeNumbers: u.wholeNumbers,
  isActive: u.isActive,
});

// ---------- Item types (ItemKind) ----------

export async function listKinds(
  companyId: string,
  opts: { includeHidden?: boolean } = {}
) {
  return db(companyId).itemKind.findMany({
    where: opts.includeHidden ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function createKind(companyId: string, input: KindInput, userId: string) {
  const data = kindSchema.parse(input);
  const client = db(companyId);

  const existing = await client.itemKind.findMany({
    select: { name: true, sortOrder: true },
  });
  if (existing.some((k) => k.name.toLowerCase() === data.name.toLowerCase())) {
    throw new Error("An item type with this name already exists.");
  }
  const sortOrder = existing.reduce((m, k) => Math.max(m, k.sortOrder), -1) + 1;

  return client.$transaction(async (tx) => {
    const kind = await tx.itemKind.create({ data: { companyId, ...data, sortOrder } });
    await writeAudit(tx, {
      companyId, userId, entity: "ItemKind", entityId: kind.id,
      action: "CREATE", newValue: kindSnap(kind),
    });
    return kind;
  });
}

// Rename and flags. Items point to the type by ID, so renaming is safe.
export async function updateKind(
  companyId: string,
  id: string,
  input: KindInput,
  userId: string
) {
  const data = kindSchema.parse(input);
  const client = db(companyId);

  const others = await client.itemKind.findMany({
    where: { NOT: { id } },
    select: { name: true },
  });
  if (others.some((k) => k.name.toLowerCase() === data.name.toLowerCase())) {
    throw new Error("An item type with this name already exists.");
  }

  const old = await client.itemKind.findFirst({ where: { id } });
  if (!old) throw new Error("Item type not found.");
  await client.$transaction(async (tx) => {
    if (old.canBeProduced && data.canBeProduced === false) {
      // Under the company recipe lock, so a recipe saved at the same moment cannot slip past.
      await lockRecipes(tx, companyId);
      const recipe = await tx.recipe.findFirst({
        where: { isActive: true, outputItem: { kindId: id } },
        select: { outputItem: { select: { name: true } } },
      });
      if (recipe) {
        throw new Error(`Archive the recipe for ${recipe.outputItem.name} first.`);
      }
    }
    await tx.itemKind.updateMany({ where: { id }, data });
    await writeAudit(tx, {
      companyId, userId, entity: "ItemKind", entityId: id, action: "UPDATE",
      oldValue: kindSnap(old), newValue: kindSnap({ ...old, ...data }),
    });
  });
}

// Hide or show. A hidden type stays on the items that already use it.
export async function setKindActive(
  companyId: string,
  id: string,
  isActive: boolean,
  userId: string
) {
  const client = db(companyId);
  const old = await client.itemKind.findFirst({ where: { id } });
  if (!old) throw new Error("Item type not found.");
  if (old.isActive === isActive) return;
  await client.$transaction(async (tx) => {
    await tx.itemKind.updateMany({ where: { id }, data: { isActive } });
    await writeAudit(tx, {
      companyId, userId, entity: "ItemKind", entityId: id,
      action: isActive ? "ACTIVATE" : "ARCHIVE",
      oldValue: kindSnap(old), newValue: kindSnap({ ...old, isActive }),
    });
  });
}

// Permanent. Refused while items point at the type, so no item is ever left
// without one; archive it instead in that case.
export async function deleteKind(companyId: string, id: string, userId: string) {
  const client = db(companyId);
  const kind = await client.itemKind.findFirst({ where: { id } });
  if (!kind) throw new Error("Item type not found.");
  const inUse = await client.item.count({ where: { kindId: id } });
  if (inUse > 0) {
    throw new Error(
      `This type is used by ${inUse} ${inUse === 1 ? "item" : "items"}. Archive it instead.`
    );
  }
  await client.$transaction(async (tx) => {
    const res = await tx.itemKind.deleteMany({ where: { id } });
    if (res.count === 0) throw new Error("Item type not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "ItemKind",
      entityId: id,
      action: "DELETE",
      oldValue: {
        name: kind.name,
        tracksStock: kind.tracksStock,
        canBuy: kind.canBuy,
        canSell: kind.canSell,
        canBeInBom: kind.canBeInBom,
        canBeProduced: kind.canBeProduced,
      },
    });
  });
}

// ---------- Units ----------

export async function listUnits(
  companyId: string,
  opts: { includeHidden?: boolean } = {}
) {
  return db(companyId).unit.findMany({
    where: opts.includeHidden ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function createUnit(companyId: string, input: UnitInput, userId: string) {
  const data = unitSchema.parse(input);
  const client = db(companyId);

  const existing = await client.unit.findMany({
    select: { name: true, sortOrder: true },
  });
  if (existing.some((u) => u.name.toLowerCase() === data.name.toLowerCase())) {
    throw new Error("This unit already exists.");
  }
  const sortOrder = existing.reduce((m, u) => Math.max(m, u.sortOrder), -1) + 1;

  return client.$transaction(async (tx) => {
    const unit = await tx.unit.create({
      data: {
        companyId, name: data.name, wholeNumbers: data.wholeNumbers, sortOrder,
        gstCode: data.gstCode === undefined ? GST_CODES[data.name.toLowerCase()] : data.gstCode || null,
      },
    });
    await writeAudit(tx, {
      companyId, userId, entity: "Unit", entityId: unit.id,
      action: "CREATE", newValue: unitSnap(unit),
    });
    return unit;
  });
}

// Rename a unit and/or switch "whole numbers only". Items point to it by ID; the
// denormalised display name is rewritten in the same transaction so lists never
// show the old label.
export async function renameUnit(
  companyId: string,
  id: string,
  input: UnitInput,
  userId: string
) {
  const data = unitSchema.parse(input);
  const client = db(companyId);

  const unit = await client.unit.findFirst({ where: { id } });
  if (!unit) throw new Error("Unit not found.");
  const wholeNumbers = data.wholeNumbers ?? unit.wholeNumbers;
  const gstCode = data.gstCode === undefined ? unit.gstCode : data.gstCode || null;
  if (unit.name === data.name && unit.wholeNumbers === wholeNumbers && unit.gstCode === gstCode) return;

  const others = await client.unit.findMany({
    where: { NOT: { id } },
    select: { name: true },
  });
  if (others.some((u) => u.name.toLowerCase() === data.name.toLowerCase())) {
    throw new Error("This unit already exists.");
  }

  await client.$transaction(async (tx) => {
    // The update comes first: its row lock makes item saves (which read the unit
    // FOR SHARE) wait, so the check below sees every committed quantity.
    await tx.unit.updateMany({ where: { id }, data: { name: data.name, wholeNumbers, gstCode } });
    if (wholeNumbers && !unit.wholeNumbers) {
      const [n] = await tx.$queryRaw<{ items: number; moves: number }[]>`
        SELECT
          (SELECT count(*)::int FROM "Item"
            WHERE "companyId" = ${companyId} AND "unitId" = ${id}
              AND "reorderLevel" <> trunc("reorderLevel")) AS items,
          (SELECT count(*)::int FROM "StockMovement" m JOIN "Item" i ON i.id = m."itemId"
            WHERE m."companyId" = ${companyId} AND i."unitId" = ${id}
              AND m.quantity <> trunc(m.quantity)) AS moves
      `;
      if (n.items > 0) {
        throw new Error(
          `${n.items} ${n.items === 1 ? "item" : "items"} in ${data.name} ${n.items === 1 ? "has" : "have"} a reorder level with decimals. Change ${n.items === 1 ? "it" : "them"} to a whole number first.`
        );
      }
      if (n.moves > 0) {
        throw new Error(`${data.name} has stock movements with decimal quantities, so it can't be whole numbers only.`);
      }
    }
    await tx.item.updateMany({ where: { unitId: unit.id }, data: { unit: data.name } });
    await writeAudit(tx, {
      companyId, userId, entity: "Unit", entityId: id, action: "UPDATE",
      oldValue: unitSnap(unit), newValue: unitSnap({ ...unit, name: data.name, wholeNumbers, gstCode }),
    });
  });
}

// Hide or show. A hidden unit stays on the items that already use it.
export async function setUnitActive(
  companyId: string,
  id: string,
  isActive: boolean,
  userId: string
) {
  const client = db(companyId);
  const old = await client.unit.findFirst({ where: { id } });
  if (!old) throw new Error("Unit not found.");
  if (old.isActive === isActive) return;
  await client.$transaction(async (tx) => {
    await tx.unit.updateMany({ where: { id }, data: { isActive } });
    await writeAudit(tx, {
      companyId, userId, entity: "Unit", entityId: id,
      action: isActive ? "ACTIVATE" : "ARCHIVE",
      oldValue: unitSnap(old), newValue: unitSnap({ ...old, isActive }),
    });
  });
}

// Permanent. Refused while items use the unit, so no item loses its measurement.
export async function deleteUnit(companyId: string, id: string, userId: string) {
  const client = db(companyId);
  const unit = await client.unit.findFirst({ where: { id } });
  if (!unit) throw new Error("Unit not found.");
  const inUse = await client.item.count({ where: { unitId: id } });
  if (inUse > 0) {
    throw new Error(
      `This unit is used by ${inUse} ${inUse === 1 ? "item" : "items"}. Archive it instead.`
    );
  }
  await client.$transaction(async (tx) => {
    const res = await tx.unit.deleteMany({ where: { id } });
    if (res.count === 0) throw new Error("Unit not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Unit",
      entityId: id,
      action: "DELETE",
      oldValue: { name: unit.name },
    });
  });
}
