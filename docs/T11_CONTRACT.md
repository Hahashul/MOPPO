# T11 Reports - contract

Architect, 20 Dec 2026. Docs only. Backend builds the service from this file, Frontend builds the screens from it, the Tester writes the hand-checked fixture from it. Binding: `T11_PLAN.md` (8 owner decisions, accepted), `T09_PLAN.md`, `T10_PLAN.md`, `T08_PLAN.md`, `T06_PLAN.md`. Where this file adds detail the plan left open, it says "decided here"; there are 5 such points (section 11) for LAL to pass on.

Reports write nothing, need no migration (every index they use exists, section 9) and add no stored report tables.

## 1. Rules that hold for every report

- **Dates.** `from` and `to` are `YYYY-MM-DD`, inclusive, on India's clock (IST). Default: 1 April of the current financial year to today. `to` before `from` is `INVALID`; a span over 731 days is `RANGE_TOO_LONG` ("Choose a range of up to 2 years."). Document dates (`invoiceDate`, `billDate`, `paidOn`) are DATE columns and compare as they are. Timestamps (`StockMovement.createdAt`, `ProductionOrder.completedAt`) compare as `>= from 00:00 IST` and `< to+1 00:00 IST`.
- **Documents that count:** sales `ISSUED`; purchases `RECEIVED`; payments `ACTIVE`; production orders `COMPLETED`. Drafts never appear anywhere. Cancelled documents are excluded from every total. Only R1 and R2 list cancelled rows, shown with all amounts `"0"` and `status: "CANCELLED"` (keeps the number sequence gap-free on screen).
- **Amended invoices:** the current `Sale` row is the truth; there is no second row (T09 4.6).
- **Money** is a string of plain decimal text with 2 places (`"11800.00"`), never a number; quantities have 3 places (`"12.500"`). Same `DecimalText` type as the other modules. Sums use `Decimal` or SQL `numeric`, never float. A total is the sum of the **stored** row values, so a total always equals the visible rows added up.
- **Scope.** Every query goes through `db(ctx.companyId)`; raw SQL carries `"companyId" = ${co}` by hand on every table it touches, joins included.
- **Rows, paging.** Lists: 50 rows a page (`REPORT_PAGE_SIZE`), `page` from 1, stable order given per report. Totals come from a separate query over the whole filtered set, never from the page. The result always carries `basis` (section 8).
- **Names** in rows are the document snapshots (`buyerName`, `supplierName`, `contactName`, `itemName`), so an old row reads as it was issued. Ageing and statements, which group by contact, use the contact's current name.

## 2. Roles

| Report | Who |
|---|---|
| R1 Sales register, R8 Stock movement, R9 Low stock | any member |
| R2, R3, R4, R5, R6, R7, R10 | OWNER and ADMIN |

- `authorize` rules (checked in the service, for the screen, the CSV and the print view alike): `report.basic` = any member (R1, R8, R9); `report.full` = OWNER/ADMIN with the refusal "Not allowed for your role." Returns `FORBIDDEN`, no data.
- Staff never see a cost, value or purchase figure in reports (the rule for other screens is settled in T12): R1 has none, R8 and R9 carry quantities only (no cost price, no value, no `unitCost`).
- Hub `listAvailableReports(ctx)` returns the ids the role may open, so the menu and the service cannot disagree.

## 3. The ten reports

Common filter inputs: `from`, `to`, `page`. Row order is each report's own, always ending in an id so the page is stable: R1 and R2 newest first (date, number, id, all descending); R3 by month; R4 and R5 largest `open` first, then name; R6 date, then time entered; R7, R8 and R10 by name; R9 largest `shortBy` first, then name.

### R1 Sales register (`salesRegister`)

- **Filters:** `from`, `to` (by `invoiceDate`), `contactId?`, `includeCancelled` (default true).
- **Rows** (`Sale`, status `ISSUED` or `CANCELLED`, newest first): `saleId`, `date`, `number`, `buyerName`, `buyerGstin`, `supplyType` (`INTRA`/`INTER`/`NONE`), `taxable` (= `subtotal`), `cgst`, `sgst`, `igst`, `total`, `status`, `href`.
- **Totals** (ISSUED only): `count`, `taxable`, `cgst`, `sgst`, `igst`, `total`. Always `total = taxable + cgst + sgst + igst` (T09 stores no round-off on sales; if one is ever added, add a `roundOff` column and keep the identity).
- A bill of supply (`supplyType` NONE) is a normal row with zero tax.

### R2 Purchase register (`purchaseRegister`)

- **Filters:** `from`, `to` (by `billDate`), `contactId?` (the supplier), `includeCancelled`.
- **Rows** (`Purchase`, `RECEIVED` or `CANCELLED`): `purchaseId`, `date` (`billDate`), `number` (ours), `billNo` (supplier's), `supplierName`, `supplierGstin`, `supplyType`, `taxable`, `cgst`, `sgst`, `igst`, `roundOff`, `total`, `status`, `href`.
- **Totals** (RECEIVED only): the same, with `total = taxable + cgst + sgst + igst + roundOff`.

### R3 GST summary (`gstSummary`)

- **Filters:** `from`, `to`. One row per calendar month in the range, including months with no documents (all zero), so the accountant sees a continuous run. Month = `YYYY-MM` of `invoiceDate` (sales) or `billDate` (purchases); a month partly outside the range counts only its days inside it.
- **Output (sales, ISSUED):**
  - `outTaxable`: sum of `subtotal` where `supplyType` is `INTRA` or `INTER`.
  - `billOfSupplyValue`: sum of `subtotal` where `supplyType = NONE` (no tax shown, no tax lines).
  - `outCgst`, `outSgst`, `outIgst`: sums of the sale's header columns.
- **Input (purchases, RECEIVED):**
  - `inTaxable`: sum of `subtotal`.
  - Claimable tax: sum, per component, of the **line** `cgst`/`sgst`/`igst` where the purchase's `companyGstRegistration = REGULAR` and the line's `gstNotClaimable` is false. Columns `inCgst`, `inSgst`, `inIgst`.
  - Not claimable tax: **header** tax minus claimable tax, per component (`ncCgst`, `ncSgst`, `ncIgst`). Defined by subtraction so it always ties to R2, even if a bill was entered with the supplier's printed tax (`billCgst` and so on).
  - `inRoundOff`: sum of `roundOff`.
- **Net:** `netPayable = (outCgst + outSgst + outIgst) - (inCgst + inSgst + inIgst)`. Negative means more tax to claim than to pay in that month; it is shown as it is, not carried forward (the accountant decides).
- **Totals row:** the column sums over all months. A fixed note on screen and in the CSV: "For your accountant to file. Moppo does not file GST."
- Not here (decision 4 stands): cancelled and draft documents, e-way bills, reverse charge, return filing.

### R4 Receivables ageing (`receivablesAgeing`) and R5 Payables ageing (`payablesAgeing`)

- **Filters:** `contactId?`. No date range: the report is **as of today (IST)** (decided here: allocations are not dated precisely enough to rebuild an old position, and a past-date ageing is not in the plan).
- **Open document:** an `ISSUED` sale (R4) or `RECEIVED` purchase (R5) with `open = total - SUM(PaymentAllocation.amount WHERE removedAt IS NULL) > 0`. This is exactly `openRows` in `payments/service.ts`; Backend moves that query into one shared helper so payments and reports cannot drift.
- **Bucket** by `days = today - documentDate` (`invoiceDate` or `billDate`; decision 3): `b0_30` (days 0 to 30, future-dated documents land here), `b31_60`, `b61_90`, `b90plus` (91 and over). Each document's whole `open` amount goes in one bucket.
- **On account** per contact: `SUM(payment.amount - active allocations)` over `ACTIVE` payments of that direction (`RECEIVED` for R4, `PAID` for R5), exactly `sideOf` in `payments/service.ts`.
- **Rows** (one per contact with `open > 0` or `onAccount > 0`, largest `open` first, then name): `contactId`, `contactName`, `b0_30`, `b31_60`, `b61_90`, `b90plus`, `open` (sum of buckets), `onAccount`, `net` (`open - onAccount`), `statementHref`.
- **Totals:** each column summed. `open` total equals the sum of `receivable.due` (R4) or `payable.due` (R5) from `contactBalance`; `onAccount` total equals the sum of `onAccount`.

### R6 Statement (`statement`)

- **Filters:** `contactId` (required), `side` (`RECEIVABLE` | `PAYABLE`; defaults from the contact's type, required when the type is `BOTH`), `from`, `to`.
- **Entries:** receivable side: ISSUED invoices (by `invoiceDate`) and ACTIVE `RECEIVED` payments (by `paidOn`). Payable side: RECEIVED bills (`billDate`) and ACTIVE `PAID` payments. Cancelled documents and payments do not appear. Allocations do not appear (they move no balance on their own).
- **Columns:** `date`, `type` (`INVOICE` | `BILL` | `RECEIPT` | `PAYMENT`), `number`, `ref` (bill number or payment reference), `debit`, `credit`, `balance`, `href`.
  - Receivable side: an invoice is a **debit**, a receipt a **credit**. Payable side: a bill is a **credit**, a payment a **debit**.
  - `balance` is always "amount owed on this side": receivable `sum(debit) - sum(credit)`; payable `sum(credit) - sum(debit)`. Negative reads as "On account" (the contact is ahead).
- **Opening row:** the balance from every entry dated before `from`; shown first, `type: "OPENING"`, no number. Order: `date`, then `createdAt`, then `id`. Running balance is computed in SQL over the whole set (window sum) and then paged, so page 2 continues page 1.
- **Closing balance** (`totals.closing`) equals `net` from `contactBalance` for that side when `to` is today or later: `net = due - onAccount` and `due = sum of invoices - allocated`, `onAccount = sum of receipts - allocated`, so the allocations cancel.
- Print view carries the company header (name, GSTIN, address) from `getCompanyProfile`.

### R7 Stock valuation (`stockValuation`)

- **Filters:** `itemId?`, `kindId?`, `q?` (name or SKU), `includeZero` (default false), `status` (default active). No dates: it is "now".
- **Rows** (items whose type `tracksStock`, order by name): `itemId`, `name`, `sku`, `kindName`, `unit`, `onHand` (from `StockBalance`), `costPrice` (current, 2 places), `value = round2(onHand * costPrice)`, `href`.
- **Totals:** `count`, `value` = sum of the rounded row values. Label: "At current cost" (decision 6; no FIFO, no average). A row with cost price 0 and stock on hand is flagged `noCost: true` so the screen can say so.

### R8 Stock movement (`stockMovement`)

- **Filters:** `from`, `to`, `itemId?`, `kindId?`, `q?`. (The plan's screen text says the tab needs an item; decided here: it works for all items too, because it is one `GROUP BY`. The screen may still default to a chosen item.)
- **Rows** (one per item that had any line up to `to`, or has stock; by name): `itemId`, `name`, `sku`, `unit`, `opening` (sum of lines before `from`), `in` (sum of positive lines in the range), `out` (sum of negative lines in the range, shown as a positive number), `closing = opening + in - out`, `href` (the item's ledger).
- Items with `opening`, `in` and `out` all 0 are left out.
- **Totals:** none across items (units differ), only `count`.
- **Ties:** `closing` equals the item's `StockBalance` quantity when `to` is today or later (and `stock:check` shows 0 mismatches). Staff: quantities only.

### R9 Low stock (`lowStock`)

- **Filters:** `kindId?`, `q?`. No dates.
- **Rows:** active items whose type `tracksStock`, with `reorderLevel > 0` and `onHand <= reorderLevel` (the same rule as the "Low stock" and "Out of stock" markers, T06); order by `reorderLevel - onHand` descending. Columns: `itemId`, `name`, `sku`, `unit`, `onHand`, `reorderLevel`, `shortBy = reorderLevel - onHand`, `href`. No cost.
- **Totals:** `count`.

### R10 Production output (`productionOutput`)

- **Filters:** `from`, `to` (by `completedAt`, IST), `outputItemId?`.
- **Rows** (`ProductionOrder` status `COMPLETED`, grouped by `recipeId`, by output item name): `recipeId`, `outputItemId`, `outputItemName` (latest order's snapshot), `unit`, `orders` (count), `quantity` (sum of order `quantity`, which equals the PRODUCE line), `componentCost` (sum of `componentCost`), `href` (the recipe).
- A cancelled order is not counted, whenever it was cancelled.
- **Totals:** `orders` and `componentCost` only (quantities have different units).

## 4. Ties (the Tester writes each as a test, with the hand arithmetic beside it)

1. R1 totals for a month = R3 `outTaxable + billOfSupplyValue + outCgst + outSgst + outIgst` for that month.
2. R2 totals = R3 `inTaxable + inCgst + inSgst + inIgst + ncCgst + ncSgst + ncIgst + inRoundOff`.
3. R4 totals `open` = sum of `contactBalance.receivable.due` over all contacts; R5 = sum of `payable.due`; the `onAccount` totals match likewise.
4. R6 closing balance = `contactBalance` net, per side.
5. R7 `value` total = sum of `onHand * costPrice` rounded per row; its `onHand` equals `stock:check`'s balance; R8 `closing` equals R7 `onHand` per item (when `to` is today).
6. R9 rows are a subset of the stock list's "Low stock" and "Out of stock" filter results.
7. R10 `quantity` per recipe = sum of the `PRODUCTION_IN` movement lines of those orders (net of cancels).
8. Every `href` to a document opens one whose total equals the row's total, except a cancelled row (shown at 0; its document keeps its total).
9. Switching a document to `CANCELLED` removes it from every total and keeps R1 and R2 listing it at 0.
10. **Charts equal tables (section 12).** For the same filters: the sum of `chart.byMonth.total` = the R1 / R2 totals `total`; the sum of `byMonth.count` = totals `count`; `chart.buckets` = the R4 / R5 totals row; the sum of `GstMonth.outTax` = R3 `outCgst + outSgst + outIgst` totals, and likewise `inTaxClaimable`; the sum of `chart.byKind.value` (with "Other types") = R7 `value`, and the sum of its `count` = R7 `count`; the sum of `chart.series.points` for one item: `opening + in - out` = R8 `closing` for that item; the sum of `productionOutput.chart.byMonth.orders` = R10 `orders`, and with `outputItemId` set, the sum of `quantity` = that recipe row's `quantity`.
11. **Top 5 are really the top 5.** Each `topCustomers`, `topSuppliers` and `topContacts` list is the first 5 of the same grouped query that the register or ageing rows come from, ordered by amount descending, then name, then id; each amount equals that contact's own total in the table (filter the table by `contactId` to prove it). Cancelled documents never appear.
12. **Chart roles.** A chart is returned only to roles that may see its report (section 2); a STAFF call to R2, R3, R4, R5, R7 or R10 stays `FORBIDDEN` with no chart data. The R8 chart for STAFF carries quantities only.

## 5. Service API

Folder `src/backend/modules/reports/` with the usual `schema.ts` (inputs and result types), `service.ts`, `actions.ts`, plus `csv.ts`. Every function is `(ctx: Ctx, input: unknown) => Promise<ReportResult<T>>`, with `ReportResult<T> = ServiceResult<T, ReportError>`, runs through `runService`, and parses `input` with Zod (unknown keys ignored, bad values `INVALID` with `field`). None accept `dryRun` (they write nothing; a test proves no rows change).

```ts
// shared
type DecimalText = string;
type Range = { from: string; to: string };           // YYYY-MM-DD, IST, inclusive
type Page<R, T> = { rows: R[]; totals: T; page: number; pageCount: number; total: number; basis: string };
type ReportId = "sales-register" | "purchase-register" | "gst-summary" | "receivables" | "payables"
  | "statement" | "stock-valuation" | "stock-movement" | "low-stock" | "production";

listAvailableReports(ctx): ReportId[]                // by role, for the hub and the sidebar

salesRegister(ctx, { from, to, contactId?, includeCancelled?, page? }): Page<SalesRow, SalesTotals>
purchaseRegister(ctx, { from, to, contactId?, includeCancelled?, page? }): Page<PurchaseRow, PurchaseTotals>
gstSummary(ctx, { from, to }): { rows: GstMonth[]; totals: GstTotals; basis: string }     // not paged
receivablesAgeing(ctx, { contactId?, page? }): Page<AgeingRow, AgeingTotals>
payablesAgeing(ctx, { contactId?, page? }): Page<AgeingRow, AgeingTotals>
statement(ctx, { contactId, side?, from, to, page? }): Page<StatementRow, { opening, debit, credit, closing }> & { contact, side }
stockValuation(ctx, { itemId?, kindId?, q?, includeZero?, status?, page? }): Page<ValuationRow, { count, value }>
stockMovement(ctx, { from, to, itemId?, kindId?, q?, page? }): Page<MovementRow, { count }>
lowStock(ctx, { kindId?, q?, page? }): Page<LowStockRow, { count }>
productionOutput(ctx, { from, to, outputItemId?, page? }): Page<ProductionRow, { orders, componentCost }>

exportReport(ctx, { report: ReportId, ...thatReport'sFilters }): { filename: string; rows: AsyncIterable<string[]> }
```

- Row field names are exactly those in section 3 (camelCase, money and quantity as `DecimalText`, dates as `YYYY-MM-DD`, `href` as a path). Totals are named as in section 3; an `AgeingRow` carries `b0_30`, `b31_60`, `b61_90`, `b90plus`, `open`, `onAccount`, `net`.
- **Errors** (`ReportError`, as the other modules): `FORBIDDEN`, `INVALID` (with `field`), `RANGE_TOO_LONG`, `NOT_FOUND` (contact), `TOO_MANY_ROWS`, `RATE_LIMITED`, `RETRY`. Messages are plain and carry no database detail.
- Frontend uses only these functions through `actions.ts` (it never queries); the CSV route handler under `/reports/export/[report]` calls `exportReport` and streams.
- The contact balance and open-document queries are shared with `payments/service.ts` (one helper, section 3 R4), and register rows reuse nothing from the sale or purchase list code, to keep report queries as plain `GROUP BY`s.

## 6. CSV

- `exportReport` runs the same checks, filters and role rule as the screen, then returns **every** row of the filtered set (no paging), followed by a totals row. Staff exports use the same role rule per report.
- **Format:** UTF-8 with a byte-order mark; `\r\n` line ends; comma separator; a text cell is quoted when it holds a comma, quote or line break, with quotes doubled; header row first, in the screen's column order, with plain English headings (`Date`, `Invoice`, `Taxable value`). Dates `YYYY-MM-DD`. Money plain with 2 places (`11800.00`), quantities with 3, no thousands separator, no currency sign. `status` and `type` as words, not codes.
- **Spreadsheet formula safety:** a text cell starting with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'` (numbers are not text cells and are not touched). A buyer named `=cmd` must not run in Excel.
- **Cap:** 50,000 data rows. The service counts first; over the cap it refuses with `TOO_MANY_ROWS` ("This report has N rows. Choose a shorter range; the limit is 50,000.") and sends no file. Decided here: refuse rather than a silently short file, so a total can never be quietly wrong.
- **Stream:** read from the database in batches of `EXPORT_BATCH` rows, in the report's own order (section 3), write each batch out and drop it. Memory stays flat at 50,000 rows.
- **File name:** `<report>_<from>_<to>.csv` (ageing and low stock: `<report>_<today>.csv`). No customer, supplier or company name in it.
- **Rate limit:** 10 exports per user per minute, `RATE_LIMITED` beyond. shortcut: counted in memory per server instance (serverless, so only approximate); upgrade to a database counter with the pilot-gate rate limits.
- The CSV for the GST summary ends with the line `For your accountant to file. Moppo does not file GST.`

## 7. Drill-down links (`href`)

| Row of | Opens |
|---|---|
| R1 | `/sales/<saleId>` |
| R2 | `/purchases/<purchaseId>` |
| R3 | no `href`: the row itself opens nothing. Its "Sales" and "Purchases" links open `/reports/sales-register` and `/reports/purchase-register` with the month's `from` and `to` |
| R4, R5 | `/reports/statement/<contactId>?side=...` |
| R6 | `/sales/<id>`, `/purchases/<id>`, `/payments/<id>` by `type` |
| R7, R8, R9 | `/items/<itemId>` (the stock ledger tab) |
| R10 | `/production/recipes/<recipeId>` |

The rows give the path as a string; Frontend does not build links itself, except the two R3 month links.

## 8. The "how this was worked out" line (`basis`)

One plain sentence per result, built in the service so the screen, print view and CSV all show the same words. Example: "Sum of issued invoices dated 1 Apr 2026 to 31 Dec 2026. Cancelled invoices are listed at 0 and not counted." Ageing: "Open amounts of issued invoices, by invoice date, as of 20 Dec 2026." Stock valuation: "On hand times the item's current cost price." Backend keeps the sentences in one table in `schema.ts`.

## 9. Performance and indexes

- No migration. Existing indexes cover the date filters: `Sale (companyId, status, invoiceDate)`, `Purchase (companyId, status, billDate)`, `Payment (companyId, direction, paidOn)`, `PaymentAllocation (companyId, saleId / purchaseId)`, `StockMovement (companyId, createdAt)` and `(companyId, itemId, createdAt, id)`, `StockBalance (companyId, itemId, warehouseId)`.
- R10 filters on `completedAt`, which is not indexed (`ProductionOrder (companyId, status, createdAt)` only). Orders are few; leave it. If the Tester's 50,000-row run shows it slow, the fix is an index on `(companyId, status, completedAt)` through an additive migration, which needs the owner's approval first.
- Every query is one or two `GROUP BY` statements, never one query per row. The Tester's performance test records `EXPLAIN` for R1, R2, R3, R4, R8 and fails if any of them scans a whole table without the company index.
- Ageing and statement open-document sums use the allocation index; they must not read each document's allocations one by one.

## 10. Tests Backend writes (the Tester adds the browser flows)

- **Unit:** bucket edges (30, 31, 60, 61, 90, 91 days, and a future date); IST month and financial-year edges (31 March 23:59 and 1 April 00:00 IST for timestamps); CSV escaping, formula guard, BOM, plain numbers; cap logic; range checks.
- **Database fixture** (hand-checked, arithmetic written beside each figure): two customers and a supplier; invoices in two months including a part-paid one, a cancelled one, an amended one and a bill of supply; a receipt on account; bills with claimable and non-claimable lines and one with a printed-tax override; stock lines in and out including a production order and a cancelled one. One assertion per report row and total, plus every tie in section 4.
- **Roles:** staff succeeds on R1, R8, R9 and gets `FORBIDDEN` on the rest, on the service and the export, and sees no cost field in any staff result.
- **Tenancy:** company B's results and CSV contain none of company A's rows, including through `contactId`, `itemId` and `recipeId` filters that name A's ids (empty result or `NOT_FOUND`, never A's data).
- **No writes:** row counts of every table are equal before and after calling every report.
- **Performance:** 50,000 invoice lines on the test branch; each report under 2 seconds at the 95th percentile.

## 11. Points decided here (the plan left them open)

1. Ageing is **as of today only**; there is no "as of date" filter.
2. Cancelled documents are listed at 0 in R1 **and R2** (the plan named only sales).
3. The stock movement report works for all items; choosing one item is a filter, not a requirement.
4. Over 50,000 rows the export is **refused** with a message, not truncated.
5. R3's not-claimable tax is **header tax minus claimable line tax**, so it always ties to the purchase register even when a bill was entered with the supplier's printed tax.

## 12. Charts (added; the owner asked for them, design in `T11_SCREENS.md` section 12)

**Rules (one set for every chart)**

- A chart is **extra fields on the same service call**, under `chart` (R3 puts two fields on each month row instead). Same filters, same role, same errors as the report. No new function, no new filter, no paging.
- Computed over the **whole filtered set, never the page**, by the same query as the totals, so chart and table cannot disagree (tie 10). Frontend never adds or averages: a bar height is one returned value.
- Money is `DecimalText`; months are `"YYYY-MM"` of the IST date; every month in the range is present, with `"0.00"` where empty (the same as R3). Only counted documents (section 1) are charted.
- Charts are on screen only. `exportReport` and the print view ignore them (the extra queries are skipped on export).
- The "Other types" and top-5 cut-offs are made in the query, not by the screen.

**Types**

```ts
type Month = string;                                  // "YYYY-MM"
type ByMonth = { month: Month; total: DecimalText; count: number }[];
type TopContact = { contactId: string; name: string; total: DecimalText; href: string };

// R1 salesRegister  (any member)
chart: { byMonth: ByMonth;                            // ISSUED only
         topCustomers: TopContact[];                  // top 5 by total; href = sales register with contact + same dates
         customerCount: number }                      // all customers with sales in range

// R2 purchaseRegister  (OWNER/ADMIN), mirrors R1
chart: { byMonth: ByMonth;                            // RECEIVED only; total includes roundOff
         topSuppliers: TopContact[];                  // top 5 by total; href = purchase register with contact + same dates
         supplierCount: number }

// R4 receivablesAgeing, R5 payablesAgeing  (OWNER/ADMIN)
chart: { buckets: { b0_30: DecimalText; b31_60: DecimalText; b61_90: DecimalText; b90plus: DecimalText };  // equals the totals row
         topContacts: { contactId: string; contactName: string; open: DecimalText; statementHref: string }[] }  // top 5 by open

// R3 gstSummary  (OWNER/ADMIN): two new fields on every GstMonth, and on GstTotals
GstMonth.outTax: DecimalText;                         // outCgst + outSgst + outIgst
GstMonth.inTaxClaimable: DecimalText;                 // inCgst + inSgst + inIgst (claimable only)

// R7 stockValuation  (OWNER/ADMIN)
chart: { byKind: { kindId: string | null; kindName: string; count: number; value: DecimalText }[];  // up to 8 by value, then one "Other types" row (kindId null)
         noCostCount: number }                        // items with stock and no cost, counted at 0

// R8 stockMovement  (any member, quantities only)
chart: { series: null | { unit: string; points: { month: Month; in: DecimalText; out: DecimalText }[] } }  // null unless itemId is set

// R10 productionOutput  (OWNER/ADMIN)
chart: { byMonth: { month: Month; orders: number; quantity: DecimalText | null }[] }  // quantity only when outputItemId is set, else null
```

**Not charted:** R6 statement and R9 low stock (the table carries the view). Stock movement and production quantity are charted **one item at a time**, never added across units (see R8 and R10 totals).

**Decided here:** (a) the purchase register chart mirrors the sales one, so every register has a chart (the screens doc listed it as not charted; Designer adds the screen); (b) "Other types" is built by Backend, so no sum is made on the screen; (c) the first 5 are cut after ordering by amount, then name, then id, so a tie never changes between loads; (d) R3 gets its two sums per month on the row, not under `chart`, because the table already has the months.

## 13. Not in this contract

Profit and loss, margins, chart export or print, saved or scheduled reports, `.xlsx`, server PDF, past-date ageing, per-warehouse stock (one store in V1), customer grouping (V2), and anything under `src/` (Frontend and Backend build from this file).
