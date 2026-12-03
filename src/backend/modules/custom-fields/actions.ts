"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/backend/auth/permissions";
import { friendlyError } from "@/backend/lib/errors";
import type { CreateFieldInput, UpdateFieldInput } from "./schema";
import {
  createField,
  deleteField,
  setFieldActive,
  setFieldSort,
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

// Sort keys: "name_asc" | "name_desc" | "newest" | "oldest".
export async function setFieldSortAction(
  entity: string,
  sort: string
): Promise<FieldResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await setFieldSort(s.companyId, entity, sort, s.userId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}