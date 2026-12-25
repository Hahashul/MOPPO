"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type {
  CancelInput,
  CopyInput,
  DiscardInput,
  ListPurchasesInput,
  LookupInput,
  PurchaseResult,
  ReceiveInput,
  ReceiveNewInput,
  SaveDraftInput,
} from "./schema";
import {
  cancelPurchase,
  copyPurchase,
  discardDraft,
  getPurchase,
  getSupplierSummary,
  listPurchases,
  receiveNewPurchase,
  receivePurchase,
  savePurchaseDraft,
  searchPurchaseItems,
  searchSuppliers,
} from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

const BILLS = [["/purchases", "layout"]] as const;
const BILLS_AND_STOCK = [
  ["/purchases", "layout"],
  ["/stock", "layout"], // on hand and the ledger
  ["/items", "layout"], // on hand and cost price on the item pages
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<PurchaseResult<T>>, refresh?: Parameters<typeof callService>[2]) =>
  callService("purchases", work, refresh);

const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function savePurchaseDraftAction(input: SaveDraftInput) {
  return call((ctx) => savePurchaseDraft(ctx, input), isWrite(input) ? BILLS : undefined);
}

export async function receivePurchaseAction(input: ReceiveInput) {
  return call((ctx) => receivePurchase(ctx, input), isWrite(input) ? BILLS_AND_STOCK : undefined);
}

/** A new bill saved and received in one go; a refused receive leaves no draft behind. */
export async function receiveNewPurchaseAction(input: ReceiveNewInput) {
  return call((ctx) => receiveNewPurchase(ctx, input), isWrite(input) ? BILLS_AND_STOCK : undefined);
}

export async function cancelPurchaseAction(input: CancelInput) {
  return call((ctx) => cancelPurchase(ctx, input), isWrite(input) ? BILLS_AND_STOCK : undefined);
}

export async function discardDraftAction(input: DiscardInput) {
  return call((ctx) => discardDraft(ctx, input), BILLS);
}

export async function copyPurchaseAction(input: CopyInput) {
  return call((ctx) => copyPurchase(ctx, input), BILLS);
}

export async function getPurchaseAction(id: string) {
  return call((ctx) => getPurchase(ctx, id));
}

export async function getSupplierSummaryAction(supplierId: string) {
  return call((ctx) => getSupplierSummary(ctx, supplierId));
}

export async function listPurchasesAction(input: ListPurchasesInput) {
  return call((ctx) => listPurchases(ctx, input));
}

export async function searchSuppliersAction(input: LookupInput) {
  return call((ctx) => searchSuppliers(ctx, input));
}

export async function searchPurchaseItemsAction(input: LookupInput) {
  return call((ctx) => searchPurchaseItems(ctx, input));
}
