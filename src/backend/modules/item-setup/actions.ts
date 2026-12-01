"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/permissions";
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

function isDatabaseError(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError ||
    e instanceof Prisma.PrismaClientValidationError ||
    e instanceof Prisma.PrismaClientUnknownRequestError ||
    e instanceof Prisma.PrismaClientInitializationError ||
    e instanceof Prisma.PrismaClientRustPanicError
  );
}

// Zod issues and our own service messages go to the user as they are; database
// errors are logged in full server-side and replaced with a message that shows
// no query, column or constraint details.
function message(e: unknown, duplicate: string) {
  if (e && typeof e === "object" && "issues" in e) {
    const issues = (e as { issues: { message: string }[] }).issues;
    return issues[0]?.message ?? "Invalid input.";
  }
  if (isDatabaseError(e)) {
    console.error("item-setup action failed:", e);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return duplicate;
    }
    return "Something went wrong. Please try again.";
  }
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}

async function run(
  duplicate: string,
  fn: (companyId: string) => Promise<unknown>
): Promise<SetupResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await fn(s.companyId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e, duplicate) };
  }
}

const KIND_EXISTS = "An item type with this name already exists.";
const UNIT_EXISTS = "This unit already exists.";
const GENERIC = "Something went wrong. Please try again.";

export async function createKindAction(input: KindInput) {
  return run(KIND_EXISTS, (c) => createKind(c, input));
}
export async function updateKindAction(id: string, input: KindInput) {
  return run(KIND_EXISTS, (c) => updateKind(c, id, input));
}
export async function setKindActiveAction(id: string, isActive: boolean) {
  return run(GENERIC, (c) => setKindActive(c, id, isActive));
}
export async function deleteKindAction(id: string) {
  return run(GENERIC, (c) => deleteKind(c, id));
}
export async function createUnitAction(input: UnitInput) {
  return run(UNIT_EXISTS, (c) => createUnit(c, input));
}
export async function renameUnitAction(id: string, input: UnitInput) {
  return run(UNIT_EXISTS, (c) => renameUnit(c, id, input));
}
export async function setUnitActiveAction(id: string, isActive: boolean) {
  return run(GENERIC, (c) => setUnitActive(c, id, isActive));
}
export async function deleteUnitAction(id: string) {
  return run(GENERIC, (c) => deleteUnit(c, id));
}
