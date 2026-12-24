"use server";

import { destroySession, getDeletedSession } from "@/backend/auth/session";
import { callService } from "@/backend/lib/action";
import { deleteCompany, getDeletedCompany as readDeleted, restoreCompany } from "./deletion";
import { refuse, type DeleteCompanyInput, type UpdateCompanyInput } from "./schema";
import { getCompanyProfile, updateCompanyProfile } from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

export async function getCompanyProfileAction() {
  return callService("company", (ctx) => getCompanyProfile(ctx));
}

export async function updateCompanyProfileAction(input: UpdateCompanyInput) {
  // The company name shows in the sidebar, so refresh the whole app shell after a save.
  return callService("company", (ctx) => updateCompanyProfile(ctx, input), input?.dryRun === true ? undefined : [["/", "layout"]]);
}

export async function deleteCompanyAction(input: DeleteCompanyInput) {
  const res = await callService("company", (ctx) => deleteCompany(ctx, input));
  if (res.ok) await destroySession(); // everyone else is signed out by getSession
  return res;
}

// The next two are for /restore, where getSession is null because the company is deleted.

export async function getDeletedCompany() {
  const s = await getDeletedSession();
  return s ? readDeleted(s.companyId, s.userId) : null;
}

export async function restoreCompanyAction() {
  const s = await getDeletedSession();
  if (!s) return { ok: false as const, error: refuse.erased() };
  return restoreCompany(s.companyId, s.userId);
}
