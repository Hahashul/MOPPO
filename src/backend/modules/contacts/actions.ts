"use server";

import { revalidatePath } from "next/cache";
import { requireRole, requireSession } from "@/backend/auth/permissions";
import { friendlyError } from "@/backend/lib/errors";
import type { ContactFormValues, ContactResult } from "./schema";
import { createContact, deleteContact, setContactActive, updateContact } from "./service";

function fail(e: unknown): ContactResult {
  return {
    errors: [
      friendlyError(e, {
        scope: "contacts",
        duplicate: "That code is already used by another contact.",
      }),
    ],
  };
}

export async function createContactAction(
  values: ContactFormValues,
  custom: Record<string, unknown>
): Promise<ContactResult> {
  try {
    const s = await requireSession();
    const res = await createContact(s.companyId, values, custom, s.userId);
    if ("ok" in res) revalidatePath("/contacts");
    return res;
  } catch (e) {
    return fail(e);
  }
}

export async function updateContactAction(
  id: string,
  values: ContactFormValues,
  custom: Record<string, unknown>
): Promise<ContactResult> {
  try {
    const s = await requireSession();
    const res = await updateContact(s.companyId, id, values, custom, s.userId);
    if ("ok" in res) revalidatePath("/contacts");
    return res;
  } catch (e) {
    return fail(e);
  }
}

export async function setContactActiveAction(
  id: string,
  isActive: boolean
): Promise<ContactResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    await setContactActive(s.companyId, id, isActive, s.userId);
    revalidatePath("/contacts");
    return { ok: true, id };
  } catch (e) {
    return fail(e);
  }
}

// Permanent delete: OWNER/ADMIN only, like the other permanent deletes.
export async function deleteContactAction(id: string): Promise<ContactResult> {
  try {
    const s = await requireRole(["OWNER", "ADMIN"]);
    const res = await deleteContact(s.companyId, id, s.userId);
    if ("ok" in res) revalidatePath("/contacts");
    return res;
  } catch (e) {
    return fail(e);
  }
}
