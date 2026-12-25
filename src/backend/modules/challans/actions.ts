"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { LookupInput } from "@/backend/modules/sales/schema";
import type { ChallanResult, ChallanReturnInput, ChallanStepInput, EwayBillInput, ListChallansInput, SaveChallanInput } from "./schema";
import {
  cancelChallan, getChallan, listChallans, makeInvoiceFromChallan, recordChallanReturn, saveChallan, searchChallanItems, searchChallanParties, setEwayBill,
} from "./service";

const CHALLANS = [["/challans", "layout"]] as const;
const CHALLANS_AND_SALES = [["/challans", "layout"], ["/sales", "layout"]] as const;
const DOCUMENTS = [["/challans", "layout"], ["/sales", "layout"], ["/notes", "layout"], ["/supplier-returns", "layout"]] as const;

const call = <T>(work: (ctx: Ctx) => Promise<ChallanResult<T>>, paths: readonly (readonly [string, "layout"])[] = []) =>
  callService("sales", work, paths);

export async function saveChallanAction(input: SaveChallanInput) {
  return call((ctx) => saveChallan(ctx, input), input?.dryRun ? [] : CHALLANS);
}
export async function recordChallanReturnAction(input: ChallanReturnInput) {
  return call((ctx) => recordChallanReturn(ctx, input), CHALLANS);
}
export async function cancelChallanAction(input: ChallanStepInput) {
  return call((ctx) => cancelChallan(ctx, input), CHALLANS);
}
export async function makeInvoiceFromChallanAction(input: ChallanStepInput) {
  return call((ctx) => makeInvoiceFromChallan(ctx, input), CHALLANS_AND_SALES);
}
export async function setEwayBillAction(input: EwayBillInput) {
  return call((ctx) => setEwayBill(ctx, input), DOCUMENTS);
}
export async function getChallanAction(id: string) {
  return call((ctx) => getChallan(ctx, id));
}
export async function listChallansAction(input: ListChallansInput) {
  return call((ctx) => listChallans(ctx, input));
}
export async function searchChallanPartiesAction(input: LookupInput) {
  return call((ctx) => searchChallanParties(ctx, input));
}
export async function searchChallanItemsAction(input: LookupInput) {
  return call((ctx) => searchChallanItems(ctx, input));
}
