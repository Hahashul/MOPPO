"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { ReportResult } from "./schema";
import * as reports from "./service";

// Reports only read, so no page needs refreshing. The CSV download is a route handler
// (it streams `exportReport`), not an action: a stream cannot cross the action boundary.

const call = <T>(work: (ctx: Ctx) => Promise<ReportResult<T>>) => callService("reports", work);

export async function salesRegisterAction(input?: unknown) {
  return call((ctx) => reports.salesRegister(ctx, input));
}
export async function purchaseRegisterAction(input?: unknown) {
  return call((ctx) => reports.purchaseRegister(ctx, input));
}
export async function gstSummaryAction(input?: unknown) {
  return call((ctx) => reports.gstSummary(ctx, input));
}
export async function gstReturnAction(input?: unknown) {
  return call((ctx) => reports.gstReturn(ctx, input));
}
export async function receivablesAgeingAction(input?: unknown) {
  return call((ctx) => reports.receivablesAgeing(ctx, input));
}
export async function payablesAgeingAction(input?: unknown) {
  return call((ctx) => reports.payablesAgeing(ctx, input));
}
export async function statementAction(input?: unknown) {
  return call((ctx) => reports.statement(ctx, input));
}
export async function stockValuationAction(input?: unknown) {
  return call((ctx) => reports.stockValuation(ctx, input));
}
export async function stockMovementAction(input?: unknown) {
  return call((ctx) => reports.stockMovement(ctx, input));
}
export async function lowStockAction(input?: unknown) {
  return call((ctx) => reports.lowStock(ctx, input));
}
export async function productionOutputAction(input?: unknown) {
  return call((ctx) => reports.productionOutput(ctx, input));
}
export async function profitReportAction(input?: unknown) {
  return call((ctx) => reports.profitReport(ctx, input));
}
export async function searchReportItemsAction(input?: unknown) {
  return call((ctx) => reports.searchReportItems(ctx, input));
}
export async function listAvailableReportsAction() {
  return call((ctx) => reports.listAvailableReports(ctx));
}
