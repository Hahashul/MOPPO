# Moppo — Architecture Doc v1

The gate every module follows. No production code lives in this file.

## 1. Multi-tenant separation

Every business table carries `companyId`. A coder never writes tenant data with the raw Prisma client — every operation goes through `db(companyId)` (`src/backend/database/db.ts`), a `prisma.$extends` that forces `companyId` on create and on the `where` of every read, update and delete.

Tenant models: Contact, Item, ItemKind, Unit, Warehouse, StockMovement, AuditLog, Membership, CustomFieldDefinition. `User` and `Company` are deliberately global.

- Services take `companyId: string` first and pass it to `db()`. A read without it fails review.
- Raw SQL bypasses the extension. New raw SQL must add `AND "companyId" = ${companyId}` by hand, like `reorderFields()` does today.
- Actions start with `requireSession()` or `requireRole(allowed)` (`src/backend/auth/permissions.ts`). `getSession()` verifies the JWT and re-checks the Membership row, `user.isActive`, and the JWT `authVersion`.

## 2. Custom fields

Storage is a JSON column on `Contact` and `Item`; the catalog is `CustomFieldDefinition` (entity, key, label, type, options, isRequired, showInList, isActive).

- `key` is immutable and created from the label with `_2`, `_3` suffixes; `label` is renamable.
- Removal is `isActive = false`. Values survive, because validation starts from the existing record.
- Validation lives in `validateCustomValues()`: required, trimming and 500-char limit, finite numbers, strict `YYYY-MM-DD` dates, SELECT membership.
- JSON cannot be queried in SQL — filter in service code.

## 3. Roles

OWNER / ADMIN / STAFF via `Membership`, one row per user per company. Settings uses `requireRole(["OWNER","ADMIN"])`; data entry uses `requireSession()`. A company always keeps at least one OWNER. Editable roles are V2; the column shape already supports them.

## 4. Module pattern

`schema.ts` (Zod) / `service.ts` (rules and `db()`) / `actions.ts` (gate, call service, return result, `revalidatePath`).

Transactions only for all-or-nothing writes, and kept short.

Never: raw Prisma on tenant data; change `companyId`; mutate `StockMovement` or `AuditLog`; hard delete; leak Prisma errors (map P2002 and friends to friendly text); let the frontend import Prisma or `db`.

## 5. Audit trail

`AuditLog` (companyId, userId, entity, entityId, action, oldValue, newValue, createdAt) is append-only.

**Nothing writes it yet.** Add a shared helper and call it from the first mutating action of each module, with the before/after diff. Backfill is optional.

## 6. Stock ledger

`StockMovement` is append-only. On hand = `SUM(quantity)` per item and warehouse; there is no on-hand table. Positive is in, negative is out. Mistakes are new ADJUSTMENT rows.

Every posting sets `idempotencyKey`; `@@unique([companyId, idempotencyKey])` makes a retry return the existing row instead of double-posting. Format: `refType:refId:lineIndex`.

`refType`/`refId` point at the creating record; `createdById` carries the user.

## 7. Schema conventions

- cuid string ids everywhere.
- Money and quantities are Decimal: (14,2) money, (14,4) unit cost, (14,3) quantity, (5,2) tax rate. Never float.
- `createdAt` everywhere; `updatedAt` only on editable rows; neither on `StockMovement` or `AuditLog`.
- `isActive` soft delete on business tables.
- Per-company uniques: Item sku, Contact code, ItemKind/Unit/Warehouse name, CustomFieldDefinition key, Membership user, StockMovement idempotency key.
- Name checks are case-insensitive in services.

## 8. API and errors

Server actions only; no REST layer.

- Result shape: `{ ok: true, id? }` / `{ errors: string[] }`, or `{ ok: true }` / `{ error: string }`. One shape per module.
- Zod `safeParse` at the action boundary; friendly messages; mapped P2002.
- Not found throws a named `Error`, caught by the action.
- `revalidatePath` after writes.

## 9. Prisma on Neon

Pooled `DATABASE_URL` for the app; `DIRECT_URL` for migrations. Keep interactive transactions short and never hold one across a network call. Expect P1017/P2034 on connection loss: return the friendly error, and let callers retry the whole transaction. Test migrations against the direct endpoint first.

## 10. What the repo already gets right

Tenant scoping via `db()`; session and role gates; custom fields with immutable keys; hide-not-delete applied in contacts, item setup and custom fields; append-only stock with idempotency key already in schema; cuid ids, Decimal scales, `isActive`, per-company uniques; frontend never imports the database.

## 11. Gaps to close

- Audit helper: nothing writes `AuditLog` today.
- Stock ledger: model exists, on-hand queries and adjustment posting do not.
- Items module: not built.
- Invoice sequence for `INV-2026-0001`: shape it before Sales.
- Shared error-mapping helper: currently per module.

## 12. Settled decisions

| Topic | Decision |
|---|---|
| Tenancy | `db(companyId)` everywhere; raw SQL filtered by hand |
| Custom fields | JSON column, immutable key, hide not delete |
| Roles | OWNER / ADMIN / STAFF for V1 |
| Stock | Append-only, on-hand as SUM, idempotency key `refType:refId:lineIndex` |
| Audit | Shared helper written before the next module's mutating actions |
| Item unit | **Foreign key**: `Item.unitId` → `Unit`, denormalised display name kept for lists |
| Invoice numbers | Table shaped when Sales is built |

## 13. Risk

1. `db()` is the single point every tenant rule depends on; raw SQL is the one way past it.
2. Append-only stock and idempotency hold only if every posting sets the key and no row is ever updated.
3. Item types and units rename propagates to items — the FK decision above removes the drift risk.
