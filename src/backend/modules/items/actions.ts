"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/backend/auth/permissions";
import { friendlyError } from "@/backend/lib/errors";
import type { ItemFormValues, ItemResult } from "./schema";
import { createItem, setItemActive, updateItem } from "./service";

const PATH = "/items";

function fail(e: unknown): ItemResult {
  return {
    errors: [
      friendlyError(e, {
        scope: "items",
        duplicate: "An item with this SKU already exists.",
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
    const res = await createItem(s.companyId, values, custom, s.userId);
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
    const res = await updateItem(s.companyId, id, values, custom, s.userId);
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
    const s = await requireSession();
    const res = await setItemActive(s.companyId, id, isActive, s.userId);
    if ("ok" in res) revalidatePath(PATH);
    return res;
  } catch (e) {
    return fail(e);
  }
}
