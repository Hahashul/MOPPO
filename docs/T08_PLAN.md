# T08 Production - build plan

Planner, 14 Dec 2026. Plan only; nothing is built until the owner approves it. Any schema change (migration M3, section 3) runs only after the owner approves its exact contents.

Binding: `PROJECT_BRIEF.md` (T08: recipes and orders through the ledger; D2: no batch tracking, trace is recipe plus order), `ARCHITECTURE.md` (sections 1 tenancy, 4 "services are the API", 5 audit, 6 stock ledger and lock order, 7 conventions). Model: `T06_PLAN.md` (stock) and `T07_PLAN.md` (documents, numbers, cancel by reversal, locking).

## 0. Decisions (approved by the owner, 14 Dec 2026)

All six recommendations in section 13 were approved as written there.

| # | Decision | Why |
|---|---|---|
| 1 | A recipe turns a set of component items into one output item. In V1 each output item has one active recipe at a time. A recipe is edited in place (its version goes up); past and draft orders keep their own copy. | Keeps the screens simple. Versions can come later. |
| 2 | A production order copies its recipe lines when it is created. Editing the recipe later changes nothing on existing drafts or completed orders. | The trace must show what was actually used. |
| 3 | Completing an order posts all its lines in one transaction: consume each component, then produce the output. Going below zero on any component refuses the whole order. | Nothing half-made. Matches the Q1 rule (no stock below zero). |
| 4 | Cancelling a completed order posts reversals, like T07's cancel. Nothing is edited or deleted. | Append-only ledger. |
| 5 | A numbered order (`PRD/2026-27/0001`) gets its number on completion, not on creation. Drafts and cancelled drafts have no number. | Same as bills in T07. |
| 6 | No batch numbers. Trace is the recipe plus the order (D2). | Owner decision. |
| 7 | Scrap and wastage are out of V1: a loss is a plain stock adjustment (section 13, question 1). | Decided. |

## 1. V1 scope

- **In V1:**
  - Recipes: create, edit and deactivate. A recipe lists its component items with quantities, and its output item and quantity.
  - Production orders: create as a draft, check stock, complete, or cancel a completed order.
  - A shortage check before completion, so the user sees what is missing before they press Complete.
- **Not in V1:** scrap and wastage, costs rolled up from components (question 2), batch or serial numbers (D2), several recipes per output item, planned dates and work centres, partial completion, multi-level costing reports (T11).
- **Stock is unchanged:** T08 posts through the same `postMovements` path as T06 and T07. It adds no new way to change stock.

## 2. Vocabulary

- **Component**: an item used up by a production order (raw material, component or sub-assembly).
- **Output**: the item a production order makes (finished good or sub-assembly).
- **Recipe**: the fixed list of components that makes a given quantity of one output.
- **Order**: one run of a recipe for a quantity of the output.

## 3. Data model (migration M3: approved to write; not to apply to the live database until the owner says so)

**`Recipe`**

| Field | Note |
|---|---|
| `id`, `companyId` | cuid; company scoped (tenant model). |
| `outputItemId` → Item (Restrict) | The item's type must have `canBeProduced` on (decided, section 13, question 3). |
| `requestKey` | `RECIPE_NEW:<requestId>`, unique per company, so a retried create makes one recipe. |
| `outputQuantity` | Decimal(14,3), > 0, whole when the output's unit says so. The recipe makes this much output. |
| `isActive` | Soft delete. At most one active recipe per output item (enforced in the service, under the output item's lock). |
| `notes?` | Up to 500 characters. |
| `version` | +1 on every change. |
| `createdById`, `createdAt`, `updatedAt` | |

**`RecipeLine`** (cascade from Recipe)

| Field | Note |
|---|---|
| `companyId` | Every table the tenant wrapper scopes needs its own `companyId` (as `PurchaseLine` has). |
| `lineNo` | 1..n, unique per recipe. |
| `componentItemId` → Item (Restrict) | Its item type must have `canBeInBom` on (raw material, component, sub-assembly). |
| `quantity` | Decimal(14,3), > 0, whole when the component's unit says so. |

**`ProductionOrder`**

| Field | Note |
|---|---|
| `status` | `DRAFT` \| `COMPLETED` \| `CANCELLED`. |
| `number` | Set on completion, `PRD/2026-27/0001`; null before. Unique per company. |
| `recipeId` → Recipe (Restrict) | Kept for the link; the lines below are what counts. |
| `recipeVersion`, `recipeOutputQuantity` | The recipe's `version` and output quantity when the order was made or last rebuilt. The version tells the screen "recipe changed since"; the quantity is the base for scaling (section 4.2). |
| `componentCost` | Decimal(14,2), set on completion: the sum of the CONSUME lines' `lineCost` (section 4.3); null before. |
| `outputItemId`, `outputItemName`, `outputUnitName` | Snapshots, frozen when the order is created. |
| `quantity` | Decimal(14,3), > 0. How much output this order makes. |
| `requestKey` | `PRODUCTION_NEW:<requestId>`, unique per company, so a double click creates one order. |
| `completedAt`, `completedById`, `cancelledAt`, `cancelledById`, `cancelReason?` | |
| `version` | +1 on every change. |
| `createdById`, `source`, `agentId`, `createdAt`, `updatedAt` | `source` and `agentId` as in T06. |

**`ProductionOrderLine`** (cascade from ProductionOrder)

| Field | Note |
|---|---|
| `companyId` | As on `RecipeLine`. |
| `lineNo` | Unique per order. |
| `role` | `CONSUME` (a component) or `PRODUCE` (the output, one line). |
| `itemId` → Item (Restrict), `itemName`, `unitName` | Snapshots. |
| `quantity` | Decimal(14,3). Components are the recipe quantity scaled to the order quantity (section 4.2). |
| `recipeQuantity?` | CONSUME lines only: the recipe's own quantity for this component. Scaling always starts from this, never from an already scaled line, so changing the order quantity twice never drifts. |
| `unitCost?`, `lineCost?` | Set on completion, null before. **Part cost is stored on every line** (decided, 14 Dec 2026). CONSUME line: `unitCost` Decimal(14,4) = the item's cost price at that moment, `lineCost` Decimal(14,2) = `round2(quantity x cost price)`. PRODUCE line: `unitCost` = `round4(componentCost / quantity)`, `lineCost` = `componentCost`. Frozen, so the order screen and later reports read them without recomputing from a cost price that has since changed. |

**`NumberSequence`**: `docType` `PRODUCTION`, period the financial year, number formatted `PRD/2026-27/0001` by `takeNumber` / `formatNumber("PRD", ...)` as T07 does with `PURCHASE` / `PUR`. The table already exists (M2), so no change.

**`ItemKind.canBeProduced`** (the item type; owner decision, 14 Dec 2026, replacing the earlier idea of a flag on each item): `Boolean NOT NULL DEFAULT false`, next to `canBeInBom`.
- New-company presets (`item-setup/defaults.ts`): Finished good and Sub-assembly are created with it on; Raw material stays off.
- **One-off update for existing companies, in M3, written but not applied until the owner approves M3:** `UPDATE "ItemKind" SET "canBeProduced" = true WHERE lower(name) IN ('finished good', 'sub-assembly')`. It runs over every company's types, including the live company's; other types stay off and the owner ticks them on the item types screen. It reports the count and the type names it changed.
- The item types screen and service carry the flag (Backend: item-setup schema, service, actions; Frontend: a "Can be made in production" switch on the type form, plus the T04 type list column if the Designer's spec shows one).
- **Switch-off guard:** turning it off is refused while an item of that type is the output of an active recipe ("Deactivate the recipe for Wire Harness first"). Moving an item that has an active recipe to a type without the flag is refused the same way. Both take the company recipe lock (section 5) first, so they can't race a recipe save.

**Database rules (M3, as M2 did for bills):** `CHECK` quantity > 0 on `Recipe.outputQuantity`, `RecipeLine.quantity`, `ProductionOrder.quantity` and `ProductionOrderLine.quantity`; `CHECK` that a COMPLETED order has `number`, `completedAt` and `componentCost`; unique (`companyId`, `number`) (several nulls are allowed); unique (`companyId`, `requestKey`) on `Recipe` and `ProductionOrder`; unique (`recipeId`, `lineNo`) and (`orderId`, `lineNo`); indexes on (`companyId`, `outputItemId`, `isActive`), (`companyId`, `status`, `createdAt`), `RecipeLine.componentItemId` and `ProductionOrderLine.itemId` (the delete guard and "where used"). No partial unique index for "one active recipe per output": Prisma 5 would drop it on the next diff, so the service enforces it (section 5).

**Guards added to existing code:**
- `deleteItem` refuses an item used in any recipe line, recipe output or production order line (FK Restrict is the backup).
- Both give a friendly message. They ship with M3.
- `TENANT_MODELS` gains `Recipe`, `RecipeLine`, `ProductionOrder`, `ProductionOrderLine`.

## 4. Rules

### 4.1 Recipes

- Output item: must exist in this company, be active, and its item type must have `canBeProduced` on (question 3).
- Component items: must exist, be active, have an item type with `canBeInBom` on, and track stock (`tracksStock` on). Services or items that don't track stock are refused.
- The output item may not appear as a component of its own recipe (same item as input and output: refused).
- Circular sub-assemblies: on save, walk the graph of recipes from each component. If the output item is reached again, refuse with a message naming the item that closes the loop.
- Zero or negative quantities: refused. A component listed twice: refused (merge it into one line).
- A recipe with no component lines: refused.
- Deactivating a recipe does not affect existing orders. Deactivated recipes can't be used for new orders.
- Reactivating a recipe runs every save rule again (cycle, one active per output, items still valid), because the world may have changed while it was off.
- Components are checked on save only. A recipe made before an item's type changed stays valid; completion re-checks only what stock needs (item active, tracks stock, whole numbers).
- At most 100 component lines, like a bill.
- Name checks are case-insensitive, as in other modules.

### 4.2 Orders

- **Create (draft).** Pick a recipe and an order quantity. The service copies the recipe's lines, scaled: `component quantity = recipeQuantity x order quantity / recipe output quantity`, worked out exactly with Decimal and rounded half-up to 3 decimals (the stock column's size). A result that rounds to 0 or exceeds the stock maximum is refused. A result that is not whole when its component's unit says so is refused with `WHOLE_NUMBER_REQUIRED` and the item's name ("Set the order quantity so Wire needs whole metres"). The produce line is the output at the order quantity, whole when its unit says so. The order stores `recipeQuantity` per component and `recipeOutputQuantity`, so scaling never starts from an already rounded line.
- **Draft edit.** Any member can change the order quantity while the order is a draft. The consume lines are re-scaled from the order's own `recipeQuantity` values (the recipe as it was when the order was made or last rebuilt), under the order lock, with the order's `version` checked (`STALE` if someone else changed it first). Changing the recipe does not touch the draft.
- **Rebuild from the current recipe** (`refreshOrderFromRecipe`, draft only). Replaces the order's lines with the current recipe's, re-scaled, and updates `recipeVersion` and `recipeOutputQuantity`. Refused if the recipe is inactive. The screen offers it when `recipeVersion` differs from the recipe's version.
- **Shortage preview.** A dry run of completion. It returns, per component: on hand, needed, and short by. It writes nothing. The screen shows it before Complete is enabled.
- **Complete.** One transaction, in this order:
  1. Lock the order row `FOR UPDATE`. Already `COMPLETED`: return it as a replay. `CANCELLED`: refuse (`ORDER_NOT_DRAFT`). The order `version` must match (`STALE`). The recipe must still be active (`RECIPE_INACTIVE`; a deactivated recipe stops production, so discard the draft or reactivate the recipe).
  2. Lock every item in the order with `lockItems` (units `FOR SHARE`, then items `FOR UPDATE`, both in id order; the T06 lock order).
  3. Work out every shortage from the balances read under those locks, and refuse the whole order with `INSUFFICIENT_STOCK` and `details` listing **each** short item. (`postMovements` stops at the first short line, so the service lists them itself; `postMovements` stays as the safety net.)
  4. Post every CONSUME line as `PRODUCTION_OUT` (negative) and the PRODUCE line as `PRODUCTION_IN` (positive) in one `postMovements` call: `refType` `PRODUCTION`, `refId` the order id, keys `PRODUCTION:<orderId>:<lineNo>`, `unitCost` from section 4.3.
  5. Store the costs on the lines and the order, take the number last (`takeNumber(tx, co, "PRODUCTION", period)`, whose row lock lasts to commit), set `COMPLETED`, `completedAt`, `completedById`, `version + 1`.
  6. Write one audit row, action `COMPLETE`, with the lines and costs.
- **Cancel a completed order** (OWNER/ADMIN). Lock the order, then the items as above. Read the lines posted for this order (`refType` `PRODUCTION`, `refId` the order id) and post the opposite of each in one `postMovements` call: same type, opposite sign, `refType` `PRODUCTION_CANCEL`, keys `PRODUCTION_CANCEL:<orderId>:<lineNo>`, same `unitCost`, with `reversing: true` (as T07 cancel does, so an item archived since is still reversed). Components go back in; the output comes back out. Output is plain fungible stock: cancelling is refused with `OUTPUT_IN_USE` (naming the item and how much is on hand) when less than the order's quantity is on hand, whatever used the rest; it is not refused just because some was used if enough is left. Set `CANCELLED`, `cancelledAt`, `cancelledById`, reason required (3 to 200 characters), `version + 1`. One audit row, action `CANCEL`. A cancelled order cannot be completed again; make a new one.
- **Discard a draft** (any member, `discardOrder`). Set `CANCELLED`. No stock moves and no number is used. Audit action `DISCARD`.
- Production lines are not reversible through `reverseMovement` (not in `REVERSIBLE_REFS`); the only undo is cancelling the order.
- Nothing is deleted. A draft that is no longer wanted is cancelled.

### 4.3 Money

- Question 2 is decided: the cost is rolled up onto the order and **never onto the item's cost price**.
- On completion each CONSUME line takes `unitCost` = that item's `costPrice` at that moment and `lineCost` = `round2(quantity x costPrice)`; `componentCost` = the sum of the `lineCost`s; the PRODUCE line takes `unitCost` = `round4(componentCost / order quantity)`. The movement lines carry the same `unitCost`. All frozen (section 3).
- A component with a cost price of 0 is allowed, but the preview and the completed order say "Cost excludes: Wire (no cost price)".
- Cancel posts the reversal lines with the same `unitCost` values.
- Money uses `src/backend/lib/money.ts` (half-up); never float.

## 5. Concurrency and idempotency

Lock order (ARCHITECTURE section 6, extended): company recipe lock (recipe saves, and item-type or item-type-change guards, only) -> document row (order or recipe) -> units `FOR SHARE` -> items `FOR UPDATE` in id order -> number sequence (last). Every T08 write follows it.

- **Completing and cancelling** lock the order row first, then all its items through `lockItems` (units, then items, id order, taken once up front so later locks find them held). Two people completing one order: the second waits on the order row, reads `COMPLETED` and gets the replayed result. Two different orders sharing a component queue on the item lock in id order, so they can't deadlock.
- **Recipe saves** (create, update, activate) take one per-company advisory lock `pg_advisory_xact_lock` (as `deleteField` does) before anything else, then the recipe row, then `lockItems` on the output and component ids. The advisory lock makes the cycle check and the "one active recipe per output" check safe: without it, one person saving "A needs B" and another saving "B needs A" would each pass the check and together make a loop. Recipe edits are rare, so a company-wide lock costs nothing. Switching `canBeProduced` off on a type, and moving an item that has a recipe to another type, take the same lock, so they can't slip between a recipe's check and its commit.
- **Creating an order** reads the recipe `FOR SHARE`, so a recipe edit can't land between reading it and copying it; it stores the recipe's `version`.
- Every posting key is per line (`PRODUCTION:<orderId>:<lineNo>`, `PRODUCTION_CANCEL:<orderId>:<lineNo>`), so a retried completion or cancel returns the same lines and posts nothing twice. A key clash with different content is `KEY_REUSED`.
- `requestKey` (`PRODUCTION_NEW:<requestId>`, `RECIPE_NEW:<requestId>`) makes a double click on Create make one record; the retry returns the first.
- Two orders taking the last unit of a component: the second waits on the item lock and is refused with `INSUFFICIENT_STOCK`.
- The shortage preview takes no locks, so it is advice; completion re-checks under the locks and is the truth.
- A deadlock, serialization failure or timeout returns `RETRY` (as T06). Nothing is half posted: the whole transaction rolls back, including the number.

## 6. Service API (AI-ready)

Every function takes `ctx` (company, user, source, agent), a Zod-checked input, and accepts `dryRun` where it writes. Results are `{ ok, data }` or `{ ok: false, error: { code, message, field?, details? } }`.

- Recipes: `createRecipe` (needs `requestId`), `updateRecipe` (needs `version`), `setRecipeActive`, `listRecipes`, `getRecipe`.
- Orders: `createOrder` (needs `requestId`), `updateOrderQuantity` (draft only), `refreshOrderFromRecipe` (draft only), `previewCompletion` (the shortage and cost view; no locks, writes nothing), `completeOrder`, `cancelOrder` (a completed order), `discardOrder` (a draft), `listOrders`, `getOrder`.
- `createOrder`, `completeOrder` and `cancelOrder` accept `dryRun`; a dry run runs the same checks without locks or writes.
- New error codes beyond the stock set: `RECIPE_CYCLE`, `RECIPE_SELF_INPUT`, `NO_ACTIVE_RECIPE`, `ORDER_NOT_DRAFT`, `ORDER_NOT_COMPLETED`, `OUTPUT_IN_USE`, `WHOLE_NUMBER_REQUIRED`, `NOT_TRACKED`, `ITEM_ARCHIVED`, `RECIPE_INACTIVE`, `RECIPE_EXISTS` (the output already has an active recipe), `NOT_PRODUCIBLE` (the item's type can't be made), `STALE`. The shared stock codes are reused where they fit.
- `authorize` in `src/backend/lib/authorize.ts` gets these rules, checked in the service so the Moppo agent has exactly its person's rights: `production.read`, `recipe.save`, `order.save`, `order.complete`, `order.discard` are open to any member; `recipe.deactivate` (deactivate and reactivate) and `order.cancel` need OWNER/ADMIN, with the refusals "Only an owner or admin can deactivate a recipe." and "Only an owner or admin can cancel a completed order." (decided, question 4). Same pattern as T07 cancel.
- Every write audits in the same transaction: recipe `CREATE`, `UPDATE`, `DEACTIVATE`, `ACTIVATE` (old and new lines); order `CREATE`, `UPDATE` (quantity or rebuild), `COMPLETE`, `CANCEL`, `DISCARD`. A dry run writes none.
- Company scoping: all four new models join `TENANT_MODELS`; every id in an input (recipe, order, item) is resolved through `db(ctx.companyId)`, so another company's id is "not found"; raw SQL carries `"companyId"` by hand; `lockItems` leaves foreign ids out, which the service turns into `ITEM_NOT_FOUND`. A foreign key alone does not stop a recipe pointing at another company's item, so the service check is the guard (tested).

## 7. Screens

Under Inventory in the sidebar (Production is already in the planned group).

1. **`/production/recipes`** - list of recipes: output item, output quantity, component count, status, last change. RecordTable, search, Active/Archived/All tabs.
2. **`/production/recipes/new` and `/production/recipes/[id]/edit`** - output item (searchable select), output quantity, a component table (item, quantity, unit shown from the item). Save disabled with an inline message until the rules pass. Circular or self-input errors show next to the line.
3. **`/production/orders`** - list of orders: number or "Draft", output item, quantity, status, date. RecordTable with Draft / Completed / Cancelled tabs.
4. **`/production/orders/new`** - pick recipe, enter order quantity. Shows the scaled components live (preview, debounced like the T06 adjust dialog).
5. **`/production/orders/[id]`** - header with number or "Draft" and status. Two sections: Components (quantity needed, on hand, short by, red when short) and Output. Buttons: `Complete order` (primary; disabled while the shortage preview shows any shortage, with the text "Short of: Wire 4 m" beside it), `Cancel order` (in the menu, confirm dialog with a reason).
6. Empty states follow the rule of the plain-text pass: short, specific, no filler.

Phone (375 wide): lists keep the name and status; the component table becomes a stacked list.

## 8. Edge cases

| Case | Behaviour |
|---|---|
| Recipe edited after an order is drafted | Draft keeps its copy. Its screen shows "Recipe changed since this order was made. Lines kept as they were." with a button to rebuild from the current recipe (draft only). |
| Recipe edited after completion | No effect on the completed order. |
| Same item as input and output | Refused on save (`RECIPE_SELF_INPUT`). |
| Zero or negative quantity | Refused on save and on the order. |
| Circular sub-assemblies (A needs B, B needs A) | Refused on save (`RECIPE_CYCLE`), naming the item that closes the loop. |
| Output item archived after a recipe exists | The recipe can't be used for new orders; an existing draft can't be completed until the item is restored. |
| Output not whole when its unit is whole (e.g. 2.5 boxes) | Refused on order quantity (`WHOLE_NUMBER_REQUIRED`). |
| Component short on completion | Whole order refused, nothing posted; the screen lists each short item. |
| Cancel a completed order whose output was already used | Refused with `OUTPUT_IN_USE` naming the item; nothing posted. |
| Recipe deactivated while a draft exists | The draft can't be completed (`RECIPE_INACTIVE`) until the recipe is reactivated; it can be discarded. |
| A component archived or switched to untracked after the draft was made | Completion refuses with the item's name (`ITEM_ARCHIVED` / `NOT_TRACKED`); cancelling a completed order still works. |
| Order quantity changed twice | Lines are always scaled from the recipe quantities, so the second result equals what a fresh order would give. |
| Two people save recipes that would close a loop together | The second waits on the recipe lock, re-checks, and is refused with `RECIPE_CYCLE`. |
| "Can be made" switched off on a type while an item of it has an active recipe | Refused; deactivate the recipe first. |
| A component with no cost price | Completion works; the order notes which components were left out of the cost. |
| Double click on Complete | One completion; the second returns the first result. |
| Order completed by a second person while the first is looking | Second person sees "Completed" with the number, not an error. |

## 9. Tests

- **Unit (`npm test`):**
  - scaling a recipe to an order quantity, with rounding rules;
  - whole-number checks on scaled components;
  - cycle detection on a set of recipes (including a long chain and a self-loop);
  - key builders (`PRODUCTION:`, `PRODUCTION_CANCEL:`);
  - Zod input rules (zero, negative, empty recipe, duplicate component).
- **Database (`npm run test:db`):**
  - complete posts consume and produce lines; on hand after = before - components + output;
  - a short component refuses the whole order and leaves no lines, no number and status unchanged;
  - a retried completion posts nothing new and returns the same result;
  - two parallel completions of one order: one posts, one replays;
  - two parallel orders for the last unit: one succeeds, one is refused;
  - cancel reverses the lines; a cancel after the output was used is refused;
  - editing a recipe does not change an existing draft or completed order;
  - `dryRun` for preview and for complete writes nothing;
  - company B can't read, complete or cancel company A's recipes or orders;
  - audit rows for create, complete, cancel, recipe change;
  - the shortage refusal lists every short item, not only the first, and equals what the preview shows;
  - two parallel recipe saves that would form a loop: one succeeds, one is refused; two parallel creates of an active recipe for one output: one succeeds, one `RECIPE_EXISTS`;
  - reactivating a recipe re-runs the cycle and one-active checks;
  - scaling: 3 pieces from a recipe of 2 give the same lines made directly or after changing the quantity twice; rounding to 3 decimals; a result that rounds to 0 is refused; a whole-number unit refuses a fraction;
  - a recipe or order with another company's item id is refused (`ITEM_NOT_FOUND`);
  - an output whose type lacks `canBeProduced` is refused (`NOT_PRODUCIBLE`); switching the flag off, or moving the item to a type without it, is refused while an active recipe exists;
  - cost: `unitCost` and `lineCost` on every line, frozen at completion, summing to `componentCost`; the output item's `costPrice` is unchanged; cancel posts the same costs;
  - cancel when the output on hand is below the order's quantity: `OUTPUT_IN_USE`, nothing posted; cancel with enough on hand works even if some was used; cancel with a component archived since still works;
  - a retried cancel replays; a cancelled order can't be completed; a deactivated recipe stops completion of its drafts;
  - `deleteItem` refuses items in a recipe or order;
  - the number is taken only on success: a refused completion leaves the sequence unchanged, and numbers have no gaps;
  - M3 on a Neon test branch that already holds items, bills and stock: it applies cleanly, existing rows are unchanged, the type update ticks only Finished good and Sub-assembly types, and `npm run test:db` and `stock:check` still pass;
  - every test ends with `checkBalances` = no mismatches.
- **Screen tests:** the shortage message shows and disables Complete; the scaled preview matches the service; the recipe form shows the cycle and self-input errors; the Recipe changed notice appears on a draft. Needs a component test setup (Vitest with jsdom or React Testing Library), which the repo does not have yet; the owner should approve adding it, or it is done with the Tester in the browser.

## 10. Tasks, in order

Each task is one commit. Schema changes wait for owner approval first.

- **B0 Approval.** Owner answers the section 0 decisions and the section 13 questions; M3 contents approved.
- **B1 Migration M3** (recipe, order and line tables; the `canBeProduced` flag on `ItemKind` with the one-off update for existing types; the CHECKs and indexes in section 3; guards on deleteItem). Write it as `prisma migrate diff` output plus the hand-added CHECKs and the one-off `UPDATE`, as M2 was. Apply it to the Neon test branch first, on a copy that already holds items, bills and stock. Do not apply it to the live database until the owner says so (section 15 has the safe order).
- **B1b Stock and item-type changes:** `REF.PRODUCTION` and `REF.PRODUCTION_CANCEL` in the stock schema; the item ledger shows the order number for production lines (as it does bill numbers); item-setup schema, service and actions carry `canBeProduced` with the switch-off guard; the items service refuses a type change that would break an active recipe. New-company presets set the flag on Finished good and Sub-assembly. Frontend adds the type-form switch and the ledger labels.
- **B2 Recipe service and actions** (validation, cycle check, lists). Unit tests.
- **B3 Order service:** create, scaled lines, draft edit, preview, complete, cancel. DB tests.
- **B4 Audit and guards:** audit rows and the deleteItem guard, with tests.
- **F1 Recipe screens** (list, new, edit). **F2 Order screens** (list, new, detail with shortage and Complete). Screen tests where the setup exists.
- **Tester:** npm test, npm run test:db, stock:check; browser run on QA recipes and orders at 1440 and 375; QA items archived afterwards and reported.
- **Security:** company isolation on every read and write, lock order, no delete path, error results with no database detail, dryRun never writes.

## 11. Acceptance

- Every test in section 9 passes, with counts and exit codes reported.
- `npm run stock:check` reports 0 mismatches on dev after the QA run.
- On hand on the item page equals the stock list and the ledger after completing and cancelling a QA order.
- Completing a short order changes nothing; the shortage shown equals the one the service refuses with.
- Each output's on hand moves by exactly the order quantity, and each component by its scaled quantity.
- Tables and screens match the rules in `UI_HANDOFF.md` at 1440 and 375, and use only the words the screens ask for.
- `npx tsc --noEmit` and `npx eslint src` exit 0.

## 12. Risks

1. **Scaling rounding.** Recipes with fractions can make component quantities that are not whole. The whole-number check stops them, but it may annoy users. Mitigation: show the scaled quantity before the order is saved.
2. **Output flag.** `canBeProduced` is on the item type (section 13, question 3). Until M3 is applied the code that reads it can't run: production code must not be pushed, and so must not deploy to the live site, before M3 is applied to the live database, because the live site and dev share one database. Section 15 sets the order.
3. **Cancel after use.** A completed order whose output was already used cannot be cancelled cleanly. The refusal is correct, but users will ask for a way round it; the answer is a reversal of the later document, not a delete.
4. **Costs are rolled onto the order, not into item cost** (decided, question 2). An item's cost price changes only through purchases, so a finished good's cost can lag its components until the next purchase.
5. **No screen test setup.** The repo has none yet; the screen tests in section 9 depend on it.

## 13. Questions for the owner (all six decided 14 Dec 2026)

Plain-word questions, each with the answer the owner approved.

1. **Scrap and wastage.** When a component is lost in making a light (broken parts, solder waste), is that stock lost, or does it go to a scrap item? **Decided (14 Dec 2026):** leave it out of V1. Use a plain stock adjustment for the loss, and add a scrap step later.
2. **Cost of a finished good.** Should a finished light's cost price be the total cost of its components when an order is completed, and should it update the item's cost price? **Decided (14 Dec 2026):** yes. Roll up the cost of the components onto the produce line and store it on the order. Do not change the item's cost price automatically. Only purchases change cost prices (T07 rule 6).
3. **Which items can be made.** Item types have no "can be produced" flag, so the system can't tell a finished good from a raw material as an output. Adding a flag `canBeProduced` on item types is a small schema change. **Decided (14 Dec 2026), confirmed again later that day:** the flag lives on the **item type** (not on each item), on for Finished good and Sub-assembly in the new-company presets, and a one-off update in M3 turns it on for those existing types. Migration M3 may be written but not applied to the live database until the owner says so.
4. **Who may cancel and change recipes.** **Decided (14 Dec 2026):** any member creates and completes orders; OWNER/ADMIN cancel completed orders and deactivate recipes, the same as cancelling a bill in T07.
5. **Recipe changes on a draft.** **Decided (14 Dec 2026):** the draft keeps its copy, with a button that rebuilds it from the current recipe.
6. **Order quantity without a recipe.** Can someone make an order with no recipe (a one-off build)? **Decided (14 Dec 2026):** no recipe-less orders in V1; a recipe is required, so the trace stays clear.

## 14. Done means

The owner can read this file and approve it, answer section 13, and the work can start at B0 without further questions.

## 15. M3 on the live database (Architect review, 14 Dec 2026)

M3 is approved to write, not to apply. When the owner says apply:

1. **Everything is additive.** Four new tables, one new `ItemKind` column, new indexes and CHECKs. No existing column changes and no data is deleted. A `NOT NULL DEFAULT false` column is a quick metadata change in current Postgres (no table rewrite), and the one-off update touches only a handful of item types.
2. **Order: test branch, then live, then push.** Apply to the Neon test branch (holding items, bills and stock) and run `npm test`, `npm run test:db`, `stock:check`. Then apply to the live database with `migrate deploy` over `DIRECT_URL` (never the pooled URL). Only then push. Old code runs fine on the new schema; new code on the old schema does not, and the live site deploys on every push.
3. **Quiet moment, short lock.** `ALTER TABLE "ItemKind"` takes a brief exclusive lock. The migration sets `lock_timeout` (for example 5 s) so it fails fast instead of queueing every request behind it, and is rerun if it times out.
4. **After the ALTER**, close idle pooled sessions on Neon (same lesson as the earlier column changes), then read items and stock on the live site.
5. **Rollback while nothing uses it:** drop the four tables and the column (a short SQL note kept beside the migration, not run). Once orders exist the way back is forward only: nothing is deleted, orders are cancelled.
6. **The one-off update:** `UPDATE "ItemKind" SET "canBeProduced" = true WHERE lower(name) IN ('finished good', 'sub-assembly')`, over all companies, inside M3. The owner is told the count and the type names. Renamed or custom types stay off until ticked.
7. **Verification after apply:** 0 rows in each new table, the update count, `prisma migrate status` clean, `stock:check` 0 mismatches.

Changes made to this plan in the Architect review (14 Dec):
1. Line tables carry `companyId`; Recipe has `requestKey`; the order stores base quantities and the recipe version (3, 4.2).
2. Scaling is exact then rounded to 3 decimals, with rules for zero, too big and whole numbers (4.2).
3. Complete lists every short item itself and takes the number last (4.2, 5).
4. Cancel uses `reversing: true` and the same costs; `OUTPUT_IN_USE` is defined by quantity on hand (4.2).
5. Cost roll-up is specified, and part cost is stored on every line (3, 4.3).
6. A company recipe lock closes the two-person loop hole; reactivation re-checks (4.1, 5).
7. Authorize rules, audit actions, company scoping and rebuild-from-recipe were added (6).
8. `canBeProduced` is on the item type, with presets, a one-off update, a type-form switch and a switch-off guard (3).
9. The number sequence docType is `PRODUCTION` (3).
10. M3 apply order, lock timeout and rollback (15).
