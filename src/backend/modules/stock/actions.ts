"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type {
  AdjustInput,
  CountInput,
  LedgerInput,
  ListStockInput,
  OpeningInput,
  ReverseInput,
  StockResult,
} from "./schema";
import {
  getItemLedger,
  getOnHand,
  listStock,
  postAdjustment,
  postOpeningStock,
  postStockCount,
  reverseMovement,
} from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

const STOCK_PAGES = [
  ["/stock", "layout"], // the list, every ledger and the opening screen
  ["/items", "layout"], // on hand on the item list and view pages
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<StockResult<T>>, wrote = false) =>
  callService("stock", work, wrote ? STOCK_PAGES : undefined);

const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function adjustStockAction(input: AdjustInput) {
  return call((ctx) => postAdjustment(ctx, input), isWrite(input));
}

export async function openingStockAction(input: OpeningInput) {
  return call((ctx) => postOpeningStock(ctx, input), isWrite(input));
}

export async function stockCountAction(input: CountInput) {
  return call((ctx) => postStockCount(ctx, input), true);
}

export async function reverseMovementAction(input: ReverseInput) {
  return call((ctx) => reverseMovement(ctx, input), isWrite(input));
}

export async function listStockAction(input: ListStockInput) {
  return call((ctx) => listStock(ctx, input));
}

export async function getItemLedgerAction(input: LedgerInput) {
  return call((ctx) => getItemLedger(ctx, input));
}

export async function getOnHandAction(itemIds: string[]) {
  return call((ctx) => getOnHand(ctx, itemIds));
}
