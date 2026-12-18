# T09 Sales with GST - build plan

Status: plan only (19 Dec 2026). Nothing is built until the owner approves it. The schema change (migration M4, section 3) is written and tested on the Neon test branch first; it is applied to the live database only when the owner says so.

Binding: `PROJECT_BRIEF.md` (T09: per-item tax rate, HSN from item, one price per item, invoice PDF; D1 invoice format; D5 India and INR), `ARCHITECTURE.md` (sections 1, 4, 5, 6, 7), `T07_PLAN.md` (GST helper, numbering, cancel by reversal) and `T08_PLAN.md` (the format this plan follows).

## Open questions (answer these first)

Each has a recommended default. Build can start on the defaults if the owner says so; the accountant confirms items 1, 2, 4, 5 and 6 before the pilot.

| # | Question | Recommended default |
|---|---|---|
| 1 | **Invoice number.** D1 says `INV-2026-0001`, with a yearly reset. The T07 rule is `PUR/2026-27/0001`, restarting 1 April, and says sales follow the same rule. Which? | Company prefix, then the financial year and April reset: `<PREFIX>/2026-27/0001`. The prefix is set in company settings. Accountant to confirm. |
| 2 | **Invoice PDF in V1.** The brief says V1 (added 8 Dec). The UI backlog says V2, and says a clean print page ("Save as PDF") is enough for the pilot. Which? | A print-ready page with browser "Save as PDF" in V1. A generated PDF file later. Owner to confirm and fix the backlog line. |
| 3 | **Cancelling an issued invoice.** Is cancel-with-reversal enough, or does the accountant want a credit note first? | Cancel with a reason (OWNER/ADMIN), number kept, stock reversed. Credit notes are V2. Accountant to confirm that this is acceptable before pilot. |
| 4 | **Buyer details.** Is the buyer's state required? Is a buyer GSTIN required? | Buyer state is required on every invoice (it decides CGST+SGST or IGST). Buyer GSTIN optional (a consumer sale has none). Accountant to confirm. |
| 5 | **HSN on the invoice.** Blank HSN allowed? | HSN is copied from the item. A blank HSN is allowed with a warning on issue. HSN is a hint, not checked (owner decision, T05). Accountant to confirm the threshold rules. |
| 6 | **Round-off on the invoice total.** | No round-off. Totals are exact to the paisa, unlike the purchase bill (T07). Accountant to confirm. |
| 7 | **Prices and discounts.** Can staff change a line price? Are line discounts in V1? | One sale price per item, copied to the line. A draft line price may be changed by any member and is audited. No discounts and no customer-group pricing in V1 (brief section 4). |
| 8 | **Credit limit.** The contact has a credit limit (T03). What happens when a sale goes over it? | Warn on the sale screen; do not block. Owner can change this later. |

## 0. Decisions already on record

- Each invoice line has a tax rate copied from the item and editable (D1). HSN comes from the item (T05).
- Same state: CGST and SGST, each half the rate. Other state: IGST. The helper `src/backend/lib/gst.ts` (`supplyTypeFor`, `lineTax`, `chargesGst`) is reused unchanged (T07).
- Company registration: REGULAR charges GST. COMPOSITION and UNREGISTERED issue a bill of supply: no GST is charged and the statement is printed (T07 table, section 8).
- Numbers are taken on issue, not on draft; drafts and discarded drafts have no number (T07 rule 4, T08 rule 5).
- Going below zero stock is refused everywhere, including sales (T06 Q1).
- Cancel is by reversal with an OWNER/ADMIN role. Nothing is edited or deleted (T06, T07).
- Sales must add the permanent-delete guards: an item or contact with a sale is refused (ARCHITECTURE 6a).

## 1. Scope

- **In V1:** sales drafts, issue (with stock out), cancel an issued invoice (reversal), discard a draft, invoice list, invoice view, print-ready invoice page.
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
- Snapshots (buyer, company state, registration, item names, HSN, unit names) are frozen. An issued invoice never changes.

### 4.4 Cancel (OWNER/ADMIN)
- Only an ISSUED invoice can be cancelled (`NOT_ISSUED` otherwise). Reason required, 3 to 200 characters (`REASON_REQUIRED`).
- Post the opposite of each SALE movement in one `postMovements` call: refType `SALE_CANCEL`, keys `SALE_CANCEL:<saleId>:<lineNo>`, `reversing: true` (as T07 cancel, so an item archived since is still reversed).
- Status CANCELLED; number kept. A cancelled invoice is never deleted, and its number is never reused.
- Cancelling never fails for stock reasons: goods coming back in cannot short anything.

### 4.5 Discard a draft
- Any member. Status CANCELLED, no stock, no number, audit action `DISCARD`.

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

- `createDraft` (needs `requestId`), `updateDraft` (needs `version`), `discardDraft`, `previewIssue` (no writes), `issueInvoice`, `cancelInvoice`, `listSales`, `getSale`.
- `createDraft`, `updateDraft`, `issueInvoice` and `cancelInvoice` accept `dryRun`.
- New error codes beyond the stock set: `NOT_SELLABLE`, `CONTACT_ARCHIVED`, `NOT_DRAFT`, `NOT_ISSUED`, `ALREADY_ISSUED`, `REASON_REQUIRED`, `BUYER_STATE_REQUIRED`, `WHOLE_NUMBER_REQUIRED`, `STALE`. Reuse `ITEM_NOT_FOUND`, `ITEM_ARCHIVED`, `NOT_TRACKED`, `INSUFFICIENT_STOCK`, `RETRY`.
- `authorize` (`src/backend/lib/authorize.ts`): `sale.read`, `sale.save`, `sale.issue`, `sale.discard` open to any member; `sale.cancel` needs OWNER/ADMIN. Checked in the service, so the Moppo agent gets exactly its person's rights.
- Audit rows in the same transaction: `CREATE`, `UPDATE` (old and new lines), `ISSUE` (with lines, totals and number), `CANCEL` (with reason), `DISCARD`. A dry run writes none.
- Company scoping: every id resolved through `db(ctx.companyId)`; another company's item or contact is `ITEM_NOT_FOUND` or `CONTACT_NOT_FOUND`.

## 7. Screens

Under Selling in the sidebar (Sales, /sales; already in the planned group).

1. **`/sales`**: invoice list, number or "Draft", buyer, date, total, status. Tabs Draft / Issued / Cancelled.
2. **`/sales/new` and `/sales/[id]/edit`**: buyer (searchable select, shows GSTIN and state), date, a line table (item, quantity, unit shown from the item, price, tax %, line total). A totals card on the right: subtotal; CGST and SGST, or IGST; total. A line under it by registration: "Input tax" does not apply here; REGULAR shows the tax split, COMPOSITION or UNREGISTERED shows "Bill of supply, no GST charged."
3. **`/sales/[id]`**: header with number or "Draft" and status. Sections: Lines (quantity, on hand, short by when draft, red when short) and Totals. Buttons: `Issue invoice` (primary; disabled while the shortage preview shows any shortage, with "Short of: Wire 4 m" beside it), `Print` (opens the print page), `Cancel invoice` (in the menu, confirm dialog with a reason; hidden for staff).
4. **`/sales/[id]/print`**: print-ready page (question 2): company name, GSTIN, address; invoice number, date; buyer name, GSTIN, state; lines with HSN, quantity, rate, taxable amount, tax; totals; statement for a bill of supply; footer text. Cancelled invoices print with a "CANCELLED" mark.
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
  - M4 on a Neon test branch that already holds items, bills, production and stock: applies cleanly, existing rows unchanged, `npm run test:db` and `stock:check` pass.
- **End-to-end (required for T09, browser, against the test branch, part of the automatic tests):**
  1. Create a draft for a same-state buyer, issue it: CGST and SGST shown, stock down by the quantity, number in the form `PREFIX/2026-27/0001`.
  2. Same with an other-state buyer: IGST shown, no CGST or SGST.
  3. A composition company: bill of supply, no tax, statement on the print page.
  4. Shortage: Issue is disabled with the short item named.
  5. Owner cancels an issued invoice with a reason: stock back, status CANCELLED, number kept; staff sees no cancel action.
  6. Print page shows totals and footer; cancelled invoices show the CANCELLED mark.
  7. Sales list and invoice page at 375 wide: no horizontal scroll.
- **Screen tests:** totals panel matches the service; the shortage message disables Issue. Needs the component test setup the repo does not have yet (the owner approves it, or the Tester covers it in the browser).

## 10. Tasks, in order

Each task is one commit. Nothing is pushed until the owner approves.

- **S0 Approval.** Owner answers the open questions (defaults accepted or changed), and approves M4's contents.
- **S1 Automatic tests first.** T09 starts after `npm run check` and the browser smoke tests exist (brief section 7). Otherwise the e2e tests above have nothing to run in.
- **S2 Migration M4:** Sale and SaleLine tables, `REF.SALE` and `REF.SALE_CANCEL`, CHECKs and indexes, delete guards. Applied to the Neon test branch first, on a copy with items, purchases, production and stock.
- **S3 Sale service and actions:** draft, issue, cancel, discard, list and get; GST helper use; unit and DB tests.
- **S4 Audit and guards:** audit actions `ISSUE`, `CANCEL`, `DISCARD`; the delete guards for items and contacts, with tests.
- **F1 Sales screens:** list, new and edit, invoice view with shortage and Issue.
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

## 13. Done means

The owner can read this file, answer the open questions (or accept the defaults), and the work can start at S0 without further questions. Every main sales flow in section 9 has an e2e test that passes on the test branch.
