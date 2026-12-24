# Fix plan: role-play findings and missing features

Written 25 Dec 2026 against `59f51d6`. Covers every entry in the role-play findings (F-001 to F-068), the "missing" lists, and two owner bugs (dashboard Gross profit overlap; no way back from Opening stock).

## Owner questions

Work does not wait for these. The default is built unless the owner says otherwise.

1. **Which bank details go on the printed invoice?** Default: nothing prints until the bank account is typed in and "Show on invoice" is ticked.
2. **What are the cash and bank balances on the day you start?** Default: both start at 0 and the screen says "Opening balance not entered".
3. **Do you ever let a customer go over their credit limit?** Default: staff are stopped; an owner or admin sees a warning and can continue.

## Decisions

One line each. Sources are in the next section.

| # | Decision |
|---|---|
| D1 | **Earlier-month invoices:** an invoice can be edited or cancelled until the 10th of the next month (the monthly GST return is normally due on the 11th). After that only a credit or debit note changes it. |
| D2 | The owner or admin can close a month sooner with "GST filed up to". It can be moved back, but never past the automatic date in D1. |
| D3 | No new invoice, credit note or debit note can be dated in a closed month. |
| D4 | **Credit limit:** staff are stopped, owner and admin are warned and may continue (the ERPNext way). Limit 0 or blank means no limit. |
| D5 | Customer state on an issued invoice follows the price rule: owner or admin only, with a reason. |
| D6 | GST rates offered: 0, 0.25, 3, 5, 18, 40. 12 and 28 stay valid for old papers, with a warning when the document date is 22 Sep 2025 or later. |
| D7 | Customer credit note and customer debit note are both built, always linked to one issued invoice. Each has its own number series: `CN/2026-27/0001`, `DN/2026-27/0001`. |
| D8 | A credit note reduces its own invoice first. Anything left is customer credit, which can go on another invoice or be refunded. |
| D9 | Each returned line says **Good** (back to stock), **Damaged** (not put back in stock) or **No goods** (price correction). |
| D10 | Goods sent back to a supplier and short deliveries use one "Supplier return" document (`SR/…`). The supplier's own credit note number and date are added when it arrives. |
| D11 | The GST summary counts a supplier return in the month of the supplier's credit note, and lists those still waiting for one. |
| D12 | An old bill can be received with "These goods are already in my opening stock": the money and GST count, stock does not change. |
| D13 | Opening balances are entered per contact as old bills (number, date, amount), so payments and lateness work normally. They stay out of sales and GST reports. |
| D14 | Set-off is built: one entry clears equal amounts of what a contact owes us and what we owe them. No money account moves. |
| D15 | Cash and bank accounts are built with opening balance, transfers and simple "other money in/out". Without rent, wages and charges the balance would be wrong. This is not full accounting. |
| D16 | Quotation, purchase order and delivery challan are built. None of them changes stock or balances. |
| D17 | Challan is for goods that leave without a sale invoice (job work, sample, on approval, return to supplier, invoice later). A normal sale travels with its invoice. |
| D18 | E-way bill: Moppo says "may be needed" and stores the number typed in. It accepts 12 or 14 digits. |
| D19 | WhatsApp share opens WhatsApp with the message ready. The person attaches the PDF and presses Send. |
| D20 | Production completes in parts, with rejects counted. Good pieces carry the material cost of the rejects. |
| D21 | Completing production sets the made item's cost from its materials, as a purchase does for bought items. If any material has no cost, the item's cost is left alone. |
| D22 | HSN: a blank or too-short code warns, it does not stop the invoice, until the accountant answers questions 10 and 11. |
| D23 | A discarded draft leaves the normal lists and shows only under a "Discarded" filter. |
| D24 | Days late always means days after the due date, on every screen. Age from the invoice date is labelled "Age". |
| D25 | Dead goods returned by a customer take one step, through "Damaged" in D9. |

## What real practice says

**Official** means the rule or advisory itself was read. **Secondary** means a tax site or software help page; the accountant confirms those.

| Topic | What it says | Source |
|---|---|---|
| Credit and debit notes | Credit note when the invoice charged too much, or goods came back or were deficient. Debit note when it charged too little. Declared in the month the note is issued; a credit note no later than 30 November after the financial year of the supply, or the annual return if earlier. | Official: [CGST section 34](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html) |
| What a note must show | Own number of at most 16 characters, date, both parties with address, original invoice number and date, taxable value, rate, tax, signature. | Official: [Rule 53](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule53_v1.00.html) |
| What an invoice must show | Buyer name and address, HSN, quantity and unit, rate, tax, place of supply for inter-state, reverse charge yes or no, signature. | Official: [Rule 46](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html) |
| Delivery challan | For job work, movement other than supply, and some other cases. Three copies for a supply of goods: consignee, transporter, consigner. | Official: [Rule 55](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule55_v1.00.html) |
| E-way bill | Needed when goods worth **more than** ₹50,000 move, tax included. Inter-state job work needs one at any value. | Official: [Rule 138](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter16/rule138_v1.00.html) |
| E-way bill inside Maharashtra | Not needed up to and including ₹1,00,000. | Secondary: [Truetal, checked Oct 2026](https://truetal.in/blog/e-way-bill-limit-maharashtra-50000-1-lakh) |
| E-way bill number | Announced to go from 12 to 14 digits on 1 Jan 2027. Whether old numbers stay valid is not stated. | Secondary: [TaxGuru](https://taxguru.in/goods-and-service-tax/bill-consolidated-bill-numbering-formats-change-1-january-2027.html) |
| HSN summary | 4 digits up to ₹5 crore turnover, 6 digits above. B2B and B2C shown separately. A list of documents issued is also required. | Official: [GSTN advisory](https://www.mahagst.gov.in/public/uploads/gstnadvisory/1760596735_345%20Reporting%20of%20HSN%20codes%20in%20Table%2012%20and%20list%20of%20documents%20in%20table%2013%20of%20GSTR%201%201A.pdf). Tabs: secondary, [Taxmann](https://www.taxmann.com/post/blog/hsn-dropdown-table-13-mandatory-in-gstr-1) |
| Large B2C | Inter-state invoices above ₹1 lakh to unregistered buyers are listed one by one. | Secondary: [Tally help](https://help.tallysolutions.com/tally-prime/gstr-1/b2c-large-invoices-5a-5b/) |
| Changing a filed invoice | GSTR-1A before GSTR-3B is filed, or the amendment tables of a later return. | Secondary: [Munim](https://themunim.com/blog/how-to-amend-gstr-1-and-time-limit/) |
| Rates | From 22 Sep 2025 the main rates are 5, 18 and 40; 12 and 28 mostly went. | Secondary: [TaxGuru](https://taxguru.in/goods-and-service-tax/govt-notifies-revised-gst-rates-wide-array-goods-wef-22nd-sep-2025.html) |
| Credit limit | Stops the invoice unless an approved role allows it. | Official product help: [ERPNext](https://docs.frappe.io/erpnext/credit-limit) |

D1 is our choice, not a legal rule. The law gives ways to amend a filed return, but they happen on the GST portal, outside Moppo. Locking keeps Moppo equal to what was filed.

## Rules for builders

- Use the ponytail skill: reuse what exists, smallest change that works, no new package without a reason.
- Desktop only. New screens need skeleton loading, dark and light.
- Follow the repo pattern: `schema.ts`, `service.ts`, `actions.ts` per module; every query scoped to the company; every new right added to `RULES` in `src/backend/lib/authorize.ts` and checked in the service.
- Money and quantity stay Decimal. Tax is computed by `src/backend/lib/gst.ts` only. Stock changes only through the stock ledger, with an idempotency key. Numbers come from `takeNumber`, last in the transaction, with a 2-letter prefix.
- Migrations only add. Never edit an old migration. Test database only.
- Every new table must be included in company delete and erase.
- **During a batch:** run `npm run check:fast`, the DB tests of the modules you touched, and the batch's own e2e spec, passing 3 runs in a row.
- **Whole DB suite and full `npm run check`: once, in batch 16.** This does not replace a module's own DB tests.
- One local commit per batch, by file path. No push, no deploy, no live database.
- Before batch 1: let the test database cleaning finish.

**Models:** "Cheap" parts can go to Haiku (text, layout, single-file fixes) or Sonnet (screens copied from an existing one). Everything not marked cheap touches money, tax, stock or rights and needs the strong model.

## Batches

Architect and Designer run **before** the builders, only where the table names them. A dash means go straight to building.

| # | Batch | Depends on | Migration | Architect first | Designer first |
|---|---|---|---|---|---|
| 1 | Tax and access rules | none | no | — | — |
| 2 | Visible bugs and lists | none | no | — | — |
| 3 | Customer credit and debit notes | 1 | yes | **Yes:** note tables, the shared "what is due" function, locks. Covers batches 4, 5 and 8 in the same pass | **Yes:** "Return or correct" steps, reused in batch 4 |
| 4 | Supplier returns and short delivery | 3 | yes | — (done in 3) | — (done in 3) |
| 5 | Old bills and opening balances | 3 | yes | — (done in 3) | — |
| 6 | GST reports | 3, 4, 5 | yes | **Yes, short:** which document counts in which month and table | — |
| 7 | Invoice print and WhatsApp | 3 | yes | — | **Yes:** one print layout, reused by notes, quotation, order and challan |
| 8 | Payments: date, credit use, refund, set-off, credit limit | 3, 4, 5 | yes | — (done in 3) | — |
| 9 | Cash and bank | 8 | yes | **Yes, short:** accounts and moving old payments | **Yes:** Cash and bank page |
| 10 | Production: parts, rejects, cost | none | yes | **Yes:** runs, moving old orders, cancel, cost | **Yes, short:** "Finish some" and progress |
| 11 | Profit report and readable history | 3, 10 | no | — | — |
| 12 | Quotations | 1, 7 | yes | — | — |
| 13 | Purchase orders | 4 | yes | — | — |
| 14 | Delivery challan and e-way bill number | 4, 7 | yes | — | — |
| 15 | Forms and stock count | none | no | — | **Yes, short:** stock count page and date box |
| 16 | Final check and re-test | all | no | — | — |

That is 4 Architect passes and 5 Designer passes. Each ends in a page or less of notes: the Architect's holds tables, rules and risks; the Designer's holds layout, words and states. No code. Batch 12 to 14 screens copy sales and purchases, so they need neither.

### Batch 1. Tax and access rules
F-064, F-047, F-014, F-059

- **Backend**
  - `sales/service.ts` amend: treat a changed buyer state like a changed price (D5).
  - One helper, `lib/gst-lock.ts`: `closedUpTo(company, today)`, the later of the automatic date (D1) and `settings.gstFiledUpTo` (D2), using India's date. Use it in issue, amend and cancel. Test the 10th and 11th, the year end, and 31 March.
  - Amend must check both the old and the new invoice date.
  - Move the rate list to `lib/gst.ts` and use it in sales, items and purchases. Remove the copy in `LineEditor.tsx`. Purchases keep accepting any rate printed on a supplier's bill.
  - Cancelling a received bill dated in a closed month warns but is allowed; the accountant decides (question 25).
- **Frontend**
  - Lock the state field for staff on an issued invoice.
  - Closed invoice: hide Edit and Cancel, say why, for example "GST month closed on 10 Dec."
  - Settings > Company: "GST filed up to" (month). Staff who open that page go to the dashboard, and the link is hidden. *Cheap: Haiku.*
- **Tests:** unit for the lock and rates; DB for role and month refusals; extend `role-limits.spec.ts` and `sales.spec.ts`.

### Batch 2. Visible bugs and lists
F-001, F-003, F-004, F-007, F-012, F-013, F-020, F-027, F-028, F-037, F-043, F-045, F-050, F-053, F-055, F-056, F-061, F-067, both owner bugs

- **Backend**
  - Sales list: return `paid`, `part` or `unpaid` from the active allocations, with a filter.
  - Sign-in: say access is off only when the password was right (F-061).
  - Discarded drafts: exclude by default in sales, purchases and production (D23). *Cheap: Sonnet.*
- **Frontend.** *All cheap: Haiku, except F-003 and F-045 (Sonnet).*
  - **Owner bug, Gross profit:** in `dashboard/Card.tsx` "Not known yet" sits in a fixed-height line, so it wraps over the note. Remove the fixed height and use a smaller size. Check at 1280 and 1440 wide, in both themes.
  - **Owner bug, Opening stock:** add a visible "Back to Stock" button at the top of `stock/opening`. Check other sub-pages for the same gap.
  - Sales list: payment chip, "Overdue" filter (the backend already supports it), customer phone and days late in that view.
  - Failed or lost save anywhere: keep the form filled and say "Not saved. Try again." Fix it once in the shared form path. First check whether F-003 still happens with the database reachable.
  - Company Save: show the GSTIN and state problem beside the fields; show "Saved" on success.
  - Toasts move to a corner that covers no buttons.
  - Hidden custom fields show their row with a Show button.
  - A bad custom date range shows an error, not "This month".
  - Cancelling a receipt refreshes its status at once.
  - Use due-date lateness everywhere (D24).
  - A cancelled draft order says "Planned", not "Used".
  - The narrow sidebar is remembered: read the `sidebar_state` cookie in the layout.
  - Opening a sign-in link while signed in says who is signed in.
- **Tests:** DB for the paid filter and sign-in; new `visible-fixes.spec.ts` for both owner bugs, paid and overdue filters, toast position and sidebar.

### Batch 3. Customer credit and debit notes
F-046, F-049

- **Migration:** `Note` (kind `SALE_CREDIT`, `SALE_DEBIT`, `PURCHASE_RETURN`; status; number; date; `saleId` or `purchaseId`; frozen names, address, GSTIN, state and supply type; totals; reason; request key; version) and `NoteLine` (original line, quantity, condition, taxable value, taxes, unit cost). Batch 4 reuses both.
- **Backend:** new `modules/notes`.
  - Issue and cancel are owner or admin only. Staff can read.
  - Rate, HSN and GST split come from the invoice line, never from the item today.
  - Total credited quantity and value per line can never exceed the invoice line plus its debit notes. Lock the invoice row while checking.
  - "Good" adds stock at the cost saved on the original sale line. "Damaged" and "No goods" add none.
  - What is due = total + debit notes − credit notes − payments, in **one shared function** used by payments, lists, statement, receivables, dashboard and the credit limit. If a credit note exceeds what is due, the extra is customer credit (D8).
  - An invoice with an active note can't be edited or cancelled. A note in a closed month can't be cancelled.
  - Block notes dated before the invoice, or after 30 November following its financial year.
- **Frontend**
  - "Return or correct" on an issued invoice: pick lines, quantity, condition, reason; show the total before saving.
  - Notes list and detail page. Print copy with the Rule 53 details. *Cheap: Sonnet, copied from the sales screens.*
- **Tests:** part return, two returns racing for the last piece, return of a fully paid invoice, price-only credit, debit note, inter-state, cancel. New `credit-note.spec.ts`: sell, get paid, return 2 good and 1 damaged, check stock, balance and statement.

### Batch 4. Supplier returns and short delivery
F-025

- **Migration:** `PurchaseLine.receivedQuantity` (empty means all); supplier credit note number and date on `Note`.
- **Backend**
  - Receiving takes a received quantity per line. Only that goes into stock. The bill stays as printed.
  - The missing quantity creates a supplier return marked "Short", in the same transaction, with no stock movement.
  - Returning received goods takes stock out at the bill's cost and refuses more than is on hand or on the bill.
  - Payables fall when the return is issued. Input GST follows D11.
- **Frontend:** "Received" column on the receive step; "Return to supplier" on a bill; a "Waiting for supplier credit note" filter. *Cheap: Sonnet, reusing batch 3 screens.*
- **Tests:** 100 billed and 96 received; return after payment; cancel a bill that has a return (refused). New `supplier-return.spec.ts`.

### Batch 5. Old bills and opening balances
F-015, F-016, F-017

- **Migration:** `Purchase.stockAlreadyCounted` (default false); `OpeningDue` (contact, direction, bill number, bill date, due date, amount, status); `PaymentAllocation.openingDueId`.
- **Backend**
  - When a bill is dated on or before the opening stock date of any item on it, require a yes or no answer to D12. "Yes" posts no stock and leaves item cost alone. Cancelling it takes no stock out.
  - Opening dues: owner or admin only. Change or cancel only while no payment is on them. Include them in the shared due function, statement, receivables, payables and dashboard overdue.
  - Receive on a new bill saves and receives in one transaction, so a refused receive leaves no draft behind.
- **Frontend:** the question on the receive step; "Old balances" on the contact page and a one-page entry table like opening stock. *Cheap: Sonnet.*
- **Tests:** old bill does not change stock; old due paid in part; old dues are absent from sales and GST reports. New `opening-balances.spec.ts`.

### Batch 6. GST reports
F-054

- **Migration:** `Unit.gstCode` (official unit code such as NOS, DOZ, KGS), filled for known unit names, blank otherwise.
- **Backend:** in `modules/reports`, for a chosen month:
  - B2B and B2C split, with large B2C invoices listed singly.
  - HSN summary by HSN, unit code and rate, split B2B and B2C, net of notes. Lines with a blank or short HSN are listed as "needs fixing".
  - Documents issued: first and last number, total, cancelled, net, per series.
  - Notes counted in the month of the note.
  - The existing GST summary includes notes and supplier returns.
  - Every report's total must equal the GST summary. Test this.
- **Frontend:** "For your accountant" page with the parts above and a CSV for each. Turnover above ₹5 crore (yes or no) in company settings. *Cheap: Sonnet.*
- **Tests:** one seeded month with intra-state, inter-state, registered, unregistered, credit note and cancelled invoice, checked by hand-worked numbers. New `gst-reports.spec.ts`.
- **Limit:** a working paper for the accountant, not a filing.

### Batch 7. Invoice print and WhatsApp
F-044, WhatsApp share

- **Migration:** buyer address, city, PIN and phone snapshot on `Sale`; delivery address; reverse charge (default no). Old invoices stay blank and print "Address not saved on this invoice". Do not fill history from today's contact.
- **Backend:** freeze the address on issue and amend. Warn when a registered buyer has no address, or when an unregistered buyer's taxable value is ₹50,000 or more.
- **Frontend.** *Cheap: Haiku for the layout, Sonnet for words in lakh and crore.*
  - Print: buyer address, company phone, amount in words, place of supply, reverse charge, signature line, "Paid" or amount due, and the bank details block that batch 9 fills.
  - Copies: Original for recipient, Duplicate for transporter, Triplicate for supplier.
  - "Share on WhatsApp" on invoice, note and statement: a `wa.me` link with the contact's number and a short message. Hide it if the number isn't a valid mobile.
- **Tests:** unit for words (0, paise, 1 lakh, 1 crore) and phone; print check in both themes; new `invoice-print.spec.ts`. Never send a message in a test; check only the link.

### Batch 8. Payments
F-040, F-041, F-051

- **Migration:** `PaymentMode` gains `SET_OFF`; `Payment.setOffId`; `Payment.isRefund`; `PaymentAllocation.noteId` and an optional `paymentId`, with a database check that each row has exactly one source and one target.
- **Backend**
  - "Paid now" takes a date: not in the future, not before the invoice date.
  - Customer credit from a note can be put on another invoice.
  - Refund: money out to a customer, or in from a supplier, up to the unused credit.
  - Set-off (D14): a linked pair, one receipt and one payment of the same amount, made and cancelled together. Only for a contact that is both customer and supplier. Reuses the present allocation code.
  - Credit limit (D4), checked on issue and on an edit that raises the total: dues + this invoice − unused credit. Lock the contact row so two invoices can't both slip under. An owner or admin override is written to history.
- **Frontend:** date on Paid now; "Use credit", "Refund" and "Set off" on the contact page; limit message with the amount over. *Cheap: Sonnet, except Set off.*
- **Tests:** limit exactly met and 1 paisa over, for staff and for admin; two sales at once; set-off larger than the smaller side; cancel a set-off. New `set-off.spec.ts`.

### Batch 9. Cash and bank

- **Migration:** `MoneyAccount` (name, cash or bank, opening balance and date, bank name, account number, IFSC, show on invoice, active) and `MoneyEntry` (in, out or transfer; amount; date; category; note; status); `Payment.accountId`. Create "Cash" and "Bank" for each company. Past cash payments go to Cash, all others to Bank.
- **Backend:** new `modules/money`, owner or admin only. Staff may only pick an account by name when recording a payment. Balance = opening + in − out, from the opening date. Set-offs never count. Entries are cancelled, never deleted.
- **Frontend:** "Cash and bank" page with balances, a day book with running balance, transfer, and other money in/out (rent, wages, electricity, transport, bank charges, owner's money, other). Account picker on payments. Bank details on the invoice. Dashboard card with the balance, owner and admin only. *Cheap: Sonnet for screens.*
- **Tests:** receipt, payment, transfer, expense and cancel each move the right balance; staff refused; migration maps old payments. New `cash-bank.spec.ts`.
- **Limit:** no bank feed, no reconciliation, no profit and loss or balance sheet.

### Batch 10. Production: parts, rejects, cost
F-035, F-038

- **Migration:** `ProductionRun` (order, good quantity, rejected quantity, date, note, request key, status); order status gains `PART_DONE`. Turn each completed order into one run.
- **Backend**
  - Each run uses materials for good + rejected pieces and adds only good pieces to stock.
  - "Close order" ends an order short, with a reason.
  - Cancel works on the last active run first.
  - Good unit cost = material cost of the run ÷ good pieces. Set the made item's cost from it (D21). All-reject runs use materials and set no cost.
  - Read the present cancel path in `production/service.ts` before changing it; keep its idempotency keys valid.
- **Frontend:** "Finish some" with good and rejected; progress such as "60 of 100 made, 3 rejected"; shortages shown while filling a new order, before saving.
- **Tests:** 40 + 57 good with 3 rejected; not enough material on run 2; cancel run 2; sale after production has a cost. New `production-parts.spec.ts`; `recipe-order` and `cancel-order` specs still pass.

### Batch 11. Profit report and readable history
F-036, F-042, F-048, F-057

- **Backend:** profit by month, item and customer from the cost saved on sale lines, net of notes, owner or admin only. Same function as the dashboard figure. Damaged returns keep their cost as a loss. Show how many invoices are left out for having no cost.
- **Frontend.** *Cheap: Sonnet.*
  - The Gross profit card opens this report.
  - `activity/describe.ts`: compare lines by line number and say, for example, "LED driver: quantity 10 to 12, rate ₹85 to ₹80". Cover invoices, bills and orders. First re-test whether the reason shows (F-048).
  - Staff never see cost changes in history.
- **Tests:** unit for the describe cases; DB for card equals report; extend `reports.spec.ts`.

### Batch 12. Quotations
F-039

- **Migration:** `Quotation`, `QuotationLine` (`QT/…`; draft, sent, accepted, lost; valid until); `Sale.quotationId`.
- **Backend:** reuse the sales price and tax functions. "Make invoice" creates a draft with the quoted prices, once. Expired is worked out from the date, not stored. No stock, money or GST effect.
- **Frontend:** list, form, detail, print marked "Quotation, not a tax invoice", WhatsApp share. *Cheap: Sonnet, copied from sales.*
- **Tests:** double press on Make invoice gives one draft; new `quotation.spec.ts`.

### Batch 13. Purchase orders
F-026

- **Migration:** `PurchaseOrder`, `PurchaseOrderLine` (`PO/…`; draft, sent, closed, cancelled; expected date); `PurchaseLine.orderLineId`.
- **Backend:** owner or admin only. "Make bill" fills a draft bill with what is left. Ordered, received and left are worked out from received bills, using batch 4's received quantity. Cancelling a bill gives the quantity back.
- **Frontend:** list with a "Late" filter, form, detail, print, WhatsApp share; "On order" on the item page. *Cheap: Sonnet, copied from purchases.*
- **Tests:** order 100, bill 60, then 40; cancel the second; new `purchase-order.spec.ts`.

### Batch 14. Delivery challan and e-way bill number

- **Migration:** `Challan`, `ChallanLine` (`DC/…`; purpose; status open, returned, invoiced, cancelled; vehicle; transporter); on `Sale`, `Note` and `Challan`: `ewayBillNo` and `ewayBillDate`, as text.
- **Backend**
  - Challan changes no stock (D16). The screen says "Still counted in your stock". Job work can be part returned.
  - "Make invoice" from an "invoice later" challan, once.
  - E-way hint: over ₹50,000 inter-state; inside the state, over the company's own limit (default ₹50,000; ₹1,00,000 for Maharashtra, editable); any value for inter-state job work. Value includes tax.
- **Frontend:** list, form, three marked print copies, with or without prices; "E-way bill may be needed" with a number box on invoice and challan. *Cheap: Sonnet.*
- **Tests:** hint at exactly ₹50,000 (no) and ₹50,000.01 (yes); 12 and 14 digits accepted, 13 refused; stock unchanged; new `challan.spec.ts`.

### Batch 15. Forms and stock count
F-006, F-018, F-019, F-034, F-063, F-065, F-066, F-068

- **Backend:** stock count: type what was counted; the service works out the difference against the stock **at that moment**, under the item's lock, and posts one adjustment with reason "Stock count". Phone accepts digits, spaces, `+`, `-` and brackets only. Old values stay readable. *Cheap: Sonnet for phone.*
- **Frontend.** *All cheap: Haiku, except the count and leave warning (Sonnet).*
  - Count page: item, in Moppo, counted, difference; save many at once.
  - Date box: type `5/12` or `5-12-26`, day first, with the calendar still there. One shared component.
  - Leaving a changed form asks first. One shared hook.
  - Enter saves in Change quantity.
  - New items start with GST 18%, shown as a choice the person can change.
  - Recipe search shows an unusable item greyed out with the reason.
  - New unit: hint to tick "Whole numbers only" for pieces, dozens and boxes.
- **Tests:** a sale made during a count does not corrupt stock; unit for date typing, including 29 Feb; new `stock-count.spec.ts`.

### Batch 16. Final check and re-test

1. Full `npm run check`, once.
2. Full `npm run e2e`, 3 runs in a row.
3. Migrations on a fresh test database and on a copy of the current test data.
4. Totals agree: dashboard, receivables, statement, GST summary, HSN report, cash and bank, stock against ledger.
5. Repeat the role-play steps behind each High and Medium finding, as owner, admin and staff.
6. Try what the role-play never reached:
   - each GST registration type and the print footer;
   - Yes/No, Date and required custom fields, and deleting one in use;
   - archive and delete of item types; archive and restore of recipes;
   - admin reversals; page 2 of lists; reuse of a sign-in link;
   - company delete and restore, on a throwaway company only.
7. Update README, `ARCHITECTURE.md` and the accountant checklist. *Cheap: Haiku.*
8. Report to the owner. Push, live migrations and deploy wait for the owner's yes.

## Every finding and where it goes

| Findings | Batch |
|---|---|
| F-014, F-047, F-059, F-064 | 1 |
| F-001, F-003, F-004, F-007, F-012, F-013, F-020, F-027, F-028, F-037, F-043, F-045, F-050, F-053, F-055, F-056, F-061, F-067, owner's two bugs | 2 |
| F-046, F-049 | 3 |
| F-025 | 4 |
| F-015, F-016, F-017 | 5 |
| F-054 | 6 |
| F-044, WhatsApp | 7 |
| F-040, F-041, F-051 | 8 |
| Bank and cash balance | 9 |
| F-035, F-038 | 10 |
| F-036, F-042, F-048, F-057 | 11 |
| F-039 | 12 |
| F-026 | 13 |
| Delivery challan, e-way bill number | 14 |
| F-006, F-018, F-019, F-034, F-063, F-065, F-066, F-068 | 15 |
| F-009 | No work: already settled |
| All numbers not listed | No work: recorded as working well |

## Not building, and what it would need

| Feature | What it needs |
|---|---|
| Making e-way bills from Moppo | API access from the government portal or a paid GST provider, the company's portal login, a test account |
| E-invoice (IRN and QR code) | Registration on the e-invoice portal and API access. First the accountant says whether it applies (question 32) |
| Filing GST returns from Moppo | A licensed GST provider, a contract and fees |
| Automatic WhatsApp sending | A WhatsApp Business account, a verified number, approved messages, a fee per message |
| Bank feed | An agreement with the bank or a paid provider, and the owner's consent |
| Full accounting (profit and loss, balance sheet) | No outside account; a separate project. Until then the accountant's own software does this |

## For the accountant

Added to `ACCOUNTANT_CHECKLIST.md` as questions 25 to 33. The answers can change D1, D6, D10, D11, D21 and D22. Until then the defaults here are built, and no real customer uses Moppo.
