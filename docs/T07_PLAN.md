# T07 Purchases — build plan

Architect, 6 Dec 2026. Plan only; nothing is built until the owner approves it and answers §12. Binding: `PROJECT_BRIEF.md` (T07: supplier bills, one transaction, idempotency key), `ARCHITECTURE.md` (§1 tenancy, §4 "Services are the API", §5 audit, §6 stock ledger and lock order, §7 conventions). Model: `T06_PLAN.md` and `src/backend/modules/stock/`.

## 1. V1 scope

A purchase is one supplier bill: the goods or services the company bought, at what price and GST, from whom.

- **In V1:**
  - Enter a bill as a draft, edit it, then receive it.
  - Receiving gives it a number and posts stock in through the T06 ledger, in the same transaction.
  - A received bill can be cancelled. That posts stock back out; nothing is edited or deleted.
  - Copy a bill into a new draft, to fix a mistake: cancel the wrong one, then copy it.
- **Not in V1 (later):**
  - purchase orders before goods arrive (Q1)
  - returns to the supplier and debit notes (Q7)
  - partial receipts
  - attaching a photo or PDF of the bill
  - custom fields on purchases (needs a new `CustomFieldEntity` value; no rewrite needed)
  - more than one store
  - payments (T10)
- **Services and freight:** they are ordinary lines for items whose type doesn't track stock (e.g. a "Freight" item of type Service). They count in the totals and GST but post no stock.

## 2. Data model (migration M2; LAL and the owner approve it before it runs)

**`Purchase`** (tenant table):

| Field | Type | Note |
|---|---|---|
| `id`, `companyId` | cuid | |
| `status` | enum `DRAFT` \| `RECEIVED` \| `CANCELLED` | |
| `number` | String? | set on receive, e.g. `PUR-2026-0001` (§5); null for drafts and for drafts that were discarded |
| `supplierId` | FK → Contact, Restrict | type SUPPLIER or BOTH, active |
| `supplierName`, `supplierGstin`, `supplierState` | snapshots | copied on each draft save, frozen on receive, so a later contact edit doesn't change an old bill |
| `billNo` | String (1–40) | the supplier's own number; unique per supplier among non-cancelled purchases (§6) |
| `billDate`, `dueDate?` | `@db.Date` | due date feeds payables and overdue (T10, T11, T13) |
| `supplyType` | enum `INTRA` \| `INTER` | same state (CGST + SGST) or another state (IGST) (§4) |
| `subtotal`, `cgst`, `sgst`, `igst`, `roundOff`, `total` | Decimal(14,2) | stored, computed only by the service |
| `note` | String? (≤500) | |
| `cancelReason`, `cancelledAt`, `cancelledById` | | set on cancel |
| `receivedAt`, `receivedById` | | set on receive |
| `requestKey` | String | `PURCHASE_NEW:<requestId>`; unique per company, makes "create" retry-safe |
| `version` | Int | +1 on every change; edits must send the version they read (§7) |
| `createdById`, `source`, `agentId` | | as on `StockMovement` |
| `createdAt`, `updatedAt` | | |

Indexes: unique `(companyId, number)`, unique `(companyId, requestKey)`; `(companyId, billDate, id)`; `(companyId, supplierId, billDate)`; `(companyId, status, billDate)`.

**`PurchaseLine`** (tenant table, FK → Purchase Cascade):

| Field | Type | Note |
|---|---|---|
| `lineNo` | Int | 1..n in order; unique `(purchaseId, lineNo)` |
| `itemId` | FK → Item, Restrict | type must have `canBuy` on |
| `itemName`, `hsn`, `unitName` | snapshots | frozen on receive |
| `quantity` | Decimal(14,3) | > 0, whole if the unit says so |
| `rate` | Decimal(14,2) | price per unit before GST (owner rule: money at 2 decimals) |
| `discountPercent` | Decimal(5,2), default 0 | only if Q3 is yes |
| `taxableAmount` | Decimal(14,2) | |
| `taxRate` | Decimal(5,2) | copied from the item, editable on the line (D1), 0–100 |
| `cgst`, `sgst`, `igst`, `lineTotal` | Decimal(14,2) | |

Index `(companyId, itemId)`, for item purchase history and the item delete guard.

Lines change only while the purchase is a draft: a draft save replaces them all. After receive they're frozen; the service has no path to change them.

**`NumberSequence`** (tenant table, shared with T09 invoices): `companyId`, `docType` (`PURCHASE`), `period` (e.g. `2026` or `2026-27`, Q4), `next` Int. Unique `(companyId, docType, period)`. It closes the ARCHITECTURE §11 gap "invoice sequence".

**Guards added to existing modules:** `deleteContact` refuses a contact that has purchases, and `deleteItem` refuses an item on any purchase line. Each gets a friendly message, and the FK Restrict backs it up.

**If Q2 is yes:** `Company.stateCode` String? (2-digit GST state code). The company's GSTIN goes in the existing `Company.taxId`. A small "Company details" form (GSTIN, state) under Settings, OWNER/ADMIN only, audited.

## 3. Money rules

- **Precision.** Decimal everywhere, never float: Decimal(14,2) for money, (14,3) for quantity, (5,2) for rates. Rounding is half-up to 2 decimals (paise), done in one shared helper, `src/backend/lib/money.ts`.
- **Line maths** (in this order):
  1. `gross = quantity × rate`
  2. `taxableAmount = round2(gross × (1 − discountPercent/100))`
  3. Same state: `cgst = sgst = round2(taxableAmount × taxRate/2/100)`. Other state: `igst = round2(taxableAmount × taxRate/100)`.
  4. `lineTotal = taxable + taxes`
- **Bill totals.** `subtotal = Σ taxable` and each tax is the sum of its lines. Per-line rounding is simple and repeatable; a supplier who rounds per tax rate can differ by a few paise.
- **Matching the printed bill.** The person types the bill's grand total as printed. Moppo stores `roundOff = printed − computed` when it is within ±₹1.00. Beyond that it refuses with `BILL_TOTAL_MISMATCH` and shows both numbers, which catches typing mistakes. Left blank, `roundOff` = 0.
- **Stock cost.** The stock line's `unitCost = round4(taxableAmount / quantity)`: the cost before GST, after discount. That is what `StockMovement.unitCost` at 4 decimals is for (T06 Q4). GST is input tax credit for a registered business, so it is not part of stock cost (risk 5).
- **Screens do no money maths.** Live totals come from the service's dry run (§8), as T06 previews do.

## 4. GST: what T07 stores so T09 needs no rewrite

- **Every line stores** the rate used, the taxable amount and the split (CGST/SGST or IGST) as amounts.
- **Every purchase stores** `supplyType`, the supplier's GSTIN and state, and the totals per tax.
  - With Q2 on, `supplyType` defaults from the two state codes: the first 2 digits of each GSTIN, or the contact's state. It stays editable on the draft.
  - With Q2 off, it defaults to `INTRA`.
- **One helper for both modules:** `src/backend/lib/gst.ts` (`lineTax(taxable, rate, supplyType)`, `stateCodeOf(gstin)`). T09 sales call it unchanged.
- **Not checked:** HSN, and whether a rate is a standard slab (owner: hints only). The accountant checks rates and rounding before the pilot (PROJECT_BRIEF risk 1).

## 5. Status flow and numbers

```mermaid
stateDiagram-v2
  [*] --> DRAFT: save draft
  DRAFT --> DRAFT: edit (version + 1)
  DRAFT --> RECEIVED: receive (number, stock in)
  DRAFT --> CANCELLED: discard (no number, no stock)
  RECEIVED --> CANCELLED: cancel (stock out, reason required)
```

- **The number is given on receive**, so drafts don't burn numbers and received bills have no gaps.
  - Format `PUR-<period>-<0001>`; the counter restarts each period (Q4).
  - The period comes from the receive date in India time (Asia/Kolkata).
  - The counter row is updated and returned in the receive transaction as its **last** step, so the lock is held for milliseconds.
- **Nothing is deleted.** A discarded draft becomes CANCELLED and stays in the list under Cancelled. A received bill is never edited: cancel it, then "Copy to new draft".

## 6. Receive, cancel and stock

- **Receive** (one transaction):
  1. Lock the purchase (must be DRAFT, version must match).
  2. Recheck the supplier and every line, and freeze the snapshots.
  3. Lock the items as in §7.
  4. For each line whose item tracks stock, call `postMovement`: type `PURCHASE_IN`, +quantity, `refType "PURCHASE"`, `refId` = purchase id, key `PURCHASE:<purchaseId>:<lineNo>`, unitCost as in §3.
  5. Take the number, set RECEIVED, write the audit row.

  Any refusal (archived item, whole numbers…) rolls everything back and names the line.
- **Cancel received** (one transaction, reason 3–200 chars):
  1. Lock the purchase (must be RECEIVED) and the items.
  2. For each stock line, call `postMovement` with −quantity, type `PURCHASE_IN`, `refType "PURCHASE_CANCEL"`, key `PURCHASE_CANCEL:<purchaseId>:<lineNo>`, the same unitCost.
  3. Set CANCELLED and write the audit row.

  If some of that stock is already used, `postMovement` refuses with `INSUFFICIENT_STOCK`. Nothing changes, and the message names the item and what's left: "Can't cancel: only 200 of the 500 pcs from this bill are still in stock."
- **The ledger** shows these lines as "Purchase PUR-2026-0001" and "Purchase cancelled", linking to the purchase (`entryOf` gets two labels). No stock maths is duplicated: every stock line goes through `postMovement`, and on-hand stays in `StockBalance`.
- **Not reversible from the ledger.** T06's `reverseMovement` already refuses `PURCHASE` lines (`NOT_REVERSIBLE`): they're corrected through the purchase.

## 7. Locking, concurrency, idempotency

- **Lock order** (extends ARCHITECTURE §6): custom-field lock → **document row** → **supplier contact** → units (id order) → items (id order) → **number sequence**.
  - Receive and cancel lock units and items for all lines up front through one shared stock helper, `lockItems(tx, ctx, itemIds)`, taken from opening stock's code. The per-line `postMovement` locks are then no-ops, and two bills with the same items in any order can't deadlock.
- **Duplicate bill numbers.** A draft save locks the supplier's contact row `FOR UPDATE`, then checks that no non-cancelled purchase from that supplier has the same `billNo` (ignoring case). Saves for one supplier queue; others don't wait. A partial unique index would be stronger, but Prisma 5 would try to drop it in later migrations.
- **Two people editing one draft.** Every edit sends the `version` it read. A mismatch returns `STALE`: "Someone else changed this draft. Reload it to see their changes."
- **Retries are safe:**

  | Write | What makes a retry harmless |
  |---|---|
  | Create draft | `requestId` (UUID made once per new bill, as in T06) → `requestKey` |
  | Edit draft | `version` |
  | Receive, cancel | The status check plus the stock line keys. A repeat on an already RECEIVED or CANCELLED purchase returns ok with `replayed: true` |
  | Copy | `requestId` |
- **Busy database.** Rollbacks and timeouts map to `RETRY`, exactly as stock does. The shared `run()` wrapper moves from `stock/service.ts` to `src/backend/lib/service-run.ts` and both modules use it, so the error mapping isn't copied.
- **Size cap: 100 lines per bill.** That bounds the receive transaction, which runs about 5 queries per stock line, to well under the 20 s limit. The Tester measures it (§11).

## 8. Service API (AI-ready)

Same contract as T06. `ctx = { companyId, userId, source, agentId? }` (moves to `src/backend/lib/ctx.ts`, shared). Zod schemas in `purchases/schema.ts` are the contract. Every function returns `{ ok: true, data }` or `{ ok: false, error: { code, message, field?, details? } }`.

| Function | Input (besides ctx) | dryRun | Who (Q5) |
|---|---|---|---|
| `savePurchaseDraft` | `id?`+`version` (edit) or `requestId` (new); supplierId, billNo, billDate, dueDate?, supplyType, note?, printedTotal?, lines[] | yes: totals, GST, round-off, refusals, no write | any member |
| `receivePurchase` | id, version | yes: number "assigned on receive", stock before/after per line | any member |
| `cancelPurchase` | id, version, reason | yes: stock before/after per line | owner/admin |
| `copyPurchase` | id, requestId | — | any member |
| `listPurchases` | q, status, supplierId, from/to, sort, page | — | any member |
| `getPurchase` | id | — | any member |

- **Error codes:**
  - new: `NOT_FOUND`, `SUPPLIER_INVALID`, `ITEM_NOT_BUYABLE`, `DUPLICATE_BILL`, `STALE`, `WRONG_STATUS`, `BILL_TOTAL_MISMATCH`, `TOO_MANY_LINES`, `INVALID_INPUT`, `FORBIDDEN`, `RETRY`
  - passed on from stock: `ITEM_ARCHIVED`, `WHOLE_NUMBER_REQUIRED`, `INSUFFICIENT_STOCK`
  - Line errors set `field` to `lines.<i>.<name>` and fill `details` per line, as opening stock does.
- **Permissions** are checked in the service (`authorize`, the T06 seed), so the Moppo assistant gets exactly its person's rights. A natural first job for it: prepare a draft from a bill photo for the person to check and receive. The photo reading itself is later, not V1.
- **The audit log** (`writeAudit`, same transaction) records CREATE, UPDATE (draft edits; a save that changes nothing writes no row), RECEIVE and CANCEL. Each snapshot holds the header and lines. Stock lines carry `source`/`agentId`; `AuditLog` gets them when the assistant is built (T06 plan).

## 9. Scale

- **Reads use stored totals and snapshots,** so a purchase list page is one query plus one count, with no joins per row (no N+1). Default sort is bill date (newest first), paged 25 at a time. Filters (status, supplier, date range) use the indexes in §2.
- **Search** (number, bill no, supplier name) is `ILIKE` within one company.
- **Later, not V1:** a trigram index if search gets slow, and keyset paging if a company passes ~100k purchases.
- **The purchase view** loads the header and its lines in two queries, capped at 100 lines.
- **Stock speed doesn't change:** on hand still reads `StockBalance`, and `npm run stock:check` must stay at 0 mismatches.

## 10. Screens (Buying › Purchases; Designer details later)

1. **`/purchases`**: RecordTable with Number (or "Draft"), Supplier, Bill no, Bill date, Total, Status. Status tabs: Drafts · Received · Cancelled · All. Plus search, supplier filter, date range, and the primary action `New purchase`.
2. **`/purchases/new` and `/purchases/[id]/edit`** (drafts only):
   - Header fields: supplier picker, bill no, bill date, due date, "Supplier in another state (IGST)", note.
   - A lines grid: item picker, quantity with unit, rate, discount % (Q3), GST %, and amounts (read-only).
   - A right-hand totals card filled from the dry run: subtotal, CGST/SGST or IGST, round-off, total, and "Bill total as printed".
   - Buttons `Save draft` and `Receive`. `Receive` opens a confirm showing the stock change per item from the dry run.
3. **`/purchases/[id]`**: a read-only bill with status. Actions depend on status: Edit, Receive and Discard for drafts; Cancel (reason) and Copy to new draft for received bills.
4. **Small additions elsewhere:** stock ledger lines link to their purchase; the supplier's contact page lists their purchases; Settings › Company (GSTIN, state) if Q2 is yes.

## 11. Tasks and tests

**Backend**
- **B1 Shared helpers:** move `ctx`, `run()` and `lockItems` out of the stock module, and add `money.ts`, `gst.ts` and `NumberSequence` helpers. Stock tests must stay green.
- **B2 Migration M2** (after approval).
- **B3 `purchases/schema.ts`.**
- **B4 `purchases/service.ts`.**
- **B5 `purchases/actions.ts`.**
- **B6 Guards** in `deleteContact` and `deleteItem`; `entryOf` labels.
- **B7 Tests and docs:** ARCHITECTURE §6 lock order, §7 uniques, §11 sequence gap closed.
- `npx tsc --noEmit` and `npx eslint src` exit 0.

**Frontend** (after B5): F1 list, F2 draft form with live dry-run totals, F3 view and actions, F4 ledger links, contact page purchases, Settings › Company (Q2).

**Tester:** `npm test`, `npm run test:db`, `npm run stock:check`, and a browser run on the test branch with QA data (§ "How we work"). Checks to cover:
- a 3-line bill with one service line and one pcs line, received, then cancelled;
- a cancel refused after stock was used;
- a duplicate bill number refused;
- 2.5 pcs refused;
- double-clicking Receive gives one number and one set of lines;
- two tabs editing one draft (`STALE`);
- 1440 and 375 wide.

**Security:** raw SQL `companyId` on every table; lock order; no path that edits a received or cancelled purchase or its lines; permissions in the service; `ctx` never taken from a form; snapshots can't be set from input; error results carry no database detail; ids from another company refused everywhere.

**Test plan (Vitest):**
- **Pure tests:** `round2`/`round4` half-up at the .005 edges, the line maths with and without discount, the intra/inter split, the ±₹1 round-off rule, GSTIN state code, the number format and period boundaries (31 Mar / 1 Apr, 31 Dec / 1 Jan), input parsing (plain decimals, quantity places, rate places).
- **Service tests on the test branch:**
  - create retried with the same `requestId` gives one draft; `STALE` on an old version;
  - `DUPLICATE_BILL`, also with two saves racing;
  - receive posts one `PURCHASE_IN` per stock line with the right `unitCost` and keys, and none for service lines;
  - receive twice or in parallel gives one number and one set of lines;
  - 20 parallel receives give numbers 1–20 with no gaps or duplicates;
  - two bills with the same items in opposite order received in parallel both succeed (no deadlock);
  - whole numbers, `canBuy` off, an archived supplier or item each refused on save and on receive;
  - cancel returns stock exactly; cancel after use gives `INSUFFICIENT_STOCK` and changes nothing; a second cancel is replayed;
  - STAFF cancel gives `FORBIDDEN` (per Q5);
  - `dryRun` matches the real result and writes nothing;
  - an AGENT `ctx` is stored on the purchase and its stock lines;
  - company B can't see or act on company A's purchases;
  - contact and item deletes refused once used;
  - a 100-line receive takes under 5 s;
  - every test ends with `checkBalances` = no mismatches.

## 12. Owner questions

1. **Do you need to record an order before the goods arrive, or only the bill when they arrive?** A "purchase order" is a promise to buy: it lets you track what's still to come from a supplier. A bill records what actually came and what you owe.
   - Options: (a) bills only in V1; (b) orders and bills.
   - **Recommended: (a).** Your brief lists supplier bills only. Orders add a second document and a matching step, and can come after V1 without changing bills.
2. **Should Moppo split GST on each bill into CGST + SGST (supplier in your state) or IGST (another state), and keep your company's GSTIN and state for that?** Your accountant needs this split to claim tax credit, and sales invoices (T09) must show it too.
   - Options: (a) yes, with a small "Company details" form in Settings for your GSTIN and state; (b) store only the total GST for now.
   - **Recommended: (a).** It's a few fields now, and it saves reworking every stored bill later.
3. **Do your suppliers' bills show a discount per line (e.g. "less 5%")?**
   - Options: (a) add an optional discount % to each line; (b) no discount field: type the price after discount.
   - **Recommended: (a).** It's common on Indian trade bills, and typing a net price like ₹9.9425 doesn't fit a 2-decimal price.
4. **When should bill numbers start again from 0001: on 1 April (India's financial year) or on 1 January?** Moppo's own numbers (PUR-…, and later INV-… for sales) restart once a year.
   - Options: (a) 1 April, numbers like `PUR-2026-27-0001`; (b) 1 January, like `PUR-2026-0001`.
   - **Recommended: (a).** GST returns and your books run April–March, and your accountant will expect it. The same choice will apply to sales invoices.
5. **Who may cancel a bill that's already received?** Cancelling takes that stock back out.
   - Options: (a) owner and admin only, while anyone can enter and receive bills; (b) anyone.
   - **Recommended: (a).** It matches the stock rule you set on 5 Dec, where reversals are owner/admin only.
6. **When a bill is received, should the item's cost price change to the price on that bill?**
   - Options: (a) yes, to the latest bill's price after discount (logged in the item's history); (b) no, it changes only when someone edits the item.
   - **Recommended: (a).** Otherwise cost prices go stale. Proper averages for stock value come with Reports (T11).
7. **Do you need to send goods back to a supplier (returns) in V1?** A return is a separate document with its own GST rules (a debit note).
   - Options: (a) later; for now cancel a wrong bill, or remove the stock with a stock adjustment noting "returned to supplier"; (b) in V1.
   - **Recommended: (a)**, unless returns happen every week at the factory.

## 13. Risks

1. **GST correctness:** rates, per-line rounding and the IGST rule need the accountant before the pilot.
2. **Paise differences from supplier bills:** the ±₹1 round-off absorbs them; anything bigger is shown as a mismatch.
3. **Big bills:** capped at 100 lines and timed in tests.
4. **Cancel blocked once stock is used:** correct by design, but people may need returns sooner (Q7).
5. **Stock cost assumes a GST-registered business.** For an unregistered or composition business, GST would be part of cost; that's out of V1 (India, registered: brief D5).
6. **Stock dates are posting time, not bill date** (T06, no backdating). A bill entered late shows in stock on the day it was received in Moppo.
7. **Contacts delete has no guard yet.** The guard must ship in the same change as the `Purchase` table, or deleting a supplier with bills fails with a database error instead of a friendly message.
8. **The repo is public:** test data stays made-up and named "QA"; no real supplier names or GSTINs in docs or tests.
