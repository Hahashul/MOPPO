# T13 Dashboard: screen spec

Design, 24 Dec 2026. Docs only, checked against the code at commit `699c41d`. Nothing here is built until the owner approves it. Desktop only (1280 and wider), light and dark. No phone layout until after V1.

Read with: `T12_PLAN.md` (who sees what), `T11_CONTRACT.md` (what each figure means), `T11_SCREENS.md` section 12 (charts), `UI_HANDOFF.md` (looks).

## 0. Questions for the owner (3)

Each has a default, so "defaults are fine" is enough to start.

| # | Question | Default | If you say otherwise |
|---|---|---|---|
| 1 | **Show gross profit?** Moppo doesn't save what an item cost on the day it was sold, so profit on past invoices can't be worked out. For T11 you chose to leave profit out. | **Yes, from release day on.** Each new invoice saves its cost. The card says "Gross profit", which is sales before GST minus the cost of the goods. Rent, salaries and other expenses are not in it. | "Not yet": the card is left out and nothing else changes. Costs can still be saved from now, so the history is there later. |
| 2 | **Can an owner also open the Admin dashboard?** In a small shop the owner does everything and also needs low stock and unfinished orders. | **Yes.** Owners get a small switch, "Money" and "Work". Money opens first. | "No": owners see only the money cards. |
| 3 | **Should an admin see the users?** You asked for users on the Admin dashboard. In T12 you decided that only an owner sees the team. | **No users card.** The T12 decision stands. | "Yes": one card with the number of people per role, without names or emails. |

## 1. The idea

One page, one layout, one list of cards. A role decides which cards fill the layout.

- **Owner:** how is the money? 8 cards.
- **Admin:** what needs doing in the business? 7 cards.
- **Staff:** what do I need to do today? 5 cards and the quick actions.

**What makes it feel good.** Large figures that line up, wide spacing, one chart that gets the room it needs, and nothing moving. No gradients, glow, count-up numbers, coloured card backgrounds or decorative icons. Every figure opens the records behind it.

**What makes it universal.** A card for something the business doesn't do is not shown. A shop with no recipes never sees production.

## 2. Layout

```
Dashboard                        [Add contact] [Record payment] [New invoice]
[Money | Work]    [Today | This month | Last month | This year | Custom]

+-----------+ +-----------+ +-----------+ +-----------+
| figure    | | figure    | | figure    | | figure    |   row 1
+-----------+ +-----------+ +-----------+ +-----------+
+-----------------------------------+ +---------------+
| main card (8 of 12 columns)       | | side card (4) |   row 2
+-----------------------------------+ +---------------+
+-------------------------+ +-------------------------+
| lower card              | | lower card              |   row 3
+-------------------------+ +-------------------------+
```

- 12-column grid, 16px between cards, 24px between rows. The page keeps its normal width and padding.
- Row 1 shares its width equally between the figures shown, whether 3 or 4. A single card in row 3 takes the full width.
- Cards in a row have the same height. The page never scrolls sideways at 1280.
- Order on the page is the order in the card list, which is also the Tab order.

**Which cards go where**

| Place | Owner (Money) | Admin (and Owner's Work) | Staff |
|---|---|---|---|
| Row 1 | Sales, Collected, Overdue, Gross profit | Overdue, Bills to pay, Draft invoices, Orders to finish | My invoices, My drafts, Orders to finish |
| Row 2, main | Sales and collections (chart) | Sales and collections (chart) | My recent invoices (list) |
| Row 2, side | Top customers | Low stock | Low stock |
| Row 3 | To receive and to pay, Stock value | Invoices to chase | |

Staff get a list in the main place, not a chart: it is what they open all day, and company totals are not their job.

## 3. Cards

"Range" cards follow the date picker. "Now" cards ignore it and carry the caption "As of today".

| # | Card | Roles | Shows | Range or now | Opens |
|---|---|---|---|---|---|
| 1 | **Sales** | Owner | Total of issued invoices with GST, trend line, change from the period before | Range | `/reports/sales-register` with the dates |
| 2 | **Collected** | Owner | Payments received from customers, trend line, change from the period before | Range | `/payments` with the dates |
| 3 | **Overdue** | Owner, Admin | Amount still owed past the due day; "6 invoices, oldest 42 days late" | Now | `/sales?due=overdue` (new filter) |
| 4 | **Gross profit** | Owner | Amount and margin percent; how many invoices are left out for want of a cost | Range | Nothing (see section 6) |
| 5 | **Sales and collections** | Owner, Admin | The main chart: two columns per day or month | Range | The two totals in its heading open 1 and 2 |
| 6 | **Top customers** | Owner | Five bars, largest first | Range | Bar: the sales register for that customer and dates |
| 7 | **To receive and to pay** | Owner | Two amounts side by side, open invoices and open bills | Now | `/reports/receivables`, `/reports/payables` |
| 8 | **Stock value** | Owner | Total at current cost, bars per item type, "4 items have no cost set" | Now | `/reports/stock?tab=valuation`; bar: that type |
| 9 | **Bills to pay** | Admin | Amount late or due in the next 7 days; "3 bills, 1 late" | Now | `/purchases?due=week` (new filter) |
| 10 | **Draft invoices** | Admin | How many are saved but not issued | Now | `/sales?status=DRAFT` |
| 11 | **Orders to finish** | Admin, Staff | How many production orders are not completed | Now | `/production/orders?status=DRAFT` |
| 12 | **Low stock** | Admin, Staff | Number of items, then the 5 that are shortest: name, on hand, reorder level, unit | Now | Heading: `/reports/stock?tab=low`; row: the item's stock history |
| 13 | **Invoices to chase** | Admin | The 5 longest overdue: customer, number, days late, amount due | Now | Row: the invoice; footer: `/sales?due=overdue` |
| 14 | **My invoices** | Staff | Number and total of issued invoices this person made, trend line | Range | `/sales?mine=1&status=ISSUED` with the dates (new filter) |
| 15 | **My drafts** | Staff | How many of their invoices are not issued | Now | `/sales?mine=1&status=DRAFT` |
| 16 | **My recent invoices** | Staff | Their last 8: number, customer, date, total, status | Now | Row: the invoice; footer: `/sales?mine=1` |

- "Mine" means the person who created the invoice, also when someone else issued it.
- Orders to finish shows only if the company has at least one active recipe or an unfinished order. Low stock and Stock value show only if at least one item type tracks stock. The remaining cards take the space.
- **Quick actions** are three buttons in the page header, the same for all roles: New invoice (primary), Record payment and Add contact (outline). They open `/sales/new`, `/payments/new` and `/contacts/new`. Three buttons is an exception to the header rule, for this page only.

## 4. Look

Existing tokens and components only: `Card`, `Skeleton`, `Tabs`, `Badge`, `ReportChart`, `RecordTable`, `EmptyState`.

**Figure card**

```
Sales                          label, 13/18, muted
₹4,20,000                      figure, 28/36, weight 600, tabular
12% more than 1 to 24 Nov      caption, 12/16, muted
__/\__/\/\___                  trend line, 40px high
```

- 28/36 is one new size in the type scale, used only for dashboard figures.
- **Whole rupees.** From ₹1 crore up, short form: "₹1.18 Cr". The full amount with paise is in the tooltip and is what a screen reader hears.
- **Trend line:** 1.5px, no fill, no dots, no axis. Blue (`--chart-1`) for Sales and My invoices, orange (`--chart-2`) for Collected, the same as in the main chart. It is a small inline SVG, so it needs no chart library, and it is hidden from screen readers.
- **Only real history gets a trend line.** Moppo doesn't store what was overdue or low last week, so "now" cards have none.
- **Change from the period before:** plain muted text, no arrows, no green or red. When the earlier period has nothing: "Nothing in the period before".
- **Late:** only the words "oldest 42 days late" and "1 late" use `--destructive`. The amount stays in the normal text colour.
- **Links:** the whole card is one link, with the hover background of today's cards and the normal focus ring. A card with rows or bars has a link in its heading and one per row, so links are never nested.

**Main chart.** `ReportChart` with two series: Sales blue, Collected orange. 280px high (one new height setting). The heading shows both totals as links, for example "Sales ₹4,20,000" and "Collected ₹3,10,000". Its bars don't open anything: one position holds two different kinds of record.

**Dark mode.** The same tokens. Nothing on this page needs its own dark colour.

## 5. Date picker

One picker for the page, kept in the address (`?range=month`, or `?from=...&to=...`), so refresh and Back work.

| Choice | Dates | Compared with |
|---|---|---|
| Today | today | yesterday |
| **This month** (default) | the 1st to today | the same days of last month |
| Last month | the whole month | the month before it |
| This year | 1 April to today | the same days of last financial year |
| Custom | From and To, up to 2 years | the same number of days just before |

- India dates, the same as in reports. If last month is shorter, the comparison stops at its last day.
- The caption always names the dates compared, for example "1 to 24 Nov".
- The chart shows days for ranges up to 31 days and months for longer ones.
- **Under 7 days** the chart and trend lines show the 14 days up to the end date, with the caption "Last 14 days". The figures still follow the chosen range.
- Changing the range keeps the old figures on screen, dimmed, until the new ones arrive. This is how the report filters behave today.
- Bad dates in the address fall back to This month.

## 6. Gross profit

Applies only if question 1 is a yes.

- **What is missing.** Stock lines written by an invoice have an empty `unitCost`. The column exists, so no migration is needed. From release on, issuing an invoice writes the item's cost at that moment, found the same way production finds it. Past invoices are not filled in: today's cost would be a guess.
- **Editing an invoice.** An item already on the invoice keeps the cost first saved. An added item gets its current cost.
- **Sum.** Invoice value before GST, minus quantity times saved cost, over issued invoices in the range. Margin percent is that profit divided by the same invoices' value before GST.
- **Left out.** An invoice where any stock item has no saved cost is left out whole. The card says so: "Covers 31 of 34 invoices. 3 have an item with no cost." A service has no stock and counts as no cost.
- **A loss** shows with a minus sign, in the normal text colour.
- The card opens nothing, because no margin report exists. An info button beside the title explains the sum in one sentence.
- The accountant should confirm the wording and the sum before real customers use it.

## 7. Empty, loading, error

**A new company** (no invoice, draft included). Row 1 shows ₹0 and 0 with a flat grey line. The main card becomes "Start here", with three links: "Add your items", "Add a customer", "Make your first invoice". No ticks and no progress bar. It goes away for good with the first invoice.

| Card | Nothing to show |
|---|---|
| Sales, Collected, My invoices | ₹0 or 0, flat line, "Nothing in this period" |
| Overdue | ₹0, "Nothing is overdue" |
| Gross profit | "Not known yet", "Shows after your next invoice with a cost" |
| Sales and collections | "No sales or payments in this period." |
| Top customers | "No sales in this period." |
| To receive and to pay | ₹0 on each side |
| Stock value | ₹0, "Add opening stock to see its value.", link to `/stock/opening` |
| Bills to pay | ₹0, "Nothing due in the next 7 days" |
| Draft invoices, My drafts | 0, "All invoices are issued" (if there are no invoices: "No invoices yet") |
| Orders to finish | 0, "All orders are finished" |
| Low stock | "Nothing is low." If no item has a reorder level: "Set a reorder level on an item to see it here when it runs low.", link to `/items` |
| Invoices to chase | "Nothing is overdue." |
| My recent invoices | "Invoices you make will show here.", link "New invoice" |

Cards keep their height when empty, so the page keeps its shape.

**Loading.** Header, buttons and date picker show at once. Each card has a skeleton of its final height, for that role's cards only. The existing 200ms delay applies, and nothing pulses under reduced motion.

**Error.** One failed card shows "Couldn't load this." with "Try again"; the others stay. If everything fails, the normal error screen shows.

**Accessibility.** Each card is a `section` with an `h2`. A figure reads as one sentence: "Sales, 1 to 24 December: ₹4,20,000.00, 12% more than 1 to 24 November."

## 8. One card list

One file, `src/backend/modules/dashboard/cards.ts`, in page order:

```ts
{ id: "overdue", title: "Overdue", place: "figure", roles: ["OWNER", "ADMIN"] }
```

- The server picks the cards for the person's role, loads only those, and sends only those. The screen draws what it gets and has no role rules of its own.
- With `?view=work` an owner gets the Admin list. The server ignores it for everyone else.
- A new card is one line here, one loader and one drawing. V2 editable roles change where `roles` comes from; the page stays.
- `roles` decides what is shown. It is not the lock: every loader also passes the usual `authorize` check, so a mistake in the list ends in a refusal, not a leak.

**One call for the page**

```ts
getDashboard(ctx, { range?, from?, to?, view? }): {
  role, view, range: { from, to }, previous: { from, to },
  isNew: boolean,                       // no invoice yet: show "Start here"
  cards: ({ id, ok: true, data } | { id, ok: false })[]
}
```

Money is decimal text, as in reports. Percentages, comparisons and "days late" are worked out on the server. The screen never adds anything up.

## 9. Where the data comes from

| Card | Exists today | Missing, for Backend |
|---|---|---|
| Sales | `salesRegister` total | Total for the period before; daily points (`byMonth` is monthly only) |
| Collected | Nothing adds up payments for a period | Sum of active `RECEIVED` payments by `paidOn`; daily and monthly points; period before |
| Overdue, Invoices to chase | The due-day rule in `lib/due.ts`; open invoices in `payments/due.ts` | Due date on open documents; sum, count and oldest five; `due=overdue` filter in `listSales` |
| Gross profit | Nothing | Save the cost when an invoice is issued or edited; the sum in section 6 |
| Sales and collections | | Uses the points of Sales and Collected |
| Top customers | `salesRegister` `chart.topCustomers` | Nothing |
| To receive and to pay | `receivablesAgeing`, `payablesAgeing` totals (`open`) | Nothing |
| Stock value | `stockValuation` total, `chart.byKind`, `noCostCount` | Nothing |
| Bills to pay | Due day per bill; open bills in `payments/due.ts` | Sum and count of late and next 7 days; `due=week` filter in `listPurchases` |
| Draft invoices | `listSales` with `DRAFT` | Nothing |
| Orders to finish | `listOrders` with `DRAFT` | Nothing |
| Low stock | `lowStock` | Whether any item has a reorder level |
| My invoices, My drafts, My recent invoices | `createdById` is on every invoice | `mine` filter in `listSales`; count, total and points per person |

- **Reuse the report queries, not the whole report calls.** A report call also reads 50 rows and the page count, which the dashboard doesn't need.
- **Customer bars:** the `href` in `chart.topCustomers` says `contactId=`, but the report page reads `contact=`. The report screen already builds its own link (`linkTo` in `defs.tsx`). Use that one, or the filter is silently lost.
- **`mine` takes no user id.** The server uses the signed-in person.
- The low stock link goes to the report and not to `/stock?stock=low`: that filter leaves out items at zero, so its count would not match the card.
- No migration. No stored totals. Target: under 1 second for the Owner page on the 50,000-line test data.

## 10. What staff must never receive

Checked in the data sent to the browser, not on the screen. A card a staff member may not see is absent from the answer: no empty card, no `null`, no title.

1. Cost price, unit cost, stock value, gross profit or margin.
2. Supplier bills, amounts owed to suppliers, payments to suppliers, supplier names on any card.
3. Company totals: sales, collected, receivables, overdue, top customers.
4. The number, names or emails of users.

Staff can still open the sales register and customer payments, as T12 allows. Point 3 keeps totals off their start page; it is not a new lock.

**Watch these**

- **Saving cost on invoices creates a new way to leak it.** `T12_PLAN.md` says no sales result carries a cost. That stops being true for stock history and for the stock lines that issuing, editing and cancelling write. T12's cost check must be live first, and its cost test must also search the answers of issue, edit, cancel and stock history.
- `?view=work` and any card id typed by staff change nothing.
- Never keep the page's data in a cache shared by a company. If it is cached at all, the key holds the person and the role.
- An error from a card carries no figures and no card details.

## 11. Work split

T12 goes live first. T13 commits stay separate from T12 commits.

| Task | Who | Needs |
|---|---|---|
| B1 `dashboard/schema.ts` and `cards.ts`: types and the card list | Backend | Owner's answers |
| B2 Loaders, `getDashboard`, action; `due` and `mine` list filters; tests | Backend | B1 |
| B3 Save cost on invoices, gross profit, wider cost test (only if question 1 is a yes) | Backend | T12 live |
| F1 Page, grid, figure card, trend line, date picker, skeletons | Frontend | B1 |
| F2 Main chart, list cards, empty and error states, Money and Work switch; filter chips on the sales and purchase lists | Frontend | B1 |
| V1 Browser tests for three roles, light and dark at 1280 and 1440 | Tester | all above |
| S1 Check of section 10 | Security | V1 |

Frontend can build F1 and F2 on sample data until B2 lands.

**Tests that matter most**
1. Each figure equals the total of the page it opens, for the same dates. Collected is compared with active payments only, since the payments list also shows cancelled ones.
2. The exact set of card ids per role. Staff answers searched for a known cost, a supplier name and the company's sales total.
3. Company B's figures never include company A's.
4. A new company: every role, every empty state, light and dark.
5. Range edges: 1 April, 31 March, a 31-day month against a 30-day one, today against yesterday.
6. One loader made to fail: the other cards still show.

**Time estimate.** Working time for our coding agents. T11 is the yardstick: from its contract to both the service and screen commits took about 75 minutes, with the two running side by side.

| Part | Estimate |
|---|---|
| Backend, without gross profit | 45 to 60 minutes |
| Gross profit (B3) | 20 to 30 minutes |
| Frontend | 60 to 75 minutes, alongside Backend |
| Browser tests, security check, fixes | 45 to 60 minutes |
| **Total from go-ahead** | **about 2 to 2.5 hours**, plus the owner's review |

## 12. Not in this version

- Moving, hiding or resizing cards, saved layouts, targets, alerts, automatic refresh.
- A tracked setup checklist. "Start here" is three links.
- A margin report, net profit, or profit per customer or item.
- Staff rankings or one person's figures shown to another.
- Phone layout.

**Docs to correct once approved** (Architect): `PROJECT_BRIEF.md` lists role-based dashboards and trends under V2 and D14 as not built, though the due date is in the code. `T11_PLAN.md` decision 7 says no profit. `UI_HANDOFF.md` needs the 28/36 size and the three header buttons.
