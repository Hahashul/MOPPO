"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/backend/auth/permissions";
import type { Ctx } from "@/backend/lib/ctx";
import { friendlyError } from "@/backend/lib/errors";
import type {
  AdjustInput,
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
  reverseMovement,
} from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

/** ctx comes from the session only: a form can never set source or agentId. */
async function sessionCtx(): Promise<Ctx> {
  const s = await requireSession(); // signed out: throws, like every other module
  return { companyId: s.companyId, userId: s.userId, source: "USER" };
}

async function call<T>(work: (ctx: Ctx) => Promise<StockResult<T>>, wrote = false): Promise<StockResult<T>> {
  const ctx = await sessionCtx();
  try {
    const res = await work(ctx);
    if (wrote && res.ok) {
      revalidatePath("/stock", "layout"); // the list, every ledger and the opening screen
      revalidatePath("/items", "layout"); // on hand on the item list and view pages
    }
    return res;
  } catch (e) {
    // Database detail is logged by friendlyError, never returned.
    return { ok: false, error: { code: "RETRY", message: friendlyError(e, { scope: "stock" }) } };
  }
}

const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function adjustStockAction(input: AdjustInput) {
  return call((ctx) => postAdjustment(ctx, input), isWrite(input));
}

export async function openingStockAction(input: OpeningInput) {
  return call((ctx) => postOpeningStock(ctx, input), isWrite(input));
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
