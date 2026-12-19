"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { AmendInput, CancelInput, DiscardInput, IssueInput, ListSalesInput, LookupInput, SaleResult, SaveDraftInput } from "./schema";
import {
  amendInvoice,
  cancelInvoice,
  discardSaleDraft,
  getSale,
  getWalkInCustomer,
  issueInvoice,
  listSales,
  previewAmend,
  previewIssue,
  saveSaleDraft,
  searchCustomers,
  searchSellableItems,
} from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

const SALES = [["/sales", "layout"]] as const;
const SALES_AND_STOCK = [
  ["/sales", "layout"],
  ["/stock", "layout"], // on hand and the ledger
  ["/items", "layout"], // on hand on the item pages
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<SaleResult<T>>, refresh?: Parameters<typeof callService>[2]) => callService("sales", work, refresh);

const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function saveSaleDraftAction(input: SaveDraftInput) {
  return call((ctx) => saveSaleDraft(ctx, input), isWrite(input) ? SALES : undefined);
}

export async function discardSaleDraftAction(input: DiscardInput) {
  return call((ctx) => discardSaleDraft(ctx, input), SALES);
}

export async function previewIssueAction(id: string) {
  return call((ctx) => previewIssue(ctx, { id }));
}

export async function issueInvoiceAction(input: IssueInput) {
  return call((ctx) => issueInvoice(ctx, input), isWrite(input) ? SALES_AND_STOCK : undefined);
}

export async function walkInCustomerAction() {
  return call((ctx) => getWalkInCustomer(ctx));
}

export async function previewAmendAction(input: AmendInput) {
  return call((ctx) => previewAmend(ctx, input));
}

export async function amendInvoiceAction(input: AmendInput) {
  return call((ctx) => amendInvoice(ctx, input), isWrite(input) ? SALES_AND_STOCK : undefined);
}

export async function cancelInvoiceAction(input: CancelInput) {
  return call((ctx) => cancelInvoice(ctx, input), isWrite(input) ? SALES_AND_STOCK : undefined);
}

export async function getSaleAction(id: string) {
  return call((ctx) => getSale(ctx, id));
}

export async function listSalesAction(input: ListSalesInput) {
  return call((ctx) => listSales(ctx, input));
}

export async function searchCustomersAction(input: LookupInput) {
  return call((ctx) => searchCustomers(ctx, input));
}

export async function searchSellableItemsAction(input: LookupInput) {
  return call((ctx) => searchSellableItems(ctx, input));
}
