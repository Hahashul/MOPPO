# T07 Purchases — build plan

Architect, 6 Dec 2026 (v2: owner answers and the Company profile). Plan only; nothing is built until the owner approves it. Migration M2 (§13) runs only after the owner approves its exact contents.

Binding: `PROJECT_BRIEF.md` (T07: supplier bills, one transaction, idempotency key) and `ARCHITECTURE.md` (§1 tenancy, §4 "Services are the API", §5 audit, §6 stock ledger and lock order, §7 conventions). Model: `T06_PLAN.md` and `src/backend/modules/stock/`.

## 0. Owner decisions (6 Dec 2026)

| # | Decision |
|---|---|
| 1 | Bills only in V1: no purchase orders. |
| 2 | GST is split into CGST + SGST (same state) or IGST (other state), with a company profile (§2). |
| 3 | Each line gets an optional discount %. |
| 4 | Numbers restart on 1 April (financial year): `PUR/2026-27/0001`. Sales invoices follow the same rule. |
| 5 | Cancelling a received bill is OWNER/ADMIN only; any member can enter and receive bills. |
| 6 | On receive, each item's cost price becomes that bill's price, logged in the item's history. |
| 7 | Supplier returns (debit notes) come later. |
| 8 | Settings › Company is in this round (details in §2). |
| 9 | Moppo serves every kind of Indian business: the company profile has a GST registration of Regular, Composition or Not registered (§5). It's a flag that changes receive's cost maths and what screens show; it isn't a set of GST schemes. |

## 1. V1 scope

A purchase is one supplier bill: the goods or services the company bought, at what price and GST, from whom.

- **In V1:**
  - Enter a bill as a draft, edit it, then receive it.
  - Receiving gives it a number, posts stock in through the T06 ledger and updates item cost prices, all in one transaction.
  - A received bill can be cancelled. That posts stock back out; nothing is edited or deleted.
  - Copy a bill into a new draft, to fix a mistake: cancel the wrong one, then copy it.
  - Settings › Company.
- **Freight and services** are ordinary lines for items whose type doesn't track stock (e.g. a "Freight" item of type Service). They count in the totals and GST but post no stock.
- **Later, not V1:**
  - purchase orders
  - returns and debit notes
  - partial receipts
  - attaching a photo or PDF of the bill
  - custom fields on purchases (a new `CustomFieldEntity` value, no rewrite)
  - more than one store
  - payments (T10)
  - company bank details, logo, invoice footer and PAN (T09)

## 2. Company profile (Settings › Company)

- **Storage: columns on `Company`**, not a new table. It's one row per company, it's already loaded with the session's company, and a second table would only add a join.
  - Business name = the existing `name`; GSTIN = the existing `taxId`.
  - New columns: `gstRegistration` (`REGULAR` | `COMPOSITION` | `UNREGISTERED`, empty until chosen), `stateCode`, `addressLine`, `city`, `pincode`, `phone`, `email`, `updatedAt`.
  - Financial year (1 April), currency (INR) and timezone (India) stay fixed in code. There's no column for them.
- **Validation** (`src/backend/lib/gst.ts`, shared):
  - Business name: required, 1–120 characters.
  - GST registration: one of the three. Changing it is audited and affects only bills received afterwards (each bill keeps a snapshot).
  - State: one of the GST state codes in §12. Required for every registration type: it decides CGST+SGST vs IGST on supplier bills, whoever the buyer is.
  - GSTIN: required for Regular and Composition, optional for Not registered; trimmed and uppercased.
    - It must match `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`.
    - Its first two digits must equal the state's code: "This GSTIN is from Maharashtra (27), but the state is Gujarat (24)."
    - It isn't unique across companies.
  - Pincode: 6 digits. Email: a valid address. Phone: up to 20 characters of digits, spaces, `+` and `-`. All three are optional.
- **Module `src/backend/modules/company/`** (`schema.ts`, `service.ts`, `actions.ts`):
  - `getCompanyProfile(ctx)`: any member can read it.
  - `updateCompanyProfile(ctx, { …fields, updatedAt, dryRun? })`: OWNER/ADMIN only, checked by `authorize` in the service.
  - `updatedAt` works as the version: a mismatch returns `STALE`.
  - The update is retry-safe by nature: the same values again change nothing and write no audit row.
  - Each change writes an `AuditLog` row (entity `Company`, UPDATE, old/new).
  - `Company` isn't a tenant model, so this service reads and writes only `where: { id: ctx.companyId }` through the base client. Security checks that this is the only such code path.
- **Screen `/settings/company`:**
  - Enables the existing "Company" entry in Settings.
  - OWNER/ADMIN see a form; STAFF see the same details read-only.
  - After a save the app shell refreshes, because the company name shows in the sidebar.
- **What receiving needs from it:** receive is **refused** with `COMPANY_PROFILE_MISSING` until the profile is complete for its type: a registration chosen, a state, and a GSTIN when Regular or Composition. Message: "Complete your GST details in Settings › Company before receiving bills."
  - Safer than letting people pick the GST type by hand: a wrong pick silently files CGST+SGST as IGST (or the reverse), and the business loses that tax credit until it's corrected.
  - Drafts can still be saved without it.

## 3. Data model (migration M2, exact SQL in §13)

**`Purchase`**:

| Field | Note |
|---|---|
| `status` `DRAFT` \| `RECEIVED` \| `CANCELLED` | |
| `number` | Set on receive, e.g. `PUR/2026-27/0001`; null for drafts and discarded drafts. Unique per company. |
| `supplierId` → Contact (Restrict) | The contact's type must be SUPPLIER or BOTH, and the contact must be active. |
| `supplierName`, `supplierGstin`, `supplierStateCode` | Snapshots: copied on each draft save, frozen on receive. The state code comes from a valid supplier GSTIN, else it's null. |
| `companyGstin`, `companyStateCode`, `companyGstRegistration` | Snapshots frozen on receive, so an old bill keeps the GSTIN and registration it was filed under. |
| `billNo` (1–40), `billDate`, `dueDate?` | `billNo` is the supplier's own number: unique per supplier among non-cancelled purchases (§7). Due date feeds T10, T11 and T13. |
| `supplyType` `INTRA` \| `INTER` | §5 |
| `subtotal`, `cgst`, `sgst`, `igst`, `roundOff`, `total` | Decimal(14,2), computed only by the service. |
| `note?` (≤500) | |
| `receivedAt`, `receivedById`, `cancelledAt`, `cancelledById`, `cancelReason` | |
| `requestKey` | `PURCHASE_NEW:<requestId>`, unique per company |
| `version` | +1 on every change |
| `createdById`, `source`, `agentId`, `createdAt`, `updatedAt` | |

**`PurchaseLine`** (Cascade from Purchase):

| Field | Note |
|---|---|
| `lineNo` | 1..n; unique per purchase |
| `itemId` → Item (Restrict) | The item's type must have `canBuy` on. |
| `itemName`, `hsn`, `unitName` | Snapshots |
| `quantity` | Decimal(14,3), > 0, whole when the unit says so |
| `rate` | Decimal(14,2), price per unit before GST |
| `discountPercent` | Decimal(5,2), 0–100, default 0 |
| `taxableAmount`, `taxRate`, `cgst`, `sgst`, `igst`, `lineTotal` | Tax rate is copied from the item and editable (D1). |

Lines change only while the bill is a draft: a draft save replaces them all. After receive no code path changes them.

**`NumberSequence`** (`companyId`, `docType`, `period`, `next`): shared with T09 invoices, and closes the ARCHITECTURE §11 gap.

**Guards added to existing code:**
- `deleteContact` refuses a contact that has purchases.
- `deleteItem` refuses an item on any purchase line.
- Both give a friendly message, with the FK Restrict as backup. They ship with M2.
- `TENANT_MODELS` gains `Purchase`, `PurchaseLine` and `NumberSequence`.

## 4. Money rules

- **Precision.** Decimal everywhere, never float. Rounding is half-up to 2 decimals (paise), done in one shared helper, `src/backend/lib/money.ts`.
- **Line maths** (in this order):
  1. `taxableAmount = round2(quantity × rate × (1 − discountPercent/100))`
  2. Same state: `cgst = sgst = round2(taxable × taxRate/2/100)`. Other state: `igst = round2(taxable × taxRate/100)`.
  3. `lineTotal = taxable + taxes`
- **Bill totals.** `subtotal = Σ taxable` and each tax is the sum of its lines.
- **Matching the printed bill.** The person types the bill total as printed. Moppo stores `roundOff = printed − computed` when it's within ±₹1.00. Beyond that it refuses with `BILL_TOTAL_MISMATCH` and shows both figures. Left blank, the round-off is 0.
- **Cost base per line (decision 9).** The bill's money is the same for every registration type; only what counts as cost differs.
  - Regular: `costBase = taxableAmount`. The GST is input tax credit.
  - Composition and Not registered: `costBase = taxableAmount + cgst + sgst + igst`. The GST can't be claimed, so it's part of what the goods cost.
- **Stock cost.** The stock line's `unitCost = round4(costBase / quantity)` (`StockMovement.unitCost` is 4 decimals, T06).
- **Item cost price (decision 6).** On receive, each item's `costPrice = round2(costBase / quantity)`.
  - If an item is on two lines, the last line wins. Service items are updated too.
  - Each item writes an `AuditLog` UPDATE, e.g. "cost price from PUR/2026-27/0001". No change, no row.
  - Cancelling the bill doesn't put the old price back; the item's history shows it.
- **Screens do no money maths.** Live totals come from the service's dry run (§9).

## 5. GST

- **Every line stores** the rate used, the taxable amount and the split as amounts.
- **Every purchase stores** `supplyType`, its supplier and company GSTIN and state snapshots, and the totals per tax.
- **How `supplyType` is set (safest first):**
  - The supplier has a valid GSTIN: `supplyType` is derived (same state code → INTRA, otherwise INTER) and can't be changed by hand.
  - The supplier has no valid GSTIN (an unregistered supplier): the person picks; the default is INTRA. Such a bill usually carries no GST, so the person sets the lines' GST % to 0.
  - The draft's dry run shows which case applies.
- **One helper for both modules:** `src/backend/lib/gst.ts` holds the state list, `isGstin`, `stateCodeOf`, `lineTax`, `supplyTypeFor`, `claimsInputTax(registration)` (Regular only) and `chargesGst(registration)` (Regular only, for T09). T09 sales call it unchanged.
- **Not checked:** HSN and standard rate slabs (owner: hints only).

**By registration type** (the bill is entered the same way for all three: the supplier's GST is copied from their bill and split by the §5 rule):

| | Regular | Composition | Not registered |
|---|---|---|---|
| Company GSTIN | required | required | optional |
| GST on a supplier bill | input tax credit | part of cost | part of cost |
| Stock `unitCost` / item cost price | taxable ÷ qty | (taxable + GST) ÷ qty | (taxable + GST) ÷ qty |
| Totals card on the draft and bill | "Input tax credit ₹X" | "GST paid ₹X, added to cost" | "GST paid ₹X, added to cost" |
| Receive confirm | stock change, new cost prices | the same, with cost including GST | the same, with cost including GST |
| T09 sales document | tax invoice, CGST+SGST or IGST | bill of supply: no GST charged, the composition statement printed | bill or invoice with no GST |

The purchase screens differ only in that totals-card line and in the cost shown; the rest is the same for every type. A one-line hint under the totals says why ("Composition business: GST can't be claimed back").

**For T09:** read `Company.gstRegistration` through `chargesGst`. A Composition company issues a bill of supply. Its number series and wording are T09's decision.

**Later, not V1:** reverse charge (RCM), e-invoicing (IRN/QR), e-way bills, TDS/TCS under GST, cess, imports/exports/SEZ, input-credit reversal rules, the composition turnover tax and its returns, and GST return filing.

## 6. Status flow and numbers

```mermaid
stateDiagram-v2
  [*] --> DRAFT: save draft
  DRAFT --> DRAFT: edit (version + 1)
  DRAFT --> RECEIVED: receive (number, stock in, cost prices)
  DRAFT --> CANCELLED: discard (no number, no stock)
  RECEIVED --> CANCELLED: cancel (owner/admin, reason, stock out)
```

- **The number is given on receive:** `PUR/<financial year>/<4 digits>`, e.g. `PUR/2026-27/0001`.
  - The financial year comes from the receive date in India time: 1 Apr 2026 – 31 Mar 2027 is `2026-27`.
  - Each year has its own counter (`NumberSequence` period `2026-27`), so drafts don't burn numbers and received bills have no gaps.
  - The counter row is updated and returned as the **last** step of the receive transaction, so its lock lasts milliseconds.
  - A 5th digit appears after 9999.
- **Nothing is deleted.** A discarded draft becomes CANCELLED. A received bill is never edited: cancel it, then "Copy to new draft".

## 7. Receive, cancel and stock

- **Receive** (one transaction):
  1. Lock the purchase (must be DRAFT, version must match).
  2. Check the company profile (`COMPANY_PROFILE_MISSING`).
  3. Recheck the supplier and lines, work out `supplyType` (§5) and the money (§4), and freeze the snapshots.
  4. Lock the items (§8).
  5. For each line whose item tracks stock, call `postMovement`: `PURCHASE_IN`, +quantity, `refType "PURCHASE"`, `refId` = purchase id, key `PURCHASE:<purchaseId>:<lineNo>`.
  6. Update cost prices.
  7. Take the number, set RECEIVED, write the audit row.

  Any refusal rolls everything back and names the line.
- **Cancel a received bill** (owner/admin, reason 3–200 characters, one transaction):
  1. Lock the purchase and its items.
  2. For each stock line, call `postMovement` with −quantity, `PURCHASE_IN`, `refType "PURCHASE_CANCEL"`, key `PURCHASE_CANCEL:<purchaseId>:<lineNo>`, the same unitCost.
  3. Set CANCELLED and write the audit row.

  If that stock is already used, the cancel is refused with `INSUFFICIENT_STOCK` and nothing changes: "Can't cancel: only 200 of the 500 pcs from this bill are still in stock."
- **Discard a draft:** any member can do it; the draft becomes CANCELLED with no stock effect.
- **The ledger** shows these lines as "Purchase PUR/2026-27/0001" and "Purchase cancelled", linking to the bill. T06's `reverseMovement` already refuses them (`NOT_REVERSIBLE`). No stock maths is duplicated.

## 8. Locking, concurrency, idempotency

- **Lock order** (extends ARCHITECTURE §6): custom-field lock → **document row** → **supplier contact** → units (id order) → items (id order) → **number sequence**.
  - Receive and cancel lock all line units and items up front with `lockItems(tx, ctx, itemIds)`, taken out of opening stock's code into the stock module. The per-line `postMovement` locks are then no-ops, and two bills with the same items in any order can't deadlock.
- **Duplicate bill numbers.** A draft save locks the supplier contact `FOR UPDATE`, then checks for a non-cancelled purchase from that supplier with the same `billNo` (ignoring case), returning `DUPLICATE_BILL`. No partial unique index: Prisma 5 would try to drop it in later migrations.
- **Retries are safe:**

  | Write | What makes a retry harmless |
  |---|---|
  | Create draft | `requestId` → `requestKey` |
  | Edit draft | `version`; an old one returns `STALE` |
  | Receive, cancel, discard | The status check plus the stock line keys. A repeat on a finished bill returns ok with `replayed: true` |
  | Copy | `requestId` |
  | Company profile | Same values change nothing; `updatedAt` catches a stale form |
- **Shared wrapper.** `run()` moves from `stock/service.ts` to `src/backend/lib/service-run.ts` (busy and dropped-connection errors → `RETRY`, one rerun after a P2002 race). `ctx` moves to `src/backend/lib/ctx.ts`, and the `authorize` seed to `src/backend/lib/authorize.ts`. Stock, company and purchases all use them.
- **Size cap: 100 lines per bill**, timed by the Tester.

## 9. Service API (AI-ready)

Same contract as T06. Zod schemas are the contract, `ctx = { companyId, userId, source, agentId? }`, and every function returns `{ ok: true, data }` or `{ ok: false, error: { code, message, field?, details? } }`. Permissions are checked in the service, so the Moppo assistant gets exactly its person's rights.

| Function | Input (besides ctx) | dryRun | Who |
|---|---|---|---|
| `savePurchaseDraft` | `id`+`version`, or `requestId`; supplierId, billNo, billDate, dueDate?, supplyType?, note?, printedTotal?, lines[] | totals, GST, supplyType rule, refusals | any member |
| `receivePurchase` | id, version | stock before/after per line, unit cost, cost price changes | any member |
| `cancelPurchase` | id, version, reason | stock before/after per line | owner/admin |
| `discardDraft` | id, version | — | any member |
| `copyPurchase` | id, requestId | — | any member |
| `listPurchases` / `getPurchase` | filters / id | — | any member |
| `getCompanyProfile` / `updateCompanyProfile` | — / fields, updatedAt | validation only | any member / owner/admin |

- **Error codes:**
  - new: `SUPPLIER_INVALID`, `ITEM_NOT_BUYABLE`, `DUPLICATE_BILL`, `STALE`, `WRONG_STATUS`, `BILL_TOTAL_MISMATCH`, `TOO_MANY_LINES`, `COMPANY_PROFILE_MISSING`
  - shared: `INVALID_INPUT`, `NOT_FOUND`, `FORBIDDEN`, `RETRY`
  - passed on from stock: `ITEM_ARCHIVED`, `WHOLE_NUMBER_REQUIRED`, `INSUFFICIENT_STOCK`
  - Line errors set `field` to `lines.<i>.<name>` and fill `details` per line.
- **Audit** (`writeAudit`, same transaction): Purchase CREATE, UPDATE (a save that changes nothing writes no row), RECEIVE, CANCEL and DISCARD with header and line snapshots; Item cost-price UPDATE; Company UPDATE.

## 10. Scale

- **Lists read stored totals and snapshots:** one query plus one count per page, no N+1. Default sort is bill date (newest first), 25 per page.
  - Filters (status, supplier, date range) use the M2 indexes.
  - Search (number, bill no, supplier name) is `ILIKE` within the company.
  - **Later, not V1:** a trigram index and keyset paging past ~100k bills.
- **Bill view:** two queries, capped at 100 lines.
- **Stock:** on hand still reads `StockBalance`, and `npm run stock:check` stays at 0 mismatches.

## 11. Tasks

**Designer, first:** write the Settings › Company layout and the Purchases screens (list, draft form with lines grid and totals card, bill view, receive/cancel/discard dialogs) into `UI_HANDOFF.md`. Frontend starts each screen only once its spec is there.

**Backend** (`src/backend/` and `prisma/` only)
- **B1 Shared helpers:** move `ctx`, `run()` and `authorize` to `src/backend/lib`; `lockItems` into the stock module; add `money.ts`, `gst.ts` (state list, GSTIN check, split) and the `NumberSequence` helper (financial-year period). Stock tests stay green.
- **B2 Migration M2** (§13), after the owner approves it. Tested on the test branch, then the direct endpoint.
- **B3 Company module:** schema, service and actions, with tests.
- **B4 `purchases/schema.ts`.**
- **B5 `purchases/service.ts`:** includes the cost price update and the `supplyType` rule.
- **B6 `purchases/actions.ts`.**
- **B7 Existing code:** guards in `deleteContact`/`deleteItem`, ledger `entryOf` labels, `TENANT_MODELS`.
- **B8 Tests and docs:** ARCHITECTURE §1 (tenant models), §6 (lock order), §7 (uniques), §11 (sequence gap closed), §12. `npx tsc --noEmit` and `npx eslint src` exit 0.

**Frontend** (after B6 and the Designer spec)
- **F1** `/settings/company`, and enable its Settings entry.
- **F2** `/purchases` list, and enable the Buying › Purchases nav entry.
- **F3** Draft form, with live totals from the dry run; the `supplyType` switch is locked when the rule derives it.
- **F4** Bill view and its Receive, Cancel, Discard and Copy actions; the receive confirm shows the stock and cost-price changes from the dry run.
- **F5** Stock ledger links to bills; the supplier's contact page lists their bills.

**Tester:**
- Runs `npm test`, `npm run test:db` and `npm run stock:check`.
- Browser run on the test branch with QA data:
  - Company profile:
    - a wrong GSTIN format is refused;
    - a GSTIN and state that don't match are refused;
    - a GSTIN is required for Regular and Composition, not for Not registered;
    - STAFF see it read-only.
  - One QA bill received under each registration type: cost price and stock unit cost exclude GST for Regular and include it for the other two, and the totals-card line matches the type.
  - Bills:
    - receive refused without the profile;
    - a 3-line bill (stock pcs line, stock metre line, service line) received; stock, cost prices and the item history checked;
    - IGST for a supplier from another state;
    - a ₹0.60 printed-total difference stored as round-off; ₹1.50 refused;
    - a duplicate bill number refused;
    - 2.5 pcs refused.
  - Cancel and concurrency:
    - cancel by STAFF refused; cancel after stock was used refused;
    - double-clicking Receive gives one number;
    - two tabs editing one draft give `STALE`.
  - Screens at 1440 and 375 wide.
- Also the to-verify items in §14.

**Security:**
- Raw SQL has `companyId` on every table, and the company service touches only `ctx.companyId`.
- Lock order is followed.
- Nothing edits a received or cancelled bill or its lines.
- Roles are checked in the service, and `ctx` and the snapshots can't be set from input.
- Error results carry no database detail, and ids from another company are refused everywhere.

**Tests (Vitest):**
- **Pure:**
  - money: `round2`/`round4` half-up at .005 edges; line maths with and without discount; the intra/inter split; the ±₹1 round-off rule;
  - cost base: Regular (excluding GST) vs Composition and Not registered (including GST), for intra and inter bills;
  - GSTIN: the format, the state match, required per registration type, `stateCodeOf`, and the `supplyType` rule for both cases;
  - numbering: the period for 31 Mar and 1 Apr (in India time), and the number format;
  - input parsing.
- **Service, on the test branch:**
  - Company profile: owner/admin vs staff; `STALE`; a no-op save writes no audit row; the audit row on a change.
  - Drafts: a retried create gives one draft; `STALE`; `DUPLICATE_BILL`, also with two saves racing.
  - Receive:
    - refused without the profile, and while the registration isn't chosen;
    - one test per registration type checks `unitCost`, the item cost price and the `companyGstRegistration` snapshot; changing the type later leaves old bills as they were;
    - posts `PURCHASE_IN` per stock line with the right `unitCost` and keys, and none for service lines;
    - cost prices and their audit rows are updated;
    - receiving twice or in parallel gives one number;
    - 20 parallel receives give `0001`–`0020` with no gaps;
    - bills with the same items in opposite order don't deadlock.
  - Refusals on save and on receive: whole numbers, `canBuy` off, an archived supplier or item.
  - Cancel:
    - returns stock exactly;
    - after stock is used gives `INSUFFICIENT_STOCK` and changes nothing;
    - by STAFF gives `FORBIDDEN`;
    - a second cancel is replayed.
  - Other:
    - `dryRun` matches the real result and writes nothing;
    - an AGENT `ctx` is stored;
    - company B can't reach company A's data;
    - contact and item deletes are refused once used;
    - a 100-line receive takes under 5 s;
    - every test ends with `checkBalances` = no mismatches.

## 12. GST state codes (for `gst.ts`; verify against the GST portal, §14)

01 Jammu and Kashmir · 02 Himachal Pradesh · 03 Punjab · 04 Chandigarh · 05 Uttarakhand · 06 Haryana · 07 Delhi · 08 Rajasthan · 09 Uttar Pradesh · 10 Bihar · 11 Sikkim · 12 Arunachal Pradesh · 13 Nagaland · 14 Manipur · 15 Mizoram · 16 Tripura · 17 Meghalaya · 18 Assam · 19 West Bengal · 20 Jharkhand · 21 Odisha · 22 Chhattisgarh · 23 Madhya Pradesh · 24 Gujarat · 26 Dadra and Nagar Haveli and Daman and Diu · 27 Maharashtra · 29 Karnataka · 30 Goa · 31 Lakshadweep · 32 Kerala · 33 Tamil Nadu · 34 Puducherry · 35 Andaman and Nicobar Islands · 36 Telangana · 37 Andhra Pradesh · 38 Ladakh · 97 Other Territory.

## 13. Migration M2 — exact contents for owner approval

Prisma generates the tables from `schema.prisma`; the `CHECK`s are added by hand in the same migration file, as in T06 (Prisma doesn't manage `CHECK`s). It's additive only: no existing data is changed, and existing companies get empty profile fields.

```sql
-- Enums
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'RECEIVED', 'CANCELLED');
CREATE TYPE "SupplyType" AS ENUM ('INTRA', 'INTER');
CREATE TYPE "GstRegistration" AS ENUM ('REGULAR', 'COMPOSITION', 'UNREGISTERED');

-- Company profile (name = business name, taxId = GSTIN already exist)
ALTER TABLE "Company"
  ADD COLUMN "gstRegistration" "GstRegistration",
  ADD COLUMN "stateCode"   TEXT,
  ADD COLUMN "addressLine" TEXT,
  ADD COLUMN "city"        TEXT,
  ADD COLUMN "pincode"     TEXT,
  ADD COLUMN "phone"       TEXT,
  ADD COLUMN "email"       TEXT,
  ADD COLUMN "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Purchases
CREATE TABLE "Purchase" (
  "id"                TEXT NOT NULL,
  "companyId"         TEXT NOT NULL,
  "status"            "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
  "number"            TEXT,
  "supplierId"        TEXT NOT NULL,
  "supplierName"      TEXT NOT NULL,
  "supplierGstin"     TEXT,
  "supplierStateCode" TEXT,
  "companyGstin"      TEXT,
  "companyStateCode"  TEXT,
  "companyGstRegistration" "GstRegistration",
  "billNo"            TEXT NOT NULL,
  "billDate"          DATE NOT NULL,
  "dueDate"           DATE,
  "supplyType"        "SupplyType" NOT NULL DEFAULT 'INTRA',
  "subtotal"          DECIMAL(14,2) NOT NULL DEFAULT 0,
  "cgst"              DECIMAL(14,2) NOT NULL DEFAULT 0,
  "sgst"              DECIMAL(14,2) NOT NULL DEFAULT 0,
  "igst"              DECIMAL(14,2) NOT NULL DEFAULT 0,
  "roundOff"          DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total"             DECIMAL(14,2) NOT NULL DEFAULT 0,
  "note"              TEXT,
  "receivedAt"        TIMESTAMP(3),
  "receivedById"      TEXT,
  "cancelledAt"       TIMESTAMP(3),
  "cancelledById"     TEXT,
  "cancelReason"      TEXT,
  "requestKey"        TEXT NOT NULL,
  "version"           INTEGER NOT NULL DEFAULT 1,
  "createdById"       TEXT NOT NULL,
  "source"            "MovementSource" NOT NULL DEFAULT 'USER',
  "agentId"           TEXT,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Purchase_number_when_received" CHECK ("status" <> 'RECEIVED' OR ("number" IS NOT NULL AND "companyGstRegistration" IS NOT NULL)),
  CONSTRAINT "Purchase_roundOff_range" CHECK ("roundOff" BETWEEN -1 AND 1)
);

CREATE TABLE "PurchaseLine" (
  "id"              TEXT NOT NULL,
  "companyId"       TEXT NOT NULL,
  "purchaseId"      TEXT NOT NULL,
  "lineNo"          INTEGER NOT NULL,
  "itemId"          TEXT NOT NULL,
  "itemName"        TEXT NOT NULL,
  "hsn"             TEXT,
  "unitName"        TEXT NOT NULL,
  "quantity"        DECIMAL(14,3) NOT NULL,
  "rate"            DECIMAL(14,2) NOT NULL,
  "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "taxableAmount"   DECIMAL(14,2) NOT NULL,
  "taxRate"         DECIMAL(5,2) NOT NULL,
  "cgst"            DECIMAL(14,2) NOT NULL DEFAULT 0,
  "sgst"            DECIMAL(14,2) NOT NULL DEFAULT 0,
  "igst"            DECIMAL(14,2) NOT NULL DEFAULT 0,
  "lineTotal"       DECIMAL(14,2) NOT NULL,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PurchaseLine_quantity_positive" CHECK ("quantity" > 0),
  CONSTRAINT "PurchaseLine_rate_not_negative" CHECK ("rate" >= 0),
  CONSTRAINT "PurchaseLine_discount_range" CHECK ("discountPercent" BETWEEN 0 AND 100),
  CONSTRAINT "PurchaseLine_taxRate_range" CHECK ("taxRate" BETWEEN 0 AND 100)
);

-- Numbering (shared with T09 invoices)
CREATE TABLE "NumberSequence" (
  "id"        TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "docType"   TEXT NOT NULL,
  "period"    TEXT NOT NULL,
  "next"      INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NumberSequence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NumberSequence_next_positive" CHECK ("next" >= 1)
);

-- Indexes
CREATE UNIQUE INDEX "Purchase_companyId_number_key" ON "Purchase"("companyId", "number");
CREATE UNIQUE INDEX "Purchase_companyId_requestKey_key" ON "Purchase"("companyId", "requestKey");
CREATE INDEX "Purchase_companyId_billDate_id_idx" ON "Purchase"("companyId", "billDate", "id");
CREATE INDEX "Purchase_companyId_supplierId_billDate_idx" ON "Purchase"("companyId", "supplierId", "billDate");
CREATE INDEX "Purchase_companyId_status_billDate_idx" ON "Purchase"("companyId", "status", "billDate");
CREATE UNIQUE INDEX "PurchaseLine_purchaseId_lineNo_key" ON "PurchaseLine"("purchaseId", "lineNo");
CREATE INDEX "PurchaseLine_companyId_itemId_idx" ON "PurchaseLine"("companyId", "itemId");
CREATE UNIQUE INDEX "NumberSequence_companyId_docType_period_key" ON "NumberSequence"("companyId", "docType", "period");

-- Foreign keys (nothing that holds money or stock can be deleted out from under a bill)
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_supplierId_fkey"
  FOREIGN KEY ("supplierId") REFERENCES "Contact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "NumberSequence" ADD CONSTRAINT "NumberSequence_companyId_fkey"
  FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

`schema.prisma` gets the matching models (`Purchase`, `PurchaseLine`, `NumberSequence`, enums `PurchaseStatus`, `SupplyType` and `GstRegistration`, the new `Company` fields with `updatedAt @updatedAt`) and back-relations on `Company`, `Contact` and `Item`. Backend shows the `prisma migrate diff` output in its report, and it must match this SQL.

## 14. To verify

For the Tester:
- (c) A 100-line receive on Neon takes under 5 s. It's estimated at about 5 queries per stock line and not measured yet.
- (d) A later `prisma migrate dev` leaves M2's `CHECK`s and T06's trigger alone. This is why bill-number uniqueness uses a lock instead of a partial index.
- The state list in §12 matches the GST portal.

For the accountant, before the pilot (owner, please ask them):
- (a) Moppo rounds GST per line and sums it. Some suppliers round per tax rate or per bill, so totals can differ by paise; the ±₹1 round-off absorbs it. Is that acceptable for tax-credit claims?
- (b) The cost rule per registration type (§5): Regular leaves GST out of stock cost; Composition and Not registered add the supplier's GST to it. Please confirm this for Composition especially, and that nothing else changes on the purchase side for those two types.

A naming choice, no action needed:
- (e) A cancelled bill's stock lines use type `PURCHASE_IN` with a negative quantity. `RETURN_OUT` is kept for real supplier returns later. The ledger labels hide the type.

## 15. Risks

1. **GST correctness** needs the accountant (§14 a, b), including the cost rule for Composition and Not registered businesses. The other GST features listed in §5 as later are not covered.
2. **Big bills** are capped at 100 lines and timed.
3. **Cancel is blocked once the stock is used.** That's correct, but returns may be needed sooner than planned.
4. **Stock dates are posting time, not bill date** (T06, no backdating).
5. **The contact and item delete guards must ship with M2.**
6. **The repo is public:** test data stays made-up and named "QA"; no real supplier names or GSTINs in docs or tests.
