export const MODE_LABELS = { CASH: "Cash", BANK_TRANSFER: "Bank transfer", UPI: "UPI", CHEQUE: "Cheque", OTHER: "Other" } as const;
export type ModeKey = keyof typeof MODE_LABELS;

/** The page's words for each direction: who, what the money settles, the button. */
export const DIRECTION = {
  RECEIVED: { noun: "receipt", who: "Customer", docs: "invoices", doc: "invoice", record: "Record receipt", path: "received", due: "owes you" },
  PAID: { noun: "payment", who: "Supplier", docs: "bills", doc: "bill", record: "Record payment", path: "paid", due: "you owe" },
} as const;

export const modeLabel = (mode: string) => MODE_LABELS[mode as ModeKey] ?? mode;
