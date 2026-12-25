import type { NoteKindText } from "@/backend/modules/notes/schema";

export const KIND_LABEL: Record<NoteKindText, string> = { SALE_CREDIT: "Credit note", SALE_DEBIT: "Debit note" };
export const CONDITION_LABEL = { GOOD: "Good", DAMAGED: "Damaged", NO_GOODS: "Price correction" } as const;
export const RETURN_CONDITION = { GOOD: "Sent back", SHORT: "Short", NO_GOODS: "Price correction" } as const;
export const NOT_SAVED = "Not saved. Try again.";
