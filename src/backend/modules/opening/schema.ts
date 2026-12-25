import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import { Refusal, type ServiceResult } from "@/backend/lib/result";

// Opening balances (batch 5): what a customer already owed, or we already owed a supplier, on the day the
// company started on Moppo. Money only: no stock, no sales, no GST. They are paid like invoices and bills.

export const OPENING_ERROR_CODES = [
  "INVALID_INPUT", "FORBIDDEN", "RETRY", "NOT_FOUND", "STALE", "ALREADY_CANCELLED", "HAS_PAYMENTS", "DUPLICATE_BILL", "WRONG_DIRECTION", "KEY_REUSED",
] as const;

export type OpeningError = {
  code: (typeof OPENING_ERROR_CODES)[number];
  message: string; // one plain sentence: what is wrong and what to do
  field?: string;
  details?: Record<string, string>; // save: every bad row, row index -> message
};
export type OpeningResult<T> = ServiceResult<T, OpeningError>;

export class OpeningRefusal extends Refusal<OpeningError> {}

export const MAX_ROWS = 25;
export const PAGE_SIZE = 25;

export const refuse = {
  supplierClosed: (): OpeningError => ({ code: "FORBIDDEN", message: "Only an owner or admin can see what we owe suppliers." }),
  notFound: (): OpeningError => ({ code: "NOT_FOUND", message: "This old balance doesn't exist. Reload and try again." }),
  stale: (): OpeningError => ({ code: "STALE", message: "Someone else changed this old balance. Reload and check the changes." }),
  cancelled: (): OpeningError => ({ code: "ALREADY_CANCELLED", message: "This old balance is cancelled." }),
  hasPayments: (numbers: string[]): OpeningError => ({
    code: "HAS_PAYMENTS", message: `Take payment ${numbers.join(", ")} off this old balance first.`,
  }),
  keyReused: (): OpeningError => ({ code: "KEY_REUSED", message: "This request id was already used for different rows. Start again.", field: "requestId" }),
  retry: (): OpeningError => ({ code: "RETRY", message: "The connection dropped before the change was saved. Try again; nothing is saved twice." }),
  busy: (): OpeningError => ({ code: "RETRY", message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice." }),
};

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const dryRun = z.boolean().default(false);

const fields = {
  billNo: z.string({ message: "Enter the bill number." }).trim().min(1, "Enter the bill number.").max(40, "Bill no. can be at most 40 characters."),
  billDate: z.string({ message: "Enter the bill date." }).trim().refine(isoDate, "Enter a valid bill date."),
  dueDate: z.string().trim().default("").refine((v) => v === "" || isoDate(v), "Enter a valid due date."),
  amount: z.string({ message: "Enter an amount." }).trim(), // checked by the service: above 0, 2 decimals
};

export const saveInput = z.object({
  requestId: z.uuid({ message: "requestId must be a UUID made once per new table." }),
  direction: z.enum(["RECEIVED", "PAID"], { message: "Choose they owe us or we owe them." }),
  rows: z.array(z.object({ contactId: id("Choose a contact."), ...fields })).min(1, "Add at least one row.").max(MAX_ROWS, `Save up to ${MAX_ROWS} rows at a time.`),
  dryRun,
});
export type SaveInput = z.input<typeof saveInput>;

export const updateInput = z.object({ id: id("Choose an old balance."), version, ...fields });
export type UpdateInput = z.input<typeof updateInput>;

export const cancelInput = z.object({
  id: id("Choose an old balance."), version,
  reason: z.string({ message: "Say why." }).trim().min(3, "Say why, in 3 to 200 characters.").max(200, "Say why, in 3 to 200 characters."),
});
export type CancelInput = z.input<typeof cancelInput>;

export const listInput = z.object({
  contactId: id("Choose a contact.").optional(),
  direction: z.enum(["RECEIVED", "PAID"]).optional(), // left out: both, or only RECEIVED for staff
  page: z.number().int().min(1).default(1),
});
export type ListInput = z.input<typeof listInput>;

export type OpeningDueView = {
  id: string; version: number; contactId: string; contactName: string; direction: "RECEIVED" | "PAID"; status: "ACTIVE" | "CANCELLED";
  billNo: string; billDate: string; dueDate: string | null;
  dueDay: string; // the due date, or 30 days after the bill date
  overdue: boolean; amount: string; paid: string; due: string; // due is "0" when cancelled
  cancelReason: string | null;
  can: { change: boolean; cancel: boolean }; // owner or admin, active, no payment on it
};
export type OpeningList = { rows: OpeningDueView[]; total: number; page: number; pageCount: number; can: { add: boolean } };
export type SaveResult = { rows: OpeningDueView[]; replayed: boolean }; // rows is empty on a dry run
