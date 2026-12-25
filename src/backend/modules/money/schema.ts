import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isoDate } from "@/backend/lib/date";
import { PLAIN_DECIMAL } from "@/backend/lib/numbers";
import { Refusal, type ServiceResult } from "@/backend/lib/result";

// Cash and bank (docs/FIX_ARCH_BATCH9.md): inputs, outputs and errors.

export const CATEGORIES = ["RENT", "WAGES", "ELECTRICITY", "TRANSPORT", "BANK_CHARGES", "OWNER", "OTHER"] as const;
export type Category = (typeof CATEGORIES)[number];
export type MoneyKind = "CASH" | "BANK";
export type EntryKind = "IN" | "OUT" | "TRANSFER";
export const DAY_BOOK_PAGE_SIZE = 50;
export const BEFORE_OPENING = "Not counted, it is before the opening balance.";

export type MoneyError = {
  code: "INVALID_INPUT" | "FORBIDDEN" | "NOT_FOUND" | "NAME_TAKEN" | "STALE" | "LAST_ACCOUNT" | "ALREADY_CANCELLED" | "KEY_REUSED" | "RETRY";
  message: string;
  field?: string;
};
export type MoneyResult<T> = ServiceResult<T, MoneyError>;
export class MoneyRefusal extends Refusal<MoneyError> {}

export const refuse = {
  invalid: (message: string, field?: string): MoneyError => ({ code: "INVALID_INPUT", message, field }),
  account: (field = "accountId"): MoneyError => ({ code: "NOT_FOUND", message: "Choose an account from the list.", field }),
  entry: (): MoneyError => ({ code: "NOT_FOUND", message: "This entry doesn't exist. Reload and try again." }),
  nameTaken: (): MoneyError => ({ code: "NAME_TAKEN", message: "Another account already has this name.", field: "name" }),
  stale: (): MoneyError => ({ code: "STALE", message: "Someone else changed this account. Reload and check the changes." }),
  lastAccount: (kind: MoneyKind): MoneyError => ({
    code: "LAST_ACCOUNT", message: `This is your only ${kind === "CASH" ? "cash" : "bank"} account in use, so it can't be archived. Add another first.`,
  }),
  cancelled: (): MoneyError => ({ code: "ALREADY_CANCELLED", message: "This entry is already cancelled." }),
  keyReused: (): MoneyError => ({ code: "KEY_REUSED", message: "This request id was already used for a different entry. Start a new one.", field: "requestId" }),
  retry: (): MoneyError => ({ code: "RETRY", message: "The connection dropped before the change was saved. Try again; nothing is saved twice." }),
  busy: (): MoneyError => ({ code: "RETRY", message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice." }),
};

const MAX = new Prisma.Decimal("999999999999.99");
/** At most 2 decimals and fits the column; `signed` allows an overdraft. */
const isMoney = (v: string, signed: boolean) => {
  if (!PLAIN_DECIMAL.test(v) || (v.split(".")[1] ?? "").length > 2 || (!signed && v.startsWith("-"))) return false;
  const d = new Prisma.Decimal(v);
  return d.abs().lte(MAX) && (signed || d.gt(0));
};

const id = (message: string) => z.string({ message }).trim().min(1, message).max(40, message);
const optional = (max: number) => z.string().trim().max(max, `Keep this to ${max} characters.`).default("");
const date = (message: string) => z.string({ message }).trim().refine(isoDate, message);

export const accountInput = z
  .object({
    // An existing account: id + version. Its kind never changes.
    id: id("Choose an account.").optional(),
    version: z.number().int().min(1).optional(),
    name: z.string({ message: "Enter a name." }).trim().min(1, "Enter a name.").max(60, "Keep the name to 60 characters."),
    kind: z.enum(["CASH", "BANK"], { message: "Choose cash or bank." }),
    // Both empty: not entered yet, so the balance starts at 0 and counts everything.
    openingBalance: z.string().trim().default("").refine((v) => v === "" || isMoney(v, true), "Enter an amount with at most 2 decimals."),
    openingDate: z.string().trim().default("").refine((v) => v === "" || isoDate(v), "Enter a valid date."),
    bankName: optional(80),
    accountNumber: z.string().trim().default("").refine((v) => v === "" || /^[0-9A-Za-z]{4,30}$/.test(v), "Enter the account number without spaces."),
    ifsc: z.string().trim().toUpperCase().default("").refine((v) => v === "" || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "Enter a valid 11-character IFSC."),
    showOnInvoice: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    if (v.id && v.version === undefined) bad("version", "Send the version you loaded.");
    if (!v.openingBalance !== !v.openingDate) bad(v.openingDate ? "openingBalance" : "openingDate", "Enter the opening balance and its date together.");
    if (v.showOnInvoice && v.kind !== "BANK") bad("showOnInvoice", "Only a bank account can be shown on invoices.");
  });
export type AccountInput = z.input<typeof accountInput>;

export const activeInput = z.object({ id: id("Choose an account."), active: z.boolean() });
export type ActiveInput = z.input<typeof activeInput>;

export const entryInput = z
  .object({
    requestId: z.uuid({ message: "requestId must be a UUID made once per new entry." }),
    kind: z.enum(["IN", "OUT", "TRANSFER"], { message: "Choose money in, money out or a transfer." }),
    accountId: id("Choose an account."), // for a transfer: where the money leaves
    toAccountId: id("Choose an account.").optional(), // transfers only
    amount: z.string({ message: "Enter an amount." }).trim().refine((v) => isMoney(v, false), "Enter an amount above 0 with at most 2 decimals."),
    date: date("Enter a valid date."),
    category: z.enum(CATEGORIES, { message: "Choose what it was for." }).optional(), // money in and out only
    note: optional(500),
  })
  .superRefine((v, c) => {
    const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
    if (v.kind !== "TRANSFER") {
      if (!v.category) bad("category", "Choose what it was for.");
      if (v.toAccountId) bad("toAccountId", "Only a transfer has a second account.");
    } else if (!v.toAccountId) bad("toAccountId", "Choose where the money goes.");
    else if (v.toAccountId === v.accountId) bad("toAccountId", "Choose two different accounts.");
  });
export type EntryInput = z.input<typeof entryInput>;

export const cancelEntryInput = z.object({
  id: id("Choose an entry."),
  reason: z.string().trim().min(3, "Say why, in at least 3 characters.").max(200, "Keep the reason to 200 characters."),
});
export type CancelEntryInput = z.input<typeof cancelEntryInput>;

export const dayBookInput = z.object({
  accountId: id("Choose an account."),
  from: z.string().trim().refine(isoDate).optional().catch(undefined),
  to: z.string().trim().refine(isoDate).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  includeCancelled: z.boolean().default(false).catch(false), // listed, but they move no balance
});
export type DayBookInput = z.input<typeof dayBookInput>;

type DecimalText = string;

export type AccountView = {
  id: string;
  name: string;
  kind: MoneyKind;
  isActive: boolean;
  version: number;
  openingBalance: DecimalText | null; // null: "Opening balance not entered"
  openingDate: string | null;
  bankName: string | null;
  accountNumber: string | null;
  ifsc: string | null;
  showOnInvoice: boolean;
  balance: DecimalText;
  belowZero: boolean;
};
export type MoneyOverview = {
  accounts: AccountView[]; // in use first, oldest first
  total: DecimalText; // the accounts in use
  paymentsWithNoAccount: number; // listPayments({ noAccount: "1" }) lists them
};
export type AccountOption = { id: string; name: string; kind: MoneyKind };

export type DayBookRow = {
  source: "PAYMENT" | "ENTRY";
  id: string; // the payment or the entry
  date: string;
  type: "RECEIPT" | "PAYMENT" | "REFUND" | "MONEY_IN" | "MONEY_OUT" | "TRANSFER";
  number: string | null; // payments only
  party: string | null; // the contact, or the other account of a transfer
  category: Category | null;
  note: string | null;
  moneyIn: DecimalText; // "0" when money went out
  moneyOut: DecimalText;
  balance: DecimalText; // after this row
  counted: boolean; // false: cancelled, or dated before the opening balance, so it moves nothing
  cancelled: boolean;
};
export type DayBook = {
  account: { id: string; name: string; kind: MoneyKind; openingEntered: boolean };
  broughtForward: DecimalText; // the balance before the first row of this page
  rows: DayBookRow[];
  total: number;
  page: number;
  pageCount: number;
};

export type EntryResult = { id: string; warnings: string[]; replayed: boolean };
