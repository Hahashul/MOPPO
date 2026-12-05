# Moppo — Architecture Doc v1

The gate every module follows. No production code lives in this file.

## 1. Multi-tenant separation

Every business table carries `companyId`. A coder never writes tenant data with the raw Prisma client — every operation goes through `db(companyId)` (`src/backend/database/db.ts`), a `prisma.$extends` that forces `companyId` on create and on the `where` of every read, update and delete.

Tenant models: Contact, Item, ItemKind, Unit, Warehouse, StockMovement, StockBalance, AuditLog, Membership, CustomFieldDefinition. `User` and `Company` are deliberately global.

- Services take `companyId: string` first and pass it to `db()`. A read without it fails review.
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

`writeAudit()` (`src/backend/database/audit.ts`) writes it inside the same transaction as the change, with the before/after snapshot; a no-op update writes nothing. Actions: CREATE, UPDATE, ACTIVATE, ARCHIVE, DELETE.

Covered today: every mutating action in Items, Contacts and Settings (custom fields, item types, units) — create, edit, archive/restore and permanent delete. A write that changes nothing writes no row, so the log stays readable. Purchases, sales and production must be audited when they are built.

## 6. Stock ledger

`StockMovement` is append-only: a trigger refuses UPDATE, DELETE and TRUNCATE, and `CHECK (quantity <> 0)` refuses empty lines. Positive is in, negative is out. Mistakes are new lines (an adjustment or a reversal).

`StockBalance` holds on hand per item and warehouse, a stored copy of `SUM(quantity)` (no row = 0, `CHECK (quantity >= 0)`). Only `postMovement` and `rebuildBalances` write it; every on-hand number on screen reads it. `npm run stock:check` compares it with the lines (`-- --fix` rebuilds, with an audit row).

Every posting goes through `postMovement` (`src/backend/modules/stock/service.ts`), inside one short transaction, in this order: lock the item's unit `FOR SHARE` (whole numbers), then the item `FOR UPDATE` (if its unit changed in between, RETRY), replay a known key, check the item, read the balance, refuse below zero or above 99999999999.999, insert the line, update the balance row (or create it). Opening stock first locks its units in id order, then its items in id order, and rechecks that each item's unit is among the locked ones.

Lock order everywhere: custom-field advisory lock, then the unit, then items in id order. Item saves and `renameUnit` already follow it; never lock an item and then its unit (that deadlocked with unit renames).

A rolled-back or timed-out transaction (deadlock 40P01, serialization failure 40001, write conflict P2034, transaction timeout P2028, no free connection P2024) returns RETRY with the busy message ("Stock was busy with other changes…"); only a dropped connection (P1017) says the connection dropped. Writes to one item queue on its row lock, so the shared Prisma client gives a transaction 10 s to start and 20 s to finish.

Stock roles (owner, until T12): `authorize(ctx, action)` in `stock/service.ts` runs before every stock call and reads the person's membership for `ctx.userId` in `ctx.companyId`. Any member reads and adjusts; opening stock and reversals need OWNER/ADMIN; a non-member gets FORBIDDEN. It lives in the service so the Moppo agent gets exactly its person's rights (Q8). Reads return `can: { opening, reverse }` for the screens. T12 moves it into a shared module with the full roles matrix.

Every posting sets `idempotencyKey`; `@@unique([companyId, idempotencyKey])` makes a retry return the existing row instead of double-posting. Format: `refType:refId:lineIndex` — `OPENING:<itemId>:0`, `ADJUST:<requestId>:0`, `REVERSAL:<movementId>:0`; T07–T09 use their document and line.

`refType`/`refId` point at the creating record; `createdById` is always the person, and `source` (`USER` | `AGENT`) with `agentId` says whether the Moppo agent acted for them.

## 6a. Permanent delete (owner decision, 30 Nov / 1 Dec 2026)

Custom fields, item types and units can be deleted for good from Settings, and contacts and items from their lists and view pages (owner request, 3 Dec 2026), next to hide/archive. These are the only hard deletes in V1; OWNER/ADMIN only, after a confirm that offers archiving instead.

- Item types and units are refused while any item uses them.
- A custom field is refused while any record has a value saved in it (an unticked Yes/No box does not count); hide it instead.
- An item is refused once it has stock movements; archive it instead. Contacts have no guard yet (nothing references them); add one when purchases or sales link to contacts.
- Every permanent delete writes a `DELETE` audit row with the old values.
- The stock ledger and audit log are never deleted.

## 7. Schema conventions

- cuid string ids everywhere.
- Money and quantities are Decimal: (14,2) money, item cost price included; (14,4) only for `StockMovement.unitCost`; (14,3) quantity; (5,2) tax rate. Never float.
- `createdAt` everywhere; `updatedAt` only on editable rows; neither on `StockMovement` or `AuditLog`.
- `isActive` soft delete on business tables.
- Per-company uniques: Item sku, Contact code, ItemKind/Unit/Warehouse name, CustomFieldDefinition key, Membership user, StockMovement idempotency key.
- Name checks are case-insensitive in services.
- Every quantity (item reorder level, stock movements, and purchases, sales and production lines from T06) must be a whole number when its unit has `Unit.wholeNumbers` on; check it inside the write transaction, reading the unit `FOR SHARE`, as `checkWholeNumbers` in items/service.ts does.

Applied by migration `20261202120000_schema_conventions` (2 Dec 2026), which added `Membership.createdAt`, `Warehouse.isActive`/`createdAt` and `Unit.updatedAt`; every table now meets the list above. `StockBalance` (T06) is a stored total, not a ledger, so it has `updatedAt`.

## 8. API and errors

Server actions only; no REST layer.

- Result shape: `{ ok: true, id? }` / `{ errors: string[] }`, or `{ ok: true }` / `{ error: string }`. One shape per module.
- Zod `safeParse` at the action boundary; every module returns its messages through `friendlyError()` (`src/backend/lib/errors.ts`), which passes Zod and service messages through, logs database errors in full server-side and maps P2002 to the module's duplicate wording.
- Not found throws a named `Error`, caught by the action.
- `revalidatePath` after writes.

## 9. Prisma on Neon

Pooled `DATABASE_URL` for the app; `DIRECT_URL` for migrations. Keep interactive transactions short and never hold one across a network call. Expect P1017/P2034 on connection loss: return the friendly error, and let callers retry the whole transaction. Test migrations against the direct endpoint first.

## 10. What the repo already gets right

Tenant scoping via `db()`; session and role gates; custom fields with immutable keys; hide by default everywhere, with the owner-approved permanent deletes (§6a) that refuse while anything still uses the record; append-only stock with a balance table, idempotency keys and a database trigger (T06); cuid ids, Decimal scales, `isActive`, per-company uniques; frontend never imports the database.

## 11. Gaps to close

- `Item.trackBatch` and `StockMovement.batchNo` exist although batch tracking is out of V1 (D2); leave unused.
- Invoice sequence for `INV-2026-0001`: shape it before Sales.
- Automated tests cover stock (T06, Vitest); modules before it have none yet, and each later module adds its own.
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
| Invoice numbers | Table shaped when Sales is built |

## 13. Risk

1. `db()` is the single point every tenant rule depends on; raw SQL is the one way past it.
2. Append-only stock and idempotency hold only if every posting sets the key and no row is ever updated.
3. Item types and units rename propagates to items — the FK decision above removes the drift risk.
