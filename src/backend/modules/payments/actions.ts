"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { AllocateInput, CancelInput, ListPaymentsInput, OpenDocsInput, PaymentResult, RecordInput, RemoveInput } from "./schema";
import {
  allocatePayment,
  cancelPayment,
  contactBalance,
  getPayment,
  listOpenDocuments,
  listPayments,
  recordPayment,
  removeAllocation,
} from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

// What a payment changes shows on the payments pages and on the invoice, bill and contact pages.
const MONEY = [
  ["/payments", "layout"],
  ["/sales", "layout"],
  ["/purchases", "layout"],
  ["/contacts", "layout"],
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<PaymentResult<T>>, refresh?: Parameters<typeof callService>[2]) => callService("payments", work, refresh);

const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function recordPaymentAction(input: RecordInput) {
  return call((ctx) => recordPayment(ctx, input), isWrite(input) ? MONEY : undefined);
}

export async function allocatePaymentAction(input: AllocateInput) {
  return call((ctx) => allocatePayment(ctx, input), isWrite(input) ? MONEY : undefined);
}

export async function removeAllocationAction(input: RemoveInput) {
  return call((ctx) => removeAllocation(ctx, input), isWrite(input) ? MONEY : undefined);
}

export async function cancelPaymentAction(input: CancelInput) {
  return call((ctx) => cancelPayment(ctx, input), isWrite(input) ? MONEY : undefined);
}

export async function getPaymentAction(id: string) {
  return call((ctx) => getPayment(ctx, { id }));
}

export async function listPaymentsAction(input: ListPaymentsInput = {}) {
  return call((ctx) => listPayments(ctx, input));
}

export async function listOpenDocumentsAction(input: OpenDocsInput) {
  return call((ctx) => listOpenDocuments(ctx, input));
}

export async function contactBalanceAction(contactId: string) {
  return call((ctx) => contactBalance(ctx, { contactId }));
}
