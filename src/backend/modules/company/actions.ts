"use server";

import { callService } from "@/backend/lib/action";
import type { UpdateCompanyInput } from "./schema";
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
