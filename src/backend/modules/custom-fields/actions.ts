"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/permissions";
import { friendlyError } from "@/backend/lib/errors";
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

function message(e: unknown) {
  return friendlyError(e, {
    scope: "custom-fields",
    duplicate: "A field with this name already exists.",
  });
}

export async function createFieldAction(
  input: CreateFieldInput
): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await createField(s.companyId, input, s.userId);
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
    await updateField(s.companyId, id, input, s.userId);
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
    await setFieldActive(s.companyId, id, isActive, s.userId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function deleteFieldAction(id: string): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await deleteField(s.companyId, id, s.userId);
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
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}