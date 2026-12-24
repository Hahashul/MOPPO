# T11 Reports - screen specs

Designer, 20 Dec 2026. Docs only. Sources: `T11_PLAN.md` (8 decisions, accepted), `T11_CONTRACT.md` (fields, roles, errors, CSV, drill-down paths) and `UI_HANDOFF.md` (O1 to O12, design system). Frontend builds from this file. Dark and light palette: `DARK_MODE_DESIGN.md`.

**Takeaway:** the reports reuse the list, filter and table patterns already in the handoff. Nothing new is invented except the items marked **new**.

## 1. Rules for every report

- **Header.** `PageHeader` (O2): title, one-line description that says what the report answers. Actions on the right: `Export CSV` (`outline`, `Download` icon) and `Print` (`ghost`, `Printer` icon). No primary button on report pages. A role that cannot open a report does not see its buttons.
- **Breadcrumb (new).** Reports is a top-level link, not a group: `Reports › Sales register`. Exact text per page is in section 2 and in O2.
- **Width.** O2: `max-w-[1440px]`, padding `px-4 md:px-6 lg:px-8`.
- **Table.** `RecordTable` (O3): header `h-10`, rows `h-12`, hover `bg-muted`. The whole row links to the path the service returns in `href`. Only the first column carries the link text; no "View" buttons.
- **Summary strip (new).** Above the table, one `Card` with a `detail-list` (`dl`, label 13 muted, value 14 `tabular-nums`). It holds the totals of all filtered rows, not only the page. Its label says so: "Total of all 412 rows". Above the table, not below, so paging never shows a total that looks like a page total.
- **Basis line.** Under the table, caption text (12/16 muted): the `basis` sentence from the service, shown as it is.
- **Money and quantities.** `tabular-nums`, right-aligned, and the header right-aligned too. Money headers carry "(₹)" once; cells show en-IN grouping with two decimals and no sign (`11,800.00`). Quantities show the unit after the number (`120 pcs`) and trim trailing zeros on screen only; the CSV keeps 3 places.
- **Form fields** (filter bar, side select) are left-aligned like every form field.
- **Headings.** Column headings use the CSV headings: Date, Invoice, Bill, Buyer, Supplier, Taxable value, CGST, SGST, IGST, Round-off, Total, Status, Opening, In, Out, Closing, On hand, Balance, and so on. One name per thing across screen, CSV and print.
- **Paging.** `list-pager` (O3): 50 rows, "Previous" and "Next" (`ghost`), "Page X of Y". Previous, Next and the page text fit on one line at 360px.
- **Empty states.** Inside the table wrapper, `py-16 text-center` (O8): 40px `bg-muted` tile with the icon, title 14/500, one line, button where one fits.
  - No document in the range: the report's own line (in its section), plus "Try a wider range." where it fits.
  - Filters match nothing: "No matches for these filters." with `Clear filters` (`outline`).
- **Error states.** Service errors from `ReportError` (contract section 5):
  - `FORBIDDEN`: "Not allowed for your role." Empty state with `Back to Reports` (`outline`). No data, no table.
  - `INVALID` and `RANGE_TOO_LONG`: field error under the field (`text-xs text-destructive`, `AlertCircle` icon). "Choose a range of up to 2 years." Results stay as they were; Export is disabled until the filters are valid.
  - `NOT_FOUND` (statement): "This contact doesn't exist." with `Back to Receivables` (`outline`).
  - Any other failure: empty state with a warning icon, "Couldn't load this report." and `Try again` (`outline`). No database detail.
- **Skeleton.** `LoadingRegion` with the 200ms delay (O11). The shape of the final page: filter bar inputs at their real widths, the summary strip as three `Skeleton h-4` bars, five table rows at `h-12` with bars at the column widths, and a pager row. Bars do not pulse under reduced motion (dark-mode doc).
- **Dark and light.** Tokens only (O1). Table and the sticky first column use `bg-card`, never transparent, with a `border-r` hairline on the sticky column so scrolled cells do not show through. Control borders use `--input` (dark-mode doc). Print is always light.
- **Colour.** No colour on amounts. A negative amount is a minus sign, not red. Cancelled rows are muted text with a `Badge` `variant="outline"` "Cancelled" chip, as on Purchases. Only "Short by" on low stock uses `text-warning` (O1).
- **360px.** The table scrolls sideways, first column sticky (O3). The filter bar stacks (section 3). The summary strip is two columns. Nothing else scrolls sideways. Checked at 360 and at 375 (the handoff checkpoint) and at 1440.
- **Export.** `Export CSV` uses the current filters and the same role check as the screen. Disabled (with `disabled`, not hidden) when the filtered set has no rows. While the file is prepared: spinner plus "Preparing…", button disabled. The browser download is the feedback; no success toast.
  - `RATE_LIMITED`: error toast "Too many exports. Wait a minute and try again." (5000 ms).
  - `TOO_MANY_ROWS`: error toast with the service's sentence: "This report has 62,410 rows. Choose a shorter range; the limit is 50,000."
- **Print.** `Print` opens the print view in a new tab with the same filters (section 10). It does not print the screen.
- **Drill-down.** Every row opens its `href`. A row whose `href` is missing does not render as a link. Opening a row keeps the same tab, as lists do.

## 2. Reports hub `/reports`

- **Breadcrumb:** Reports. **Title:** Reports. **Description:** "Figures from your sales, purchases, payments and stock. Every number opens the document it came from."
- **Layout.** Sections, in this order, each with a 15/500 heading and a grid of cards (`grid gap-4 sm:grid-cols-2 xl:grid-cols-3`). Sections are separated by 24px:
  - **Sales:** Sales register (`/reports/sales-register`), Receivables (`/reports/receivables`)
  - **Purchases:** Purchase register (`/reports/purchase-register`), Payables (`/reports/payables`)
  - **GST:** GST summary (`/reports/gst-summary`)
  - **Stock:** Stock (`/reports/stock`)
  - **Production:** Production output (`/reports/production`)
- **Card.** The whole card is a link. Lucide 18 icon in a 40px `bg-muted rounded-lg` tile, title 15/500, one line of description 14 muted, clamped to two lines. Hover `bg-muted`, focus ring. No "Open" text, no arrow.
- **Copy (proposed).** Sales register: "Invoices issued, with tax." Receivables: "What customers owe, by age. Open a contact for its statement." Purchase register: "Bills received, with tax." Payables: "What you owe suppliers, by age. Open a contact for its statement." GST summary: "Tax by month, for your accountant." Stock: "Valuation, movement and items below reorder level." Production output: "What was made, by recipe."
- **Statement** has no card of its own (it is reached from a row in Receivables or Payables), so it is not listed here.
- **Roles.** The hub shows only the cards the role may open (`listAvailableReports`). Staff: Sales register, and Stock with the copy "Movement and items below reorder level." A section with no visible card is not shown. Hidden, not disabled.
- **Empty.** None: every role has at least one card.
- **Skeleton.** Six card skeletons (tile plus two bars each) and section-heading bars `Skeleton h-4 w-24`.
- **Dark and light.** Cards `bg-card` with the hairline border; tile `bg-muted`.
- **360px.** One column; each card is a full-width tap target (44px minimum height).
- **Numbers.** None on this page.

## 3. Shared filter bar

Used by every report that has filters (ListToolbar pattern, O4). Container `flex flex-wrap items-end gap-3 mb-4`. Labels above inputs (`FormField`, 13/500), never placeholders.

```
From [1 Apr 2026]   To [31 Dec 2026]   Contact [All contacts  v]   [x] Show cancelled   Clear filters
Starts 1 Apr 2026, the Indian financial year.   (caption under From, text-xs muted)
```

- **From, To:** `Input type="date"`, `w-36`. Default: 1 April of the current financial year to today (IST). The caption under From is the only help line.
- **Contact:** `Combobox` `w-52`, "All contacts" first. Lists customers for Sales register and Receivables (Customer and Customer & supplier); suppliers for Purchase register and Payables.
- **Show cancelled:** `Checkbox`, on by default. Only on the two registers.
- **Stock filters** (section 8): Search `Input` `w-full sm:w-72` ("Search name or SKU"), Type `Select` `w-44` ("All types"), Item `Combobox` `w-52` ("All items").
- **Production filter** (section 9): Item `Combobox` `w-52` ("All items").
- **Apply.** Changes apply at once and live in the URL (`from`, `to`, `contact`, `cancelled`, `page`). While the new rows load, the choice shows at once, a spinner sits by the count and the rows dim to 50% (O4). No fade.
- **Validation.** "To" before "From": under To, "Enter an end date on or after the start date." A span over 2 years: under To, "Choose a range of up to 2 years." Both as field errors (section 1).
- **Right end.** Count as muted text ("412 rows"), then `Clear filters` (`ghost`, `sm`) when a filter is set.
- **360px.** From and To share a row (`grid grid-cols-2 gap-3`); each other filter is full width. From `sm` the bar is one wrapping row.
- **Dark and light.** Standard inputs (dark-mode doc: `--card` background, `--input` border, 1px ring in dark).

## 4. Sales register and purchase register

`/reports/sales-register`, `/reports/purchase-register`. Breadcrumb: "Reports › Sales register" / "Reports › Purchase register".

```
Sales register                                                  [Export CSV] [Printer Print]
From [1 Apr 2026]  To [31 Dec 2026]  Contact [All contacts v]  [x] Show cancelled
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ Total of all 412 rows   Count 412   Taxable value 15,000.00   CGST 1,350.00   Total ... │
└────────────────────────────────────────────────────────────────────────────────────────┘
Invoice               Buyer      Taxable value    CGST     SGST    IGST        Total
INV/2026-27/0004      Buyer A       10,000.00     900.00   900.00    —      11,800.00  >
19 Dec 2026
INV/2026-27/0003      Buyer B        5,000.00     450.00   450.00    —       5,900.00  >
18 Dec 2026
Sum of issued invoices dated 1 Apr 2026 to 31 Dec 2026. Cancelled invoices are listed at 0 and not counted.
                                                               < Previous   Page 1 of 9   Next >
```

- **Layout.** Columns, in order: **Invoice** (number 14/500, date under it in caption, first column, sticky), **Buyer** (14/400, truncates), **Taxable value**, **CGST**, **SGST**, **IGST**, **Total** (500), **Status** (only when a cancelled row is on the page). Purchase register: **Bill** (our number, bill date under it), **Bill no.** (supplier's), **Supplier**, **Taxable value**, **CGST**, **SGST**, **IGST**, **Round-off**, **Total**, **Status**.
- **Cancelled rows.** Muted text for the whole row; amounts show `0.00`; chip "Cancelled". They still open their document.
- **Zero tax** (an IGST cell on an intra-state bill, or a bill of supply): `—`, the empty-value rule (O3).
- **Bill of supply** (sales): a normal row with zero tax.
- **Empty.** "No invoices in this period. Try a wider range." (register) / "No bills in this period. Try a wider range." (purchases).
- **Error and filtered empty:** section 1.
- **Skeleton.** Summary strip as four bars; five rows at `h-12`.
- **Dark and light.** Standard table tokens; the status chip is outline with muted text.
- **360px.** Invoice column sticky; the other columns scroll. Summary strip two columns.
- **Numbers.** Money right-aligned, `tabular-nums`, header right-aligned. The strip uses the same format.
- **CSV and print.** `sales-register_<from>_<to>.csv` (contract, section 6). CSV and print add the totals row at the end. Print: section 10.
- **Drill-down.** Row to `/sales/<id>` or `/purchases/<id>`. Cancelled rows open the document too.

## 5. GST summary

`/reports/gst-summary`. Breadcrumb: "Reports › GST summary". Owner and Admin only.

- **Layout.** Filter bar with From and To only (no contact). One row per calendar month in the range, including empty months as zeros. Two-level header: **Value** (Sales value, Bills of supply, Purchase value), **Output tax** (CGST, SGST, IGST), **Input tax, claimable** (CGST, SGST, IGST), **Not claimable** (CGST, SGST, IGST), **Net payable**, and a last column **Registers** with two text links, "Sales" and "Purchases" (`text-primary`, underlined on hover). The links open the two registers with the month's dates set, as the contract allows.
- **Month column.** First column, sticky. Text "Apr 2026".
- **Summary strip.** The column totals over all months, in the same `dl`.
- **Net.** A minus sign means more input tax to claim than output tax to pay in that month. It is shown as it is.
- **Note under the table** (text-sm muted, fixed): "For your accountant to file. Moppo does not file GST." The same line ends the CSV and the print view.
- **Empty.** No document at all in the range: no table; empty state "No sales or bills in this period. Try a wider range." Months with no documents show as dashes in a table that has data.
- **Error and filtered empty:** section 1 (no filtered empty here; the page has no contact filter).
- **Skeleton.** Strip as four bars; five rows of month-shaped bars.
- **Dark and light.** Standard tokens. Two-level header row uses `text-muted-foreground`, 13/500, with a `border-b` between the groups.
- **360px.** Month column sticky; the table scrolls. Strip two columns. The note wraps.
- **Numbers.** Money right-aligned; the minus sign is `−`. No totals across columns with different rules: every column is money.
- **CSV and print.** `gst-summary_<from>_<to>.csv`, ending with the fixed line. Print is landscape with the note in the footer.
- **Drill-down.** Month rows do not open anything (contract). The "Sales" and "Purchases" links carry the month dates.

## 6. Receivables and payables ageing

`/reports/receivables`, `/reports/payables`. Breadcrumb: "Reports › Receivables" / "Reports › Payables".

- **Filter bar.** Contact only. No date range: the report is as of today (contract, section 1).
- **Caption under the title:** "As of 20 Dec 2026. Buckets count days from the invoice date." (Payables: "from the bill date").
- **Layout.** Columns: **Contact** (name, contact code under it in caption, sticky), **0 to 30 days**, **31 to 60 days**, **61 to 90 days**, **Over 90 days**, **Open** (500), **On account**, **Net** (500). Rows largest Open first, then name. Empty bucket `—`.
- **Summary strip.** Totals of the four buckets, Open, On account, Net.
- **Colour.** None on the buckets. A colour for "Over 90 days" is a later choice for the owner; kept neutral so the page stays calm.
- **Row.** The whole row opens the statement (section 7). The basis line adds: "Click a contact to see its statement."
- **Empty.** "No open invoices." (Receivables) / "No open bills." (Payables), with a line that says on-account money is listed when there is some. No button.
- **Error, filtered empty, skeleton:** section 1 (skeleton: five rows with eight column bars).
- **Dark and light.** Standard tokens.
- **360px.** Contact column sticky; the bucket columns scroll.
- **Numbers.** Money right-aligned. Net negative shows `−` (the contact is ahead).
- **CSV and print.** `receivables_<today>.csv` and `payables_<today>.csv`. Totals row at the end in both.
- **Drill-down.** Row to `/reports/statement/<contactId>?side=RECEIVABLE` (or `PAYABLE`).

## 7. Statement

`/reports/statement/[contactId]`. Breadcrumb: "Reports › Receivables › {contact name}" or "Reports › Payables › {contact name}"; on a phone, "Receivables › {name}" (the earlier crumb drops, O2).

- **Title:** the contact's name. **Description:** "Customer · DLR-001" (O5 pattern). For a Customer & supplier contact the side is set by the `Side` select.
- **Filter bar:** From, To (default: this financial year). `Side` `Select` ("Customer", "Supplier") shown only when the contact is Customer & supplier; otherwise the side comes from the type.
- **Layout.** Columns: **Document** (number 14/500, date under it in caption, sticky; the opening row shows "Opening balance" in muted text with the caption "Before 1 Apr 2026"), **Type** (word: Invoice, Bill, Receipt, Payment; muted), **Reference** (bill number or payment reference), **Debit** (₹), **Credit** (₹), **Balance** (₹, 500).
- **Balance.** Amount owed on this side. A negative balance shows the amount and the word "on account" in muted text after it (`1,200.00 on account`), so no minus sign is needed.
- **Opening row.** First, not a link, not counted in Debit or Credit.
- **Running balance.** Computed over the whole set, so page 2 continues page 1 (contract).
- **Summary strip.** Opening, Debit, Credit, Closing balance. The closing line gets "On account" under it when negative.
- **Empty.** No entries in range: the opening row and a muted line "No entries in this period."
- **Error:** `NOT_FOUND` and `FORBIDDEN` per section 1. Skeleton: strip plus five rows.
- **Dark and light.** Standard tokens.
- **360px.** Document column sticky; the rest scroll. Strip two by two.
- **Numbers.** Money right-aligned; Balance is the strongest figure in the row (500).
- **CSV and print.** `statement_<from>_<to>.csv` (no contact name in the file name, per the security points). Print view adds the company header (section 10).
- **Drill-down.** Each entry opens its document: `/sales/<id>`, `/purchases/<id>` or `/payments/<id>` by type. The opening row does not link.

## 8. Stock reports

`/reports/stock?tab=valuation|movement|low`. Breadcrumb: "Reports › Stock". Production and Stock use the same link-tab pattern.

- **Header.** Title "Stock". Description: "Stock on hand, what moved, and what is below its reorder level."
- **Tabs.** `Tabs` in the default style (no new accent). "Valuation", "Movement", "Low stock". Owner and Admin see all three. Staff see Movement and Low stock; Valuation is not rendered. The tab is in the URL; default is the first visible tab.

**Valuation** (owner and admin). "At current cost" label beside the total (decision 6).
- **Filters:** Search, Type, and Status `Select` (default "Active"; "Archived", "All"), with "Include zero stock" `Checkbox` (off).
- **Columns:** **Item** (name, SKU under it, sticky), **Type**, **Unit**, **On hand**, **Cost price** (₹), **Value** (₹, 500). An item with stock and no cost price: Cost price "No cost set" in muted text, Value `—`.
- **Summary strip:** Count and Value (at current cost).
- **Empty:** "No stock on hand. Add opening stock to see its value." with `Add opening stock` (`outline`, to `/stock/opening`).
- **Drill-down:** row to `/items/<id>` (stock ledger).

**Movement** (any member).
- **Filters:** From, To (default this financial year), Item (`Combobox`, "All items"), Type, Search.
- **Columns:** **Item** (SKU under, sticky), **Unit**, **Opening**, **In**, **Out** (shown as a positive number), **Closing** (500). Quantities only, no money (staff rule).
- **Summary strip:** Count of items only. Totals across items are not shown: units differ. Caption: "Totals are not added across items, because units differ."
- **Empty:** "No stock moved in this period. Try a wider range."
- **Drill-down:** row to `/items/<id>`.

**Low stock** (any member).
- **Filters:** Search, Type. No dates.
- **Columns:** **Item** (SKU under, sticky), **Unit**, **On hand**, **Reorder level**, **Short by** (500, `text-warning`). Largest shortfall first. No cost.
- **Summary strip:** Count, "3 items at or below reorder level."
- **Empty:** "Nothing is below its reorder level." No button.
- **Drill-down:** row to `/items/<id>`.

- **Error, filtered empty, skeleton:** section 1 (skeleton per tab shape).
- **Dark and light.** Standard tokens. The Short by figure is the only coloured figure in the reports (warning text, O1).
- **360px.** Item column sticky; the tables scroll. Tabs scroll sideways only if they do not fit; at 360 three short labels fit.
- **Numbers.** Quantities with units; money right-aligned.
- **CSV and print.** `stock-valuation_<today>.csv`, `stock-movement_<from>_<to>.csv`, `low-stock_<today>.csv`. Print prints the open tab.

## 9. Production output

`/reports/production`. Breadcrumb: "Reports › Production output". Owner and Admin only.

- **Filters:** From, To (by completed date, IST), Item `Combobox` ("All items").
- **Layout.** Columns: **Item made** (name, sticky), **Orders** (right), **Quantity made** (right, "120 pcs"), **Parts cost** (₹, right). "Parts cost" is the plain heading for the contract's component cost.
- **Summary strip:** Orders and Parts cost. No quantity total (units differ).
- **Basis line** says cancelled orders are not counted.
- **Empty:** "No production completed in this period. Try a wider range."
- **Error, filtered empty, skeleton:** section 1.
- **Dark and light, 360px:** standard; item column sticky.
- **Drill-down:** row to `/production/recipes/<recipeId>`.
- **CSV and print:** `production-output_<from>_<to>.csv`.

## 10. Print view

- **Route (new):** `/reports/print/<report>` with the same query string as the screen. Opened by `Print` in a new tab. Outside the app shell: no sidebar, no breadcrumb, no account menu. Architect may rename the route.
- **Page size.** Landscape for Sales register, Purchase register, GST summary, Receivables, Payables and Stock movement. Portrait for Statement, Valuation, Low stock and Production output.
- **Top block.** Company name (16/600), GSTIN and address from `getCompanyProfile` (empty parts left out). On the right: report title, range, "Printed 20 Dec 2026". Under it, the basis sentence, and a one-line filter summary ("Contact: Buyer A"). A statement adds the contact's name and code under the company block.
- **Table.** Every row of the filtered set (not the page). The header row repeats on each printed page. Rows do not split across pages. Totals row last, bold, with a hairline above. The GST note sits at the end.
- **Over 50,000 rows:** the view shows the same `TOO_MANY_ROWS` sentence and no table.
- **Colours.** The light palette: the dark tokens sit inside `@media screen` (dark-mode doc), so print is always light.
- **Screen-only bar.** `Print` (`default`, the one primary on this screen) and `Back to report` (`ghost`). Hidden in print.
- **PDF name.** A browser's "Save as PDF" takes its default file name from the page title. Titles are "Sales register, 1 Apr 2026 to 31 Dec 2026" and "Statement, 1 Apr 2026 to 31 Dec 2026". No customer name in the title, even though the body shows it.
- **Roles.** The same check as the screen; `FORBIDDEN` shows the plain message and no data.
- **360px.** The view is for a printer or a desktop; on a phone the table scrolls sideways like the screen.

## 11. Points for Architect, Frontend and Tester

1. **Breadcrumb rows (new).** O2 lists no Reports pages. Add: `/reports` Reports; `/reports/<report>` "Reports › {title}" as in sections 4 to 9; statement as in section 7.
2. **Sidebar.** O12 "Reports" stays a single link to `/reports` (no sub-rows) and loses its "Coming soon" muting when T11 ships.
3. **Tabs.** T11_PLAN says the active tab takes the accent. O1 does not list tabs among accent uses, so this spec uses the default tab style. Owner may decide otherwise.
4. **Summary strip above the table (new).** Totals of all rows sit above the table, so paging never looks like a page total. CSV and print end with the totals row.
5. **Extra GST columns (new).** Taxable value columns (sales, bills of supply, purchases) are shown beside the tax, because the contract's ties (section 4) read them. The plan's column list did not include them.
6. **Print route and page sizes (new).** Proposed in section 10; Architect may change.
7. **Breakpoint.** Specs hold at 360px and at 375px (the UI_HANDOFF checkpoint).
8. **Tester checks.** (a) Staff sees Sales register, Movement and Low stock only, and a direct GST URL shows "Not allowed for your role."; (b) a `to` date before `from` shows the field error; (c) Export disabled on an empty set; (d) a 1-row page at 360 scrolls only the table; (e) the print view titles carry no customer name; (f) each row's link opens a document with the row's amount.

## 12. Charts

One chart per report in the owner's list. Shadcn/ui chart kit (`ChartContainer`, `ChartConfig`, Recharts). Series colour `--chart-1` (and `--chart-2` for a second series), see Colours below; grid lines `--border`, horizontal only; legend `text-muted-foreground`. No gradients, no glow, no entrance animation (bars appear at once, and reduced motion is the same). Charts sit above the summary strip and the table; the table stays as the proof. Charts are on screen only: print and CSV carry the tables.

**Shared rules**

- **Money on axes.** Indian grouping. Axis ticks abbreviated: `₹1 L`, `₹10 L`, `₹1 Cr`. Tooltips and screen-reader text in full: `₹11,80,000.00`. Bar heights are the only place a string becomes a number; no total is ever computed on the chart side.
- **Size.** 240px high from `sm`; 200px at 360px. Two-chart pages stack below `md`.
- **Months.** Every month in the range, zero where empty (same as R3). At 360px, label every third month so labels never overlap; no sideways scroll.
- **Drill.** A bar or segment that drills is a focusable element (Tab, Enter), with the same focus ring as a row. The tooltip also shows on focus. Bars that do not drill are not focusable.
- **Screen readers.** The chart is `role="img"` with an `aria-label` that gives the headline (for example "Sales by month, 1 Apr to 31 Dec 2026: highest Dec 2026, ₹4,20,000.00"). A visually hidden table with the same numbers follows it.
- **Empty.** No data in the range: no chart, one muted line in the card's place ("No sales in this period."). Filters match nothing: "No matches for these filters."
- **Skeleton.** A 240px block with four bar stubs at fixed heights. Not pulsing under reduced motion.
- **Errors.** Charts share the page's result, so they fail with it (section 1). No separate chart error.
- **Units.** No chart adds quantities across items. Where a quantity is charted, it is one item at a time, with its unit on the axis.

**Colours**

Approved on 24 Dec 2026 from the light and dark screenshots of all eight reports. Contrast is against the card; 3:1 is the minimum for a bar.

| Series | Token | Light | Dark | Why |
|---|---|---|---|---|
| The only series in a chart; **In**; **Output tax** | `--chart-1` | `oklch(0.55 0.17 258)`, `#276ed2`, 4.9:1 | `oklch(0.68 0.14 258)`, `#5f99ed`, 6.4:1 | Blue, close to the app's accent |
| **Out**; **Input tax, claimable** | `--chart-2` | `oklch(0.66 0.15 55)`, `#d67523`, 3.3:1 | `oklch(0.77 0.14 65)`, `#f1a048`, 8.7:1 | Orange stays clearly apart from blue in simulated red, green and blue colour blindness |

- **No green or red bars.** Stock going out is usually a sale, and an open amount is not always late. Green and red stay for status text. Orange here means "second series", not a warning, so the legend always shows.
- **One colour per single-series chart.** Ageing buckets, customers and item types are told apart by their labels.
- **Two series at most.** `--chart-3` to `--chart-5` are not approved for use: with red or green colour blindness, 4 looks like 1. A chart that needs a third series needs a new check first.
- **Focus on a bar.** The focus ring is the same blue as the bar, so it hardly shows. In `DrillBar` (`Charts.tsx`) use `stroke-foreground` in place of `stroke-ring`.

**Per report**

| Report | Chart | Axes and units | Drill | Empty |
|---|---|---|---|---|
| Sales register | **Sales by month** (column) and **Top 5 customers** (horizontal bar, to the right on `xl`) | Months (x); ₹ taxable value plus tax, i.e. `total` (y). Customers: name (y), ₹ total (x) | Customer bar opens the register for that customer: `/reports/sales-register` with `contact` set and the same dates | No issued invoices in range |
| Purchase register | **Bills by month** (column) and **Top 5 suppliers** (horizontal bar, to the right on `xl`) | Months (x); ₹ total incl. round-off (y). Suppliers: name (y), ₹ total (x) | Supplier bar opens the purchase register for that supplier with the same dates | No received bills in range |
| Receivables, Payables | **Ageing buckets** (column) and **Biggest debtors** / **Biggest creditors** (horizontal bar, top 5 by open) | Four buckets (x), ₹ open (y). Contacts: name (y), ₹ open (x) | Contact bar opens its statement. Buckets do not drill (the register has no bucket filter). Caption: "Click a contact to see its statement." | No open invoices / bills |
| GST summary | **Tax collected and claimable by month** (grouped column: output tax, input tax claimable) | Months (x); ₹ tax (y) | None. The "Sales" and "Purchases" links in the table are the drill (contract §7) | No sales or bills in range |
| Stock valuation | **Value by item type** (horizontal bar, one bar per type) | Type names (y); ₹ at current cost (x). Up to 8 types, rest as "Other types" | Type bar opens the valuation filtered to that type: `kindId` set | No stock on hand |
| Stock movement | **In and out over time** (grouped column), **only when one item is chosen** | Months (x); quantity with unit from the item (y) | None (the item's ledger is the row link) | No stock moved for this item. Without an item: "Pick one item to see its movement over time. Totals are not added across units." |
| Production output | **Output by month** (column) | Months (x). Without an item: orders completed (count). With an item: quantity made in its unit (y) | None; the recipe is the row link | No production completed |

**Notes for Frontend**

- Bucket chart: use the totals row, not a re-sum.
- Stock valuation: items with no cost count as ₹0 in the chart; the caption says "Items with no cost set count as ₹0."
- Production chart: "Output" is the quantity, never summed across items.

**Chart data Backend returns.** Added to each result, computed over the whole filtered set (not the page), from the same query as the totals. Each is a new field; the contract's `Page` and result types get `chart` (and the two GST fields below).

| Result | Field | Shape |
|---|---|---|
| `salesRegister` | `chart.byMonth` | `{ month: "YYYY-MM", total: DecimalText, count: number }[]`, ISSUED only, zero months included |
| `salesRegister` | `chart.topCustomers` | `{ contactId, name, total: DecimalText, href }[]`, top 5 by `total`; `chart.customerCount` = all customers with sales in range |
| `purchaseRegister` | `chart.byMonth` | `{ month: "YYYY-MM", total: DecimalText, count: number }[]`, RECEIVED only, total includes `roundOff`, zero months included |
| `purchaseRegister` | `chart.topSuppliers` | `{ contactId, name, total: DecimalText, href }[]`, top 5 by `total`; `chart.supplierCount` = all suppliers with bills in range |
| `receivablesAgeing`, `payablesAgeing` | `chart.buckets` | `{ b0_30, b31_60, b61_90, b90plus: DecimalText }` (same as the totals row) |
| `receivablesAgeing`, `payablesAgeing` | `chart.topContacts` | `{ contactId, contactName, open: DecimalText, statementHref }[]`, top 5 by `open` |
| `gstSummary` | `GstMonth.outTax`, `GstMonth.inTaxClaimable` | `outCgst + outSgst + outIgst` and `inCgst + inSgst + inIgst` for the month, `DecimalText` |
| `stockValuation` | `chart.byKind` | `{ kindId, kindName, count, value: DecimalText }[]`, sorted by `value`; `chart.noCostCount` |
| `stockMovement` | `chart.series` | `null` unless `itemId` is set; then `{ unit, points: { month: "YYYY-MM", in: DecimalText, out: DecimalText }[] }`, zero months included |
| `productionOutput` | `chart.byMonth` | `{ month, orders: number, quantity: DecimalText \| null }[]`; `quantity` is set only when `outputItemId` is set |

- **Rule for Backend:** the chart arrays are `GROUP BY` queries on the same filters as the table; they add no paging and no new filters.
- **Contract.** `T11_CONTRACT.md` §12 (commit `ef80efc`) carries these fields, including the purchase chart. Backend builds from the contract; this table is the screen side.

## 13. Not in this doc

Profit and loss, margins, print or CSV charts, saved reports, `.xlsx`, server PDF, past-date ageing, per-warehouse stock, customer grouping (V2), and anything under `src/`. Not charted: Statement and Low stock (their tables carry the view).
