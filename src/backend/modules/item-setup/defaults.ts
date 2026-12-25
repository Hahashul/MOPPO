import type { Prisma } from "@prisma/client";

/**
 * Starting item types and units for a light manufacturing business.
 *
 * A new company lands on the dashboard with these already in place so the
 * Settings screens are usable straight away; the owner can rename, hide or add
 * to them. Keep this list in one place: the signup flow and the backfill both
 * read it.
 */
export const DEFAULT_ITEM_KINDS = [
  // name, tracks stock, can buy, can sell, can be in a recipe, can be made in production
  { name: "Raw material", tracksStock: true, canBuy: true, canSell: false, canBeInBom: true, canBeProduced: false },
  { name: "Component", tracksStock: true, canBuy: true, canSell: false, canBeInBom: true, canBeProduced: false },
  { name: "Sub-assembly", tracksStock: true, canBuy: false, canSell: false, canBeInBom: true, canBeProduced: true },
  { name: "Finished good", tracksStock: true, canBuy: false, canSell: true, canBeInBom: false, canBeProduced: true },
  { name: "Trading item", tracksStock: true, canBuy: true, canSell: true, canBeInBom: false, canBeProduced: false },
  { name: "Consumable", tracksStock: true, canBuy: true, canSell: false, canBeInBom: false, canBeProduced: false },
  { name: "Service", tracksStock: false, canBuy: true, canSell: true, canBeInBom: false, canBeProduced: false }, // bought too: freight on a supplier bill
] as const;

export const DEFAULT_UNITS = [
  "Piece",
  "Set",
  "Box",
  "Metre",
  "Roll",
  "Kilogram",
  "Litre",
  "Sheet",
] as const;

/** Official GST unit codes of common unit names (lower case). */
export const GST_CODES: Record<string, string> = {
  piece: "PCS", pcs: "PCS", nos: "NOS", set: "SET", box: "BOX", metre: "MTR", roll: "ROL", kilogram: "KGS", kg: "KGS", dozen: "DOZ",
};

// Counted, never split: these start as whole numbers only.
const WHOLE_NUMBER_UNITS = new Set<string>(["Piece", "Set", "Box"]);

/**
 * Creates the default types and units for a company. Skips names that already
 * exist, so it is safe to run more than once.
 */
export async function seedItemSetup(
  tx: Prisma.TransactionClient,
  companyId: string
) {
  const existingKinds = await tx.itemKind.findMany({
    where: { companyId },
    select: { name: true, sortOrder: true },
  });
  const knownKinds = new Set(existingKinds.map((k) => k.name.toLowerCase()));
  let kindOrder = existingKinds.reduce((max, k) => Math.max(max, k.sortOrder), -1) + 1;
  for (const kind of DEFAULT_ITEM_KINDS) {
    if (knownKinds.has(kind.name.toLowerCase())) continue;
    await tx.itemKind.create({
      data: { companyId, ...kind, sortOrder: kindOrder++ },
    });
  }

  const existingUnits = await tx.unit.findMany({
    where: { companyId },
    select: { name: true, sortOrder: true },
  });
  const knownUnits = new Set(existingUnits.map((u) => u.name.toLowerCase()));
  let unitOrder = existingUnits.reduce((max, u) => Math.max(max, u.sortOrder), -1) + 1;
  for (const name of DEFAULT_UNITS) {
    if (knownUnits.has(name.toLowerCase())) continue;
    await tx.unit.create({
      data: { companyId, name, gstCode: GST_CODES[name.toLowerCase()], wholeNumbers: WHOLE_NUMBER_UNITS.has(name), sortOrder: unitOrder++ },
    });
  }
}
