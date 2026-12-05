# T06 Stock ledger — build plan

> **Status: done.** Approved and built on 5 Dec 2026. The code is the source of truth, and `ARCHITECTURE.md` §6 has the current rules. Where this plan and the code differ, the code wins. The known differences are noted below.

5 Dec 2026 (v2: owner answers, scale and AI-readiness). Binding: `PROJECT_BRIEF.md`, `ARCHITECTURE.md` §1, §5, §6, §7, §8; design rules: `UI_HANDOFF.md` overhaul spec (O2–O8, O12).

Starting point (checked 5 Dec): `StockMovement`, `Warehouse` and `MovementType` exist; each of the 2 companies has exactly one active default warehouse ("Main Store", made at signup); 0 movements. Items show `onHand` = SUM of all movements. The collapsible sidebar has landed (`ec2c40f`).

## 0. Owner decisions (5 Dec 2026)

| Q | Decision |
|---|---|
| Q1 | Going below zero is **blocked**, everywhere (T09 sales too). |
| Q2 | **One** opening-stock screen for all items. |
| Q3 | **One store** in V1. |
| Q4 | `StockMovement.unitCost` stays **Decimal(14,4)**; screens and totals use 2. |
| Q5 | **Yes** to migration M1: a trigger blocking UPDATE/DELETE on `StockMovement`, plus `CHECK (quantity <> 0)`. |
| Q6 | **Yes** to Vitest and a Neon test branch (`DATABASE_URL_TEST` and `DIRECT_URL_TEST` in `.env`, never committed). |
| Q7 | **Yes** to the `StockBalance` table and `StockMovement.source`/`agentId` (§6, §7). |
| Q8 | **Yes**: the Moppo agent always acts for a named person, with that person's permissions. |

## 1. V1 scope

T06 builds the ledger, manual adjustments, opening stock and reversals. Purchases, production and sales post their own movements in T07–T09 through the same `postMovement` helper.

| Line | `type` | `refType` | `refId` | `idempotencyKey` | Sign |
|---|---|---|---|---|---|
| Opening stock | ADJUSTMENT | `OPENING` | itemId | `OPENING:<itemId>:0` | + |
| Adjustment in/out | ADJUSTMENT | `ADJUST` | null | `ADJUST:<requestId>:0` | + or − |
| Reversal | ADJUSTMENT | `REVERSAL` | original movement id | `REVERSAL:<movementId>:0` | opposite of the original |

- `requestId` is a UUID the caller makes once per intended write. The UI makes it when the dialog opens; an agent makes one per action. A retry sends the same one.
- Opening and reversal keys come from the record they belong to, so the caller doesn't send a key for those.
- There's one opening line per item. To fix a wrong opening, reverse it or add an adjustment.
- **Not in V1:** transfers (`TRANSFER` stays unused while there is one store), backdated lines (the date is always `createdAt`), batch numbers (D2), stock valuation (T11), and the Moppo agent itself.

## 2. Warehouses

- V1 has one store per company: the default warehouse made at signup. There's no warehouse screen, and no screen shows the store name.
- The service finds it inside the transaction with `isDefault AND isActive`, taking the oldest if there are several. If none exists, it returns `NO_LOCATION`.
- **Later, not V1:** more stores. Every line and balance row already carries `warehouseId`. What's left then is a warehouse screen, a store picker, and transfers as a pair of lines (−A, +B) sharing one `refId`.

## 3. Data rules

- **Append-only.** The stock module has no update or delete functions, and M1's trigger refuses UPDATE, DELETE and TRUNCATE on `StockMovement`. Every fix is a new line.
- **Quantity.** A plain decimal (`PLAIN_DECIMAL`), not zero (also enforced by M1's CHECK), at most 3 decimals, and an absolute value ≤ 99,999,999,999.999. It is whole when the item's unit has `wholeNumbers` on: the unit is read `FOR SHARE` inside the transaction, as `checkWholeNumbers` does.
- **Item.** It must exist in this company, be active and have an item type with `tracksStock` on.
- **Below zero is refused** (Q1). The check runs in `postMovement` against the balance row under the item lock. `CHECK (quantity >= 0)` on `StockBalance` backs it up in the database.
- **Note.** Required on adjustments (3–200 chars). Optional on opening stock, defaulting to "Opening stock". Reversals note "Reverses line of <date>".
- **Cost.** Opening lines store `unitCost`, defaulting to the item's cost price; the screen takes 2 decimals. Reversals copy the original's cost, and adjustments store null.
- **Idempotency.** A key that already exists with the same item and quantity returns ok with the existing line. With different values it fails with `KEY_REUSED`. A P2002 from a race is caught outside the transaction, the row is re-read, and it's handled the same way.
- **Reversal.** Only `OPENING` and `ADJUST` lines can be reversed, each once. Reversals themselves can't be reversed. T07–T09 lines are corrected through their documents.
- **Tenancy.** Prisma calls go through `db(companyId)`, with `StockBalance` added to `TENANT_MODELS`. Every raw query adds `"companyId" = ${companyId}` on every table it reads.
- **Audit.** No `AuditLog` row per movement: the line itself records who, how (`source`, §7.2), when, what and why. A balance rebuild (§7.1) does write an `AuditLog` row, because it changes a stored number.
- **Who.** *As built:* any member can adjust; opening stock and reversals are OWNER/ADMIN only (owner, 5 Dec), checked by `authorize()` in the service (ARCHITECTURE §6). T12 moves this into the roles module.

## 4. Concurrency

`postMovement(tx, ctx, line)` is the one write path. Inside a short transaction it:

1. reads the item's unit `FOR SHARE` and checks whole numbers;
2. locks the item `FOR UPDATE` (if its unit changed in between, it returns `RETRY`). Postings for one item queue up; other items aren't blocked.

*As built:* the unit is locked before the item, not after as first planned. Locking the item first deadlocked with unit renames. ARCHITECTURE §6 has the lock order.
3. reads the balance row for the item and warehouse (0 if none), then refuses if the result would go below zero;
4. inserts the line;
5. updates the balance row (`quantity = quantity + $q`, `"lastMovementAt" = now()`), or creates it when there is none. Still under the item lock, so no two postings race to create it. Not `INSERT … ON CONFLICT`: Postgres checks `CHECK (quantity >= 0)` on the row it would insert (the negative change alone), so every removal would fail.

Two users taking the last unit: the second waits on the lock, then reads 0 and is refused. Bulk opening first locks the rows' units in id order (`FOR SHARE`), then their items in one `… WHERE id = ANY($ids) ORDER BY id FOR UPDATE`, so two saves can't deadlock. *As built:* deadlocks, serialization failures, write conflicts and timeouts (40P01, 40001, P2034, P2028, P2024) return `RETRY`, and a dropped connection (P1017) has its own message; resending is safe because of the key.

## 5. Screens (Inventory › Stock)

Frontend enables the Stock entry in `nav.ts`. Every list uses `RecordTable`, `ListToolbar`, `PageHeader` and `StockMarker` as they are, in the 1440 layout. Quantities are tabular and right-aligned with the unit name. The screens never compute stock themselves; they show what the service returns, previews included.

1. **`/stock` — stock list.** Header "Stock", caption "{n} items tracked". Actions: `Adjust stock` (primary) and `Opening stock` (outline). Columns: Name (SKU under it), Type, On hand, Reorder level, Status (StockMarker), Last movement. Toolbar: search (name or SKU), type, a stock filter "All · Low · Out of stock", sort (Name A–Z/Z–A, Newest, Oldest, On hand low–high), status tabs. 25 per page, and a row opens `/stock/[itemId]`. At 375 wide it keeps Name and On hand.
2. **`/stock/[itemId]` — item ledger.** Breadcrumb "Dashboard › Stock › <item>". Header: name and "SKU · unit". Actions: `Adjust stock` (primary), `Opening stock` (outline, only while the item has no opening line). Grid as in O5. On the left, a RecordTable of lines, newest first: Date, Entry (Opening / Added / Removed / Reversal), Quantity (+/−), Balance, Note, By (the person's name, plus "via Moppo" for agent lines). 50 per page with Newer / Older buttons. The ⋯ menu offers "Reverse" and goes through ConfirmDialog, whose text comes from the reversal preview ("Stock goes from 12 to 7 pcs."). On the right, Card "Summary" with on hand, reorder level, status and a link to the item. At 375 it keeps Date, Quantity and Balance. The item view's Summary gets "View stock history →".
3. **Adjust stock dialog.** Fields: Item (searchable select, preset on the ledger page), `Add / Remove` toggle, Quantity, Note. The line "On hand 12 pcs → 7 pcs" comes from the preview action (debounced 300 ms), and errors such as "Only 3 pcs in stock." show before Save. Buttons Cancel / `Save adjustment`. A refusal on save stays in the dialog (O7); success shows the toast "Stock updated: <item> now 7 pcs".
4. **`/stock/opening` — opening stock.** A RecordTable of active stock items with no opening line yet. Each row has Quantity and Cost per unit inputs (cost preset to the item's cost price). Search, 25 per page, footer `Save opening stock`. Blank rows are skipped, and saved rows drop off the list. All rows on the page save together or none do, and errors show per row (`error.field` = row index). The ledger's `Opening stock` button opens this page searched to that SKU.

Empty states follow O8: "No stock items yet. Items whose type tracks stock appear here." and "No movements yet. Set opening stock or adjust stock to start."

## 6. Migration M1 (owner-approved in part; one migration, tested on the direct endpoint first)

| Change | Why | Approved |
|---|---|---|
| Trigger: refuse UPDATE/DELETE/TRUNCATE on `StockMovement` | second lock on append-only | Yes (Q5) |
| `CHECK (quantity <> 0)` on `StockMovement` | a zero line means nothing | Yes (Q5) |
| New `StockBalance` table (§7.1), backfilled from SUM, `CHECK (quantity >= 0)` | speed at scale; the database also blocks below zero | **Q7** |
| `StockMovement.source` (`USER` \| `AGENT`, default `USER`) and `agentId String?` | who did it (§7.2) | **Q7** |
| Index `StockMovement (companyId, itemId, createdAt, id)` replaces `(companyId, itemId, warehouseId)` | ledger pages, newest first | **Q7** |

The table is empty today, so the backfill costs nothing. `source`/`agentId` could be added later (a column with a default doesn't fire the trigger), but the §7.2 service contract writes them from T06 on, and one migration is simpler than two.

## 7. Scale and AI-readiness

### 7.1 Scale

- **`StockBalance`** (`id`, `companyId`, `itemId`, `warehouseId`, `quantity` Decimal(14,3), `lastMovementAt`, `createdAt`, `updatedAt`; unique `(companyId, itemId, warehouseId)`; FKs Restrict).
  - It's a stored copy of SUM(movements), written only by `postMovement` (step 5 above) and by the rebuild. No screen or other module writes it.
  - An item with no row has 0 on hand.
- **What reads what.** Every on-hand number comes from `StockBalance`: the stock list and its Low / Out filters and on-hand sort (one join on `Item`, no aggregate), the negative check, the ledger header, and Items' `onHand`.
  - `listItems` swaps its `stockMovement.groupBy` for `stockBalance.groupBy`; `getItem` does the same. There's still one query per page, with the same output shape.
  - `deleteItem` keeps checking for movements.
  - Lines are read only by the ledger and the check.
- **Ledger pages without counting from the start.** Keyset paging on `(createdAt, id)`, newest first, served by the new index.
  - The balance on the newest line = the current balance. Each older line = the one above it minus that line's quantity.
  - A deeper page starts from the current balance minus the sum of lines newer than the cursor. That's an index range, never the whole history.
- **Big tenants.** Each page is one query plus at most one balance read, with no per-row queries (no N+1). The list uses offset paging at 25, which is bounded by item count; the ledger uses keysets. Bulk writes are capped at 25 rows.
- **Check and rebuild.**
  - `checkBalances(companyId)` is one read-only SQL query comparing every balance row with SUM(lines) and returning the mismatches.
  - `rebuildBalances(companyId, userId)` locks each mismatched item, recomputes it, writes the balance and an `AuditLog` row (entity `StockBalance`, old/new).
  - `npm run stock:check` runs the check for every company and changes nothing; adding `-- --fix` rebuilds. It uses `tsx` (a dev tool) and has no screen in V1.
  - Every service test ends by asserting `checkBalances` = no mismatches.
- **Later, not V1: archiving or partitioning old lines.** Because no screen sums old lines, very old ones could later move out of the hot table, e.g. one Postgres partition per year. Two things to know then:
  - The trigger has to be defined on the parent table. Moving rows needs a migration that the owner approves, because the trigger blocks DELETE.
  - The `(companyId, idempotencyKey)` unique must then include the partition key, or move to its own small table. The check would compare against "archived total + live lines".

### 7.2 AI-readiness

The future Moppo agent works through the same service functions as the screens, under the same rules. It never touches the database or raw SQL.

- **Context.** Every service function takes `ctx = { companyId, userId, source: "USER" | "AGENT", agentId?: string }`.
  - Actions build it from the session (`source: "USER"`). A later agent adapter builds it from the session of the person it acts for (`source: "AGENT"`, `agentId: "moppo"`). The agent therefore has exactly that person's permissions and never more (Q8).
  - `postMovement` writes `createdById = userId`, `source`, `agentId`.
- **Contract.** `schema.ts` exports Zod schemas for every input and output: `adjustInput`, `openingInput`, `reverseInput`, `listStockInput`, `ledgerInput`. They are the contract for the UI and for a future tool definition (Zod 4's `z.toJSONSchema`, later).
  - Writes require their key: `requestId` for adjustments; opening and reversal keys are derived as in §1.
- **Result.** Every stock service function returns `{ ok: true, data }` or `{ ok: false, error: { code, message, field?, details? } }`.
  - `message` is one plain sentence a person or a model can act on: what's wrong and what to do.
  - `details` carries the numbers, e.g. `INSUFFICIENT_STOCK` has `{ onHand: "3", unit: "pcs", requested: "5" }`.
  - Codes: `INVALID_INPUT`, `NOT_FOUND`, `ITEM_ARCHIVED`, `NOT_TRACKED`, `WHOLE_NUMBER_REQUIRED`, `INSUFFICIENT_STOCK`, `OPENING_EXISTS`, `NOT_REVERSIBLE`, `ALREADY_REVERSED`, `KEY_REUSED`, `NO_LOCATION`, `RETRY`.
  - Actions pass this through unchanged; database detail is logged, never returned (`friendlyError`).
- **Dry run.** Every write takes `{ dryRun: true }` and runs the same checks through the same code, without lock or write.
  - It returns `{ onHandBefore, onHandAfter, unit, line }` (opening: one entry per row).
  - The adjust dialog's "12 → 7" line and the reverse dialog's text use it, and an agent uses it to check before acting.
  - A preview can go stale; the real write checks again under the lock.
- **Reads.** `listStock`, `getItemLedger` and `getOnHand(itemIds)` take `ctx` and return plain JSON (Decimals as strings), so a model and a page read the same data.
- **Later, not V1:** the agent, its tool adapter, `source`/`agentId` on `AuditLog` (added with the agent; the default `USER` keeps history true), and moving T01–T05 to the new result shape.

**Rule for `ARCHITECTURE.md` (§4, from T06 on):**

> **Services are the API.** From T06 on, every module's `service.ts` is its only entry point. Each write takes `ctx` (company, user, source, agent), a Zod-checked input and an idempotency key. It accepts `dryRun`, records who did it, and returns `{ ok, data }` or `{ ok: false, error: { code, message } }`. Screens and the Moppo agent call only these functions; neither touches the database.

## 8. Tasks, in order

**Backend** (`src/backend/` and `prisma/` only)
- **B1 Test setup.** Vitest and `tsx` as dev dependencies, `vitest.config.ts` with the `@` alias, `npm test` (pure logic), `npm run test:db` (service tests on the test branch). The setup refuses to run when `DATABASE_URL_TEST` is missing or equals `DATABASE_URL`.
- **B2 Migration M1** (§6), only after the owner answers Q7. Without Q7, only the Q5 parts ship, and B3 sums lines instead of reading `StockBalance`.
- **B3 `stock/schema.ts`.** The contract in §7.2: inputs, outputs, error codes and key builders.
- **B4 `stock/service.ts`.**
  - Writes: `postMovement`, exported for T07–T09; `postAdjustment`, `postOpeningStock` and `reverseMovement`, each with `dryRun`.
  - Reads: `listStock`, `getItemLedger` (keyset), `getOnHand`, `checkBalances`, `rebuildBalances`, and `getDefaultWarehouse(tx)`.
  - Switch Items' `onHand` to `StockBalance`.
- **B5 `stock/actions.ts`.** `requireSession()` → `ctx`, Zod `safeParse`, pass the result through, `revalidatePath` for `/stock`, `/stock/[id]` and `/items`. Plus `scripts/stock-check.ts` and `npm run stock:check`.
- **B6 Tests and docs.** The tests listed below. Add the §7.2 rule to `ARCHITECTURE.md` §4, and the key formats, lock order and `StockBalance` to §6. `npx tsc --noEmit` and `npx eslint src` must exit 0.
- **Accept when:**
  - every test passes;
  - `npm run stock:check` reports 0 mismatches on dev;
  - Items' `onHand` equals the stock list for every QA item.

**Frontend** (after B5)
- F1 `/stock` list and nav entry. F2 `/stock/[itemId]` ledger with Newer/Older and Reverse (preview text). F3 Adjust stock dialog with the live preview. F4 `/stock/opening`. F5 the item view's "View stock history" link.
- Accept: matches §5 at 1440 and 375. The pages do no stock maths: every number, preview included, comes from an action. Error messages show as returned.

**Tester**
- Runs `npm test`, `npm run test:db` and `npm run stock:check`, and reports counts and exit codes.
- Browser run on Moppo Demo with QA items:
  - opening stock for 3 items, one in pcs;
  - 2.5 pcs refused, before Save and on Save;
  - removing more than on hand refused, with the on-hand figure in the message;
  - an adjustment and its reversal give the balance back;
  - a second reversal refused;
  - an archived item refused;
  - the Low / Out filters;
  - double-clicking Save posts one line;
  - ledger paging keeps the balance right across pages;
  - Items on hand = Stock list = ledger;
  - 375 wide.
- QA items are archived afterwards (their lines can't be deleted), and the report says so.

**Security**
- Reviews every raw query for `companyId` on each table; the item lock, whole-number check and balance upsert inside one transaction; that no update or delete path exists; and that `StockBalance` is written only by `postMovement` and the rebuild.
- Checks that a `requestId`, `movementId` or `itemId` from another company can't read, reverse or preview that company's data, and that `dryRun` never writes.
- Checks that `source`/`agentId` can't be set from a form (the action builds `ctx`), that error results carry no database detail, and that the trigger and CHECKs hold under a direct SQL attempt on the test branch.

**Test approach.** Vitest runs locally (no CI in V1): Backend runs it before each commit, Tester at acceptance. Service tests call the service functions directly with a built `ctx` against the Neon test branch, which can be reset at any time. Each run makes its own "QA" company.
- **Pure tests:** quantity parsing (plain decimals, 3 places, not zero, whole numbers), key builders, signs for in, out and reversal, error codes for each refusal, Decimal sums with no floats.
- **Service tests:**
  - on hand = sum of lines = balance row;
  - an opening posted twice gives one line;
  - a retried `requestId` gives one line, and a reused one with a different quantity gives `KEY_REUSED`;
  - below zero gives `INSUFFICIENT_STOCK` with `details`;
  - whole numbers, archived items and items that don't track stock are refused;
  - a reversal works once; a reversal that would go below zero is refused;
  - `dryRun` gives the same answer as the real write and writes nothing;
  - `source: "AGENT"` and `agentId` are stored;
  - company B can't post, list, preview or reverse company A's data;
  - two parallel removes of the last unit: one succeeds, one gets `INSUFFICIENT_STOCK`;
  - ledger keyset pages give the same balances as one full read;
  - the trigger refuses UPDATE and DELETE;
  - `rebuildBalances` fixes a deliberately corrupted balance and writes an audit row;
  - every test ends with `checkBalances` = no mismatches.

**Scope growth vs v1 of this plan.** Backend about +40%: the balance table and its upkeep, check/rebuild and the command, `ctx` and error codes, dry run on three writes, keyset ledger, and Items' `onHand` switch. Frontend about +10% (preview calls, Newer/Older paging). Tester and Security about +20% each. Overall about +30%. No new screens. Migration M1 grows from 2 changes to 5 (Q7).

## 9. Questions for the owner (answered 5 Dec: yes to both, see §0)

7. **The approved database change can also add a running stock total per item, and a mark on every stock line saying whether a person or the Moppo assistant made it. OK to include both now?** Recommended: yes. The total keeps stock screens fast after years of entries. The mark is cheap now, and it lets every stock line record who made it from the first day, which the assistant will need.
8. **When the Moppo assistant changes stock, should it always act for a named person (the one who asked it), with that person's permissions — never on its own?** Recommended: yes. Every change then has a responsible person, and the assistant can never do more than that person could.
