# Architecture

The rules every module follows. Read this before changing code.

## 1. Company separation

Every business table carries `companyId`. Use `db(companyId)` (`src/backend/database/db.ts`), which adds the company to every read and write of the models in `TENANT_MODELS`. Never use the raw Prisma client for business data.

- **Raw SQL is not covered.** Write `"companyId" = ${companyId}` by hand in every query.
- **`User` and `Company` are global.** Limit them by the ids in `ctx`.
- **A new table** must be added to `TENANT_MODELS` and to `modules/company/wipe.ts`, children before parents.

## 2. Modules

Each folder in `src/backend/modules/` has `schema.ts` (Zod inputs, outputs, error codes), `service.ts` (rules) and `actions.ts` (called by screens).

- **Services are the API.** Screens never touch the database. Pages only read parameters, call services and pass plain data to `src/frontend/features/`.
- **Writes** take `ctx` (company, user, source), a checked input and a request key. They return `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.
- **A request key** makes a retry return the first result instead of saving twice.
- **Errors** reach the screen as plain sentences. Database detail stays in the server log (`lib/errors.ts`, `lib/service-run.ts`).
- **Older modules** (contacts, items, custom fields, item setup) take `companyId` first and check the role in actions. Do not copy that.

## 3. Roles

One `Membership` per person per company: OWNER, ADMIN or STAFF. A company always keeps a working owner.

`RULES` in `src/backend/lib/authorize.ts` lists who may do what. Services call `authorize(ctx, action)`, so the rule holds whoever calls. Hiding a button is not a check.

- **Staff** get no purchases, purchase orders, supplier returns, cash and bank, or profit. Cost prices are sent to them as `null`, in history too.
- **Owner only:** managing people and deleting the company.

Sign-in links are signed, last 7 days and work once. Repeated wrong passwords are limited in the database (`AuthAttempt`).

## 4. Stock

`StockMovement` is append-only: a database trigger refuses changes and deletes. Positive is in, negative is out. A mistake is fixed by a new line.

- **Post only through `postMovements`** (`modules/stock/service.ts`), all lines of a document in one call, each with an idempotency key such as `PURCHASE:<id>:<line>`.
- **`StockBalance`** is a stored total, updated in the same transaction. `npm run stock:check` compares it with the lines.
- **Stock never goes below zero**, in the service and by a database check.
- **Units with whole numbers on** refuse fractions, checked inside the transaction.

Quotations, purchase orders and challans never move stock or money.

## 5. Locks and numbers

Always lock in this order, and by id within a step:

**contact, sales, bills, opening dues, note, payment, money account, units, items, number.**

- **Production** locks the order, then the recipe, units, items and number. Recipe saves take the company recipe lock (`production/lock.ts`) first.
- **Numbers** come from `takeNumber` (`lib/numbering.ts`), last in the transaction, so there are no gaps. They restart on 1 April, India time.
- **Series:** invoices use the company's prefix (`INV` by default), others `CN`, `DN`, `SR`, `QT`, `PO`, `DC`, `PUR`, `PRD`, `RCT` and `PMT`. Invoice and note numbers must fit 16 characters.
- **Keep transactions short.** Never make a network call inside one. Deadlocks and timeouts return `RETRY`.

## 6. Money and GST

- **Decimal only, never float:** money (14,2), stock unit cost (14,4), quantity (14,3), GST rate (5,2).
- **Tax is worked out only in `lib/gst.ts`**, rounded per line. The rate list is in `lib/gst-rates.ts`.
- **Issued papers are frozen.** Names, addresses, GSTIN, state, HSN and rates are saved on the document and never read from today's contact or item. The one exception is the HSN report, which uses the item's code when the invoice line has none, and says so.
- **Closed months** (`lib/gst-lock.ts`): after the 10th of the next month, or sooner by "GST filed up to", invoices of that month can't be issued, edited or cancelled. Use a note instead.
- **What is due** is worked out only in `modules/payments/due.ts`: total + debit notes − active allocations, never below 0.
- **`PaymentAllocation`** links one source (payment or note) to one target (invoice, bill, old balance or refund). Database checks enforce this.
- **Set-off** is a linked receipt and payment with no money account. Only the pair can be cancelled.
- **Credit limit** stops staff. An owner or admin may continue, and that is written to history.
- **Supplier returns** count in GST in the month of the supplier's credit note, or the first open month if that one is closed.
- **All GST report tables** add up one source of rows in `modules/reports/gst.ts`, so they agree.
- **Cash and bank balances** are worked out from the opening balance and active entries, never stored.

## 7. Cost

- **Bought items:** receiving a bill sets the item's cost price. A Regular company leaves claimable GST out of cost. Other companies include it.
- **Made items:** each production run divides its material cost, rejects included, by the good pieces. This replaces the item's cost price, even one typed by hand. If any material has no cost, the price is left alone.
- **Cancelling** a bill or a run does not bring the old cost price back.
- **Profit** uses the cost saved on the stock line when the goods were sold. Invoices with no saved cost are left out, and the report says how many.

## 8. Production

An order has one `ProductionRun` for each part finished. Materials for a run are the recipe's need for all pieces so far, minus what earlier runs used, so splitting an order does not change the total. Rejects do not count towards the order. Only the last active run can be cancelled.

## 9. Custom fields

Values are JSON on `Contact` and `Item`; the list of fields is `CustomFieldDefinition`. A field's key and type never change, but its label can. Hiding a field keeps its values.

## 10. History and deleting

`AuditLog` is append-only. `writeAudit` runs in the same transaction as the change. A save that changes nothing writes nothing.

- **Archive is the default.** Contacts, items, custom fields, item types and units can be deleted for good only by an owner or admin, and only when nothing uses them.
- **Issued papers are cancelled**, never deleted, and keep their number.
- **Deleting a company** hides it at once. The daily job `/api/cron/wipe` erases it after 30 days. This is the only code that removes stock lines or issued papers.

## 11. Database changes

- **Never edit an applied migration**, not even a comment: Prisma compares its checksum. Some old comments name planning documents that no longer exist.
- **New enum values** need a migration of their own, before the one that uses them.
- **Prisma does not see** hand-written checks, triggers and partial indexes. Look for `DROP` lines it adds to new migrations, and test each check with a bad row.
- The app uses the pooled URL; migrations use the direct one.

## 12. Screens

- **Reuse** the parts in `components/moppo/`: `PageHeader`, `RecordTable`, `ListFilters`, `DateBox`, `ConfirmDialog`, `EmptyState`. The files in `components/ui/` are shadcn.
- **Colours** come from the tokens in `globals.css`, so light and dark both work. One primary button per screen.
- **Numbers** are right-aligned with `tabular-nums`.
- **Every page** has a skeleton while loading, an empty state, and an error that keeps what was typed.
- **Forms** use `useLeaveGuard`. It does not catch the browser's Back button.
- **Printed papers** share `features/print/`; build a `Paper` in `paper.ts`.
- **Words** are plain and short, and say what to do next.
- Playwright tests sign in with random users made for each run (`e2e/seed.ts`).

## 13. Left unused

`Item.trackBatch` and `StockMovement.batchNo` exist, but batch tracking is not built.
