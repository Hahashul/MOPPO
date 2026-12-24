# T10 Payments - build plan

Status: built. Written 19 Dec 2026, on top of T07 (purchase bills) and T09 (sales, built).

Binding: `PROJECT_BRIEF.md` (T10; D3: manual entry only, no UPI, bank or card integration), `ARCHITECTURE.md` (sections 1, 4, 5, 6, 6a, 7), `T06_PLAN.md` (stock is not touched by payments), `T07_PLAN.md` (purchase bills) and `T09_PLAN.md` (sales, numbering, cancel and edit rules).

## Superseded (24 Dec 2026)

Built. Where the text below differs, this list wins.

**Built differently:**
- A payment cannot be dated before the invoice or bill it settles (`DATE_BEFORE_DOCUMENT`). This replaces open back-dating (question 8) and "Allowed" in section 8.
- Taking a payment off an invoice or bill needs a reason, 3 to 200 characters (4.3).
- A retry with the same request id but different values is refused (`KEY_REUSED`).
- Added: an invoice can be issued and paid in one step (T09).

**Owner decision, not built yet:**
- **Paid-invoice lock:** any payment applied to an invoice, partial or full, blocks archive, delete and cancel; editing is blocked only when the invoice is fully paid; removing payments lifts the lock. Only the edit block on fully paid invoices is unbuilt. `AMEND_BELOW_PAID` (4.6) stays for part-paid ones, and cancelling is already refused (`HAS_PAYMENTS`).

## Open questions (answer these first)

Plain words. The owner decides. No accountant is available for this round, so each default is the safe choice and can be changed later.

| # | Question | Default (owner can change) |
|---|---|---|
| 1 | **Numbers for payments.** Should each money-in and money-out entry get a number, like invoices? | **Yes.** `RCT/2026-27/0001` for money in, `PMT/2026-27/0001` for money out. Restarts 1 April, no gaps. A refused entry takes no number. |
| 2 | **Paying more than is owed.** | **Allowed.** The extra is kept "on account" for that contact and used later by hand. Nothing is refused for overpaying. |
| 3 | **Which invoice a payment settles.** | **You pick the invoices.** Moppo never matches automatically. Oldest invoices are listed first. |
| 4 | **A mistake on a saved payment.** | **Cancel with a reason, then enter it again.** No editing in V1. Keeps the record simple. |
| 5 | **Cancelling a sale or bill that has payments.** | **Refused** until the payment is taken off it. This changes the T09 edge case, which allowed cancel after payment (T09 section 8). Owner decides. |
| 6 | **Payment modes.** | **Cash, Bank transfer (NEFT, RTGS, IMPS), UPI, Cheque, Other.** Plus a free reference box (cheque number, bank reference). No bank or UPI link (D3). |
| 7 | **Who records and cancels.** | **Any member records and allocates. Only OWNER or ADMIN cancels a payment**, as for cancelling a sale. |
| 8 | **Payment dates.** | **No future dates.** Back-dating is allowed. No locked periods in V1. |

## 0. Decisions on record

- Manual entry only. No UPI, bank, card or payment gateway (D3).
- A payment never changes stock or an invoice or bill total. GST is on the invoice (T07, T09). A payment creates no tax.
- Money is INR with two decimals, never float (`src/backend/lib/money.ts`).
- Receipts are for sales (customers). Money out is for purchase bills (suppliers). A receipt cannot settle a bill, and the reverse.
- Amounts due are worked out from the payment and allocation rows, never typed in.
- Nothing is deleted. Cancelled payments and removed allocations stay in the table and the audit log.

## 1. Scope

- **In V1:** record a receipt or a payment; allocate it to one or more open invoices or bills (part payments included); remove an allocation; cancel a payment with a reason; list payments (Received and Paid); "Paid" and "Due" on the sale and bill views; balance per contact; audit.
- **Not in V1 (skipped on purpose):** bank statement import; automatic matching; reminders; interest or late fees; TDS; multi-currency; payment links or gateways; cheque clearing status (a bounced cheque is a cancel with a reason); payment receipt PDF; editing a saved payment; automatic oldest-first allocation; reports (T11); dashboard figures (T13).

## 2. Vocabulary

- **Receipt:** money in from a customer. Direction `RECEIVED`.
- **Payment:** money out to a supplier. Direction `PAID`. The screens say "Received" and "Paid".
- **Allocation:** one slice of a payment that settles one invoice or bill.
- **On account:** money received or paid that is not allocated yet.
- **Due:** the invoice or bill total minus its active allocations.
- **Balance:** for a customer, total due on invoices minus on-account receipts. For a supplier, total due on bills minus on-account payments. A negative balance shows as "On account".

## 3. Data model (migration M5)

M5 is written and applied to the Neon test branch first. Live is touched only when the owner says so, in the order used for M3 and M4: test branch, restore branch, live, then push.

**`Payment`**

| Field | Note |
|---|---|
| `id`, `companyId` | cuid; company scoped (tenant model). |
| `direction` | `RECEIVED` \| `PAID`. |
| `status` | `ACTIVE` \| `CANCELLED`. |
| `number` | Set on save, unique per company (question 1). |
| `contactId` → Contact (Restrict) | Customer for `RECEIVED`, supplier for `PAID`. |
| `contactName` | Snapshot, frozen on save. |
| `amount` | Decimal(14,2), > 0. |
| `mode` | Enum from question 6. |
| `reference` | Optional, up to 60 characters. |
| `paidOn` | Date; not in the future (question 8). |
| `note` | Optional, up to 500 characters. |
| `requestKey` | `PAY_NEW:<requestId>`, unique per company. |
| `cancelledAt`, `cancelledById`, `cancelReason` | Set on cancel. |
| `version` | +1 on every change. |
| `createdById`, `source`, `agentId`, `createdAt`, `updatedAt` | As T06. |

**`PaymentAllocation`** (cascade from Payment)

| Field | Note |
|---|---|
| `companyId`, `paymentId` | As the other child tables. |
| `saleId` → Sale (Restrict), or `purchaseId` → Purchase (Restrict) | Exactly one is set. |
| `amount` | Decimal(14,2), > 0. |
| `createdById`, `createdAt` | |
| `removedAt`, `removedById` | Set when the slice is taken off. Rows are never deleted. |

**Database rules (M5):** CHECK amount > 0 on both tables; CHECK that exactly one of `saleId` and `purchaseId` is set; CHECK that a cancelled payment has `cancelledAt`; unique (`companyId`, `number`); unique (`companyId`, `requestKey`); indexes on (`companyId`, `direction`, `paidOn`), (`companyId`, `contactId`), and on allocation (`companyId`, `saleId`) and (`companyId`, `purchaseId`).

**Shared changes:**
- `NumberSequence` docTypes `RECEIPT` and `PAYMENT` (no table change).
- `TENANT_MODELS` gains `Payment` and `PaymentAllocation`.
- Delete guard: a contact with any payment cannot be permanently deleted (ARCHITECTURE 6a).
- Audit actions: `RECORD`, `ALLOCATE`, `UNALLOCATE`, `CANCEL`.

## 4. Rules

### 4.1 Recording
- Contact must exist. Archived contacts can still settle an open invoice or bill, so their old dues can be collected (edge cases).
- Amount must be > 0 with at most two decimals (`AMOUNT_INVALID`).
- Mode must be in the list (`MODE_INVALID`). Reference is optional.
- Date must not be after today (`DATE_IN_FUTURE`).
- Direction must match the contact: a receipt needs a customer, a payment needs a supplier (`WRONG_DIRECTION`).
- Allocations may be given in the same save. The same rules apply, in one transaction.

### 4.2 Allocating
- A receipt settles only an issued, not cancelled sale. A payment settles only a received, not cancelled bill. Otherwise `NOT_OPEN`.
- The document must belong to the payment's contact (`WRONG_CONTACT`).
- Allocation amount > 0, and no more than the due on that document (`OVER_DUE`, naming the document and its due amount).
- The active allocations of one payment cannot add up to more than the payment (`ALLOCATION_EXCEEDS_PAYMENT`).
- What is left stays on account. Nothing is allocated automatically.
- The same document twice on one payment is refused (`DUPLICATE_LINE`).

### 4.3 Removing an allocation
- Allowed while the payment is `ACTIVE`, by any member. The row is marked removed (`removedAt`, `removedById`), not deleted. Due goes up again.
- Audit `UNALLOCATE` with the amount and the document.

### 4.4 Cancelling a payment (OWNER or ADMIN)
- Reason required, 3 to 200 characters (`REASON_REQUIRED`). Already cancelled: `ALREADY_CANCELLED`.
- Status `CANCELLED`, all active allocations marked removed, in one transaction. Number kept.
- No stock and no GST effect.
- Audit `CANCEL` with the reason and the allocations removed.

### 4.5 Balances (derived, never stored)
- Due on a document = total minus active allocations.
- Customer balance = total due on issued sales minus active on-account receipts.
- Supplier balance = total due on received bills minus active on-account payments.
- One service function computes every balance, used by the list, the contact page and the sale and bill views.

### 4.6 Changes to sales and bills (T09, T07)
- **Cancel a sale or bill with active allocations:** refused, `HAS_PAYMENTS`, naming the payments. Owner decides (question 5).
- **Edit an issued invoice (T09 4.6) so its total falls below what is paid:** refused, `AMEND_BELOW_PAID`, showing the paid amount. Nothing changes.

## 5. Concurrency and idempotency

- Lock order: contact `FOR SHARE`, then the sale or bill rows `FOR UPDATE` in id order, then the payment row, then the number sequence last. The same order is used by sale cancel and amend (T09), so no two paths can deadlock.
- `requestKey` `PAY_NEW:<requestId>`: a double click records one payment.
- Two people allocating the last due of one invoice: the second waits on the invoice row and gets `OVER_DUE` with the new due.
- Edits use `version`; a mismatch returns `STALE`.
- Deadlock, serialization failure or timeout returns `RETRY` (T06). The whole transaction rolls back, including the number.

## 6. Service API

Every function takes `ctx` (company, user, source, agent), Zod-checked input, and `dryRun` where it writes. Results are `{ ok, data }` or `{ ok: false, error: { code, message, field?, details? } }`.

- `recordPayment` (needs `requestId`; allocations optional), `allocatePayment` (needs `version`), `removeAllocation` (needs `version`), `cancelPayment` (needs `version` and `reason`), `listPayments`, `getPayment`, `listOpenDocuments` (open invoices or bills for a contact), `contactBalance`.
- `recordPayment`, `allocatePayment`, `removeAllocation` and `cancelPayment` accept `dryRun`.
- Error codes: `AMOUNT_INVALID`, `MODE_INVALID`, `DATE_IN_FUTURE`, `WRONG_DIRECTION`, `WRONG_CONTACT`, `NOT_OPEN`, `OVER_DUE`, `ALLOCATION_EXCEEDS_PAYMENT`, `DUPLICATE_LINE`, `REASON_REQUIRED`, `ALREADY_CANCELLED`, `HAS_PAYMENTS`, `AMEND_BELOW_PAID`, `STALE`, `CONTACT_NOT_FOUND`, `PAYMENT_NOT_FOUND`. Reuse `RETRY`.
- `authorize` (`src/backend/lib/authorize.ts`): `payment.read`, `payment.record` and `payment.allocate` open to any member; `payment.cancel` needs OWNER or ADMIN. Checked in the service.
- Audit rows in the same transaction. A dry run writes none.
- Every id resolves through `db(ctx.companyId)`. Another company's contact or invoice is "not found".

## 7. Screens

Under a new **Money** group in the sidebar (owner to confirm the name). Each screen follows `UI_HANDOFF.md`: accent colour only on the active tab and the primary button; amounts in INR with Indian digit grouping (`1,20,000.00`), the same formatter as T09.

**Dark and light:** every screen uses the theme tokens, so both modes follow from the same layout. **360 px:** no horizontal scroll; tables become stacked cards (contact and amount on the first line, date and mode on the second).

1. **`/payments`**: list with tabs Received and Paid, search, period (this financial year by default).

   ```
   Payments     [Received] [Paid]              [+ Record]
   Search ____________     Period [This FY v]
   Date     No.              Contact        Amount   Left
   19 Dec   RCT/2026-27/0002 Buyer A      12,000.00   0.00
   18 Dec   RCT/2026-27/0001 Buyer B       5,000.00   5,000.00 on account
   ```

   Empty state: "No receipts yet. Record money when a customer pays you."

2. **`/payments/new?direction=received|paid`**: contact (searchable; shows the current balance), amount, date, mode, reference, note. Below: open invoices or bills, oldest first, each with a "Settle" amount box. A side card shows: amount, allocated, on account. Save is disabled while allocated is more than amount, with the reason beside it.

   ```
   Record receipt
   Customer [Buyer A v]   Balance 8,000.00 due
   Amount [12,000.00]  Date [19 Dec]  Mode [Bank transfer v]  Ref [UTR...]
   Open invoices            Due      Settle
   INV/2026-27/0003         8,000.00 [ 8,000.00 ]
   INV/2026-27/0005        10,000.00 [ 4,000.00 ]
   Allocated 12,000.00 of 12,000.00   On account 0.00      [Save]
   ```

3. **`/payments/[id]`**: header with number, status and direction; details; allocations (document, amount, removed or active); buttons `Remove allocation` (any member), `Cancel payment` (OWNER or ADMIN, reason dialog; hidden for staff). Cancelled payments show a CANCELLED mark and the reason.

4. **Contact page (T03):** a "Balance" card: open invoices or bills, on account, net balance, and buttons `Record receipt` or `Record payment` by contact type.

5. **Sale and bill views (T09, T07):** "Paid" and "Due" beside the total; a Payments section listing the allocations; `Record receipt` or `Record payment` as the link.

## 8. Edge cases

| Case | Behaviour |
|---|---|
| Overpaid | Extra kept on account; shown on the contact balance. |
| Part payment | Due shows the remainder; invoice stays issued. |
| Cheque bounced | Cancel the payment with a reason; allocations are removed; invoice due again. |
| Wrong contact picked | Cancel and enter again. |
| Contact archived with dues | Archive allowed with a warning; dues still collectable. |
| Payment dated before the invoice | Allowed. |
| Amount with three decimals, zero or negative | Refused, `AMOUNT_INVALID`. |
| Same invoice twice on one payment | Refused, `DUPLICATE_LINE`. |
| Two people settle the same invoice | Second gets `OVER_DUE` with the new due. |
| Edit of an invoice drops its total below what is paid | Refused, `AMEND_BELOW_PAID`. |
| Cancel an invoice with payments | Refused, `HAS_PAYMENTS`, until the payment is removed from it. |

## 9. Tests

Each DB test ends with `checkBalances` showing no mismatches.

- **Unit (`npm test`):** amount rules (zero, negative, three decimals); due and balance maths for customers and suppliers; on-account sign; mode list; `PAY_NEW:` key builder; Zod rules (no future date, wrong direction).
- **Database (`npm run test:db`):**
  - a part payment reduces due by the allocation and leaves the invoice issued;
  - overpayment kept on account, then settled later by allocation;
  - `OVER_DUE`, `WRONG_CONTACT`, `WRONG_DIRECTION` and `NOT_OPEN` each refuse with nothing written;
  - removing an allocation restores the due; a removed row is kept, not deleted;
  - cancelling a payment removes its allocations and keeps the number;
  - cancelling a sale or bill with payments is refused (`HAS_PAYMENTS`); amending below paid is refused (`AMEND_BELOW_PAID`);
  - a retried save replays; two parallel settlements of the last due: one succeeds, one `OVER_DUE`;
  - numbers have no gaps; a refused save leaves the sequence unchanged;
  - `dryRun` writes nothing;
  - company B cannot read, allocate or cancel company A's payments;
  - a contact with payments cannot be permanently deleted;
  - audit rows for record, allocate, remove, cancel;
  - M5 on the Neon test branch with existing items, sales, bills and stock: applies cleanly, existing rows unchanged, `npm run test:db` and `stock:check` pass.
- **End-to-end (required for T10, browser, test branch):**
  1. Record a part receipt against an invoice: the invoice shows Due = remainder; the customer balance drops by the amount.
  2. Record a receipt larger than the invoice: On account shows the extra; allocate it to a new invoice later.
  3. Record a full payment to a supplier against a bill: the bill shows Due 0.
  4. One receipt split across two invoices: both show the right due.
  5. Remove an allocation: the due returns.
  6. Owner cancels a receipt with a reason: allocations gone; staff sees no cancel action.
  7. Staff records and allocates a payment; cannot cancel it.
  8. Allocating more than the due: refused, message names the due.
  9. Cancelling an invoice that has payments: refused, message names the payment.
  10. A receipt against a supplier: refused, wrong direction.
  11. Payments list and contact balance card at 375 wide: no horizontal scroll; the numbers match the list.
- **Screen tests:** the side card and Save state match the service; needs the component test setup the repo does not have yet (same gap as T09).

## 10. Tasks, in order

Each task is one commit. Nothing is pushed until the owner approves.

- **S0 Approval.** Owner answers the eight questions (defaults accepted or changed).
- **S1 Automatic tests first.** Needs `npm run check` and the browser smoke tests (as T09 S1).
- **S2 Migration M5.** Payment and PaymentAllocation tables, CHECKs, indexes, number docTypes, delete guard. Test branch first, then the restore branch.
- **S3 Payment service and actions.** Record, allocate, remove, cancel, reads, balances; unit and DB tests.
- **S4 Guards and audit.** Cancel and amend checks on sales and bills (4.6); contact delete guard; audit actions.
- **F1 Payments screens.** List, new, detail.
- **F2 Balance and links.** Contact balance card; Paid and Due on sale and bill views.
- **Tester.** `npm run check`, e2e flows 1 to 11 in section 9, 375 px check, dark and light.
- **Security.** Company isolation on every read and write, lock order, no delete path, errors without database detail, `dryRun` never writes, no payment integration.

## 11. Acceptance

- Every test in section 9 passes; counts and exit codes reported.
- `npm run stock:check` reports 0 mismatches on the test branch after the QA run (payments do not touch stock, so this proves it).
- Balances on the list, contact page and sale or bill views match, checked by a test, to the paisa.
- Screens follow `UI_HANDOFF.md` at 1440 px and 375 px, in dark and light.
- `npx tsc --noEmit` and `npx eslint src` exit 0.

## 12. Effort estimate

| Task | Days |
|---|---|
| S0 approval (owner time) | 0.5 |
| S2 M5 on test branch | 0.5 |
| S3 service, actions, tests | 2.5 |
| S4 guards, audit, T09 and T07 checks | 1 |
| F1 list, new, detail | 2 |
| F2 balance card and links | 0.5 |
| E2E flows 1 to 11 and 375 px check | 1 |
| Security fixes buffer | 0.5 |
| **Total** | **about 8 working days (1.5 to 2 weeks)** |

Assumes S1 is done and T09 is on main. Range about plus or minus 30 percent.

## 13. Risks

1. **Money handling rules.** On-account and cheque handling must be confirmed by an accountant before the pilot (questions 2, 4, 6). No accountant is available now; the defaults are conservative.
2. **Changed T09 rule.** Question 5 reverses the T09 edge case "cancel after payment". The owner must accept it in writing.
3. **Mistakes.** No payment edit in V1; a wrong amount means cancel and re-enter. The audit log keeps both.
4. **Numbers.** Receipt and payment numbers cannot be reused. Settle question 1 before the first real entry.
5. **Shared database.** M5 must reach live before any code reads it, the same as M4.
6. **Balance mismatch.** The list and the contact page could disagree if formulas drift. One service function computes all balances; a test checks them.
7. **Scope pressure.** Bank import, reminders and receipt PDFs are the most likely requests after pilot. They are out of V1 on purpose.

## 14. Done means

The owner answers the eight questions (or accepts the defaults), and the work starts at S0 without more questions. Every flow in section 9 has an e2e test that passes on the test branch.

**Skipped and not checked (ponytail):** no bank or UPI link, no reminders, no PDF for receipts, no auto-matching. Not checked here: the current T03 contact page layout and the T09 sidebar group name; both need a look at S0.
