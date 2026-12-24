# Architect notes: fix batches 3, 4, 5 and 8

25 Dec 2026, against `74d22a3`. Read with `FIX_PLAN.md`. Where the two differ, follow this file. Nothing here has been built or tested yet.

## Where the plan is wrong

1. **`noteId` belongs in batch 3, not 8.** D8 needs it from the first credit note. Batch 3 ships it with the empty-able `paymentId` and the source check.
2. **"Due = total + debit − credit − payments" goes negative** when a paid invoice gets a return, and then counts the same credit twice. Use the rule under "One due function".
3. **The sale line holds no cost.** It is on the stock movement of the invoice's current version (`currentMovements` in the sales service). No saved cost there: keep it empty, never use today's cost.
4. **A note line can't point at a sale line's id.** An edit deletes and rewrites all sale lines, so one cancelled note would block or break every later edit. Store the line number plus a frozen copy of the line.
5. **30 November applies to credit notes only.** Section 34 sets no such date for debit notes. Don't block debit notes or supplier returns with it.
6. **`isRefund` alone lets a credit be refunded twice.** The refund must say which note or payment it used up (`refundId` below).
7. **"Already in my opening stock" is per line, not per bill.** One bill can mix counted and new items. Use `PurchaseLine.stockAlreadyCounted`; ask only for the lines that qualify.
8. **Credit limit sum:** subtract "Paid now", or a fully paid counter sale is refused. On an edit count only the increase, because dues already include the old total.
9. **Gap in D11:** a supplier's credit note can arrive dated in a closed month. Keep its true date, and store a separate GST month: that month, or the first open one if it is closed.

## Tables

| Table | Batch | Notes |
|---|---|---|
| `Note` | 3 | As planned, plus `contactId`. Supply type uses the sale enum (it has "none", for bills of supply). Exactly one of `saleId` / `purchaseId`, matching the kind. Unique per company: number, request key. Create the supplier credit note number, date and GST month here too; batch 4 fills them. |
| `NoteLine` | 3 | Original line number, item, frozen name, HSN, unit and rate, quantity, condition, taxable, taxes, unit cost. "Short" (batch 4) is a condition. |
| `PaymentAllocation` | 3, 5, 8 | **Source, exactly one:** `paymentId` or `noteId`. **Target, exactly one:** `saleId`, `purchaseId`, `openingDueId` (batch 5) or `refundId`, the refund payment (batch 8). |
| `OpeningDue` | 5 | As planned, plus version, request key, who and when. Amount above 0. |
| `Payment` | 8 | `isRefund`, `setOffId` (same value on both halves). |

**Line amounts.** Work from the stored invoice line, not a fresh price calculation. What is left on a line = line + debit notes − credit notes, for quantity, taxable and each tax separately. A return takes its share of what is left; the one that takes the last piece takes all the remaining paise. "No goods" lowers the value left, not the quantity left. Supplier bills follow the same rule, including typed tax; the bill's round-off goes with the return that empties the bill.

**Returnable to a supplier** = received − already returned. The bill line is never changed after receiving. Cost comes from the bill's stock-in movement; a line "already counted" has none, so work it out from the bill, and still take the stock out.

## One due function

Extend `src/backend/modules/payments/due.ts`; do not start a second file. A note is a **source of money, like a payment**:

- Issuing a credit note or supplier return writes an allocation from the note to its own invoice or bill, for the smaller of the note total and what is due.
- **Due = total + active debit notes − all active allocations.** It is never below 0.
- **Unused credit** = source total − its active allocations, for notes and payments alike. `onAccountOf` returns both.
- If a payment is taken off later, the invoice owes again. Credit already used elsewhere is not touched.

Callers to move over, all in the batch that adds the row type:

- **Payments:** `paidOn` splits into paid and credited. `openSource` adds debit notes, then opening dues.
- **Sales and purchases:** view, list state, and the edit and cancel checks. These join `Payment` today, so a note would be invisible to them.
- **Reports:** ageing. The statement has its own SQL: add notes, opening dues, refunds and set-offs as lines. A customer refund is money out but belongs on the **receivable** side.
- **Dashboard:** overdue includes opening dues, but its link opens the invoice list, which can't show them. Return the row kind, and show "N old balances" with a link above that list.

One test must hold after every step, as of today: statement closing = open dues − unused credit = ageing net, per contact and side.

## Locks

One order everywhere: **contact → sales → bills → opening dues → note → payment → units and items → number.** Within a step, id order.

- **Notes:** lock contact (share), then the invoice or bill, then check what is left. That row makes two returns, a payment, an edit and a cancel take turns.
- **Credit limit:** `FOR NO KEY UPDATE` on the contact, when a limit is set. Today issue and edit lock the sale first and payments lock the contact first. That is safe only while both contact locks are shared. Issue and edit must read the contact id, lock the contact, lock the sale, then re-check the contact and version. An edit that changes the customer locks both.
- **Use credit and refund:** lock the source note or payment before reading what is unused.
- **Set-off:** take the locks once for both halves, then write both.

**Cancel rules**

- A credit note or supplier return: refused while its credit is used on another document or refunded. Its own allocation comes off by itself.
- A "Good" return: refused if the goods are already sold again.
- A debit note: refused if the invoice would end up overpaid.
- One half of a set-off, or one of its allocations: refused. Only the pair can go.

## Migration risks

- **Order:** one migration per batch. `SET_OFF` goes in its own file before batch 8's, because Postgres can't use a new enum value in the transaction that adds it.
- **Loosening, not only adding:** `paymentId` becomes optional and `PaymentAllocation_one_document` is replaced by a source check and a target check, widened again in 5 and 8. Existing rows already pass. Drop and add in the same file, with the usual 5 second lock timeout.
- **No code rollback after first use.** Old code misreads allocations with no payment. Deploy the migration first, then the code; after that fix forward.
- **Prisma does not see hand-written checks.** Test each one with a bad row.
- **Indexes:** each new allocation column; notes by sale, by purchase, and by company, contact and date; opening dues by company and contact.
- **Company erase and tenancy:** add `Note`, `NoteLine`, `OpeningDue` to `TENANT_MODELS` and `company/wipe.ts`. Erase order: allocations, note lines, notes, opening dues, payments, then as now. Deleting a contact or item must also count these rows.
- **Stock:** `RETURN_IN` and `RETURN_OUT` exist already. Give notes their own reference type and one key per note line. The gross profit card then ignores returns until batch 11, so its figure is too high until then; say so on the card.

## Access

Staff read customer notes, without unit cost, and may put customer credit on another invoice, as they can with a payment today. Supplier returns, payable opening dues, refunds and set-off are owner or admin only, checked in the service.
