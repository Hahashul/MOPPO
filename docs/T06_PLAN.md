# T06 Stock ledger — build plan

Architect, 5 Dec 2026. Plan only; nothing is built until the owner approves it. Binding: `PROJECT_BRIEF.md`, `ARCHITECTURE.md` §1, §5, §6, §7; design rules: `UI_HANDOFF.md` overhaul spec (O2–O8, O12).

Starting point (checked 5 Dec): `StockMovement`, `Warehouse` and `MovementType` exist; each of the 2 companies has exactly one active default warehouse ("Main Store", made at signup); 0 movements. Items already show `onHand` = SUM of all movements. No schema change is needed for the base plan; the one optional migration is M1 (Q5).

## 1. V1 scope

T06 builds the ledger, manual adjustments, opening stock and reversals. Purchases, production and sales post their own movements in T07–T09 through the same `postMovement` helper.

| Line | `type` | `refType` | `refId` | `idempotencyKey` | Sign |
|---|---|---|---|---|---|
| Opening stock | ADJUSTMENT | `OPENING` | itemId | `OPENING:<itemId>:0` | + |
| Adjustment in/out | ADJUSTMENT | `ADJUST` | null | `ADJUST:<requestId>:0` | + or − |
| Reversal | ADJUSTMENT | `REVERSAL` | original movement id | `REVERSAL:<movementId>:0` | opposite of the original |

- `requestId` is a UUID the browser makes when the adjust dialog opens. A double click or a network retry sends the same one, so only one line is posted.
- There's one opening line per item, enforced by its key. To fix a wrong opening, reverse it or add an adjustment.
- Not in V1: transfers (`TRANSFER` stays unused while there is one store), backdated lines (the date is always `createdAt`), batch numbers (D2), and stock valuation (T11).

## 2. Warehouses

- V1 has one store per company: the default warehouse made at signup. There's no warehouse screen, and no screen shows the store name.
- The service finds it inside the transaction with `isDefault AND isActive`, taking the oldest if there are several. If none exists, it throws "This company has no stock location. Contact support." That can't happen today; signup always creates one.
- Multiple stores later (Q3): the model already has `warehouseId` on every line, and on hand is grouped by item and warehouse. What's left then is a warehouse screen, a store picker on forms, and transfers as a pair of lines (−A, +B) sharing one `refId`.

## 3. Data rules

- **Append-only.** The stock module has no update or delete functions. Every fix is a new line. M1 (Q5) adds a database trigger that refuses UPDATE and DELETE on `StockMovement` as a second lock.
- **Quantity.** A plain decimal (`PLAIN_DECIMAL`), not zero, at most 3 decimals, and an absolute value ≤ 99,999,999,999.999. It is whole when the item's unit has `wholeNumbers` on: the unit is read `FOR SHARE` inside the transaction, as `checkWholeNumbers` does, with the message "Quantity must be a whole number for pcs."
- **Item.** It must exist in this company, be active (archived: "Restore the item first.") and have an item type with `tracksStock` on. Items whose type doesn't track stock are left off the Stock page.
- **Negative stock (Q1, recommended: refuse).** A line that would take on hand below 0 is refused with "Only 3 pcs in stock." The rule sits in `postMovement`, so T09 sales get the same rule.
- **Note.** Required on adjustments (3–200 chars, e.g. "Counted 4 Dec", "2 drivers damaged"). Optional on opening stock, defaulting to "Opening stock". Reversals note "Reverses line of <date>".
- **Cost.** Opening lines store `unitCost`, defaulting to the item's cost price; the screen takes 2 decimals. Adjustments and reversals store the original's cost or null. `unitCost` stays Decimal(14,4) (Q4).
- **Idempotency.** Before the transaction, look the key up. If it exists with the same item and quantity, return ok with that id. If it exists with different values, refuse with "This entry was already saved." A P2002 from a race is caught outside the transaction, the row is re-read, and it's handled the same way.
- **Reversal.** Only `OPENING` and `ADJUST` lines can be reversed, each once (key). Reversals themselves can't be reversed. T07–T09 lines are corrected through their documents.
- **Tenancy.** Prisma calls go through `db(companyId)`. Every raw query (lock, list, running balance) adds `"companyId" = ${companyId}` on every table it reads; Security checks each one.
- **Audit.** No `AuditLog` row per movement. The line itself records who (`createdById`, always set), when, what and why (note). A copy in the audit log would only double the noise. The item view's "Recent activity" stays item edits only, and its Summary links to the stock history.
- **Who.** Any signed-in member can post adjustments, opening stock and reversals (`requireSession()`). The brief lets staff adjust stock; T12 may narrow this.

## 4. Concurrency

`postMovement(tx, companyId, line)` is the one write path. Inside a short transaction it:

1. locks the item: `SELECT … FROM "Item" WHERE id = $item AND "companyId" = $co FOR UPDATE`. Postings for one item queue up; other items aren't blocked.
2. reads the unit `FOR SHARE` and checks whole numbers;
3. sums current on hand for the item and warehouse, then applies the negative rule;
4. inserts the line.

Two users taking the last unit: the second waits on the lock, then sees 0 and is refused. Bulk opening locks items in id order, so two saves can't deadlock. A deleted item can't collide: its delete is refused once a line exists, and the foreign key backs that up. A P1017 or P2034 on a dropped connection returns the friendly error; a resend is safe because of the key.

## 5. Screens (Inventory › Stock)

Frontend enables the Stock entry in `nav.ts` once the sidebar work (O12) has landed. Every list uses `RecordTable`, `ListToolbar`, `PageHeader` and `StockMarker` as they are, in the 1440 layout. Quantities are tabular and right-aligned with the unit name.

1. **`/stock` — stock list.** Header "Stock", caption "{n} items tracked". Actions: `Adjust stock` (primary, opens the dialog with no item chosen) and `Opening stock` (outline). Columns: Name (SKU under it), Type, On hand, Reorder level, Status (StockMarker), Last movement (date). Toolbar: search (name or SKU), type filter, a stock filter "All · Low · Out of stock", sort (Name A–Z/Z–A, Newest, Oldest, plus "On hand low–high"), and status tabs. 25 per page, and a row opens `/stock/[itemId]`. At 375 wide it keeps Name and On hand.
2. **`/stock/[itemId]` — item ledger.** Breadcrumb "Dashboard › Stock › <item>". Header: name and "SKU · unit". Actions: `Adjust stock` (primary), `Opening stock` (outline, only while the item has no opening line). Grid as in O5. On the left, a RecordTable of lines, newest first: Date, Entry (Opening / Added / Removed / Reversal), Quantity (+/−), Balance (running), Note, By. The ⋯ menu offers "Reverse" on lines that can be reversed and goes through ConfirmDialog ("Reverse this line? Stock goes back by 5 pcs."). 50 per page. On the right, Card "Summary" with on hand, reorder level, status and a link to the item. At 375 it keeps Date, Quantity and Balance. The item view's Summary gets "View stock history →".
3. **Adjust stock dialog.** Fields: Item (searchable select of active stock items, preset on the ledger page), `Add / Remove` toggle, Quantity, Note. Live line: "On hand 12 pcs → 7 pcs". Buttons Cancel / `Save adjustment`. A refusal stays in the dialog as an alert line (O7); success shows the toast "Stock updated: <item> now 7 pcs".
4. **`/stock/opening` — opening stock (Q2).** A RecordTable of active stock items with no opening line yet. Each row has Quantity and Cost per unit inputs (cost preset to the item's cost price). Search, 25 per page, footer `Save opening stock` (saves the filled rows on this page). Rows left blank are skipped, and saved rows drop off the list. The ledger's `Opening stock` button opens this page searched to that SKU. Errors show per row; all rows on the page save together or none do.

Empty states follow O8: "No stock items yet. Items whose type tracks stock appear here." and "No movements yet. Set opening stock or adjust stock to start."

## 6. Tasks, in order

**Backend** (`src/backend/modules/stock/`; nothing in `src/app` or `src/frontend`)
- B1 Test setup: Vitest, `vitest.config.ts` with the `@` alias, `npm test` (pure logic) and `npm run test:db` (service tests on the test database, Q6). The setup refuses to run when `DATABASE_URL_TEST` is missing or equals `DATABASE_URL`.
- B2 `schema.ts`: adjustment (itemId, direction, quantity, note, requestId UUID), opening rows (max 25), reversal (movementId). Plus key builders and the result types.
- B3 `service.ts`: `postMovement(tx, …)` (exported for T07–T09), `postAdjustment`, `postOpeningStock` (bulk, one transaction, id order), `reverseMovement`, `listStock` (one raw SQL query: items joined to the summed movements, with filters, sort and paging in SQL), `getItemLedger` (raw SQL with `SUM() OVER (ORDER BY "createdAt", id)` for the balance, paged), `getDefaultWarehouse(tx)`.
- B4 `actions.ts`: `requireSession()`, Zod `safeParse`, `friendlyError()`, `revalidatePath` for `/stock`, `/stock/[id]` and `/items`.
- B5 Tests (cases listed below). `npx tsc --noEmit` and `npx eslint src` must exit 0. Update `ARCHITECTURE.md` §6 with the three key formats and the lock order.
- Accept when every listed test passes, and `listStock` and the item's `onHand` agree for every QA item.

**Frontend** (after B4, and after the sidebar lands)
- F1 `/stock` list and nav entry. F2 `/stock/[itemId]` ledger and Reverse. F3 the Adjust stock dialog. F4 `/stock/opening`. F5 the item view's "View stock history" link.
- Accept: matches §5 at 1440 and 375, and every number comes from the actions (no maths in the page except the dialog's preview line).

**Tester**
- Runs `npm test` and `npm run test:db` and reports the counts and exit codes.
- Browser run on Moppo Demo with QA items:
  - opening stock for 3 items, one of them in pcs;
  - 2.5 pcs refused; removing more than on hand refused;
  - an adjustment and its reversal give the balance back;
  - a second reversal of the same line is refused;
  - an archived item is refused;
  - Low and Out-of-stock filters;
  - double-clicking Save posts one line;
  - Items list on hand = Stock list = ledger balance;
  - 375 wide.
- QA data can't be deleted (append-only), so the run archives its QA items and reports that.

**Security**
- Reviews every raw query for `companyId` on each table, the item lock and whole-number check inside the transaction, and that no update or delete path exists.
- Checks that a `requestId` or `movementId` from another company can't read or reverse that company's line, that the actions are gated, and that no Prisma error reaches the screen.
- If M1 is approved: the trigger blocks UPDATE and DELETE but still lets `prisma migrate reset` run on the test database.

**Test approach.** Vitest runs locally (no CI in V1), first by Backend before each commit, then by Tester at acceptance. Service tests call the service functions directly, without sessions, against a separate Neon test branch, which can be reset at any time.
- Covered first, by the pure tests: quantity parsing (plain decimals, 3 places, not zero, whole numbers), the key builders, the sign of in, out and reversal lines, and Decimal sums with no floats.
- Then the service tests:
  - on hand = sum of lines;
  - an opening posted twice gives one line;
  - a retry with the same `requestId` gives one line;
  - the same `requestId` with a different quantity is refused;
  - below zero is refused;
  - whole-number units are refused for 2.5;
  - archived items and items whose type doesn't track stock are refused;
  - a reversal works once only;
  - a reversal that would go below zero is refused;
  - company B can't post to, list or reverse company A's data;
  - two parallel removes of the last unit: one succeeds and one is refused;
  - the running balance matches on hand.
- Each run makes its own "QA" company.

**Optional M1 (only if Q5 is yes; LAL approves the migration first).** One migration adds a trigger function that raises on UPDATE or DELETE of `StockMovement`, plus `CHECK (quantity <> 0)`. Test it on the direct endpoint first.

## 7. Questions for the owner

1. **If the count says 3 but someone tries to take out 5, should Moppo stop them or let stock go below zero?** Recommended: stop them. Below-zero stock always means a missing or wrong entry, and it's easier to fix the entry than the numbers later. Sales (T09) follows the same rule unless you change it then.
2. **When you start, how do you want to enter the stock you already have?** Recommended: one screen that lists every item with a box for quantity and cost, rather than opening each item one by one. The factory has many items, and this is the quickest way to get going.
3. **Is one store enough for now, or does stock sit in more than one place (e.g. factory and godown) that you need counted separately?** Recommended: one store in V1. Moppo is already built so that more stores can be added later without losing anything.
4. **Item prices use 2 decimals (₹12.50). Should the cost per piece on stock lines keep 4 decimals (₹0.3333)?** Recommended: keep 4 decimals. When a bill says ₹1,000 for 3,000 LEDs, each one costs ₹0.3333. Rounding that to ₹0.33 makes stock look ₹10 cheaper on that bill alone, and the error grows across many bills. Totals and invoices stay at 2 decimals.
5. **Should the database itself refuse any edit or deletion of a stock line, as a second lock behind the app?** Recommended: yes. It's one small database change that protects the "nothing is lost" promise even from a coding mistake.
6. **Testing needs a separate copy of the database on Neon, so tests never touch real data, plus one free test tool (Vitest). OK to set these up?** Recommended: yes. Someone with the Neon login creates a branch called "test" and puts its address in the `.env` file as `DATABASE_URL_TEST`. No one shares it in chat.
