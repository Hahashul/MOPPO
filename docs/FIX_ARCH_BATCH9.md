# Batch 9: architect notes (cash and bank)

Read with `FIX_PLAN.md`. Where the two differ, follow this file. Checked against the code at `2f4bb3e`; batch 8 (set-off, refunds) is not built yet and must come first. Nothing here has been built or tested yet.

## Where the plan is wrong

1. **New companies are missed.** The migration only covers companies that exist today. Signup (`auth/actions.ts`) must create "Cash" and "Bank" too, through one shared function, inside its transaction.
2. **"All others to Bank" would catch set-offs.** Batch 8 comes first, so set-offs may already exist. They get no account.
3. **There is a second way to record a payment.** "Issue and take payment" on an invoice also calls `writePayment`. Put the account rule inside `writePayment` so both follow it.
4. **An opening date with a zero balance hides real money.** If the date defaults to today, all earlier payments vanish from the balance. Leave the date empty until the owner enters a balance. Empty means: start at 0, count everything, show "Opening balance not entered".
5. **A wrong account can't be corrected.** Payments can only be cancelled, which also takes them off their invoices. Add "Change account" on a payment: owner or admin, account only, written to history.
6. **"Staff may only pick a name" clashes with printing.** Staff print invoices, so they need the bank details of the one account marked "Show on invoice", and nothing else.

## Tables

- **`MoneyAccount`**: as in the plan, plus kind `CASH` or `BANK`. Name unique per company, ignoring case. At most one account per company has "Show on invoice" (partial unique index), and it must be a bank account.
- **`MoneyEntry`**: kind `IN`, `OUT` or `TRANSFER`; `accountId`; `toAccountId` for transfers only; amount above 0; date; category (not for transfers); note; request key; status; who cancelled it, when and why. A transfer is **one row**, so half a transfer can't exist. Database check: `toAccountId` is set only for a transfer and differs from `accountId`.
- **`Payment.accountId`**: optional. Fill old rows, cancelled ones too: `CASH` to Cash, `SET_OFF` to none, the rest to Bank. Leave it optional, because the old app may save a payment between the migration and the new release. The page shows "Payments with no account: n" if there are any, so money never goes missing quietly.

Both new tables go in `TENANT_MODELS` and in `company/wipe.ts`: entries, then payments, then accounts.

## Rules

- **Balance** is worked out, never stored: opening + receipts and money in − payments and money out ± transfers. Active rows only, dated on or after the opening date. The opening balance is the amount at the **start** of that day.
- **Direction decides, not the contact.** A refund to a customer is `PAID`, so it goes out without special code.
- **Set-off** never has an account. Every other new payment always has one. If none is sent, use the oldest active account of the right kind: cash for `CASH`, bank for the rest.
- **Retry safety:** `writePayment` compares the request with the first one. Add the account to that text only when one was sent, so older retries still match.
- **Dates** can't be in the future. A date before the opening date is allowed, with "Not counted, it is before the opening balance."
- **A balance below zero** is a warning, never a refusal. Entries are often typed late.
- **Archive, never delete.** The last active cash or bank account can't be archived. An archived account keeps its balance and history but leaves the picker.
- **Day book:** order by date, then time saved, then id. The first line is the balance brought forward from **before** the chosen range, or the running balance is wrong on page 2.

**Locks:** recording locks contact, documents, then the account `FOR SHARE`, then the number. Archiving locks the account row for update. Two people paying at once need no other lock.

## Access

New rules: `money.read` and `money.write`, owner and admin only; `money.pick`, any member, returns id, name and kind only. Account number, IFSC, balances and wages must not reach staff through history, search, dashboard or the payment view. In history, save only the last 4 digits of the account number.

## Tests that matter

Each of receipt, supplier payment, both refunds, transfer, expense and cancel moves the right account. A set-off moves none. Payment on the opening date counts, the day before does not. Issue-and-pay lands in the chosen account. Signup makes two accounts. The migration maps every mode. Page 2 of the day book continues the balance. Staff are refused on every money call. Company erase works with entries present.
