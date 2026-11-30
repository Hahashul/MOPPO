"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/permissions";
import { entitySchema } from "./schema";
import type { CreateFieldInput, UpdateFieldInput } from "./schema";
import {
  createField,
  deleteField,
  reorderFields,
  setFieldActive,
  updateField,
} from "./service";

export type FieldResult = { ok: true } | { error: string };

const PATH = "/settings/custom-fields";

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
function message(e: unknown) {
  if (e && typeof e === "object" && "issues" in e) {
    const issues = (e as { issues: { message: string }[] }).issues;
    return issues[0]?.message ?? "Invalid input.";
  }
  if (isDatabaseError(e)) {
    console.error("custom-fields action failed:", e);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return "A field with this name already exists.";
    }
    return "Something went wrong. Please try again.";
  }
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}

export async function createFieldAction(
  input: CreateFieldInput
): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await createField(s.companyId, input);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function updateFieldAction(
  id: string,
  input: UpdateFieldInput
): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await updateField(s.companyId, id, input);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function setFieldActiveAction(
  id: string,
  isActive: boolean
): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await setFieldActive(s.companyId, id, isActive);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function deleteFieldAction(id: string): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await deleteField(s.companyId, id);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function reorderFieldsAction(
  entity: string,
  orderedIds: string[]
): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await reorderFields(s.companyId, entitySchema.parse(entity), orderedIds);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}