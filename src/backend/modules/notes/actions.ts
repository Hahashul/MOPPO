"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { CancelNoteInput, CreateNoteInput, CreateSupplierReturnInput, ListNotesInput, ListSupplierReturnsInput, NoteResult, SupplierCreditInput } from "./schema";
import { cancelNote, createNote, getNote, getReturnForm, listNotes } from "./service";
import { cancelSupplierReturn, createSupplierReturn, getSupplierReturn, getSupplierReturnForm, listSupplierReturns, setSupplierCreditNote } from "./supplier";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

const AFFECTED = [
  ["/notes", "layout"],
  ["/sales", "layout"],
  ["/stock", "layout"],
  ["/items", "layout"],
  ["/contacts", "layout"], // balances
] as const;

const RETURNS = [
  ["/supplier-returns", "layout"],
  ["/purchases", "layout"],
  ["/stock", "layout"],
  ["/items", "layout"],
  ["/contacts", "layout"],
] as const;

const call = <T>(work: (ctx: Ctx) => Promise<NoteResult<T>>, refresh?: Parameters<typeof callService>[2]) => callService("notes", work, refresh);
const isWrite = (input: { dryRun?: boolean } | undefined) => input?.dryRun !== true;

export async function getReturnFormAction(input: { saleId: string }) {
  return call((ctx) => getReturnForm(ctx, input));
}

export async function createNoteAction(input: CreateNoteInput) {
  return call((ctx) => createNote(ctx, input), isWrite(input) ? AFFECTED : undefined);
}

export async function cancelNoteAction(input: CancelNoteInput) {
  return call((ctx) => cancelNote(ctx, input), isWrite(input) ? AFFECTED : undefined);
}

export async function getNoteAction(input: { id: string }) {
  return call((ctx) => getNote(ctx, input));
}

export async function listNotesAction(input: ListNotesInput) {
  return call((ctx) => listNotes(ctx, input));
}

export async function getSupplierReturnFormAction(input: { purchaseId: string }) {
  return call((ctx) => getSupplierReturnForm(ctx, input));
}

export async function createSupplierReturnAction(input: CreateSupplierReturnInput) {
  return call((ctx) => createSupplierReturn(ctx, input), isWrite(input) ? RETURNS : undefined);
}

export async function setSupplierCreditNoteAction(input: SupplierCreditInput) {
  return call((ctx) => setSupplierCreditNote(ctx, input), RETURNS);
}

export async function cancelSupplierReturnAction(input: CancelNoteInput) {
  return call((ctx) => cancelSupplierReturn(ctx, input), isWrite(input) ? RETURNS : undefined);
}

export async function getSupplierReturnAction(input: { id: string }) {
  return call((ctx) => getSupplierReturn(ctx, input));
}

export async function listSupplierReturnsAction(input: ListSupplierReturnsInput) {
  return call((ctx) => listSupplierReturns(ctx, input));
}
