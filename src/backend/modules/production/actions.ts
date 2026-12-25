"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type {
  CancelInput,
  CancelRunInput,
  CloseOrderInput,
  CompleteInput,
  CreateOrderInput,
  CreateRecipeInput,
  FinishRunInput,
  ListOrdersInput,
  ListRecipesInput,
  LookupInput,
  OrderQuantityInput,
  OrderRefInput,
  ProductionResult,
  SetRecipeActiveInput,
  UpdateRecipeInput,
} from "./schema";
import {
  cancelOrder,
  cancelRun,
  closeOrder,
  completeOrder,
  createOrder,
  createRecipe,
  discardOrder,
  finishRun,
  getOrder,
  getRecipe,
  listOrders,
  listRecipes,
  previewCompletion,
  refreshOrderFromRecipe,
  searchComponentItems,
  searchProducibleItems,
  setRecipeActive,
  updateOrderQuantity,
  updateRecipe,
} from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

const PRODUCTION = [["/production", "layout"]] as const;
const PRODUCTION_AND_STOCK = [
  ["/production", "layout"],
  ["/stock", "layout"], // on hand and the ledger
  ["/items", "layout"], // on hand on the item pages
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<ProductionResult<T>>, refresh?: Parameters<typeof callService>[2]) =>
  callService("production", work, refresh);

const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function createRecipeAction(input: CreateRecipeInput) {
  return call((ctx) => createRecipe(ctx, input), PRODUCTION);
}
export async function updateRecipeAction(input: UpdateRecipeInput) {
  return call((ctx) => updateRecipe(ctx, input), PRODUCTION);
}
export async function setRecipeActiveAction(input: SetRecipeActiveInput) {
  return call((ctx) => setRecipeActive(ctx, input), PRODUCTION);
}
export async function getRecipeAction(id: string) {
  return call((ctx) => getRecipe(ctx, { id }));
}
export async function listRecipesAction(input: ListRecipesInput) {
  return call((ctx) => listRecipes(ctx, input));
}

export async function createOrderAction(input: CreateOrderInput) {
  return call((ctx) => createOrder(ctx, input), isWrite(input) ? PRODUCTION : undefined);
}
export async function updateOrderQuantityAction(input: OrderQuantityInput) {
  return call((ctx) => updateOrderQuantity(ctx, input), PRODUCTION);
}
export async function refreshOrderFromRecipeAction(input: OrderRefInput) {
  return call((ctx) => refreshOrderFromRecipe(ctx, input), PRODUCTION);
}
export async function discardOrderAction(input: OrderRefInput) {
  return call((ctx) => discardOrder(ctx, input), PRODUCTION);
}
export async function previewCompletionAction(id: string) {
  return call((ctx) => previewCompletion(ctx, { id }));
}
export async function completeOrderAction(input: CompleteInput) {
  return call((ctx) => completeOrder(ctx, input), isWrite(input) ? PRODUCTION_AND_STOCK : undefined);
}
export async function cancelOrderAction(input: CancelInput) {
  return call((ctx) => cancelOrder(ctx, input), isWrite(input) ? PRODUCTION_AND_STOCK : undefined);
}
export async function finishRunAction(input: FinishRunInput) {
  return call((ctx) => finishRun(ctx, input), isWrite(input) ? PRODUCTION_AND_STOCK : undefined);
}
export async function closeOrderAction(input: CloseOrderInput) {
  return call((ctx) => closeOrder(ctx, input), PRODUCTION);
}
export async function cancelRunAction(input: CancelRunInput) {
  return call((ctx) => cancelRun(ctx, input), isWrite(input) ? PRODUCTION_AND_STOCK : undefined);
}
export async function getOrderAction(id: string) {
  return call((ctx) => getOrder(ctx, { id }));
}
export async function listOrdersAction(input: ListOrdersInput) {
  return call((ctx) => listOrders(ctx, input));
}

export async function searchProducibleItemsAction(input: LookupInput) {
  return call((ctx) => searchProducibleItems(ctx, input));
}
export async function searchComponentItemsAction(input: LookupInput) {
  return call((ctx) => searchComponentItems(ctx, input));
}
