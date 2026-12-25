"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { ListQuotationsInput, MakeInvoiceInput, QuotationResult, QuotationStatusInput, SaveQuotationInput } from "./schema";
import { getQuotation, listQuotations, makeInvoiceFromQuotation, saveQuotation, setQuotationStatus } from "./service";

const QUOTES = [["/quotations", "layout"]] as const;
const QUOTES_AND_SALES = [["/quotations", "layout"], ["/sales", "layout"]] as const;

// Customers and items for the form: searchCustomers and searchSellableItems from sales.
const call = <T>(work: (ctx: Ctx) => Promise<QuotationResult<T>>, paths: readonly (readonly [string, "layout"])[] = []) =>
  callService("sales", work, paths);

export async function saveQuotationAction(input: SaveQuotationInput) {
  return call((ctx) => saveQuotation(ctx, input), input?.dryRun ? [] : QUOTES);
}
export async function setQuotationStatusAction(input: QuotationStatusInput) {
  return call((ctx) => setQuotationStatus(ctx, input), QUOTES);
}
export async function makeInvoiceFromQuotationAction(input: MakeInvoiceInput) {
  return call((ctx) => makeInvoiceFromQuotation(ctx, input), QUOTES_AND_SALES);
}
export async function getQuotationAction(id: string) {
  return call((ctx) => getQuotation(ctx, id));
}
export async function listQuotationsAction(input: ListQuotationsInput) {
  return call((ctx) => listQuotations(ctx, input));
}
