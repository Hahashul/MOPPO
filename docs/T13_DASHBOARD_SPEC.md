# T13 Dashboard: screen spec

Design, 24 Dec 2026. Docs only, checked against the code at commit `699c41d`. Nothing here is built until the owner approves it. Desktop only (1280 and wider), light and dark. No phone layout until after V1.

Read with: `T12_PLAN.md` (who sees what), `T11_CONTRACT.md` (what each figure means), `T11_SCREENS.md` section 12 (charts), `UI_HANDOFF.md` (looks).

## 0. Question for the owner (1)

| Question | Default | If you say otherwise |
|---|---|---|
| **May we add one small open source library, NumberFlow?** It makes the digits of a figure roll to the new number. Free for commercial use (MIT), about 6.5 KB, loaded on the dashboard only. It would be the app's first animation library. | **Yes.** It is the most visible part of the new look, and the only thing to install. | "No": figures fade to the new number. Everything else in section 13 stays the same. |

**Decided 24 Dec 2026** (defaults taken)

1. Gross profit is shown, counting from release day. Each new invoice saves its cost. Rent, salaries and other expenses are not in it.
2. An owner can also open the Admin dashboard, with a "Money" and "Work" switch. Money opens first.
3. An admin gets no users card. Only an owner sees the team, as decided in T12.

## 1. The idea

One page, one layout, one list of cards. A role decides which cards fill the layout.

- **Owner:** how is the money? 8 cards.
- **Admin:** what needs doing in the business? 7 cards.
- **Staff:** what do I need to do today? 5 cards and the quick actions.

**What makes it feel good.** Large figures that line up, wide spacing, one chart that gets the room it needs, and short, quiet motion when the page opens or the dates change (section 13). No gradients, glow, bounce, coloured card backgrounds or decorative icons. Every figure opens the records behind it, and every card says in plain words what it means (section 14).

**What makes it universal.** A card for something the business doesn't do is not shown. A shop with no recipes never sees production.

## 2. Layout

```
Dashboard                        [Add contact] [Record payment] [New invoice]
This month you sold ₹4,20,000 and collected ₹3,10,000. ₹85,000 is overdue.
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
| Row 1 | Overdue, Sales, Collected, Gross profit | Overdue, Bills to pay, Draft invoices, Orders to finish | My invoices, My drafts, Orders to finish |
| Row 2, main | Sales and collections (chart) | Sales and collections (chart) | My recent invoices (list) |
| Row 2, side | Top customers | Low stock | Low stock |
| Row 3 | To receive and to pay, Stock value | Invoices to chase | |

Staff get a list in the main place, not a chart: it is what they open all day, and company totals are not their job.

## 3. Cards

"Range" cards follow the date picker. "Now" cards ignore it and say "As of today".

| # | Card | Roles | Shows | Range or now | Opens |
|---|---|---|---|---|---|
| 1 | **Sales** | Owner | Total of issued invoices with GST, trend line, change from the period before | Range | `/reports/sales-register` with the dates |
| 2 | **Collected** | Owner | Payments received from customers, trend line, change from the period before | Range | `/payments` with the dates |
| 3 | **Overdue** | Owner, Admin | Amount still owed past the due day; "6 invoices, oldest 42 days late" | Now | `/sales?due=overdue` (new filter) |
| 4 | **Gross profit** | Owner | Amount and margin percent; how many invoices are left out for want of a cost | Range | `/reports/sales-register` with the dates |
| 5 | **Sales and collections** | Owner, Admin | The main chart: two columns per day or month | Range | The two totals in its heading open 1 and 2 |
| 6 | **Top customers** | Owner | Five bars, largest first | Range | Bar: the sales register for that customer and dates |
| 7 | **To receive and to pay** | Owner | Two amounts side by side, open invoices and open bills | Now | `/reports/receivables`, `/reports/payables` |
| 8 | **Stock value** | Owner | Total at current cost, bars per item type, "4 items have no cost set" | Now | `/reports/stock?tab=valuation`; bar: that type |
| 9 | **Bills to pay** | Admin | Amount late or due in the next 7 days; "3 bills, 1 late" | Now | `/purchases?due=week` (new filter) |
| 10 | **Draft invoices** | Admin | How many are saved but not issued | Now | `/sales?status=DRAFT` |
| 11 | **Orders to finish** | Admin, Staff | How many production orders are not completed | Now | `/production/orders?status=DRAFT` |
| 12 | **Low stock** | Admin, Staff | Number of items, then the 5 that are shortest: name, on hand, reorder level, unit | Now | Heading: `/reports/stock?tab=low`; row: the item's stock history |
| 13 | **Invoices to chase** | Admin | The 5 longest overdue: customer, number, days late, amount due | Now | Row: the invoice; footer: `/sales?due=overdue` |
| 14 | **My invoices** | Staff | Number and total of issued invoices this person made, trend line, change from the period before | Range | `/sales?mine=1&status=ISSUED` with the dates (new filter) |
| 15 | **My drafts** | Staff | How many of their invoices are not issued | Now | `/sales?mine=1&status=DRAFT` |
| 16 | **My recent invoices** | Staff | Their last 8: number, customer, date, total, status | Now | Row: the invoice; footer: `/sales?mine=1` |

- "Mine" means the person who created the invoice, also when someone else issued it.
- Orders to finish shows only if the company has at least one active recipe or an unfinished order. Low stock and Stock value show only if at least one item type tracks stock. The remaining cards take the space.
- **Quick actions** are three buttons in the page header, the same for all roles: New invoice (primary), Record payment and Add contact (outline). They open `/sales/new`, `/payments/new` and `/contacts/new`. Three buttons is an exception to the header rule, for this page only.

## 4. Look

Motion, hover and the finer points of the look are in section 13.

Existing tokens and components only: `Card`, `Skeleton`, `Tabs`, `Badge`, `ReportChart`, `RecordTable`, `EmptyState`. The one addition is a small hint wrapper (section 14).

**Figure card**

```
Sales             This month   label, 13/18; period, 12/16, muted
What you billed, with GST      meaning, 12/16, muted
₹4,20,000                      figure, 28/36, weight 600, tabular
↑ 12% more than the same       change, 12/16
  days last month
__/\__/\/\___                  trend line, 40px high
```

- 28/36 is one new size in the type scale, used only for dashboard figures.
- **Whole rupees.** From ₹1 crore up, short form: "₹1.18 Cr". The full amount with paise is in the tooltip and is what a screen reader hears.
- **Trend line:** 1.5px, no fill, no dots, no axis. Blue (`--chart-1`) for Sales and My invoices, orange (`--chart-2`) for Collected, the same as in the main chart. It is a small inline SVG, so it needs no chart library, and it is hidden from screen readers.
- **Only real history gets a trend line.** Moppo doesn't store what was overdue or low last week, so "now" cards have none.
- **Change from the period before:** arrow, words and colour, as in section 14.
- **Late:** only the words "oldest 42 days late" and "1 late" use `--destructive`. The amount stays in the normal text colour.
- **Links:** the whole card is one link, with the hover in section 13 and the normal focus ring. A card with rows or bars has a link in its heading and one per row, so links are never nested.

**Main chart.** `ReportChart` with two series: Sales blue, Collected orange. 280px high (one new height setting). The heading shows both totals as links, for example "Sales ₹4,20,000" and "Collected ₹3,10,000". Its bars don't open anything: one position holds two different kinds of record.

**Bars in Top customers and Stock value.** Plain HTML rows: name, bar, amount. Each row is a normal link. They need no chart library, so only the main chart loads Recharts.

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
- One muted line beside the picker names both periods: "01-12-2026 to 24-12-2026, compared with 01-11-2026 to 24-11-2026". The cards use words such as "the same days last month".
- The chart shows days for ranges up to 31 days and months for longer ones.
- **Under 7 days** the chart and trend lines show the 14 days up to the end date, with the caption "Last 14 days". The figures still follow the chosen range.
- Changing the range keeps the old figures on screen, dimmed, until the new ones arrive. This is how the report filters behave today. Section 13 says how the new ones come in.
- Bad dates in the address fall back to This month.

## 6. Gross profit

- **What is missing.** Stock lines written by an invoice have an empty `unitCost`. The column exists, so no migration is needed. From release on, issuing an invoice writes the item's cost at that moment, found the same way production finds it. Past invoices are not filled in: today's cost would be a guess.
- **Editing an invoice.** An item already on the invoice keeps the cost first saved. An added item gets its current cost.
- **Sum.** Invoice value before GST, minus quantity times saved cost, over issued invoices in the range. Margin percent is that profit divided by the same invoices' value before GST.
- **Left out.** An invoice where any stock item has no saved cost is left out whole. The card says so: "Covers 31 of 34 invoices. 3 have an item with no cost." A service has no stock and counts as no cost.
- **A loss** shows with a minus sign, in the normal text colour.
- The card opens the sales register for the same dates: the invoices behind the profit. The register shows no profit, because no margin report exists.
- The accountant should confirm the wording and the sum before real customers use it.

## 7. Empty, loading, error

**A new company** (no invoice, draft included). Row 1 shows ₹0 and 0 with a flat grey line. The main card becomes "Start here", with three links: "Add your items", "Add a customer", "Make your first invoice". Section 13.4 has its look and text. No ticks and no progress bar. It goes away for good with the first invoice.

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

**Accessibility.** Each card is a `section` with an `h2`. A figure reads as one sentence: "Sales, this month: ₹4,20,000.00, 12% more than the same days last month."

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
  headline: { text, href?, warn? }[],   // built on the server, for this role only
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
| Headline | | The sentence, from the figures the cards already load; low stock count for owners too |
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

The headline sentence follows the same list.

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
| B1 `dashboard/schema.ts` and `cards.ts`: types and the card list | Backend | Owner's go-ahead |
| B2 Loaders, `getDashboard`, action; `due` and `mine` list filters; tests | Backend | B1 |
| B3 Save cost on invoices, gross profit, wider cost test | Backend | T12 live |
| F1 Page, grid, figure card, trend line, date picker, skeletons | Frontend | B1 |
| F2 Main chart, list cards, empty and error states, Money and Work switch; filter chips on the sales and purchase lists | Frontend | B1 |
| F3 Motion, linked day, new-company card (section 13); headline, meanings and hints (section 14) | Frontend | F1, F2, answer in section 0 |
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
7. The motion checks in section 13.5.
8. The headline shows the same amounts as the cards. Staff never get a company amount in it.

**Time estimate.** Working time for our coding agents. T11 is the yardstick: from its contract to both the service and screen commits took about 75 minutes, with the two running side by side.

| Part | Estimate |
|---|---|
| Backend, without gross profit | 45 to 60 minutes |
| Gross profit (B3) | 20 to 30 minutes |
| Frontend, without section 13 | 60 to 75 minutes, alongside Backend |
| Section 13 (F3) | 30 to 40 minutes more for Frontend |
| Browser tests, security check, fixes | 45 to 60 minutes |
| Motion checks | 10 to 15 minutes more |
| Section 14 | 20 to 25 minutes more |
| **Total from go-ahead** | **about 2.75 to 3.75 hours**, plus the owner's review. Section 13 is 40 to 55 minutes of it. |

## 12. Not in this version

- Moving, hiding or resizing cards, saved layouts, targets, alerts, automatic refresh.
- A tracked setup checklist. "Start here" is three links.
- A margin report, net profit, or profit per customer or item.
- Staff rankings or one person's figures shown to another.
- Phone layout.

**Docs to correct once approved** (Architect): `PROJECT_BRIEF.md` lists role-based dashboards and trends under V2 and D14 as not built, though the due date is in the code. `T11_PLAN.md` decision 7 says no profit. `UI_HANDOFF.md` needs the 28/36 size, the three header buttons, and the dashboard as the exception to "no animation library" and to the page entry row of its motion table.

## 13. Premium look and motion

The dashboard is the main page, so it gets more care than any other. This section is an exception for this page only; other screens keep the motion table in `UI_HANDOFF.md`, and reports keep still charts.

### 13.1 Libraries

Versions, dates and licences were read from npm and GitHub on 24 Dec 2026. Sizes are minified and gzipped, measured on the latest version with React left out. None of these has been run inside Moppo yet.

| Library | What it would do | Licence | Latest release | Size | Fits our stack | Verdict |
|---|---|---|---|---|---|---|
| [Recharts](https://github.com/recharts/recharts) | Main chart and its draw-in | MIT | 3.11.3, Nov 2026 | 147 KB | Yes, installed (3.8.0) through the shadcn chart kit | **Keep** |
| [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css) | Card entrance and fades | MIT | 1.5.0, Dec 2026 | CSS only, no JavaScript | Yes, installed (1.4.0); made for Tailwind v4 | **Keep** |
| [NumberFlow](https://github.com/barvian/number-flow) (`@number-flow/react`) | Rolling digits | MIT | 0.6.2, Jul 2026 | 6.5 KB | Accepts React 19; needs neither Tailwind nor shadcn; prints ₹12,34,567 correctly | **Add, if the owner agrees** |
| [Motion](https://github.com/motiondivision/motion) (formerly Framer Motion) | Entrance, hover, transitions | MIT | 15.0.3, Dec 2026 | 35 to 51 KB | Accepts React 19 | **No.** CSS does all we need here |
| [Magic UI](https://github.com/magicuidesign/magicui) | Animated components to copy in | MIT | Copied, not installed; active this week | Its number ticker needs Motion | Its docs name Tailwind v4 and React 19 | **No.** We would add Motion for effects we can write in a few lines of CSS |

- **Nothing better than Recharts is worth the change.** uPlot and Lightweight Charts are other chart libraries we could use, but we would have to rebuild the look, the tooltips and the report charts we already have.
- **Also ruled out:** Tremor's npm package accepts only React 18. react-countup has had no release since March 2024. React Bits may be used in a product but its components may not be redistributed, which is a poor fit for a public repository.
- No upgrade of the two installed libraries is needed.

### 13.2 What moves

All motion uses `cubic-bezier(0.16,1,0.3,1)`, the page entry curve the app already has. Nothing bounces, loops or moves by itself after the page has settled.

| Moment | What happens | Time |
|---|---|---|
| **Page opens** | Card frames are there at once. The content of each card fades in and rises 8px, one card after another in page order. Replaces the normal page entry here. | 240ms each, 40ms apart; the eighth card is done after 520ms |
| **Figures** (row 1) | Digits roll up from zero, together with their card | 600ms |
| **Trend lines** | Revealed from left to right | 500ms |
| **Main chart** | Columns grow from the baseline once the chart has loaded | 500ms |
| **Bars** in Top customers and Stock value | Grow from the left | 400ms |
| **Pointer on a linked card** | Card lifts 2px and its border gets darker (lighter in dark mode). No shadow. | 120ms |
| **Pointer on a row** | Background fade, as in tables | 120ms |
| **Dates change** | "Range" cards dim to 60%. When the data arrives, digits roll to the new figure, columns move to their new height, and trend lines, bars and lists fade over. "Now" cards don't react. | Dim 120ms, digits 400ms, columns 300ms, fades 200ms |
| **Money or Work chosen** | The new cards fade in together, without rise or roll | 160ms |
| **Skeleton to content** | Same frame, same height. The content comes in as in "Page opens". | as above |

**Per card**

| Card | Roll | Line or bars | Hover lift |
|---|---|---|---|
| Sales, Collected, My invoices | ✓ | Trend line reveal | ✓ |
| Overdue, Bills to pay, Draft invoices, Orders to finish, My drafts | ✓ | — | ✓ |
| Gross profit | ✓ | — | ✓ |
| Sales and collections | — | Columns grow | — |
| Top customers, Stock value | — | Bars grow | Rows only |
| To receive and to pay | — | — | Each half has the row hover |
| Low stock, Invoices to chase, My recent invoices | — | — | Rows only |

**Rules**

1. **The full opening plays once**, on the first visit after the app loads. Coming back to the dashboard later shows the normal 160ms page entry, so it doesn't tire someone who opens it thirty times a day.
2. **Never a false ₹0.** After a refresh the real figure is already in the page, so it fades in and does not roll. Digits roll from zero only when the page opens from inside the app with the data ready.
3. **Nothing waits for motion.** Links and buttons work from the first moment, also while a card is still fading in.
4. **Reduced motion:** everything appears at once, with no stagger, roll, draw-in or lift. The rule in `globals.css` shortens durations but not delays, so the stagger must be switched off with `motion-reduce:animate-none`. NumberFlow and Recharts follow the setting themselves; for Recharts use `isAnimationActive="auto"`, not `true`.
5. **Screen readers** get the finished sentence from section 7. The rolling digits are hidden from them.
6. **Printing** shows the finished state.

**Notes for Frontend**

- Animate only `opacity` and `transform`. The one exception is the trend line, revealed with `clip-path`; it is 40px high.
- Use backwards fill for the entrance (`fill-mode-backwards`), so no transform stays on the card afterwards.
- The link stays still and the frame inside it lifts. Otherwise the card slips away from a pointer on its lower edge and flickers.
- Card ids are the React keys, so a date change updates cards and doesn't replay the opening.
- The "already played" flag is set in the browser only, never during server rendering, where all users would share it.
- Give the rolling figure a fixed height of 36px. NumberFlow sets its own line height and padding.
- `ReportChart` gets one prop for the draw-in, off by default.

**Speed limits**

- At most 15 KB of new JavaScript for the dashboard, NumberFlow included and Recharts not.
- Recharts loads after the page, with `next/dynamic` and `ssr: false` inside a client component. Its 280px space is kept free. Staff have no main chart, so they never load it.
- NumberFlow is loaded on the dashboard only.
- With the browser's processor slowed four times, a click during the opening gets a response within 200ms. If it doesn't, the roll goes first, then the stagger.

### 13.3 Visual direction

**In one line:** a well-set page of figures, not a wall of widgets.

- **Spacing.** 20px inside every card, 16px between cards, 24px between rows. Label, figure and caption sit close together (4px); the trend line stands 16px below them. Empty space inside a card is fine: don't fill it.
- **Hero card.** The main chart, by size alone: 8 of 12 columns and 280px of chart. Its two totals are set at 20/28, weight 600, each with a small square in its column colour. They replace the legend. Grid lines are thin and horizontal only.
- **Figures.** 28/36, weight 600, letter spacing -0.01em, digits of equal width. The figure is the darkest thing in the card; label and caption are muted. No icons beside figures.
- **Light mode.** White cards, thin border, no shadow. Blue is sales, orange is collected, everywhere on the page. Red is only for late and for a fall; low stock keeps the app's amber. New invoice is the only solid button.
- **Dark mode.** Card and page differ by the existing surface tokens and border. The chart colours are already lighter there. No glow and no pure white blocks.
- **Signature detail: one day, lit everywhere.** Point at a day in the main chart and the same day gets a small dot on the Sales and Collected trend lines above, while the other columns fade to 40%. It turns three drawings into one picture of the business. It is instant, works in both modes, and needs no library. The keyboard and screen readers use the chart's hidden table.

### 13.4 A new company

The first screen a new customer sees. It keeps the full layout, so it looks like a dashboard on day one.

- **Row 1:** ₹0 and 0 in the normal large type, without a roll. The flat grey line is revealed once.
- **Main card, left half:** the heading "Start here" and three large rows, each a link with a thin line between them.

| | Title | Text |
|---|---|---|
| 1 | **Add your items** | What you sell, with price and GST rate |
| 2 | **Add a customer** | Name, address, and GSTIN if they have one |
| 3 | **Make your first invoice** | Save a draft, then issue it when it is right |

- **Main card, right half:** the outline of the chart that will come: baseline and empty columns in the border colour, with "Your sales and collections will show here." No sample figures, which could be taken for real ones. The outline is hidden from screen readers. Staff see "Your invoices will show here." and three empty list rows instead.
- **Motion:** the three rows fade in as cards do, 40ms apart. The row under the pointer gets the row hover and its arrow moves 2px.
- **Other cards** show their texts from section 7, in full height.
- No illustration, confetti or welcome pop-up. A row the person may not use is left out.

### 13.5 Checks

1. Reduced motion on: every card is complete at once, with no staggered delay.
2. A linked card opens when clicked within the first 100ms.
3. Refresh never shows ₹0 for a figure that isn't zero.
4. Date change: no card changes height and the opening doesn't replay. Several quick changes end on the last one chosen.
5. The speed limits above, measured on a production build. Recharts is absent from the Staff page.
6. Light and dark at 1280 and 1440, new company included.

## 14. Clarity rules

Test for every line on the page: a factory owner who has never used business software understands it at one glance.

**1. One headline sentence**, at the top, 20/28. Every amount in it is a link to its list.

| Role | Headline |
|---|---|
| Owner | This month you sold **₹4,20,000** and collected **₹3,10,000**. **₹85,000 is overdue** and **4 items are low on stock**. |
| Admin (and Owner's Work) | **₹85,000 is overdue**, **3 bills are due this week** and **4 items are low on stock**. |
| Staff | This month you made **12 invoices**. **2 drafts** are waiting and **4 items are low on stock**. |

- The first words follow the date picker: "Today", "Last month", "This year" or "In these dates". The rest is as of today.
- "Due this week" covers the same bills as the Bills to pay card, late ones included.
- A part that is zero is left out. If nothing needs attention: "Nothing is overdue and no items are low." (Staff: "No drafts are waiting and no items are low.")
- If a figure couldn't be loaded, its part is left out and nothing is claimed about it.
- New company: "Nothing here yet. Start with the steps below."

**2. Every card says what it means.** One muted line under the title, always visible. At most two lines of text, with room for two kept free, so the figures line up.

| Card | Meaning |
|---|---|
| Overdue | Money customers should have paid you by now |
| Sales | What you billed, with GST |
| Collected | Money customers paid you, also for older invoices |
| Gross profit | What is left of sales after the cost of the goods |
| Sales and collections | What you billed next to what came in |
| Top customers | Who bought the most |
| To receive | Money you are still waiting for |
| To pay | Money you still owe suppliers |
| Stock value | What the goods in your store are worth at cost |
| Bills to pay | Supplier bills that are late or due in the next 7 days |
| Draft invoices | Saved, but not yet issued |
| Orders to finish | Production that is not completed yet |
| Low stock | Items to buy or make soon |
| Invoices to chase | Customers to call first |
| My invoices | Invoices you made and issued |
| My drafts | Your invoices that are not issued yet |
| My recent invoices | The last 8 you made |

**3. Period and change.** The period stands at the top right of each card: "This month", "Chosen dates" or "As of today".

| Change | Shown as |
|---|---|
| More | "↑ 12% more than the same days last month", `--success` |
| Less | "↓ 8% less than the same days last month", `--destructive` |
| Under 1% either way | "About the same as the same days last month", muted, no arrow |
| Nothing before | "Nothing in the period before", muted |
| More than ten times as much | "↑ More than 10 times as much as the same days last month" |
| Profit where either period is a loss | The difference in rupees: "↑ ₹12,000 more than the same days last month" |

- Arrow and words carry the meaning. Colour only supports them.
- "As of today" cards show no change, because Moppo doesn't keep what was overdue or low on earlier days. A guess would be worse than nothing.

**4. Warnings first.** Overdue is the first card for owners and admins, and warnings sit in the headline for everyone. A warning is a small triangle icon plus words, in red for overdue and amber for low stock (the app's colours today). At zero, both icon and colour go.

**5. Hints for terms.** A small "i" button beside the word. It opens on hover, keyboard focus and tap, and closes with Esc.

| Term | Hint |
|---|---|
| GST | Tax you add to the bill and pay to the government. |
| Gross profit | Sales before GST, minus what the goods cost you. Rent and salaries are not taken off. |
| Margin | Gross profit as a share of sales. 20% means ₹20 kept from every ₹100. |
| Stock value (valuation) | Quantity in stock times what each item costs today. |
| Reorder level | When stock falls to this number, it is time to get more. |
| Issued | The invoice is final and has its number. |

- At most one hint per card heading, so the card doesn't fill with buttons. GST is explained on Sales, reorder level on Low stock, issued on Draft invoices and My drafts. Margin has its hint beside the percentage.
- Use Base UI's popover with `openOnHover`, already installed. The app's `Tooltip` is meant for mouse and keyboard, not tap.
- The button lies beside the card's link, not inside it. Pressing it doesn't open the list.

**6. Formats.**

- Money: ₹ with lakh and crore commas, "₹4,20,000". From one crore up "₹1.18 Cr" (section 4).
- Dates: dd-mm-yyyy, "24-12-2026", also in lists and chart tooltips. Chart axes use "24-12" for days and "12-2026" for months.
- Counts always carry their noun: "6 invoices", not "6".
- The rest of the app writes "24 Dec 2026". Changing it is a separate task; until then the two differ.

**7. Every number opens its list.** Rows, bars and both halves of To receive and to pay included. The list opens with the same dates and filter, so its total matches.

**Words we don't use here:** receivables, payables, ageing, valuation (except in its hint), KPI, metrics, insights, overview.
