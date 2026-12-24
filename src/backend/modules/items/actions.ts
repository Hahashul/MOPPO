"use server";

import { revalidatePath } from "next/cache";
import { requireRole, requireSession } from "@/backend/auth/permissions";
import { canSeeCosts } from "@/backend/lib/authorize";
import { friendlyError } from "@/backend/lib/errors";
import type { ItemFormValues, ItemResult } from "./schema";
import { createItem, deleteItem, setItemActive, updateItem } from "./service";

const PATH = "/items";

function fail(e: unknown): ItemResult {
  return {
    errors: [
      friendlyError(e, {
        scope: "items",
        duplicate: "That SKU is already used by another item.",
      }),
    ],
  };
}

export async function createItemAction(
  values: ItemFormValues,
  custom: Record<string, unknown>
): Promise<ItemResult> {
  try {
    const s = await requireSession();
    const res = await createItem(s.companyId, values, custom, s.userId, canSeeCosts(s.role));
    if ("ok" in res) revalidatePath(PATH);
    return res;
  } catch (e) {
    return fail(e);
  }
}

export async function updateItemAction(
  id: string,
  values: ItemFormValues,
  custom: Record<string, unknown>
): Promise<ItemResult> {
  try {
    const s = await requireSession();
    const res = await updateItem(s.companyId, id, values, custom, s.userId, canSeeCosts(s.role));
    if ("ok" in res) revalidatePath(PATH);
    return res;
  } catch (e) {
    return fail(e);
  }
}

export async function setItemActiveAction(
  id: string,
  isActive: boolean
): Promise<ItemResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    const res = await setItemActive(s.companyId, id, isActive, s.userId);
    if ("ok" in res) revalidatePath(PATH);
    return res;
  } catch (e) {
    return fail(e);
  }
}

// Permanent delete: OWNER/ADMIN only, like the other permanent deletes.
export async function deleteItemAction(id: string): Promise<ItemResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    const res = await deleteItem(s.companyId, id, s.userId);
    if ("ok" in res) revalidatePath(PATH);
    return res;
  } catch (e) {
    return fail(e);
  }
}
