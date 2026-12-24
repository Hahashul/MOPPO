# UX audit

24 Dec 2026. Scope: every module in V1, for three people: the factory owner, a staff member and the accountant.

**Basis.** Design docs, the code at `eb35577`, and the existing report screenshots (1280 and 360 px, light and dark). Sections 1 to 5 come from reading, not from running the app. A separate click-through test on desktop, as the owner, is in section 6.

**Severity**
- **High:** a daily question can't be answered, or a link fails.
- **Medium:** there is a way, but it is slow, unclear or easy to miss.
- **Low:** untidy, no time lost.

**Decided on 24 Dec**
- The menu keeps its groups, and they are open on a first visit.
- Search from the top bar is built before launch: `SEARCH_SPEC.md`.
- Phone screens are not a priority. Phone problems stay listed, marked after V1. Existing phone behaviour stays as it is: tables scroll sideways.

**Not listed because it is done or being built:** primary colour contrast, theme switch, toasts, report charts, invoice due date.

---

## 1. Missing links

The rule: **if a screen names a record, that name opens the record.** This holds for a bill, invoice, payment, production order, recipe, item or contact. If a screen shows a total, the total opens the rows behind it.

TallyPrime works this way: from Stock Summary you go down to an item, then a month, then the vouchers that moved it [1]. Enter opens a voucher from the last level of a report [2]. In Odoo, a product page opens that product's stock moves, and each move shows its reference [3].

**33 missing links: 26 where the name or number is shown but not linked correctly, and 7 where the related records are not shown at all.** Both tables are ranked by how often an owner is likely to hit them. That ranking is a judgement, not usage data.

### 1a. Shown, but not linked correctly (26)

"None" means the page already receives the id, so only the screen changes.

| # | Screen | Field | Should open | Data needed from Backend | When |
|---|---|---|---|---|---|
| 1 | Stock history | Entry, on every line caused by an invoice. Today it says only "Removed" or "Added" | `/sales/[id]` | `saleNumber` on ledger lines. `refType` and `refId` are already sent. No migration | Before launch |
| 2 | Contact, Balance card | "Open invoices", count and amount | `/reports/statement/[id]?side=RECEIVABLE` | None | Before launch |
| 3 | Contact, Balance card | "Open bills", count and amount | `/reports/statement/[id]?side=PAYABLE` | None | Before launch |
| 4 | Sales list | Customer. A click opens the invoice, not the customer | `/contacts/[id]` | None | Before launch |
| 5 | Purchases list | Supplier, same as above | `/contacts/[id]` | None | Before launch |
| 6 | Payments list | Contact, same as above | `/contacts/[id]` | None | Before launch |
| 7 | Invoice | Item name in the Items table | `/items/[id]` | None | Before launch |
| 8 | Bill | Item name in the Items table | `/items/[id]` | None | Before launch |
| 9 | Draft invoice | Items named in the "Short of" alert, and On hand | `/stock/[itemId]` | None | Before launch |
| 10 | Items list | On hand | `/stock/[itemId]` | None | Before launch |
| 11 | Report: Production output | The whole row. **It points to `/production/recipes/[id]`, and that page does not exist**, so it ends on "not found" | `/production/recipes/[id]/edit` | Correct the `href` the report sends | Before launch |
| 12 | Statement | Contact name in the heading | `/contacts/[id]` | None | Before launch |
| 13 | Report: Stock movement | In, Out. The row opens the item, which doesn't explain the figures | `/stock/[itemId]` | Change the `href` the report sends | Before launch |
| 14 | Report: Stock valuation | On hand. Same wrong target | `/stock/[itemId]` | Change the `href` the report sends | Before launch |
| 15 | Report: Sales register | Buyer | `/contacts/[id]` | `contactId` on each row | Before launch |
| 16 | Report: Purchase register | Supplier | `/contacts/[id]` | `supplierId` on each row | Before launch |
| 17 | Contact, Balance card | "On account" | `/payments?contact=[id]` | None. The payments service already filters by contact; the page has to read it from the address | Before launch |
| 18 | Contact, Summary card | "Bills received" and "Value received" | `/purchases?supplier=[id]&status=RECEIVED` | None | Before launch |
| 19 | Contact, Summary card | "Last bill" date | `/purchases/[id]` | `lastBillId` in the summary | After V1 |
| 20 | Production order | The recipe is not linked, not even in the "Recipe changed" alert | `/production/recipes/[id]/edit` | None | Before launch |
| 21 | Production orders list | Item made | `/items/[id]` | `outputItemId` on each row | After V1 |
| 22 | Report: Production output | Orders (a count) | `/production/orders`, filtered | Recipe and date filters on the orders list | After V1 |
| 23 | Record payment | Invoice or bill number beside each amount box | The document, **in a new tab** so typed amounts are not lost | None | After V1 |
| 24 | Recipes list | Item made | `/items/[id]` | None | After V1 |
| 25 | Cancel an invoice or bill | "This invoice has payments (…)" lists the numbers as text | `/payments/[id]` | Payment ids in the error details | After V1 |
| 26 | Stock history | "Reversal" and "Reversed" lines don't point at each other | The matching line | None if on the same page. Otherwise a cursor for that line | After V1 |

### 1b. Related records not shown at all (7)

| # | Screen | Missing | Should open | Data needed from Backend | When |
|---|---|---|---|---|---|
| 27 | Contact (customer) | Their invoices. A supplier page has a Bills card; a customer page has nothing | `/sales/[id]`, and "All invoices" to `/sales?customer=[id]` | None. The sales list already filters by customer | Before launch |
| 28 | Contact | A "Statement" button. It can only be reached through Receivables or Payables | `/reports/statement/[id]` | None | Before launch |
| 29 | Contact | Their payments | `/payments/[id]`, and "All payments" to `/payments?contact=[id]` | None. See 17 | Before launch |
| 30 | Payments list | Which invoice or bill the money settled | `/sales/[id]` or `/purchases/[id]` | Settled documents on each row: type, id, number | After V1 |
| 31 | Item | The invoices and bills it is on. Stock items get this through 1; services have no history at all | `/sales/[id]`, `/purchases/[id]` | Item filter on both lists | After V1 |
| 32 | Item | Its recipe, and the recipes that use it as a part | `/production/recipes/[id]/edit` | Recipe id by item made, and by part | After V1 |
| 33 | Production order, completed | The stock it moved. Parts link to the item, not to its history | `/stock/[itemId]` | None | Before launch |

### 1c. How to build them

- In `RecordTable` the row link covers the whole row. A second link in a cell needs `relative z-10`, as the menu cell already has.
- **Sales, Purchases, Payments:** make Number the first column with the row link, and give the contact its own linked column. This also removes the number or date that is printed twice in each row today.
- **Stock history labels:** "Sale", "Sale cancelled" and "Invoice edited", each with the invoice number as the link. Same style as Purchase and Production.
- Use the existing link style: primary colour, underline on hover.
- **Staff can't open statements, receivables or payables.** For them, links 2 and 3 stay plain text and the Statement button (28) is not shown. A link that is refused is worse than no link.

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

| # | Severity | Where | Problem | Why it matters | When |
|---|---|---|---|---|---|
| 1 | High | All modules | 33 missing links (section 1). Stock history doesn't say which invoice took the stock | The owner sees a number and can't find out why | 23 before launch, 10 after V1 |
| 2 | High | Customer page | No invoices, payments or statement | "What does this customer owe, and for what?" is the most common question in a small business | Before launch |
| 3 | High | Production output report | Every row leads to a page that doesn't exist | It looks broken | Before launch |
| 4 | High | Menu | On a first visit Selling and Buying are closed while Settings is open. Invoices sit behind a closed heading | The daily work is hidden and the yearly work is on show | Before launch |
| 5 | High | Dashboard | Shows only how many contacts and items exist | The first screen answers no daily question. Agreed as T13 | Before launch |
| 6 | High | Everywhere | No search from the top bar. You must know the right module first | Zoho Books, QuickBooks Online and TallyPrime all let you look something up from any screen [4][5][6]. Spec: `SEARCH_SPEC.md` | Before launch |
| 7 | Medium | Sales, Purchases | The lists don't show paid or unpaid | Finding unpaid invoices means leaving for a report | After V1 |
| 8 | Medium | Menu | Payments sits under Selling, but it also holds payments to suppliers | An accountant paying a bill looks under Buying. The agreed groups stay, and an open menu shows Payments anyway | No change |
| 9 | Medium | Menu | Two greyed rows open nothing: "Customer groups & pricing" and "Team & roles" | Dead ends | Before launch |
| 10 | Medium | Menu, headings, buttons | The menu says Sales, the button says New invoice. The menu says Purchases, the button says Add bill | Two words for one thing | Before launch |
| 11 | Medium | Breadcrumb, Cancel, Discard | They go to the bare list, so the search, filters and page number are lost. Browser Back keeps them | You start the search again after every record | Before launch |
| 12 | Medium | Phone | The breadcrumb shows only the current page, with no link to the list | The way back is Home or the menu | After V1 |
| 13 | Medium | Browser tabs and history | Every page has the same title | Three open invoices look the same | Before launch |
| 14 | Medium | Missing or wrong address | There is no "not found" page of our own | The visitor gets a bare error with no way on | Before launch |
| 15 | Medium | Menu, staff | Staff see Custom fields and Item types, then get sent away | It looks like a fault. Belongs with T12 | Before launch |
| 16 | Medium | Reports, phone | Export, Print, filters and totals come before the data. The first row is at or below the bottom of the screen | You scroll before you see one number | After V1 |
| 17 | Medium | GST summary, 1280 px | "Not claimable" and "Net payable" are cut off, with no sign that there is more to the right | These are the columns the accountant came for | Before launch |
| 18 | Medium | Report dates | "Starts 1 Apr 2026, the Indian financial year" stays after From is changed to another date | The caption contradicts the field above it | Before launch |
| 19 | Medium | Reports, wording | "Contact" as a filter on receivables, "Buyer" in the register, "Customer" elsewhere. "On account", "Buckets", "Net", "Total of all 1 row" | Hard to read for someone who is not an accountant | Before launch |
| 20 | Medium | Lists, phone | The specs promise stacked cards. The lists are tables with columns hidden | You can't see the date or number column without opening the record | After V1 |
| 21 | Low | Report filters, 1280 px | From and To sit higher than the other filters | Uneven row | Before launch |
| 22 | Low | Contact page | "Add bill" opens an empty form instead of one with this supplier chosen. The field is "Segment" here and "Customer group" in the form | Extra typing, two names | Names before launch, the rest after V1 |
| 23 | Low | Production orders | No sort and no date filter, unlike Sales, Purchases and Payments | One list behaves differently | After V1 |
| 24 | Low | Reports page | Seven cards under five headings, mostly one card each. A report called "Stock" has the same name as the Stock screen. Low stock and Statement appear only in card text | You read the page instead of scanning it | After V1 |

No problem was seen in the two dark screenshots.

---

## 3. Finding things in two clicks

Counted from the dashboard on a first visit. Typing a name is not counted as a click.

| Looking for | Today | After the launch fixes |
|---|---|---|
| An invoice | 3: open Selling, Sales, the row | **2:** Sales, the row |
| A bill | 3: open Buying, Purchases, the row | **2:** Purchases, the row |
| A customer | 2: Contacts, the row | 2, no change |
| A customer's invoices | 5: open Selling, Sales, open the customer filter, choose the customer, the row | **3:** Contacts, the customer, the invoice |
| A customer's statement | 3: Reports, Receivables, the row. A customer with nothing due is not listed | **3:** Contacts, the customer, Statement. Works for everyone |
| An item | 2: Items, the row | 2, no change |
| Why an item's stock changed | 2 to the history, then a dead end for sales | **3:** Stock, the item, the invoice |
| A report | 2: Reports, the card | 2, no change |

Search opens any contact, item, invoice, bill or payment from any page: Ctrl+K, type, Enter.

---

## 4. Navigation map

The groups by business flow stay. What changes is that nothing starts hidden.

| Menu | On a first visit | Change |
|---|---|---|
| Dashboard | | None |
| Contacts | | None |
| Inventory: Items, Stock, Production | Open | None |
| Buying: Purchases | **Open** | Was closed |
| Selling: Sales, Payments | **Open** | Was closed. "Customer groups & pricing" hidden until it works |
| Reports | | None |
| Settings: Company, Custom fields, Item types and units | Open | "Team & roles" hidden until it works |

A person who has already opened or closed a group keeps their own choice. Page names and addresses stay the same.

**Breadcrumbs and back**
- Keep the breadcrumb as the place in the app, not the pages visited. This is the usual advice [7].
- The list link in a breadcrumb returns to the list with its last search and filters. So do Cancel and Discard.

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

## 5. Smallest fixes, in build order

**17 fixes before launch: 3 for Backend, 14 for Frontend.** Sizes: **S** is one or two files, **M** is more. No migration in any of them.

### Before launch: Backend

| Order | Fix | Solves | Size |
|---|---|---|---|
| B1 | Stock history lines: add `saleNumber`, looked up by `refId` as bills and production orders already are | Link 1 | S |
| B2 | Reports, one pass. Production output `href` to `/production/recipes/[id]/edit`. Stock movement and valuation `href` to `/stock/[itemId]`. Add `contactId` to sales register rows and `supplierId` to purchase register rows | Problem 3, links 11, 13 to 16 | S |
| B3 | Search action, as in `SEARCH_SPEC.md` | Problem 6 | M |

### Before launch: Frontend

| Order | Fix | Solves | Needs | Size |
|---|---|---|---|---|
| F1 | Menu: all four groups in `DEFAULT_OPEN_GROUPS`. Hide the two greyed rows | Problems 4, 9 | | S |
| F2 | Stock history: sale lines named and linked | Link 1 | B1 | S |
| F3 | Contact page: Invoices card (copy the Bills card), Payments card, Statement button, linked balances. The Payments page reads `?contact=` | Problem 2, links 2, 3, 17, 27 to 29 | | M |
| F4 | Sales, Purchases and Payments lists: Number first, contact as its own link | Links 4 to 6 | | S |
| F5 | Search box and dialog | Problem 6 | B3 | M |
| F6 | Link the names whose ids are already on the page | Links 7 to 10, 12, 18, 20, 33 | | S |
| F7 | Registers: Buyer and Supplier as links | Links 15, 16 | B2 | S |
| F8 | A title for every page, and one "not found" page | Problems 13, 14 | | S |
| F9 | Breadcrumb, Cancel and Discard go back to the list with its filters | Problem 11 | | M |
| F10 | GST summary: make the last two columns fit, or show that the table scrolls. Hide the year caption when From changes. Line up the filters | Problems 17, 18, 21 | | S |
| F11 | The wording table in section 4 | Problems 10, 19, 22 | | S |
| F12 | Name the arrow button in every search dropdown | Finding C1 | | S |
| F13 | Breadcrumb links and small links inside rows at least 24 px tall | Finding C2 | F4 for the new links in lists | S |
| F14 | Staff: no link to a settings page they can't open, no hint to set opening stock | Finding C3 | | S |

Start B1, B2, F1, F3 and F4 together: none waits for another.

### Before launch: already planned as their own tasks

Not in the 17. The dashboard (T13) comes with the links in 1e and solves problem 5; it needs the due date first. Hiding pages staff can't open comes with T12 and solves problem 15.

### After V1

| Fix | Solves |
|---|---|
| Paid, part paid, unpaid in the Sales and Purchases lists | Problem 7 |
| Remaining links | Links 19, 21 to 26, 30 to 32 |
| "New bill" with the supplier already chosen | Problem 22 |
| Sort and dates on production orders | Problem 23 |
| Reports page: fewer headings, Low stock and Statement as their own cards | Problem 24 |
| Phone: card lists, a link back to the list, reports that start with the data | Problems 12, 16, 20 |

---

## 6. Click-through findings

Tested at `eb35577` on desktop, light and dark, signed in as the owner. C1 and C2 come from the test. C3 comes from reading the code.

| # | Severity | Where | What is wrong | Smallest fix | When |
|---|---|---|---|---|---|
| C1 | Medium | New invoice, bill, payment, production order and recipe; State in Settings › Company | The arrow button in the dropdown has no name. A screen reader says only "button" | In `ComboboxInput` (`components/ui/combobox.tsx`), give the trigger `aria-label="Show options"`, or the field's own name if the caller passes one. The screens share this component, so it is one change | Before launch (F12) |
| C2 | Low | Breadcrumbs on record pages; Items, Production orders, Item types and units | Links measure 18 to 20 px tall. The minimum is 24 px | Breadcrumb links: `py-0.5`. Links inside a row or card, and any type chip under 24 px: the same. Record names in lists need no change: the link covers the whole 48 px row | Before launch (F13) |
| C3 | Low | Item form, recipe form, stock history, as staff | "Set them up first" and "Item types and units" lead to a page that sends staff to the dashboard. In the item form this also loses what was typed. An empty stock history tells staff to set opening stock, which only an owner or admin can do | For staff, plain text: "Ask an owner or admin to set them up." In stock history: "Adjust stock to start." The two setup links show only when there are no types or units to choose, so this is rare | Before launch (F14) |

**Passed in the test:** no sideways scroll of the page and no dead ends on the owner's desktop screens, light and dark. The dead ends in problems 3 and 9 still stand: they were found in the code.

**Not tested, judged from the code**

| Area | Verdict |
|---|---|
| Delete, archive and cancel | No fix needed. Each opens a dialog that names the action, starts on the safe button and shows a refusal inside the dialog. Cancelling a bill or invoice offers "Keep bill" or "Keep invoice", so there are not two buttons that say Cancel |
| Staff screens | Company details are read-only, Opening stock explains who can enter it, and Reports lists only what staff may open. Left to fix: problem 15 and C3. When F1 hides the greyed rows, hide "Team & roles" on the Settings page too |
| Stock history links | Bills and production orders are linked, also when cancelled. Invoices are not: link 1, fixes B1 and F2 |

---

## 7. Not checked, and corrections to other docs

**Not checked**
- By hand: staff screens, the delete and cancel dialogs, and stock history links. The test data had no staff sign-in, no records to cancel and no stock movements. Section 6 judges them from the code.
- Loading and error states.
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
