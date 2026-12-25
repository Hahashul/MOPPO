"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { AccountInput, ActiveInput, CancelEntryInput, DayBookInput, EntryInput, MoneyResult } from "./schema";
import { cancelEntry, dayBook, moneyOverview, pickAccounts, recordEntry, saveAccount, setAccountActive } from "./service";

// The service checks every input and returns { ok, data } or { ok: false, error }; actions pass that through.

const PAGES = [["/cash-bank", "layout"], ["/payments", "layout"], ["/sales", "layout"], ["/dashboard", "page"]] as const;

const call = <T>(work: (ctx: Ctx) => Promise<MoneyResult<T>>, refresh?: Parameters<typeof callService>[2]) => callService("money", work, refresh);

export async function moneyOverviewAction() {
  return call((ctx) => moneyOverview(ctx));
}

export async function pickAccountsAction() {
  return call((ctx) => pickAccounts(ctx));
}

export async function dayBookAction(input: DayBookInput) {
  return call((ctx) => dayBook(ctx, input));
}

export async function saveAccountAction(input: AccountInput) {
  return call((ctx) => saveAccount(ctx, input), PAGES);
}

export async function setAccountActiveAction(input: ActiveInput) {
  return call((ctx) => setAccountActive(ctx, input), PAGES);
}

export async function recordEntryAction(input: EntryInput) {
  return call((ctx) => recordEntry(ctx, input), PAGES);
}

export async function cancelEntryAction(input: CancelEntryInput) {
  return call((ctx) => cancelEntry(ctx, input), PAGES);
}
