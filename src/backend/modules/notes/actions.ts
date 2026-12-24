"use server";

import { callService } from "@/backend/lib/action";
import type { Ctx } from "@/backend/lib/ctx";
import type { CancelNoteInput, CreateNoteInput, ListNotesInput, NoteResult } from "./schema";
import { cancelNote, createNote, getNote, getReturnForm, listNotes } from "./service";

// The service checks every input with Zod and returns { ok, data } or
// { ok: false, error }; actions pass that through unchanged.

const AFFECTED = [
  ["/notes", "layout"],
  ["/sales", "layout"],
  ["/stock", "layout"],
  ["/items", "layout"],
  ["/contacts", "layout"], // balances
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
