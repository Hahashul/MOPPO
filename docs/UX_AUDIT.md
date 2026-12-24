# UX audit

24 Dec 2026. Scope: every module in V1, for three people: the factory owner, a staff member and the accountant.

**Basis.** Design docs, the code at `eb35577`, and the existing report screenshots (1280 and 360 px, light and dark). The app was not run for this audit. A click-through test follows, and its findings go into section 6.

**Severity**
- **High:** a daily question can't be answered, or a link fails.
- **Medium:** there is a way, but it is slow, unclear or easy to miss.
- **Low:** untidy, no time lost.

**Not listed because it is done or being built:** primary colour contrast, theme switch, toasts, report charts, invoice due date.

---

## 1. Missing links

The rule: **if a screen names a record, that name opens the record.** This holds for a bill, invoice, payment, production order, recipe, item or contact. If a screen shows a total, the total opens the rows behind it.

TallyPrime works this way: from Stock Summary you go down to an item, then a month, then the vouchers that moved it [1]. Enter opens a voucher from the last level of a report [2]. In Odoo, a product page opens that product's stock moves, and each move shows its reference [3].

**33 missing links: 26 where the name or number is shown but not linked correctly, and 7 where the related records are not shown at all.** Both tables are ranked by how often an owner is likely to hit them. That ranking is a judgement, not usage data.

### 1a. Shown, but not linked correctly (26)

"None" means the page already receives the id, so only the screen changes.

| # | Screen | Field | Should open | Data needed from Backend |
|---|---|---|---|---|
| 1 | Stock history | Entry, on every line caused by an invoice. Today it says only "Removed" or "Added" | `/sales/[id]` | `saleNumber` on ledger lines. `refType` and `refId` are already sent. No migration |
| 2 | Contact, Balance card | "Open invoices", count and amount | `/reports/statement/[id]?side=RECEIVABLE` | None |
| 3 | Contact, Balance card | "Open bills", count and amount | `/reports/statement/[id]?side=PAYABLE` | None |
| 4 | Sales list | Customer. A click opens the invoice, not the customer | `/contacts/[id]` | None |
| 5 | Purchases list | Supplier, same as above | `/contacts/[id]` | None |
| 6 | Payments list | Contact, same as above | `/contacts/[id]` | None |
| 7 | Invoice | Item name in the Items table | `/items/[id]` | None |
| 8 | Bill | Item name in the Items table | `/items/[id]` | None |
| 9 | Draft invoice | Items named in the "Short of" alert, and On hand | `/stock/[itemId]` | None |
| 10 | Items list | On hand | `/stock/[itemId]` | None |
| 11 | Report: Production output | The whole row. **It points to `/production/recipes/[id]`, and that page does not exist**, so it ends on "not found" | `/production/recipes/[id]/edit` | Correct the `href` the report sends |
| 12 | Statement | Contact name in the heading | `/contacts/[id]` | None |
| 13 | Report: Stock movement | In, Out. The row opens the item, which doesn't explain the figures | `/stock/[itemId]` | Change the `href` the report sends |
| 14 | Report: Stock valuation | On hand. Same wrong target | `/stock/[itemId]` | Change the `href` the report sends |
| 15 | Report: Sales register | Buyer | `/contacts/[id]` | `contactId` on each row |
| 16 | Report: Purchase register | Supplier | `/contacts/[id]` | `supplierId` on each row |
| 17 | Contact, Balance card | "On account" | `/payments?contact=[id]` | None. The payments service already filters by contact; the page has to read it from the address |
| 18 | Contact, Summary card | "Bills received" and "Value received" | `/purchases?supplier=[id]&status=RECEIVED` | None |
| 19 | Contact, Summary card | "Last bill" date | `/purchases/[id]` | `lastBillId` in the summary |
| 20 | Production order | The recipe is not linked, not even in the "Recipe changed" alert | `/production/recipes/[id]/edit` | None |
| 21 | Production orders list | Item made | `/items/[id]` | `outputItemId` on each row |
| 22 | Report: Production output | Orders (a count) | `/production/orders`, filtered | Recipe and date filters on the orders list |
| 23 | Record payment | Invoice or bill number beside each amount box | The document, **in a new tab** so typed amounts are not lost | None |
| 24 | Recipes list | Item made | `/items/[id]` | None |
| 25 | Cancel an invoice or bill | "This invoice has payments (…)" lists the numbers as text | `/payments/[id]` | Payment ids in the error details |
| 26 | Stock history | "Reversal" and "Reversed" lines don't point at each other | The matching line | None if on the same page. Otherwise a cursor for that line |

### 1b. Related records not shown at all (7)

| # | Screen | Missing | Should open | Data needed from Backend |
|---|---|---|---|---|
| 27 | Contact (customer) | Their invoices. A supplier page has a Bills card; a customer page has nothing | `/sales/[id]`, and "All invoices" to `/sales?customer=[id]` | None. The sales list already filters by customer |
| 28 | Contact | A "Statement" button. It can only be reached through Receivables or Payables | `/reports/statement/[id]` | None |
| 29 | Contact | Their payments | `/payments/[id]`, and "All payments" to `/payments?contact=[id]` | None. See 17 |
| 30 | Payments list | Which invoice or bill the money settled | `/sales/[id]` or `/purchases/[id]` | Settled documents on each row: type, id, number |
| 31 | Item | The invoices and bills it is on. Stock items get this through 1; services have no history at all | `/sales/[id]`, `/purchases/[id]` | Item filter on both lists |
| 32 | Item | Its recipe, and the recipes that use it as a part | `/production/recipes/[id]/edit` | Recipe id by item made, and by part |
| 33 | Production order, completed | The stock it moved. Parts link to the item, not to its history | `/stock/[itemId]` | None |

### 1c. How to build them

- In `RecordTable` the row link covers the whole row. A second link in a cell needs `relative z-10`, as the menu cell already has.
- **Sales, Purchases, Payments:** make Number the first column with the row link, and give the contact its own linked column. This also removes the number or date that is printed twice in each row today. On phones, show the contact as plain text under the number and let the row open the document, because two links in one narrow cell are easy to mistap.
- **Stock history labels:** "Sale", "Sale cancelled" and "Invoice edited", each with the invoice number as the link. Same style as Purchase and Production.
- Use the existing link style: primary colour, underline on hover.

### 1d. Leave as plain text

- Manual adjustments and opening stock. No document exists; the note gives the reason.
- "By" names. There is no page for a user.
- Item names inside confirm dialogs. A link there would drop the action halfway.

### 1e. Dashboard (T13)

The planned dashboard must follow the same rule from the start. Not counted above.

| Figure | Opens |
|---|---|
| Today's sales, this month's sales | Sales register with those dates |
| Receivables, payables | The report of that name |
| Low stock | Stock, filtered to low |
| Overdue | Receivables, showing overdue only. Needs the due date first |

### 1f. Already linked

- Stock history to bills and production orders.
- Invoice and bill to their contact, payments and stock lines.
- Payment to its contact and the documents it settled.
- Supplier page to its bills.
- Register, ageing and statement rows to their documents, and charts to their rows.

---

## 2. Top problems

| # | Severity | Where | Problem | Why it matters |
|---|---|---|---|---|
| 1 | High | All modules | 33 missing links (section 1). Stock history doesn't say which invoice took the stock | The owner sees a number and can't find out why |
| 2 | High | Customer page | No invoices, payments or statement | "What does this customer owe, and for what?" is the most common question in a small business |
| 3 | High | Production output report | Every row leads to a page that doesn't exist | It looks broken |
| 4 | High | Menu | On a first visit Selling and Buying are closed while Settings is open. Invoices sit behind a closed heading | The daily work is hidden and the yearly work is on show |
| 5 | High | Dashboard | Shows only how many contacts and items exist | The first screen answers no daily question. Agreed as T13 |
| 6 | High | Everywhere | No search from the top bar. You must know the right module first | Zoho Books, QuickBooks Online and TallyPrime all let you look something up from any screen [4][5][6]. Moved to V2 earlier, so this is a scope decision |
| 7 | Medium | Sales, Purchases | The lists don't show paid or unpaid | Finding unpaid invoices means leaving for a report |
| 8 | Medium | Menu | Payments sits under Selling, but it also holds payments to suppliers | An accountant paying a bill looks under Buying |
| 9 | Medium | Menu | Two greyed rows open nothing: "Customer groups & pricing" and "Team & roles" | Dead ends |
| 10 | Medium | Menu, headings, buttons | The menu says Sales, the button says New invoice. The menu says Purchases, the button says Add bill | Two words for one thing |
| 11 | Medium | Breadcrumb, Cancel, Discard | They go to the bare list, so the search, filters and page number are lost. Browser Back keeps them | You start the search again after every record |
| 12 | Medium | Phone | The breadcrumb shows only the current page, with no link to the list | The way back is Home or the menu |
| 13 | Medium | Browser tabs and history | Every page has the same title | Three open invoices look the same |
| 14 | Medium | Missing or wrong address | There is no "not found" page of our own | The visitor gets a bare error with no way on |
| 15 | Medium | Menu, staff | Staff see Custom fields and Item types, then get sent away | It looks like a fault. Belongs with T12 |
| 16 | Medium | Reports, phone | Export, Print, filters and totals come before the data. The first row is at or below the bottom of the screen | You scroll before you see one number |
| 17 | Medium | GST summary, 1280 px | "Not claimable" and "Net payable" are cut off, with no sign that there is more to the right | These are the columns the accountant came for |
| 18 | Medium | Report dates | "Starts 1 Apr 2026, the Indian financial year" stays after From is changed to another date | The caption contradicts the field above it |
| 19 | Medium | Reports, wording | "Contact" as a filter on receivables, "Buyer" in the register, "Customer" elsewhere. "On account", "Buckets", "Net", "Total of all 1 row" | Hard to read for someone who is not an accountant |
| 20 | Medium | Lists, phone | The specs promise stacked cards. The lists are tables with columns hidden | You can't see the date or number column without opening the record. Needs a decision |
| 21 | Low | Report filters, 1280 px | From and To sit higher than the other filters | Uneven row |
| 22 | Low | Contact page | "Add bill" opens an empty form instead of one with this supplier chosen. The field is "Segment" here and "Customer group" in the form | Extra typing, two names |
| 23 | Low | Production orders | No sort and no date filter, unlike Sales, Purchases and Payments | One list behaves differently |
| 24 | Low | Reports page | Seven cards under five headings, mostly one card each. A report called "Stock" has the same name as the Stock screen. Low stock and Statement appear only in card text | You read the page instead of scanning it |

No problem was seen in the two dark screenshots.

---

## 3. Finding things in two clicks

Counted from the dashboard on a first visit. Typing a name is not counted as a click.

| Looking for | Today | Proposed |
|---|---|---|
| An invoice | 3: open Selling, Sales, the row | **2:** Invoices, the row |
| A bill | 3: open Buying, Purchases, the row | **2:** Bills, the row |
| A customer | 2: Contacts, the row | 2, no change |
| A customer's invoices | 5: open Selling, Sales, open the customer filter, choose the customer, the row | **3:** Contacts, the customer, the invoice |
| A customer's statement | 3: Reports, Receivables, the row. A customer with nothing due is not listed | **3:** Contacts, the customer, Statement. Works for everyone |
| An item | 2: Items, the row | 2, no change |
| Why an item's stock changed | 2 to the history, then a dead end for sales | **3:** Stock, the item, the invoice |
| A report | 2: Reports, the card | 2, no change |

---

## 4. Navigation map

Selling and Buying hold one useful page each once Payments moves out, so the two headings only add a click. The proposal drops them and names each page after what is in it.

| Today | Proposed | Page |
|---|---|---|
| Dashboard | Dashboard | `/dashboard` |
| Selling > Sales | **Invoices** | `/sales` |
| Buying > Purchases | **Bills** | `/purchases` |
| Selling > Payments | **Payments** (received and paid) | `/payments` |
| Contacts | Contacts | `/contacts` |
| Inventory > Items, Stock, Production | Inventory > Items, Stock, Production | no change |
| Reports | Reports | `/reports` |
| Settings > Company, Custom fields, Item types and units | Settings, **closed at first** | no change |
| Greyed: Customer groups & pricing, Team & roles | **Hidden** until they work | none |

That gives eight rows, all visible without scrolling, with daily work at the top. Page addresses stay the same, so saved links keep working.

**This changes the agreed menu, which groups pages by business flow. It needs the owner's approval.** If the groups stay: open Selling and Buying on the first visit, close Settings, and move Payments out to its own row.

**Breadcrumbs and back**
- Keep the breadcrumb as the place in the app, not the pages visited. This is the usual advice [7].
- The list link in a breadcrumb returns to the list with its last search and filters. So do Cancel and Discard.
- Phones show the parent as a back link: "‹ Invoices", then the record name.

**Lists**
- Every list has the same row in the same order: search, status, contact, dates, sort, count.
- Filters in use are visible, with one "Clear filters" link. Baymard found that 28% of shopping sites don't show which filters are on [8]. That is e-commerce, but the problem is the same.

**Empty and error screens**
- Three cases, three texts: nothing yet (say what goes here, one button), nothing matches (one button, Clear filters), and not found or no access (say which, one button back to the list).
- The first two exist and are good. The third is missing.

**Wording**

| Now | Use |
|---|---|
| Buyer, Contact (on sales screens) | Customer |
| Contact (on purchase screens) | Supplier |
| On account | Not yet matched to an invoice (or bill) |
| Buckets | How late |
| Total of all 1 row | Total |
| Segment | Customer group |
| Stock (the report) | Stock value and movement |
| Add bill | New bill, to match New invoice |

"How late" is right only once the report counts from the due date. Until then use "Age".

---

## 5. Smallest fixes, in order

No new features. Sizes: **S** is one or two files, **M** is a few files or needs Backend too.

### Before V1 launch

| Order | Fix | Solves | Size |
|---|---|---|---|
| 1 | Correct the Production output link | Problem 3, link 11 | S |
| 2 | Send `saleNumber` and link sale lines in stock history | Link 1 | S |
| 3 | Customer page: Invoices card (copy the Bills card), Statement button, linked balances | Problem 2, links 2, 3, 27, 28 | M |
| 4 | Lists: Number first, contact as its own link | Links 4, 5, 6 | S |
| 5 | Link the other names whose ids are already on the page | Links 7 to 10, 12, 18, 20, 33 | S |
| 6 | Point the stock reports at stock history, and link names in the registers | Links 13 to 16 | S |
| 7 | Menu: the map in section 4, once approved | Problems 4, 8, 9, 10 | S |
| 8 | A title for every page, and one "not found" page | Problems 13, 14 | S |
| 9 | Remember list filters in the breadcrumb, Cancel and Discard. Add the parent link on phones | Problems 11, 12 | M |
| 10 | GST summary: make the last two columns fit or show that the table scrolls. Hide the year caption when From changes. Line up the filters | Problems 17, 18, 21 | S |
| 11 | Phone reports: put Export and Print on one row with the title | Problem 16 | S |
| 12 | Wording table | Problems 10, 19, 22 | S |
| 13 | Payments by contact: read the filter on the page, add the card and the links | Links 17, 29 | S |
| 14 | Dashboard (T13), built with the links in 1e | Problem 5 | Already planned |
| 15 | Hide pages staff can't open (with T12) | Problem 15 | Already planned |

### Later

| Fix | Solves |
|---|---|
| Search from the top bar for invoices, bills, contacts, items and reports. Highest value on this list | Problem 6 |
| Paid, part paid, unpaid in the Sales and Purchases lists | Problem 7 |
| Remaining links: 19, 21 to 26, 30 to 32 | Section 1 |
| Phone lists as cards, if the owner wants them | Problem 20 |
| "Add bill" with the supplier already chosen | Problem 22 |
| Sort and dates on production orders | Problem 23 |
| Reports page: fewer headings, Low stock and Statement as their own cards | Problem 24 |

### Decisions for the owner

1. **Menu:** the flat map in section 4, or keep the groups? Recommended: the flat map.
2. **Search from the top bar:** stay after launch? Recommended: yes. With the links and the new menu, most lookups take two or three clicks without it.
3. **Phone lists:** tables or cards? Recommended: tables for launch.

---

## 6. Click-through findings

Waiting for the test. Each finding gets a severity, the screen, what is wrong, the smallest fix, and before launch or later.

---

## 7. Not checked, and corrections to other docs

**Not checked**
- Form behaviour, loading states, tap sizes, and anything seen only while using the app. The click-through covers these.
- Dark mode beyond two report screenshots.
- Competing apps were not opened. The points above come from search summaries of the pages listed below.

**`UI_HANDOFF.md` to correct**
- O2 still says phones show up to two crumbs. The app shows one, or two on an Edit page.
- O2 has no rows for Sales, Payments or Reports.
- It says no default item types or units are set up for a new company. They are.

---

## Sources

1. TallyPrime, Stock Summary: https://help.tallysolutions.com/tally-prime/inventory-reports/track-your-inventory-stock-summary-tally/
2. TallyPrime, keyboard shortcuts: https://help.tallysolutions.com/keyboard-shortcuts-tally-prime/
3. Odoo 20, stock report: https://www.odoo.com/documentation/20.0/applications/inventory_and_mrp/inventory/warehouses_storage/reporting/detailed_stock.html
4. Zoho Books, getting around: https://www.zoho.com/en-ng/books/help/getting-started/navigating-zoho-books.html
5. QuickBooks Online, search: https://quickbooks.intuit.com/learn-support/en-us/help-article/bank-transactions/search-transactions-quickbooks-online/L4hBemuUP_US_en_US
6. TallyPrime, Go To: https://tallysolutions.com/tally/tallyprime-go-to-feature-faster-navigation/
7. Nielsen Norman Group, breadcrumbs: https://www.nngroup.com/articles/breadcrumbs/
8. Baymard, product lists and filters: https://baymard.com/research-articles/current-state-product-list-and-filtering
