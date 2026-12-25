"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { CancelInput, ListInput, OpeningResult, SaveInput, UpdateInput } from "./schema";
import { cancelOpeningDue, listOpeningDues, saveOpeningDues, updateOpeningDue } from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

// Old balances show on the contact pages, payments, the lists' notes and the dashboard.
const MONEY = [
  ["/contacts", "layout"],
  ["/payments", "layout"],
  ["/sales", "layout"],
  ["/purchases", "layout"],
  ["/dashboard", "layout"],
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<OpeningResult<T>>, refresh?: Parameters<typeof callService>[2]) => callService("opening", work, refresh);

export async function saveOpeningDuesAction(input: SaveInput) {
  return call((ctx) => saveOpeningDues(ctx, input), input?.dryRun === true ? undefined : MONEY);
}

export async function updateOpeningDueAction(input: UpdateInput) {
  return call((ctx) => updateOpeningDue(ctx, input), MONEY);
}

export async function cancelOpeningDueAction(input: CancelInput) {
  return call((ctx) => cancelOpeningDue(ctx, input), MONEY);
}

export async function listOpeningDuesAction(input: ListInput) {
  return call((ctx) => listOpeningDues(ctx, input));
}
