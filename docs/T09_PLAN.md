# T09 Sales with GST - build plan

Status: approved by the owner (19 Dec 2026): all defaults in the questions below, question 7 changed (editing an issued invoice, section 4.6). Build starts at S0 after the automatic tests exist. The schema change (migration M4, section 3) is written and tested on the Neon test branch first; it is applied to the live database only when the owner says so.

Binding: `PROJECT_BRIEF.md` (T09: per-item tax rate, HSN from item, one price per item, invoice PDF; D1 invoice format; D5 India and INR), `ARCHITECTURE.md` (sections 1, 4, 5, 6, 7), `T07_PLAN.md` (GST helper, numbering, cancel by reversal) and `T08_PLAN.md` (the format this plan follows).

## Superseded (24 Dec 2026)

Built. Where the text below differs, this list wins.

**Built differently:**
- Editing an issued invoice (question 7, 4.6): any member may change quantities, lines and the note. Only OWNER/ADMIN may change the customer, or set a price or GST rate that is not already on the invoice or the item. Only OWNER/ADMIN may invoice a line at price 0.
- `supplyType` is `INTRA` | `INTER` | `NONE`, not `SAME_STATE` | `OTHER_STATE` | `NONE`.
- A line's GST rate must be in `GST_SLABS` (`sales/schema.ts`), not any rate from 0 to 100.
- Staff may date an invoice today or earlier, within the current financial year. OWNER/ADMIN may use other dates.
- A retry with the same request id but different values is refused (`KEY_REUSED`).
- Added: issue and take payment in one step, and a "Walk-in customer" for counter sales.
- Cancelling an invoice with payments is refused (`HAS_PAYMENTS`, T10), not allowed as section 8 says.
- A blank HSN is allowed on issue, but the warning from question 5 was not found in the code.

**Owner decisions, not built yet:**
- **Prefix:** the invoice number prefix is at most 3 characters. GST Rule 46 allows 16 characters in the whole number, and `INV/2026-27/0001` is exactly 16. Settings and `prefixOf` still accept 8; a longer prefix already saved must be shortened. Number 10,000 in one year would make 17 characters.
- **Paid-invoice lock:** any payment applied to an invoice, partial or full, blocks archive, delete and cancel; editing is blocked only when the invoice is fully paid; removing payments lifts the lock. 4.6 still applies to unpaid and part-paid invoices. Only the edit block is unbuilt; cancelling with a payment is already refused.
- **Due date:** optional on an invoice. With no due date, an invoice is overdue when unpaid 30 days after the invoice date. Build before T13.

The accountant confirms these in `ACCOUNTANT_CHECKLIST.md`.

## Open questions (answer these first)

Owner decision (19 Dec 2026): questions 1 to 6 and 8 approved as the defaults below; question 7 changed. The accountant confirms items 1, 2, 3, 4, 5, 6 and the edit rule (section 4.6) before real use.

| # | Question | Decision |
|---|---|---|
| 1 | **Invoice number.** D1 says `INV-2026-0001`, with a yearly reset. The T07 rule is `PUR/2026-27/0001`, restarting 1 April, and says sales follow the same rule. Which? | **Approved: default.** Company prefix, then the financial year and April reset: `<PREFIX>/2026-27/0001`. The prefix is set in company settings. Accountant to confirm. |
| 2 | **Invoice PDF in V1.** The brief says V1 (added 8 Dec). The UI backlog says V2, and says a clean print page ("Save as PDF") is enough for the pilot. Which? | **Approved: default.** A print-ready page with browser "Save as PDF" in V1. A generated PDF file later. Owner to fix the backlog line. |
| 3 | **Cancelling an issued invoice.** Is cancel-with-reversal enough, or does the accountant want a credit note first? | **Approved: default.** Cancel with a reason (OWNER/ADMIN), number kept, stock reversed. Credit notes are V2. Accountant to confirm. |
| 4 | **Buyer details.** Is the buyer's state required? Is a buyer GSTIN required? | **Approved: default.** Buyer state is required on every invoice (it decides CGST+SGST or IGST). Buyer GSTIN optional (a consumer sale has none). Accountant to confirm. |
| 5 | **HSN on the invoice.** Blank HSN allowed? | **Approved: default.** HSN is copied from the item. A blank HSN is allowed with a warning on issue. HSN is a hint, not checked (owner decision, T05). Accountant to confirm the threshold rules. |
| 6 | **Round-off on the invoice total.** | **Approved: default.** No round-off. Totals are exact to the paisa, unlike the purchase bill (T07). Accountant to confirm. |
| 7 | **Prices, discounts and edits.** Can staff change a line price? Are line discounts in V1? Can an issued invoice be edited? | **Approved: default, changed.** One sale price per item, copied to the line. A draft line price may be changed by any member and is audited. No discounts and no customer-group pricing in V1 (brief section 4). **Changed:** any member may edit an issued invoice (section 4.6), with a reason and a full audit row. |
| 8 | **Credit limit.** The contact has a credit limit (T03). What happens when a sale goes over it? | **Approved: default.** Warn on the sale screen; do not block. Owner can change this later. |

## 0. Decisions already on record

- Each invoice line has a tax rate copied from the item and editable (D1). HSN comes from the item (T05).
- Same state: CGST and SGST, each half the rate. Other state: IGST. The helper `src/backend/lib/gst.ts` (`supplyTypeFor`, `lineTax`, `chargesGst`) is reused unchanged (T07).
- Company registration: REGULAR charges GST. COMPOSITION and UNREGISTERED issue a bill of supply: no GST is charged and the statement is printed (T07 table, section 8).
- Numbers are taken on issue, not on draft; drafts and discarded drafts have no number (T07 rule 4, T08 rule 5).
- Going below zero stock is refused everywhere, including sales (T06 Q1).
- Cancel is by reversal with an OWNER/ADMIN role. Nothing is deleted (T06, T07). The one edit allowed is amending an issued invoice (section 4.6), owner decision 19 Dec 2026.
- Sales must add the permanent-delete guards: an item or contact with a sale is refused (ARCHITECTURE 6a).

## 1. Scope

- **In V1:** sales drafts, issue (with stock out), edit an issued invoice (any member, reason and audit), cancel an issued invoice (reversal), discard a draft, invoice list, invoice view, print-ready invoice page.
- **Not in V1:** payments and receivables (T10), discounts, credit notes, e-invoicing or e-way bills, customer-group pricing, multiple price lists, recurring invoices, reports (T11), dashboard figures (T13).
- **Stock:** sales post through `postMovements`, the same path as T06 to T08. No new way to change stock.

## 2. Vocabulary

- **Invoice:** a sale document, a tax invoice when the company is Regular, a bill of supply otherwise.
- **Line:** one item, quantity, price, tax rate and tax amounts.
- **Issue:** make the invoice final: number, stock out, status ISSUED.
- **Cancel:** undo an issued invoice by reversal. The number stays and is marked CANCELLED.

## 3. Data model (migration M4)

M4 is written and applied to the Neon test branch first (holding items, purchases, production and stock). Live is untouched until the owner says so.

**`Sale`**

| Field | Note |
|---|---|
| `id`, `companyId` | cuid; company scoped (tenant model). |
| `status` | `DRAFT` \| `ISSUED` \| `CANCELLED`. |
| `number` | Set on issue, unique per company, null before (several nulls allowed). |
| `contactId` → Contact (Restrict) | Buyer. Must not be archived when issued. |
| `buyerName`, `buyerGstin?`, `buyerStateCode` | Snapshots, frozen on issue. |
| `companyStateCode`, `companyGstRegistration` | Snapshots, frozen on issue. |
| `supplyType` | `SAME_STATE` \| `OTHER_STATE` \| `NONE` (bill of supply). |
| `invoiceDate` | Date; the number's year decides the financial year. |
| `subtotal`, `cgst`, `sgst`, `igst`, `total` | Decimal(14,2), computed only by the service. |
| `requestKey` | `SALE_NEW:<requestId>`, unique per company. |
| `issuedAt`, `issuedById`, `cancelledAt`, `cancelledById`, `cancelReason?` | |
| `note?` | Up to 500 characters. |
| `version` | +1 on every change. |
| `amendCount` | Int, default 0. +1 on every amendment; it is the current generation number used in stock keys. |
| `amendedAt`, `amendedById`, `amendReason?` | Set by the latest amendment; null if never amended. Drive the "Amended" mark. |
| `createdById`, `source`, `agentId`, `createdAt`, `updatedAt` | As T06. |

**`SaleLine`** (cascade from Sale)

| Field | Note |
|---|---|
| `companyId` | As on `PurchaseLine`. |
| `lineNo` | Unique per sale. |
| `itemId` → Item (Restrict), `itemName`, `hsn?`, `unitName` | Snapshots, frozen on issue. |
| `quantity` | Decimal(14,3), > 0, whole when the unit says so. |
| `unitPrice` | Decimal(14,2), >= 0. |
| `taxRate` | Decimal(5,2), 0 to 100. |
| `taxableAmount`, `cgst`, `sgst`, `igst`, `lineTotal` | Decimal(14,2), computed by the service. |

**Database rules (M4, as M2 and M3):** CHECK quantity > 0; CHECK unitPrice >= 0; CHECK taxRate between 0 and 100; CHECK that an ISSUED sale has `number`, `issuedAt`, `invoiceDate`; unique (`companyId`, `number`); unique (`companyId`, `requestKey`); unique (`saleId`, `lineNo`); indexes on (`companyId`, `status`, `invoiceDate`), (`companyId`, `contactId`) and `SaleLine.itemId` (for the delete guard and "where used").

**Shared changes:**
- `NumberSequence` docType `SALE` (no table change).
- Stock enum gains `REF.SALE` and `REF.SALE_CANCEL`.
- `TENANT_MODELS` gains `Sale` and `SaleLine`.
- `deleteItem` and `deleteContact` refuse anything used on a sale line (the FK Restrict is the backup).
- Company profile fields needed for the print page: legal name, GSTIN, address, state, PAN and invoice footer. Check which already exist before M4 is written (T07 said invoice footer, bank details, logo and PAN come with T09). Logo is out of V1 by default.

## 4. Rules

### 4.1 Drafts
- Contact must exist, be active, and be a buyer (not archived).
- Each line: item must exist and be active, and its item type must have `canSell` on (else `NOT_SELLABLE`).
- Quantity > 0; whole when the unit says so (`WHOLE_NUMBER_REQUIRED`). Max 100 lines.
- Price and tax rate copied from the item when the line is added; editable on the draft (question 7).
- Totals recalculate on every save. The screen shows the split live.

### 4.2 Tax
- Taxable amount per line = `round2(quantity x unitPrice)`, half-up (`src/backend/lib/money.ts`), never float.
- REGULAR company: same state (`stateCode` of company and buyer equal): `cgst = sgst = round2(taxable x rate / 2 / 100)`. Other state: `igst = round2(taxable x rate / 100)`.
- COMPOSITION or UNREGISTERED company: `supplyType = NONE`, all tax zero, the bill-of-supply statement is printed. The line still shows the taxable amount.
- Buyer state is required for a REGULAR company's invoice (question 4).
- Totals are sums of line values; no round-off (question 6).

### 4.3 Issue
- Only a DRAFT can be issued; an issued or cancelled sale returns `ALREADY_ISSUED` or `NOT_DRAFT` and changes nothing.
- Stock: each line whose item type has `tracksStock` posts a `SALE_OUT` movement (negative). Services (no stock) post nothing.
- Shortage: the whole invoice is refused with `INSUFFICIENT_STOCK` and `details` listing every short item, not only the first. Nothing is posted; no number is used.
- Keys: `SALE:<saleId>:<lineNo>`. A retry replays the first result.
- Number: taken last, `takeNumber` with docType `SALE`, the FY period (April reset) and the company prefix (question 1).
- Snapshots (buyer, company state, registration, item names, HSN, unit names) are frozen. An issued invoice changes only by an amendment (4.6).

### 4.4 Cancel (OWNER/ADMIN)
- Only an ISSUED invoice can be cancelled (`NOT_ISSUED` otherwise). Reason required, 3 to 200 characters (`REASON_REQUIRED`).
- Post the opposite of each movement of the current generation (section 4.6 defines it) in one `postMovements` call: refType `SALE_CANCEL`, keys `SALE_CANCEL:<saleId>:<amendCount>:<lineNo>`, `reversing: true` (as T07 cancel, so an item archived since is still reversed). An invoice never amended has generation 0.
- Status CANCELLED; number kept. A cancelled invoice is never deleted, and its number is never reused.
- Cancelling never fails for stock reasons: goods coming back in cannot short anything.

### 4.5 Discard a draft
- Any member. Status CANCELLED, no stock, no number, audit action `DISCARD`.

### 4.6 Edit an issued invoice (any member, owner decision 19 Dec 2026)

- **States.** `ISSUED` (never amended) → `ISSUED`, amended (`amendCount` > 0) → may be amended again. `CANCELLED` cannot be amended. The number and invoice date never change.
- **Who.** Any member (`sale.amend`).
- **What can change.** Buyer, lines (add, remove, item, quantity, price, tax rate) and the note. Every change is shown before saving as a summary: totals before and after, and the stock effect.
- **Reason.** Required, 3 to 200 characters. No change = refused (`NO_CHANGE`); nothing is written and the version does not move.
- **Recalculate.** The service re-runs the whole tax calculation (4.2) with the new buyer state, and the company snapshot taken at issue. CGST/SGST and IGST are re-split; totals are recomputed.
- **Stock, one transaction.** Lock order as in section 5. The current generation is the set of stock lines posted for this sale at `amendCount` (generation 0: `SALE` lines; generation n: `SALE_AMEND` lines with that amendment number).
  1. Post the reverse of every current-generation line in one `postMovements` call, reversals first: refType `SALE_AMEND_REVERSE`, `reversing: true`, key `SALE_AMEND_REVERSE:<saleId>:<newAmendNo>:<oldLineNo>`.
  2. Then post the new SALE_OUT lines for the new lines (refType `SALE_AMEND`, key `SALE_AMEND:<saleId>:<newAmendNo>:<lineNo>`), in the same call.
  3. Running balance is checked in order, so reversals go first. If any item would go below zero, the whole amendment is refused with `INSUFFICIENT_STOCK` listing **every** short item (the service computes the net per item before posting). Nothing is posted; the invoice is unchanged.
- **Save.** Same transaction: lines and totals replaced, `version + 1`, `amendCount + 1`, `amendedAt`, `amendedById`, `amendReason`. Number unchanged; no number is taken.
- **Audit.** One row, action `AMEND`, with the full before and after snapshot (buyer, lines, totals, supply type), the stock lines posted, the reason, who (`createdById` and source/agent). Written in the same transaction. A dry run writes none.
- **Concurrency.** The version must match (`STALE`). Two people amending: the second gets `STALE` and reloads.
- **Cancel after amendment.** Cancel reverses the current generation only (4.4), so stock returns to the level before the original issue.
- **GST note.** Editing an issued tax invoice may need a credit or debit note under GST rules. The owner chose edit for V1; the accountant must confirm before real use (risk 7).
- **Screens.** `Edit invoice` on the invoice view (issued only, any member). The form is the draft form plus a required reason box and a "Changes" panel (totals before and after, stock effect, shortage). The invoice view and print page show "Amended on <date>" beside the number once `amendCount` > 0. Nothing changes silently.

| Error code | Message to the user |
|---|---|
| `SALE_CANCELLED` | "This invoice is cancelled, so it can't be edited." |
| `NOT_ISSUED` | "Only an issued invoice is edited this way. Edit a draft directly." |
| `AMEND_REASON_REQUIRED` | "Say why you are changing this invoice (3 to 200 characters)." |
| `NO_CHANGE` | "Nothing has changed on this invoice." |
| `STALE` | "Someone else changed this invoice. Reload and check the changes." |
| `INSUFFICIENT_STOCK` | "Not enough stock for this change: {item} is short by {qty} {unit}." (one line per item) |
| `BUYER_STATE_REQUIRED` | "Choose the buyer's state. It decides CGST and SGST or IGST." |
| Success | "Invoice {number} amended. The number is unchanged." |

## 5. Concurrency and idempotency

- Lock order (ARCHITECTURE 6, extended): document row (sale) → contact `FOR SHARE` (so a contact cannot be archived mid-issue) → units `FOR SHARE` → items `FOR UPDATE` in id order → number sequence last.
- Issue: two people issuing the same draft: the second waits on the sale row and gets the replayed result.
- Two sales taking the last unit of an item: the second waits on the item lock and is refused with `INSUFFICIENT_STOCK`.
- Double click on Issue: one invoice, the second returns the first (keys and status).
- `requestKey` `SALE_NEW:<requestId>` makes a double click on Create one draft.
- Shortage preview (`previewIssue`) takes no locks and writes nothing; issue re-checks under locks and is the truth.
- Deadlock, serialization failure or timeout returns `RETRY` (T06). The whole transaction rolls back, including the number.

## 6. Service API

Every function takes `ctx` (company, user, source, agent), a Zod-checked input, and accepts `dryRun` where it writes. Results are `{ ok, data }` or `{ ok: false, error: { code, message, field?, details? } }`.

- `createDraft` (needs `requestId`), `updateDraft` (needs `version`), `discardDraft`, `previewIssue` (no writes), `issueInvoice`, `previewAmend` (no writes; the Changes panel), `amendInvoice` (needs `version` and `reason`), `cancelInvoice`, `listSales`, `getSale`.
- `createDraft`, `updateDraft`, `issueInvoice`, `amendInvoice` and `cancelInvoice` accept `dryRun`.
- New error codes beyond the stock set: `NOT_SELLABLE`, `CONTACT_ARCHIVED`, `NOT_DRAFT`, `NOT_ISSUED`, `ALREADY_ISSUED`, `REASON_REQUIRED`, `AMEND_REASON_REQUIRED`, `SALE_CANCELLED`, `NO_CHANGE`, `BUYER_STATE_REQUIRED`, `WHOLE_NUMBER_REQUIRED`, `STALE`. Reuse `ITEM_NOT_FOUND`, `ITEM_ARCHIVED`, `NOT_TRACKED`, `INSUFFICIENT_STOCK`, `RETRY`.
- `authorize` (`src/backend/lib/authorize.ts`): `sale.read`, `sale.save`, `sale.issue`, `sale.amend`, `sale.discard` open to any member; `sale.cancel` needs OWNER/ADMIN. Checked in the service, so the Moppo agent gets exactly its person's rights.
- Audit rows in the same transaction: `CREATE`, `UPDATE` (old and new lines), `ISSUE` (with lines, totals and number), `AMEND` (full before and after, reason), `CANCEL` (with reason), `DISCARD`. A dry run writes none.
- Company scoping: every id resolved through `db(ctx.companyId)`; another company's item or contact is `ITEM_NOT_FOUND` or `CONTACT_NOT_FOUND`.

## 7. Screens

Under Selling in the sidebar (Sales, /sales; already in the planned group).

1. **`/sales`**: invoice list, number or "Draft", buyer, date, total, status. Tabs Draft / Issued / Cancelled.
2. **`/sales/new` and `/sales/[id]/edit`**: buyer (searchable select, shows GSTIN and state), date, a line table (item, quantity, unit shown from the item, price, tax %, line total). A totals card on the right: subtotal; CGST and SGST, or IGST; total. A line under it by registration: "Input tax" does not apply here; REGULAR shows the tax split, COMPOSITION or UNREGISTERED shows "Bill of supply, no GST charged."
3. **`/sales/[id]`**: header with number or "Draft", status and "Amended on <date>" when amended. Sections: Lines (quantity, on hand, short by when draft, red when short) and Totals. Buttons: `Issue invoice` (primary; disabled while the shortage preview shows any shortage, with "Short of: Wire 4 m" beside it), `Edit invoice` (issued only, any member, section 4.6), `Print` (opens the print page), `Cancel invoice` (in the menu, confirm dialog with a reason; hidden for staff).
4. **`/sales/[id]/print`**: print-ready page (question 2): company name, GSTIN, address; invoice number, date, and "Amended on <date>" when amended; buyer name, GSTIN, state; lines with HSN, quantity, rate, taxable amount, tax; totals; statement for a bill of supply; footer text. Cancelled invoices print with a "CANCELLED" mark.
5. Empty states: short and specific, as in T08.

Phone (375 wide): lists keep buyer, number and total; the line table becomes a stacked list.

## 8. Edge cases

| Case | Behaviour |
|---|---|
| Buyer in the same state | CGST and SGST. |
| Buyer in another state | IGST. |
| Company is Composition or Unregistered | Bill of supply: no tax, statement printed. |
| Item archived after a draft was made | Issue refuses with `ITEM_ARCHIVED`, naming the item. |
| Item switched to untracked (service) | Issues with no stock movement. |
| Shortage on issue | Whole invoice refused; screen lists each short item. |
| Contact archived after a draft | Issue refuses with `CONTACT_ARCHIVED`. |
| Cancel after the buyer has paid | Allowed in V1 (no payments yet). Accountant to confirm (question 3). |
| Price changed on the item after a draft | Draft keeps its line price; it does not follow the item. |
| Credit limit exceeded | Warning on the screen only (question 8). |
| Double click on Issue | One invoice, same result. |
| Edit an issued invoice that needs stock not on hand | Whole amendment refused; every short item named; invoice unchanged. |
| Edit an issued invoice twice | Second edit reverses the first edit's stock lines exactly; cancel after two edits returns stock to the original level. |
| Edit changes the buyer's state | GST re-split (CGST+SGST to IGST or back); number and invoice date kept. |
| Edit with nothing changed | Refused as `NO_CHANGE`; no audit row. |

## 9. Tests

Each test ends with `checkBalances` showing no mismatches.

- **Unit (`npm test`):**
  - line tax split for same state and other state;
  - composition and unregistered give zero tax;
  - half-up rounding at .005 edges;
  - totals equal the sum of lines;
  - key builders (`SALE:`, `SALE_CANCEL:`);
  - Zod rules (zero quantity, negative price, rate above 100, empty invoice, duplicate item).
- **Database (`npm run test:db`):**
  - issue posts `SALE_OUT` lines; on hand after = before - quantity;
  - a short item refuses the whole invoice, lists every short item, no number, status unchanged; the preview matches it;
  - a retried issue replays; two parallel issues of one draft: one posts, one replays;
  - two parallel sales of the last unit: one succeeds, one `INSUFFICIENT_STOCK`;
  - cancel reverses the lines; cancelling a draft is refused as `NOT_ISSUED`; a cancelled invoice can't be issued;
  - numbers have no gaps; a refused issue leaves the sequence unchanged;
  - `dryRun` writes nothing;
  - company B can't read, issue or cancel company A's sales;
  - item or contact with a sale can't be permanently deleted;
  - audit rows for create, issue, cancel, discard;
  - a sale with a non-sellable item is refused (`NOT_SELLABLE`);
  - amend to a lower quantity returns the difference; to a higher quantity posts the difference; on hand after = before - new quantity;
  - amend beyond stock is refused, lists every short item, posts nothing, version unchanged;
  - amend changing the buyer to another state: IGST, totals recomputed, number and date unchanged;
  - amend with no change: `NO_CHANGE`, no audit row, no version bump; amend without reason: `AMEND_REASON_REQUIRED`;
  - a cancelled invoice can't be amended (`SALE_CANCELLED`); a draft can't be amended (`NOT_ISSUED`);
  - two parallel amendments: one succeeds, one `STALE`;
  - two amendments then cancel: stock returns to the level before the original issue (the generation rule holds);
  - the AMEND audit row holds the full before and after snapshot, the stock lines and the reason;
  - `dryRun` amend writes nothing; company B can't amend company A's invoice;
  - M4 on a Neon test branch that already holds items, bills, production and stock: applies cleanly, existing rows unchanged, `npm run test:db` and `stock:check` pass.
- **End-to-end (required for T09, browser, against the test branch, part of the automatic tests):**
  1. Create a draft for a same-state buyer, issue it: CGST and SGST shown, stock down by the quantity, number in the form `PREFIX/2026-27/0001`.
  2. Same with an other-state buyer: IGST shown, no CGST or SGST.
  3. A composition company: bill of supply, no tax, statement on the print page.
  4. Shortage: Issue is disabled with the short item named.
  5. Owner cancels an issued invoice with a reason: stock back, status CANCELLED, number kept; staff sees no cancel action.
  6. Print page shows totals and footer; cancelled invoices show the CANCELLED mark.
  7. Sales list and invoice page at 375 wide: no horizontal scroll.
  8. Owner edits an issued same-state invoice's quantity with a reason: stock adjusted by the difference; number unchanged; "Amended on" shown on the view and print page.
  9. Staff edits an issued invoice's buyer to another state: CGST and SGST replaced by IGST; totals updated; the Changes panel showed it before saving.
  10. An edit that would take stock below zero: refused, the item named, the invoice unchanged.
  11. Cancel after an edit: stock back to the level before the original issue.
- **Screen tests:** totals panel matches the service; the shortage message disables Issue. Needs the component test setup the repo does not have yet (the owner approves it, or the Tester covers it in the browser).

## 10. Tasks, in order

Each task is one commit. Nothing is pushed until the owner approves.

- **S0 Approval.** Owner answers the open questions (defaults accepted or changed), and approves M4's contents.
- **S1 Automatic tests first.** T09 starts after `npm run check` and the browser smoke tests exist (brief section 7). Otherwise the e2e tests above have nothing to run in.
- **S2 Migration M4:** Sale and SaleLine tables, `REF.SALE` and `REF.SALE_CANCEL`, CHECKs and indexes, delete guards. Applied to the Neon test branch first, on a copy with items, purchases, production and stock.
- **S3 Sale service and actions:** draft, issue, amend (section 4.6), cancel, discard, list and get; GST helper use; unit and DB tests.
- **S4 Audit and guards:** audit actions `ISSUE`, `AMEND`, `CANCEL`, `DISCARD`; the delete guards for items and contacts, with tests.
- **F1 Sales screens:** list, new and edit, invoice view with shortage, Issue and Edit invoice (with the Changes panel).
- **F2 Print page** and the company profile fields it needs.
- **Tester:** `npm run check`, the e2e flows in section 9, the 375 wide check.
- **Security:** company isolation on every read and write, lock order, no delete path, errors without database detail, `dryRun` never writes.

## 11. Acceptance

- Every test in section 9 passes; counts and exit codes reported.
- `npm run stock:check` reports 0 mismatches on the test branch after the QA run.
- On hand equals the stock list and ledger after issuing and cancelling a QA invoice.
- Issuing a short invoice changes nothing; the shortage shown equals the one refused.
- Totals on the screen, the print page and the database match to the paisa.
- Tables and screens follow `UI_HANDOFF.md` at 1440 and 375; only the words the screens ask for.
- `npx tsc --noEmit` and `npx eslint src` exit 0.

## 12. Risks

1. **GST rules.** Tax split, buyer state, HSN and bill-of-supply wording must be confirmed by the accountant before the pilot (questions 1, 2, 4, 5, 6).
2. **Credit notes missing.** Cancel-only may not satisfy the accountant for returns after payment. Decide before pilot (question 3); credit notes would be a later module.
3. **Numbering.** The invoice format must be fixed before any invoice is issued, since numbers cannot be reused.
4. **Shared database.** Live and dev share one database. Code that reads the new tables must not deploy before M4 is applied to live. Apply M4 to live only after the owner approves, with a restore branch first (the M3 order: test branch, restore branch, live, then push).
5. **Print versus PDF.** A browser print page may not satisfy a buyer who wants a file. Decide with question 2.
6. **Screen tests.** The repo has no component test setup yet; section 9's screen tests depend on it.
7. **Edits and GST.** Editing an issued tax invoice may need a credit or debit note under GST rules. The owner chose edit for V1, with a reason and an audit row. The accountant must confirm before real use; if a note is needed, the amendment rules change.

## 13. Done means

The owner can read this file, answer the open questions (or accept the defaults), and the work can start at S0 without further questions. Every main sales flow in section 9 has an e2e test that passes on the test branch.
