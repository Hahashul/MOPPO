"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/permissions";
import { friendlyError } from "@/backend/lib/errors";
import type { KindInput, UnitInput } from "./schema";
import {
  createKind,
  createUnit,
  deleteKind,
  deleteUnit,
  renameUnit,
  setKindActive,
  setUnitActive,
  updateKind,
} from "./service";

export type SetupResult = { ok: true } | { error: string };

const PATH = "/settings/item-setup";

async function run(
  duplicate: string,
  fn: (companyId: string, userId: string) => Promise<unknown>
): Promise<SetupResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await fn(s.companyId, s.userId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: friendlyError(e, { scope: "item-setup", duplicate }) };
  }
}

const KIND_EXISTS = "An item type with this name already exists.";
const UNIT_EXISTS = "This unit already exists.";
const GENERIC = "Something went wrong. Please try again.";

export async function createKindAction(input: KindInput) {
  return run(KIND_EXISTS, (c, u) => createKind(c, input, u));
}
export async function updateKindAction(id: string, input: KindInput) {
  return run(KIND_EXISTS, (c, u) => updateKind(c, id, input, u));
}
export async function setKindActiveAction(id: string, isActive: boolean) {
  return run(GENERIC, (c, u) => setKindActive(c, id, isActive, u));
}
export async function deleteKindAction(id: string) {
  return run(GENERIC, (c, u) => deleteKind(c, id, u));
}
export async function createUnitAction(input: UnitInput) {
  return run(UNIT_EXISTS, (c, u) => createUnit(c, input, u));
}
export async function renameUnitAction(id: string, input: UnitInput) {
  return run(UNIT_EXISTS, (c, u) => renameUnit(c, id, input, u));
}
export async function setUnitActiveAction(id: string, isActive: boolean) {
  return run(GENERIC, (c, u) => setUnitActive(c, id, isActive, u));
}
export async function deleteUnitAction(id: string) {
  return run(GENERIC, (c, u) => deleteUnit(c, id, u));
}
