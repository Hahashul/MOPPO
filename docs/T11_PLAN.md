# T11 Reports - build plan

Status: proposal for the owner. No code. Nothing is built until the owner answers the decisions below and approves S0. Written 20 Dec 2026, after T09 (sales with GST) and T10 (payments) were planned; this plan assumes both are built.

Binding: `PROJECT_BRIEF.md` (T11: stock, low stock, sales, receivables, payables; V1 module 11), `ARCHITECTURE.md` (stock is read from `StockBalance`, checked by `stock:check`), `T07_PLAN.md` (purchase bills, claimable input tax), `T09_PLAN.md` (sales, amendments, cancel), `T10_PLAN.md` (payments, balances), `UI_HANDOFF.md` (lists, skeletons, dark and light, 375 px), `UI_UX_BACKLOG.md` (item 7: Excel export of lists and reports).

## 1. The one-line rule

Every number on a report can be traced to the invoice, bill, payment or stock line it came from, and the totals agree with each other.

## 2. Reports in V1

| # | Report | What it answers | Source |
|---|---|---|---|
| R1 | **Sales register** | Which invoices were issued, to whom, for how much, with tax | Sales (T09) |
| R2 | **Purchase register** | Which bills came in, from whom, with tax | Purchases (T07) |
| R3 | **GST summary by month** | Tax to pay and tax to claim, per month, CGST, SGST and IGST | Sales and purchases |
| R4 | **Receivables ageing** | Who owes us, and for how long | Sales and payments (T10) |
| R5 | **Payables ageing** | What we owe suppliers, and for how long | Purchases and payments (T10) |
| R6 | **Customer or supplier statement** | Every entry for one contact, with a running balance | Sales, purchases, payments |
| R7 | **Stock valuation** | Value of stock on hand, per item | Stock balance and item cost |
| R8 | **Stock movement** | In, out and closing stock per item in a period | Stock ledger (T06) |
| R9 | **Low stock** | Items at or below reorder level now | Stock balance and reorder level (T05) |
| R10 | **Production output** | What was made, per recipe, in a period | Production orders (T08) |

Each report has a totals row, and each total is either a sum of the rows above it or matches another report's total (section 6).

## 3. Filters, export and print

- **Filters on every report:** date range, default the current financial year (1 April to 31 March, IST). Contact filter where it fits (R1, R2, R4, R5, R6). Item and type filter for R7 to R9.
- **Limits:** one run covers up to 2 years (decision 1). Beyond that the screen asks for a shorter range.
- **Export:** CSV on every report. Plain numbers (no Indian grouping), two decimals, UTF-8 with a byte-order mark so Excel opens it cleanly.
- **Print:** each report has a print view (same as the T09 invoice print page). The browser's "Save as PDF" makes the PDF. No server PDF in V1 (decision 5).
- **Drill-down:** every row links to its document: invoice, bill, payment or item. Every total says in one line how it was worked out, for example "Sum of ISSUED invoices dated 1 to 31 Dec, cancelled excluded."

## 4. Rules that drive the numbers

- **Cancelled and draft documents:** never counted in sales, purchases, GST or ageing. Cancelled sales still show in the register with a CANCELLED mark and zero, so the sequence has no visible gaps.
- **Amended invoices (T09 4.6):** reports use the current version. The amendment is visible in the statement and the audit log, not as a second invoice.
- **Bills of supply (composition or unregistered):** shown in sales with zero tax; excluded from R3 tax lines.
- **Input tax (R3):** only the claimable part, as set on each purchase line (T07). Non-claimable tax is shown separately, not netted.
- **Ageing (R4, R5):** each open balance is placed in a bucket by its document date, minus allocations (decision 3). On-account money is shown on its own line, not in a bucket.
- **Stock valuation (R7):** on hand from `StockBalance` times the item's current cost price. Labelled "at current cost" (decision 6).
- **Stock movement (R8):** opening + in - out = closing, per item; the same sums as the ledger, checked by a test.
- **Production (R10):** only completed orders, quantity from the finished line.

## 5. Visibility (roles)

- **Owner and Admin:** all reports.
- **Staff:** R1 (sales register), R8 and R9 (stock movement and low stock). Other reports are hidden in the menu and refused in the service (decision 2).
- The service checks the role; a hidden menu item is not the only guard. Every report's CSV uses the same check.

## 6. Tie-back checks (tested)

- R1 total equals the sum of the sales in R3 output tax plus taxable value, for the same period.
- R2 total equals R3 input tax plus non-claimable tax plus taxable value.
- R4 total open equals the sum of receivable balances on the contact balance (T10 section 4.5).
- R5 total open equals the sum of payable balances.
- R7 total equals the sum of `StockBalance` times cost, and `stock:check` reports 0 mismatches.
- R8 closing equals R7 quantity for the same date.
- Each drill-down link lands on the document with the same amount.

## 7. Performance

- Totals are computed in the database with `GROUP BY` on the indexes already planned (companyId with date, status, contact). No stored report tables in V1.
- Registers and statements are paged (50 rows); totals come from a separate query, not the page.
- CSV is streamed, row by row. Cap 50,000 rows (decision 8); beyond the cap the file says so and asks for a shorter range.
- Target on the test branch with about 50,000 invoice lines: each report under 2 seconds at the 95th percentile. A test records the query plan, so a missing index fails the check.
- If the target is missed, the fix is an index or a summary table (owner approval first, it is a scope change).

## 8. Screens

Under **Reports** in the sidebar (today "Coming soon"; becomes live with T11). Each screen follows `UI_HANDOFF.md`: accent only on the active tab and the primary button; amounts in INR with Indian grouping on screen (CSV is plain).

**Every screen:** skeleton shaped like the final table (5 rows, same heights, so nothing shifts), light and dark from the same tokens, 375 px with no horizontal scroll except the register tables (first column sticky, as RecordTable), and a print view.

1. **`/reports`**: hub with cards for R1 to R10 the user can see; the others are not shown.
2. **`/reports/sales-register`**, **`/reports/purchase-register`**: filter bar (range, contact), totals row, export and print buttons, table with drill-down.

   ```
   Sales register          From [1 Apr 2026] To [31 Dec 2026]  Contact [All v]
                                             [Export CSV] [Print]
   Date     Invoice              Buyer        Taxable   Tax      Total
   19 Dec   INV/2026-27/0004     Buyer A      10,000    1,800    11,800  >
   18 Dec   INV/2026-27/0003     Buyer B       5,000      900     5,900  >
   Totals (ISSUED, 1 Apr to 31 Dec)           15,000    2,700    17,700
   ```

3. **`/reports/gst-summary`**: month rows; columns: output CGST, SGST, IGST; input CGST, SGST, IGST (claimable); non-claimable; net payable. A note: "For your accountant to file. Moppo does not file GST."
4. **`/reports/receivables`** and **`/reports/payables`**: ageing buckets 0 to 30, 31 to 60, 61 to 90, over 90 days; rows per contact; on-account column; click a contact to open the statement.
5. **`/reports/statement/[contactId]`**: date, document, debit, credit, running balance; print view with the company header.
6. **`/reports/stock`**: tabs Valuation, Movement, Low stock. Movement needs an item and range.
7. **`/reports/production`**: per recipe: orders completed, quantity made, date range.

Empty states: "No invoices in this period. Try a wider range." Filtered empty: "No matches for these filters." with "Clear filters".

## 9. Tests

Each DB test ends with `checkBalances` showing no mismatches.

- **Unit (`npm test`):** bucket placement at the edges (30, 31, 60, 61, 90, 91 days); financial-year boundary (31 March and 1 April, IST); CSV escaping (commas, quotes, newlines); number formatting in CSV (plain, two decimals); cap logic.
- **Database (`npm run test:db`), one hand-checked fixture per report:** a small company with invoices, a part payment, a cancelled invoice, an amended invoice, a bill of supply, a purchase with non-claimable tax, a production order, and stock movements. Each report's expected numbers are written by hand in the test file, with the arithmetic beside them.
  - R1 to R10: each total equals the hand-checked figure.
  - Tie-back checks in section 6, all passing.
  - Role: staff gets R1, R8, R9 and gets refused on the others (service and CSV).
  - Tenancy: company B's reports and CSV contain none of company A's rows.
  - Cancelled and draft documents are excluded from every total they should not be in.
  - Performance: the 50,000-line seed runs under the target; the query plan uses an index.
  - `dryRun` is not needed (reports write nothing); a test confirms reports write no rows.
- **End-to-end (required, browser, test branch):** three runs in a row, all passing, to catch flaky waits.
  1. Owner opens the GST summary for the financial year; a month total matches the sales register and purchase register; a drill-down opens the invoice.
  2. Owner exports the sales register to CSV; the file opens, row count and total match the screen.
  3. Staff opens the sidebar Reports group: sees R1, R8, R9 only; GST URL refused.
  4. Receivables ageing: contact click opens the statement; running balance ends at the contact balance (T10).
  5. Stock valuation total equals the sum of stock lines; low stock lists the item under its reorder level.
  6. Print view of a statement shows the company header and no navigation.
  7. Every report at 375 px: no horizontal scroll outside the register tables.
- **Screen tests:** totals row and filters match the service. Needs the component test setup the repo does not have yet (same gap as T09 and T10).

## 10. Team split and tasks

Each task is one commit. Nothing is pushed until the owner approves.

| Task | Owner | Days |
|---|---|---|
| S0 Approval: owner answers the 8 decisions | Owner | 0.5 |
| Report definitions and tie-back rules (this plan, section 4 and 6 in detail) | Architect | 0.5 |
| Query layer, services, role checks, CSV writer, cap | Backend | 3 |
| Fixture and DB tests with hand-checked numbers; performance test | Backend (tests) | 1.5 |
| Hub, filter bar, register, GST summary, ageing, statement screens | Frontend | 3.5 |
| Stock and production screens, print views | Frontend | 1 |
| Screen specs: skeleton, dark and light, 375 px for each screen | Designer | 0.5 |
| E2E flows 1 to 7, three runs in a row | Tester | 1.5 |
| Security review (section 11) | Security | 0.5 |
| **Total** | | **about 11.5 working days** |

Assumes T09 and T10 are on main and the automatic tests from AUTOTEST_PLAN exist. Range about plus or minus 30 percent.

## 11. Security points

- **Tenant isolation:** every query goes through `db(companyId)`; CSV and print use the same path. A test with company B proves no rows leak.
- **Role limits:** checked in the service for the screen, the CSV and the print view. Refused reports return a plain "Not allowed for your role", no data.
- **No data leak through export:** CSV contains only the columns the role may see (for example, staff sees no cost price in R7 because R7 is not theirs). File name carries no customer name, only the report and the date range.
- **Errors:** no database detail in messages.
- **Rate:** exports are limited per user per minute so a loop cannot pull the table repeatedly (default 10 per minute; owner may change).
- **No external sharing:** reports are not shared by link in V1.

## 12. Out of scope (V1)

- **GST return filing** (GSTR-1, GSTR-3B) and any upload to the GST portal. Moppo gives the figures; the accountant files.
- **Profit and loss, balance sheet, cash flow, bank reconciliation.** A simple margin per item may be added later if the owner asks; not in V1.
- **Customer and supplier price analysis, trends and charts** (analytics trends are out of V1 per the brief).
- **Customer type list and customer grouping, with per-type prices:** V2 (brief section 3). No group column or group filter in these reports.
- **Custom report builder, saved reports, scheduled email reports.**
- **Dashboard figures** (T13) and **server-side PDF files** (print view covers V1).
- **Excel-native (.xlsx) files.** CSV opens in Excel; `.xlsx` is a later addition (backlog item 7).

## 13. Risks

1. **GST summary wording.** The month basis and the input-tax split must be checked by the accountant before anyone files from it (decision 4).
2. **Money in reports is only as good as the data.** A wrong unit price or a missed payment shows up in every report; the tie-back checks catch mismatches, not wrong inputs.
3. **Performance.** The 50,000-line target is a guess until measured on the test branch; the first real run may need an index.
4. **Scope pressure.** Profit and loss is the most likely request. It is out of V1 on purpose; a wrong margin is worse than none.
5. **Staff visibility.** If the owner wants staff to see purchase prices, decision 2 changes; re-check the security points.

## 14. Owner decisions (8, each with a recommended default)

Decided by owner: default, all 8 (accepted 20 Dec 2026). The plan is final; S0 starts with the Architect's report definitions.

| # | Decision | Decided by owner: default |
|---|---|---|
| 1 | **Date range.** Which default period and how long can one report run? | Decided by owner: default. Current financial year by default; up to 2 years per run. |
| 2 | **Who sees what.** Can staff see purchases, cost prices and GST? | Decided by owner: default. Staff: sales register and stock movement and low stock. Owner and Admin: everything else. This covers reports only; who sees costs on other screens is settled in T12 (brief D13). |
| 3 | **Ageing by what date.** Invoice or bill date, or due date? | Decided by owner: default. Document date, buckets 0 to 30, 31 to 60, 61 to 90, over 90 days. Bills already carry an optional due date; invoices get one before T13 (brief D14). Ageing stays by document date. |
| 4 | **GST summary basis.** Which documents, and when? | Decided by owner: default. Issued invoices and received bills by their date; cancelled excluded; bills of supply show value with zero tax. Accountant confirms before filing. |
| 5 | **Export format.** CSV, print view, or a server PDF? | Decided by owner: default. CSV plus print view (browser "Save as PDF"). No server PDF in V1. |
| 6 | **Stock value.** Which price? | Decided by owner: default. Current cost price on the item, labelled "at current cost". No FIFO or average cost in V1. |
| 7 | **Profit.** Show profit or margin? | Decided by owner: default. No. Totals of sales and purchases only; profit is a later decision with the accountant. |
| 8 | **Export size.** How many rows can one CSV hold? | Decided by owner: default. 50,000 rows, streamed; a shorter range beyond that. |

## 15. Done means

The owner has answered the 8 decisions (or accepted the defaults). Every report in section 2 ties back to its documents (section 6), every flow in section 9 passes three runs in a row on the test branch, and the GST summary has been checked by the accountant before the pilot.
