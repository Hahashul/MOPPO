# Moppo — Architecture Doc v1

The gate every module follows. No production code lives in this file.

## 1. Multi-tenant separation

Every business table carries `companyId`. A coder never writes tenant data with the raw Prisma client — every operation goes through `db(companyId)` (`src/backend/database/db.ts`), a `prisma.$extends` that forces `companyId` on create and on the `where` of every read, update and delete.

Tenant models: Contact, Item, ItemKind, Unit, Warehouse, StockMovement, StockBalance, Purchase, PurchaseLine, NumberSequence, AuditLog, Membership, CustomFieldDefinition. `User` and `Company` are deliberately global; the company profile service (`modules/company`) reads and writes only `where: { id: ctx.companyId }`.

- Services take `ctx` first (§4) and pass `ctx.companyId` to `db()`. Legacy: the older modules (contacts, items, custom fields, item setup) take `companyId: string` first; do not copy that. A read without it fails review.
- Raw SQL bypasses the extension. New raw SQL must add `AND "companyId" = ${companyId}` by hand, like the custom-field sort does today (`setFieldSortAction` saves the choice in `Company.settings.customFieldSort` and rewrites `sortOrder`; contact and item forms follow that order).
- Actions start with `requireSession()` or `requireRole(allowed)` (`src/backend/auth/permissions.ts`). `getSession()` verifies the JWT and re-checks the Membership row, `user.isActive`, and the JWT `authVersion`.

## 2. Custom fields

Storage is a JSON column on `Contact` and `Item`; the catalog is `CustomFieldDefinition` (entity, key, label, type, options, isRequired, showInList, isActive).

- `key` is immutable and created from the label with `_2`, `_3` suffixes; `label` is renamable.
- Removal is `isActive = false` by default, and values survive because validation starts from the existing record. A field no record has a value for can also be deleted for good (§6a).
- Validation lives in `validateCustomValues()`: required, trimming and 500-char limit, finite numbers, strict `YYYY-MM-DD` dates, SELECT membership.
- JSON cannot be queried in SQL — filter in service code.

## 3. Roles

OWNER / ADMIN / STAFF via `Membership`, one row per user per company. Settings uses `requireRole(["OWNER","ADMIN"])`; data entry uses `requireSession()`. A company always keeps at least one OWNER. Editable roles are V2; the column shape already supports them.

## 4. Module pattern

`schema.ts` (Zod) / `service.ts` (rules and `db()`) / `actions.ts` (gate, call service, return result, `revalidatePath`).

Transactions only for all-or-nothing writes, and kept short.

Never: raw Prisma on tenant data; change `companyId`; mutate `StockMovement` or `AuditLog`; hard delete (one owner-approved exception below); leak Prisma errors (map P2002 and friends to friendly text); let the frontend import Prisma or `db`.

**Services are the API.** From T06 on, every module's `service.ts` is its only entry point. Each write takes `ctx` (company, user, source, agent), a Zod-checked input and an idempotency key. It accepts `dryRun`, records who did it, and returns `{ ok, data }` or `{ ok: false, error: { code, message } }`. Screens and the Moppo agent call only these functions; neither touches the database.

## 4a. Folder layout

- `src/app/(auth)/` — login and signup. Its layout redirects a signed-in user to `/dashboard`.
- `src/app/(app)/` — every signed-in screen. Its one layout checks the session and renders `AppShell`; pages still read the session for `companyId`. Route groups do not change URLs.
- Route files only read params, call backend services and pass plain data to a feature component; list mapping and markup live in `src/frontend/features/<feature>/`.
- `src/frontend/components/ui/` holds only the shadcn primitives in use; house components are in `src/frontend/components/moppo/`.
- `src/backend/` is the only code that imports Prisma or `db`.

## 5. Audit trail

`AuditLog` (companyId, userId, entity, entityId, action, oldValue, newValue, createdAt) is append-only.

`writeAudit()` (`src/backend/database/audit.ts`) writes it inside the same transaction as the change, with the before/after snapshot; a no-op update writes nothing. Actions: CREATE, UPDATE, ACTIVATE, ARCHIVE, DELETE, and for bills RECEIVE, CANCEL, DISCARD.

Covered today: every mutating action in Items, Contacts and Settings (custom fields, item types, units) — create, edit, archive/restore and permanent delete. A write that changes nothing writes no row, so the log stays readable. Company details and purchase bills (with header and line snapshots, and each cost price a receive changes) are audited too. Sales and production must be audited when they are built.

## 6. Stock ledger

`StockMovement` is append-only: a trigger refuses UPDATE, DELETE and TRUNCATE, and `CHECK (quantity <> 0)` refuses empty lines. Positive is in, negative is out. Mistakes are new lines (an adjustment or a reversal).

`StockBalance` holds on hand per item and warehouse, a stored copy of `SUM(quantity)` (no row = 0, `CHECK (quantity >= 0)`). Only `postMovements` and `rebuildBalances` write it; every on-hand number on screen reads it. `npm run stock:check` compares it with the lines (`-- --fix` rebuilds, with an audit row).

Every posting goes through `postMovements` (`src/backend/modules/stock/service.ts`; `postMovement` is its one-line form), inside one short transaction. A document passes all its lines at once, so the number of queries doesn't grow with the lines. In order: `lockItems` locks the units `FOR SHARE` (whole numbers) and then the items `FOR UPDATE`, both in id order (if a unit changed in between, RETRY); known keys replay; each line is checked against the balance the lines before it leave, refusing below zero or above 99999999999.999; the lines are inserted; the balance rows are updated (or created). Opening stock locks all its items first, then posts row by row to report every bad row.

Lock order everywhere: custom-field advisory lock, then the document row, then (bills) the company and the supplier contact, then units in id order, then items in id order, then the number sequence. A draft save locks the supplier `FOR UPDATE`, which makes the duplicate bill number check safe; receive takes it `FOR SHARE`, so receives from one supplier don't queue. Item saves and `renameUnit` already follow it; never lock an item and then its unit (that deadlocked with unit renames).

A rolled-back or timed-out transaction (deadlock 40P01, serialization failure 40001, write conflict P2034, transaction timeout P2028, no free connection P2024) returns RETRY with the module's busy message (`runService`, `src/backend/lib/service-run.ts`); only a dropped connection (P1017) says the connection dropped. Writes to one item queue on its row lock, so the shared Prisma client gives a transaction 10 s to start and 20 s to finish.

Roles (owner, until T12): `authorize` in `src/backend/lib/authorize.ts` runs before every stock, company and purchase call and reads the person's membership for `ctx.userId` in `ctx.companyId`. Any member reads, adjusts, and enters and receives bills; opening stock, reversals, cancelling a received bill and changing the company details need OWNER/ADMIN; a non-member gets FORBIDDEN. It lives in the service so the Moppo agent gets exactly its person's rights (Q8). Reads return `can: { opening, reverse }` for the screens. T12 replaces its list with the full roles matrix.

Every posting sets `idempotencyKey`; `@@unique([companyId, idempotencyKey])` makes a retry return the existing row instead of double-posting. Format: `refType:refId:lineIndex` — `OPENING:<itemId>:0`, `ADJUST:<requestId>:0`, `REVERSAL:<movementId>:0`; purchases use `PURCHASE:<purchaseId>:<lineNo>` and `PURCHASE_CANCEL:<purchaseId>:<lineNo>`; T08–T09 use their document and line.

`refType`/`refId` point at the creating record; `createdById` is always the person, and `source` (`USER` | `AGENT`) with `agentId` says whether the Moppo agent acted for them.

## 6a. Permanent delete (owner decision, 30 Nov / 1 Dec 2026)

Custom fields, item types and units can be deleted for good from Settings, and contacts and items from their lists and view pages (owner request, 3 Dec 2026), next to hide/archive. These are the only hard deletes in V1; OWNER/ADMIN only, after a confirm that offers archiving instead.

- Item types and units are refused while any item uses them.
- A custom field is refused while any record has a value saved in it (an unticked Yes/No box does not count); hide it instead.
- An item is refused once it has stock movements or is on a purchase bill, and a contact once a purchase bill uses it; archive it instead. Sales must add the same guards.
- Every permanent delete writes a `DELETE` audit row with the old values.
- The stock ledger and audit log are never deleted.

## 7. Schema conventions

- cuid string ids everywhere.
- Money and quantities are Decimal: (14,2) money, item cost price included; (14,4) only for `StockMovement.unitCost`; (14,3) quantity; (5,2) tax rate. Never float.
- `createdAt` everywhere; `updatedAt` only on editable rows; neither on `StockMovement` or `AuditLog`.
- `isActive` soft delete on business tables.
- Per-company uniques: Item sku, Contact code, ItemKind/Unit/Warehouse name, CustomFieldDefinition key, Membership user, StockMovement idempotency key, Purchase number and request key, PurchaseLine line number (per purchase), NumberSequence document type and year.
- A supplier's bill number is unique per supplier among bills that aren't cancelled, ignoring case; the service checks it under the supplier lock (no partial index, which Prisma would try to drop).
- Document numbers come from `NumberSequence` (`src/backend/lib/numbering.ts`) and restart on 1 April, India time: `PUR/2026-27/0001`.
- Name checks are case-insensitive in services.
- Every quantity (item reorder level, stock movements, and purchases, sales and production lines from T06) must be a whole number when its unit has `Unit.wholeNumbers` on; check it inside the write transaction, reading the unit `FOR SHARE`, as `checkWholeNumbers` in items/service.ts does.

Applied by migration `20261202120000_schema_conventions` (2 Dec 2026), which added `Membership.createdAt`, `Warehouse.isActive`/`createdAt` and `Unit.updatedAt`; every table now meets the list above. `StockBalance` (T06) is a stored total, not a ledger, so it has `updatedAt`.

### GST on purchases (T07)

- **Typed bill GST.** The GST printed on a supplier's bill can be typed in. Within ₹1 of the worked-out figure it replaces that figure, and the difference goes on the line with the most of that tax. Further apart is refused as `GST_MISMATCH`. The printed bill total works the same way, as round-off.
- **Input tax credit.** A Regular company claims GST back, so cost is the taxable amount. Composition and Not-registered companies add the GST to cost. A line marked "GST can't be claimed" adds its GST to cost even for a Regular company.

### Production (T08)

- **Tables.** `Recipe`, `RecipeLine`, `ProductionOrder` and `ProductionOrderLine` carry `companyId` and are in `TENANT_MODELS`. Recipe edits never touch orders already made: a draft keeps the recipe version it was made from and a completed order keeps its quantities and costs.
- **Lock order.** Recipe saves, switching "can be made in production" off on an item type, and moving an item to another type take the company recipe advisory lock first (`production/lock.ts`), then the document row, units, items in id order, and the number sequence last. That makes one active recipe per item and loop checking safe against parallel saves.
- **Stock.** Completing posts the ingredients as `PRODUCTION_OUT` and the output as `PRODUCTION_IN` in one `postMovements` call (`refType` `PRODUCTION`, keys `PRODUCTION:<orderId>:<lineNo>`); cancelling posts the opposite lines (`PRODUCTION_CANCEL`) with `reversing: true`. Production lines are not in `REVERSIBLE_REFS`. The number `PRD/<FY>/0001` is taken last, on completion only.
- **Cost.** Ingredient lines freeze the item's cost price when the order completes (if it is 0, the cost entered with the item's opening stock is used); the output line carries the total spread over its quantity. If any part has no cost, the output's stock movement carries no cost and the order lists the part in `costExcludes`. The output item's own cost price is never changed by production, so a sub-assembly's cost price stays manual in V1.
- **Replays and cancel.** `createOrder` with a used request id but a different item or quantity is refused (`KEY_REUSED`). Completing holds the recipe row `FOR SHARE`. Cancelling refuses (and changes nothing) if the posted stock lines don't match the order's lines.
- **Release.** Migration M3 (`20261218120000_production_m3`) was applied to live on 18 Dec 2026 after a Neon restore branch (`pre-m3-2026-12-18`); its one-off update switched "Can be made in production" on for the four Finished good and Sub-assembly types. Review findings (cost exclusion, key reuse, cancel line check, recipe lock, whole-number parts) were fixed in `b9ea96c` and `782a718`.

## 8. API and errors

Server actions only; no REST layer.

- Result shape: `{ ok: true, data }` / `{ ok: false, error: { code, message } }` (§4). Legacy, older modules only: `{ ok: true, id? }` / `{ errors: string[] }`, or `{ ok: true }` / `{ error: string }`.
- Zod `safeParse` at the action boundary; every module returns its messages through `friendlyError()` (`src/backend/lib/errors.ts`), which passes Zod and service messages through, logs database errors in full server-side and maps P2002 to the module's duplicate wording.
- Not found throws a named `Error`, caught by the action.
- `revalidatePath` after writes.

## 9. Prisma on Neon

Pooled `DATABASE_URL` for the app; `DIRECT_URL` for migrations. Keep interactive transactions short and never hold one across a network call. Expect P1017/P2034 on connection loss: return the friendly error, and let callers retry the whole transaction. Test migrations against the direct endpoint first.

## 10. What the repo already gets right

Tenant scoping via `db()`; session and role gates; custom fields with immutable keys; hide by default everywhere, with the owner-approved permanent deletes (§6a) that refuse while anything still uses the record; append-only stock with a balance table, idempotency keys and a database trigger (T06); cuid ids, Decimal scales, `isActive`, per-company uniques; frontend never imports the database.

## 11. Gaps to close

- `Item.trackBatch` and `StockMovement.batchNo` exist although batch tracking is out of V1 (D2); leave unused.
- Automated tests cover stock, company and purchases (Vitest); modules before stock have none yet, and each later module adds its own.
- Login rate limiting is planned before the pilot.

## 12. Settled decisions

| Topic | Decision |
|---|---|
| Tenancy | `db(companyId)` everywhere; raw SQL filtered by hand |
| Custom fields | JSON column, immutable key, hide by default; delete for good only when no record has a value |
| Errors | `friendlyError()` shared by every module; database detail never reaches the screen |
| Schema conventions | Met as of migration `20261202120000_schema_conventions` |
| Roles | OWNER / ADMIN / STAFF for V1 |
| Stock | Append-only, on hand read from `StockBalance` (= SUM of lines, checked by `stock:check`), idempotency key `refType:refId:lineIndex` |
| Audit | Shared helper written before the next module's mutating actions |
| Item unit | **Foreign key**: `Item.unitId` → `Unit`, denormalised display name kept for lists |
| Document numbers | `NumberSequence`, one counter per type and financial year; sales invoices use the same helper |

## 13. Risk

1. `db()` is the single point every tenant rule depends on; raw SQL is the one way past it.
2. Append-only stock and idempotency hold only if every posting sets the key and no row is ever updated.
3. Item types and units rename propagates to items — the FK decision above removes the drift risk.
