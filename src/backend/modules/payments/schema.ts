import { isoDate } from "@/backend/lib/date";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { round2 } from "@/backend/lib/money";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { inr } from "@/backend/modules/purchases/schema";

// The payments module's contract (T10 plan): every input and output, the error
// codes and the idempotency key. Screens and the future Moppo agent use exactly
// these shapes. RECEIVED is money in from a customer (settles sales invoices);
// PAID is money out to a supplier (settles purchase bills).

const Decimal = Prisma.Decimal;
type Decimal = Prisma.Decimal;

// ---------- Errors ----------

export const PAYMENT_ERROR_CODES = [
  "INVALID_INPUT",
  "FORBIDDEN",
  "RETRY",
  "STALE",
  "PAYMENT_NOT_FOUND",
  "CONTACT_NOT_FOUND",
  "DOCUMENT_NOT_FOUND",
  "ALLOCATION_NOT_FOUND",
  "AMOUNT_INVALID",
  "MODE_INVALID",
  "DATE_IN_FUTURE",
  "WRONG_DIRECTION",
  "WRONG_CONTACT",
  "NOT_OPEN",
  "OVER_DUE",
  "ALLOCATION_EXCEEDS_PAYMENT",
  "DUPLICATE_LINE",
  "REASON_REQUIRED",
  "ALREADY_CANCELLED",
  "TOO_MANY_LINES",
  "KEY_REUSED",
  "DATE_BEFORE_DOCUMENT",
  "CREDIT_NOT_FOUND",
  "CREDIT_SHORT",
  "REFUNDED",
  "SET_OFF_LINE",
  "REFUND_LINE",
  "ACCOUNT_NOT_FOUND",
  "NOT_BOTH",
] as const;

export type PaymentError = {
  code: (typeof PAYMENT_ERROR_CODES)[number];
  message: string; // one plain sentence: what is wrong and what to do
  field?: string; // input path, e.g. "amount" or "allocations.1.amount"
  details?: Record<string, string>;
};
export type PaymentResult<T> = ServiceResult<T, PaymentError>;

/** Thrown inside a payment transaction to roll it back; the service returns its error. */
export class PaymentRefusal extends Refusal<PaymentError> {}

export const MAX_ALLOCATIONS = 100;
export const MAX_MONEY = new Decimal("999999999999.99"); // Decimal(14,2)
export const PAYMENT_PAGE_SIZE = 25;
export const MODES = ["CASH", "BANK_TRANSFER", "UPI", "CHEQUE", "OTHER"] as const;
/** SET_OFF is written by a set-off only; nobody can choose it. */
export type Mode = (typeof MODES)[number] | "SET_OFF";
export type Direction = "RECEIVED" | "PAID";

const DOC = { RECEIVED: "invoice", PAID: "bill" } as const;
export const docWord = (d: Direction) => DOC[d];

export const refuse = {
  invalid: (message: string, field?: string): PaymentError => ({ code: "INVALID_INPUT", message, field }),
  supplierClosed: (): PaymentError => ({ code: "FORBIDDEN", message: "Only an owner or admin can see payments to suppliers." }),
  notFound: (): PaymentError => ({ code: "PAYMENT_NOT_FOUND", message: "This payment doesn't exist. Reload the list and try again." }),
  contactNotFound: (): PaymentError => ({ code: "CONTACT_NOT_FOUND", message: "Choose a contact from the list.", field: "contactId" }),
  documentNotFound: (i: number, d: Direction): PaymentError => ({
    code: "DOCUMENT_NOT_FOUND", message: `This ${DOC[d]} doesn't exist. Reload and try again.`, field: `allocations.${i}.documentId`,
  }),
  allocationNotFound: (): PaymentError => ({ code: "ALLOCATION_NOT_FOUND", message: "This allocation isn't on the payment any more. Reload and try again.", field: "allocationId" }),
  amount: (field = "amount"): PaymentError => ({
    code: "AMOUNT_INVALID", message: "Enter an amount above 0 with at most 2 decimals (up to 9,99,99,99,99,999.99).", field,
  }),
  account: (): PaymentError => ({ code: "ACCOUNT_NOT_FOUND", message: "Choose an account from the list.", field: "accountId" }),
  mode: (): PaymentError => ({ code: "MODE_INVALID", message: `Choose how it was paid: ${MODES.join(", ")}.`, field: "mode" }),
  future: (): PaymentError => ({ code: "DATE_IN_FUTURE", message: "The payment date can't be in the future.", field: "paidOn" }),
  direction: (d: Direction): PaymentError => ({
    code: "WRONG_DIRECTION",
    message: d === "RECEIVED" ? "A receipt needs a customer. Choose a customer." : "A payment needs a supplier. Choose a supplier.",
    field: "contactId",
  }),
  wrongContact: (i: number, d: Direction): PaymentError => ({
    code: "WRONG_CONTACT", message: `This ${DOC[d]} belongs to a different contact than the payment.`, field: `allocations.${i}.documentId`,
  }),
  notOpen: (i: number, number: string | null, d: Direction): PaymentError => ({
    code: "NOT_OPEN",
    message: `${number ?? `This ${DOC[d]}`} isn't open for payment. Only ${d === "RECEIVED" ? "issued invoices" : "received bills"} can be settled.`,
    field: `allocations.${i}.documentId`,
  }),
  overDue: (i: number, number: string, due: Decimal): PaymentError => ({
    code: "OVER_DUE", message: `${number} has only ${inr(due)} due.`, field: `allocations.${i}.amount`, details: { due: due.toString() },
  }),
  exceeds: (left: Decimal): PaymentError => ({
    code: "ALLOCATION_EXCEEDS_PAYMENT",
    message: `That is more than the payment. ${inr(left)} is left to allocate.`,
    field: "allocations",
    details: { left: left.toString() },
  }),
  duplicate: (i: number): PaymentError => ({
    code: "DUPLICATE_LINE", message: "This document is already on the payment. Remove its allocation first to change the amount.", field: `allocations.${i}.documentId`,
  }),
  reason: (what = "cancelling this payment"): PaymentError => ({ code: "REASON_REQUIRED", message: `Say why you are ${what} (3 to 200 characters).`, field: "reason" }),
  keyReused: (): PaymentError => ({ code: "KEY_REUSED", message: "This request id was already used for a different payment. Start a new payment.", field: "requestId" }),
  beforeDocument: (i: number, number: string | null, date: string, d: Direction): PaymentError => ({
    code: "DATE_BEFORE_DOCUMENT", message: `${number ?? `This ${DOC[d]}`} is dated ${date}. The payment can't be dated before it.`, field: i < 0 ? "paidOn" : `allocations.${i}.documentId`,
  }),
  cancelled: (): PaymentError => ({ code: "ALREADY_CANCELLED", message: "This payment is cancelled." }),
  stale: (): PaymentError => ({ code: "STALE", message: "Someone else changed this payment. Reload and check the changes." }),
  tooMany: (): PaymentError => ({ code: "TOO_MANY_LINES", message: `A payment can settle up to ${MAX_ALLOCATIONS} documents.`, field: "allocations" }),
  creditNotFound: (): PaymentError => ({ code: "CREDIT_NOT_FOUND", message: "This credit isn't available. Reload and try again." }),
  creditShort: (unused: Decimal): PaymentError => ({
    code: "CREDIT_SHORT", message: `Only ${inr(unused)} of this credit is unused.`, field: "amount", details: { unused: unused.toString() },
  }),
  hasRefund: (numbers: string[]): PaymentError => ({ code: "REFUNDED", message: `Money from this payment was refunded (${numbers.join(", ")}). Cancel the refund first.` }),
  setOffLine: (): PaymentError => ({ code: "SET_OFF_LINE", message: "This is half of a set-off. Cancel the set-off instead." }),
  refundLine: (): PaymentError => ({ code: "REFUND_LINE", message: "This is a refund. Cancel the refund payment instead." }),
  notBoth: (): PaymentError => ({ code: "NOT_BOTH", message: "Set-off needs a contact that is both a customer and a supplier.", field: "contactId" }),
  retry: (): PaymentError => ({ code: "RETRY", message: "The connection dropped before the change was saved. Try again; nothing is saved twice." }),
  busy: (): PaymentError => ({ code: "RETRY", message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice." }),
};

export function invalidFrom(issues: readonly { message: string; path: readonly PropertyKey[] }[]): PaymentError {
  const [first] = issues;
  return refuse.invalid(first.message, first.path.length ? first.path.map(String).join(".") : undefined);
}

// ---------- Idempotency key and numbers ----------

export const keys = {
  newPayment: (requestId: string) => `PAY_NEW:${requestId}`,
  refund: (requestId: string) => `PAY_REFUND:${requestId}`,
  setOff: (requestId: string, d: Direction) => `PAY_SETOFF:${requestId}:${d}`,
  issuePayment: (saleId: string) => `PAY_ISSUE:${saleId}`, // the receipt taken with "issue and take payment": one per invoice
};

/** RCT/2026-27/0001 for money in, PMT/... for money out; each has its own series. */
export const SERIES = { RECEIVED: { prefix: "RCT", docType: "RECEIPT" }, PAID: { prefix: "PMT", docType: "PAYMENT" } } as const;

// ---------- Pure helpers ----------

/** The amount as Decimal when it is above 0, has at most 2 decimals and fits Decimal(14,2); else null. */
export function moneyOf(v: string): Decimal | null {
  const t = v.trim();
  if (!PLAIN_DECIMAL.test(t) || t.startsWith("-")) return null;
  const d = new Decimal(t);
  return d.gt(0) && d.lte(MAX_MONEY) && d.equals(round2(d)) ? d : null;
}

/** Today's date by India's clock, YYYY-MM-DD. */
export const todayIst = (now = new Date()) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * The balance of one side of a contact. `due` is what open documents still owe,
 * `onAccount` is money received or paid but not allocated; net = due less on account
 * (negative: the contact is ahead, shown as "On account").
 */
export const netOf = (due: Decimal, onAccount: Decimal) => due.minus(onAccount);

// ---------- Write inputs ----------

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);
const version = z.number({ message: "Send the version you loaded." }).int().min(1);
const dryRun = z.boolean().default(false);

export const allocationInput = z.object({
  documentId: id("Choose an invoice or bill."), // a sale id for a receipt, a purchase id for a payment
  amount: z.string({ message: "Enter an amount." }).trim(), // checked by the service: AMOUNT_INVALID
});
export type AllocationInput = z.input<typeof allocationInput>;

export const recordInput = z.object({
  requestId: z.uuid({ message: "requestId must be a UUID made once per new payment." }),
  direction: z.enum(["RECEIVED", "PAID"], { message: "Choose money in or money out." }),
  contactId: id("Choose a contact."),
  amount: z.string({ message: "Enter an amount." }).trim(), // checked by the service: AMOUNT_INVALID
  mode: z.string({ message: "Choose how it was paid." }).trim(), // checked by the service: MODE_INVALID
  reference: z.string().trim().max(60, "Keep the reference to 60 characters.").default(""),
  paidOn: z.string({ message: "Enter the payment date." }).trim().refine(isoDate, "Enter a valid payment date."),
  note: z.string().trim().max(500, "Keep the note to 500 characters.").default(""),
  allocations: z.array(allocationInput).default([]),
  accountId: id("Choose an account.").optional(), // left out: the cash or bank account that fits the mode
  dryRun,
});
export type RecordInput = z.input<typeof recordInput>;

export const allocateInput = z.object({ id: id("Choose a payment."), version, allocations: z.array(allocationInput).min(1, "Choose an invoice or bill to settle."), dryRun });
export type AllocateInput = z.input<typeof allocateInput>;

export const removeInput = z.object({
  id: id("Choose a payment."),
  allocationId: id("Choose an allocation."),
  version,
  reason: z.string().trim().max(200, "Keep the reason to 200 characters.").default(""),
  dryRun,
});
export type RemoveInput = z.input<typeof removeInput>;

export const changeAccountInput = z.object({ id: id("Choose a payment."), version, accountId: id("Choose an account.") });
export type ChangeAccountInput = z.input<typeof changeAccountInput>;

export const cancelInput = z.object({
  id: id("Choose a payment."),
  version,
  reason: z.string().trim().max(200, "Keep the reason to 200 characters.").default(""),
  dryRun,
});
export type CancelInput = z.input<typeof cancelInput>;

/** Puts a credit note's (or supplier return's) unused credit on other invoices or bills. */
export const applyCreditInput = z.object({ noteId: id("Choose a credit."), allocations: z.array(allocationInput).min(1, "Choose an invoice or bill to settle."), dryRun });
export type ApplyCreditInput = z.input<typeof applyCreditInput>;

export const removeCreditInput = z.object({
  noteId: id("Choose a credit."),
  allocationId: id("Choose an allocation."),
  reason: z.string().trim().max(200, "Keep the reason to 200 characters.").default(""),
  dryRun,
});
export type RemoveCreditInput = z.input<typeof removeCreditInput>;

/** Money back against one unused credit: a note, or a payment with money on account. */
export const refundInput = z
  .object({
    requestId: z.uuid({ message: "requestId must be a UUID made once per new refund." }),
    noteId: id("Choose a credit.").optional(),
    paymentId: id("Choose a credit.").optional(),
    amount: z.string({ message: "Enter an amount." }).trim(),
    mode: z.string({ message: "Choose how it was paid." }).trim(),
    reference: z.string().trim().max(60, "Keep the reference to 60 characters.").default(""),
    paidOn: z.string({ message: "Enter the refund date." }).trim().refine(isoDate, "Enter a valid refund date."),
    accountId: id("Choose an account.").optional(),
    note: z.string().trim().max(500, "Keep the note to 500 characters.").default(""),
    dryRun,
  })
  .refine((v) => !v.noteId !== !v.paymentId, { message: "Choose the one credit to refund.", path: ["noteId"] });
export type RefundInput = z.input<typeof refundInput>;

/** One amount taken off what the contact owes (invoices) and off what we owe them (bills). */
export const setOffInput = z.object({
  requestId: z.uuid({ message: "requestId must be a UUID made once per new set-off." }),
  contactId: id("Choose a contact."),
  amount: z.string({ message: "Enter an amount." }).trim(),
  paidOn: z.string({ message: "Enter the date." }).trim().refine(isoDate, "Enter a valid date."),
  note: z.string().trim().max(500, "Keep the note to 500 characters.").default(""),
  receivables: z.array(allocationInput).min(1, "Choose the invoices to clear."), // must add up to amount
  payables: z.array(allocationInput).min(1, "Choose the bills to clear."), // must add up to amount
  dryRun,
});
export type SetOffInput = z.input<typeof setOffInput>;

/** `side`: RECEIVED is what we hold for a customer, PAID what a supplier holds of ours. */
export const creditsInput = z.object({ contactId: id("Choose a contact."), side: z.enum(["RECEIVED", "PAID"]) });
export type CreditsInput = z.input<typeof creditsInput>;

// ---------- Read inputs (lenient: a mistyped URL shows the normal list) ----------

export const idInput = z.object({ id: id("Choose a payment.") });

export const listPaymentsInput = z.object({
  direction: z.enum(["all", "RECEIVED", "PAID"]).default("all").catch("all"),
  q: z.string().trim().max(100).optional().catch(undefined), // number, contact name or reference
  status: z.enum(["all", "ACTIVE", "CANCELLED"]).default("all").catch("all"),
  contactId: z.string().trim().max(40).optional().catch(undefined),
  noAccount: z.enum(["1"]).optional().catch(undefined), // payments whose money isn't in any account
  from: z.string().trim().refine(isoDate).optional().catch(undefined), // payment date, inclusive
  to: z.string().trim().refine(isoDate).optional().catch(undefined),
  sort: z.enum(["newest", "oldest", "amount_desc"]).default("newest").catch("newest"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
});
export type ListPaymentsInput = z.input<typeof listPaymentsInput>;

export const openDocsInput = z.object({ direction: z.enum(["RECEIVED", "PAID"]), contactId: id("Choose a contact.") });
export type OpenDocsInput = z.input<typeof openDocsInput>;

export const balanceInput = z.object({ contactId: id("Choose a contact.") });

// ---------- Outputs ----------

type DecimalText = string; // exact decimal as text, e.g. "1182.50"
type Person = { userId: string | null; name: string | null };

export type AllocationView = {
  id: string;
  documentType: "SALE" | "PURCHASE" | "OPENING" | "REFUND"; // OPENING: an old balance; link it to the contact. REFUND: documentId is the refund payment
  documentId: string;
  documentNumber: string | null;
  documentTotal: DecimalText;
  documentDue: DecimalText; // what the document still owes now
  amount: DecimalText;
  createdAt: string;
  removedAt: string | null; // null: active
  removedBy: Person | null;
};

export type PaymentView = {
  id: string;
  number: string;
  direction: Direction;
  status: "ACTIVE" | "CANCELLED";
  version: number;
  contactId: string;
  contactName: string;
  amount: DecimalText;
  allocated: DecimalText; // the active allocations
  onAccount: DecimalText; // amount less allocated; "0" once cancelled
  mode: Mode;
  reference: string | null;
  paidOn: string; // YYYY-MM-DD
  note: string | null;
  allocations: AllocationView[]; // active first, then the ones taken off
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledBy: Person | null;
  createdAt: string;
  createdBy: Person;
  source: "USER" | "AGENT";
  agentId: string | null;
  isRefund: boolean;
  refundOf: { noteId: string | null; paymentId: string | null; number: string } | null; // a refund: the credit it used
  setOffWith: { paymentId: string; number: string } | null; // a set-off: the other half; cancelling either cancels both
  account: { id: string; name: string } | null;
  accountNote: string | null; // dated before that account's opening balance
  can: { allocate: boolean; removeAllocation: boolean; cancel: boolean; changeAccount: boolean };
};

/** What a write would leave: the new allocated and on-account amounts, and the due of each document it touches. */
export type PaymentPreview = {
  allocated: DecimalText;
  onAccount: DecimalText;
  changes: { documentId: string; documentNumber: string | null; amount: DecimalText; dueBefore: DecimalText; dueAfter: DecimalText }[];
};

export type PaymentChange = {
  payment: PaymentView | null; // null: a dry run of a record
  preview: PaymentPreview | null; // only for a dry run
  replayed: boolean; // true: a retry of a record that had already saved
};

export type PaymentRow = {
  id: string;
  number: string;
  direction: Direction;
  status: "ACTIVE" | "CANCELLED";
  contactId: string;
  contactName: string;
  paidOn: string;
  amount: DecimalText;
  allocated: DecimalText;
  onAccount: DecimalText;
  mode: Mode;
  reference: string | null;
  isRefund: boolean;
};

export type PaymentList = {
  rows: PaymentRow[];
  total: number;
  page: number;
  pageCount: number;
  can: { cancel: boolean };
};

export type OpenDocument = {
  documentId: string;
  documentType: "SALE" | "PURCHASE" | "OPENING"; // OPENING: an old balance; link it to the contact
  number: string;
  billNo: string | null; // the supplier's own bill number
  date: string;
  total: DecimalText;
  paid: DecimalText; // by payments
  credited: DecimalText; // by credit notes
  debitNotes: DecimalText; // added by debit notes
  due: DecimalText; // total + debitNotes - paid - credited
};

export type OpenDocuments = { contactId: string; contactName: string; documents: OpenDocument[] }; // oldest first, only those with something due

export type BalanceSide = {
  due: DecimalText; // total still owed on open documents
  openCount: number;
  onAccount: DecimalText; // money and note credit not yet allocated
  unusedCredit: DecimalText; // the part of onAccount that is from credit notes; the rest is unmatched payments
  net: DecimalText; // due less on account; negative: the contact is ahead
};

/** Receivable: customer invoices and receipts. Payable: supplier bills and payments. A contact of type BOTH has both. */
export type ContactBalance = { contactId: string; contactName: string; type: "CUSTOMER" | "SUPPLIER" | "BOTH"; receivable: BalanceSide; payable: BalanceSide | null }; // payable null: the person may not see suppliers

export type Credit = {
  noteId: string | null; // one of noteId and paymentId is set
  paymentId: string | null;
  number: string;
  date: string;
  total: DecimalText;
  unused: DecimalText;
};

export type CreditChange = { noteId: string; unused: DecimalText; changes: PaymentPreview["changes"] }; // unused: what is left after (or would be)

export type SetOffChange = {
  receipt: PaymentView | null; // null: a dry run
  payment: PaymentView | null;
  receivableChanges: PaymentPreview["changes"];
  payableChanges: PaymentPreview["changes"];
  replayed: boolean;
};

/** A person's payments on one invoice or bill, for its view. */
export type DocumentPayment = { allocationId: string; paymentId: string; number: string; paidOn: string; mode: Mode; amount: DecimalText };
