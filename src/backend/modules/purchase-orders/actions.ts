"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { ListOrdersInput, MakeBillInput, OrderStatusInput, PoResult, SaveOrderInput } from "./schema";
import { getOnOrder, getPurchaseOrder, listPurchaseOrders, makeBillFromOrder, savePurchaseOrder, setPurchaseOrderStatus } from "./service";

const ORDERS = [["/purchase-orders", "layout"], ["/items", "layout"]] as const; // "On order" is on the item page
const ORDERS_AND_BILLS = [...ORDERS, ["/purchases", "layout"]] as const;

// Suppliers and items for the form: searchSuppliers and searchPurchaseItems from purchases.
const call = <T>(work: (ctx: Ctx) => Promise<PoResult<T>>, paths: readonly (readonly [string, "layout"])[] = []) =>
  callService("purchases", work, paths);

export async function savePurchaseOrderAction(input: SaveOrderInput) {
  return call((ctx) => savePurchaseOrder(ctx, input), input?.dryRun ? [] : ORDERS);
}
export async function setPurchaseOrderStatusAction(input: OrderStatusInput) {
  return call((ctx) => setPurchaseOrderStatus(ctx, input), ORDERS);
}
export async function makeBillFromOrderAction(input: MakeBillInput) {
  return call((ctx) => makeBillFromOrder(ctx, input), ORDERS_AND_BILLS);
}
export async function getPurchaseOrderAction(id: string) {
  return call((ctx) => getPurchaseOrder(ctx, id));
}
export async function listPurchaseOrdersAction(input: ListOrdersInput) {
  return call((ctx) => listPurchaseOrders(ctx, input));
}
export async function getOnOrderAction(itemId: string) {
  return call((ctx) => getOnOrder(ctx, itemId));
}
