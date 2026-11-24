"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/backend/auth/permissions";
import type { ItemFormValues, ItemResult } from "./schema";
import { createItem, setItemActive, updateItem } from "./service";

const PATH = "/items";

function isDatabaseError(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError ||
    e instanceof Prisma.PrismaClientValidationError ||
    e instanceof Prisma.PrismaClientUnknownRequestError ||
    e instanceof Prisma.PrismaClientInitializationError ||
    e instanceof Prisma.PrismaClientRustPanicError
  );
}

// Service and permission messages reach the user as they are; database errors
// are logged in full and replaced with text that leaks no query details.
function fail(e: unknown): ItemResult {
  if (isDatabaseError(e)) {
    console.error("items action failed:", e);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { errors: ["An item with this SKU already exists."] };
    }
    return { errors: ["Something went wrong. Please try again."] };
  }
  return {
    errors: [e instanceof Error ? e.message : "Something went wrong. Please try again."],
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
