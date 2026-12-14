# T08 Production - build plan

Planner, 14 Dec 2026. Plan only; nothing is built until the owner approves it. Any schema change (migration M3, section 3) runs only after the owner approves its exact contents.

Binding: `PROJECT_BRIEF.md` (T08: recipes and orders through the ledger; D2: no batch tracking, trace is recipe plus order), `ARCHITECTURE.md` (sections 1 tenancy, 4 "services are the API", 5 audit, 6 stock ledger and lock order, 7 conventions). Model: `T06_PLAN.md` (stock) and `T07_PLAN.md` (documents, numbers, cancel by reversal, locking).

## 0. Decisions (approved by the owner, 14 Dec 2026)

All six recommendations in section 13 were approved as written there.

| # | Decision | Why |
|---|---|---|
| 1 | A recipe turns a set of component items into one output item. In V1 each output item has one active recipe at a time. Changing it replaces the recipe; past orders keep their own copy. | Keeps the screens simple. Versions can come later. |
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
| `outputItemId` → Item (Restrict) | The item must have `canBeProduced` on (decided, section 13, question 3). |
| `outputQuantity` | Decimal(14,3), > 0, whole when the output's unit says so. The recipe makes this much output. |
| `isActive` | Soft delete. At most one active recipe per output item (enforced in the service, under the output item's lock). |
| `notes?` | Up to 500 characters. |
| `version` | +1 on every change. |
| `createdById`, `createdAt`, `updatedAt` | |

**`RecipeLine`** (cascade from Recipe)

| Field | Note |
|---|---|
| `lineNo` | 1..n, unique per recipe. |
| `componentItemId` → Item (Restrict) | Its item type must have `canBeInBom` on (raw material, component, sub-assembly). |
| `quantity` | Decimal(14,3), > 0, whole when the component's unit says so. |

**`ProductionOrder`**

| Field | Note |
|---|---|
| `status` | `DRAFT` \| `COMPLETED` \| `CANCELLED`. |
| `number` | Set on completion, `PRD/2026-27/0001`; null before. Unique per company. |
| `recipeId` → Recipe (Restrict) | Kept for the link; the lines below are what counts. |
| `outputItemId`, `outputItemName`, `outputUnitName` | Snapshots, frozen when the order is created. |
| `quantity` | Decimal(14,3), > 0. How much output this order makes. |
| `requestKey` | `PRODUCTION_NEW:<requestId>`, unique per company, so a double click creates one order. |
| `completedAt`, `completedById`, `cancelledAt`, `cancelledById`, `cancelReason?` | |
| `version` | +1 on every change. |
| `createdById`, `source`, `agentId`, `createdAt`, `updatedAt` | `source` and `agentId` as in T06. |

**`ProductionOrderLine`** (cascade from ProductionOrder)

| Field | Note |
|---|---|
| `lineNo` | Unique per order. |
| `role` | `CONSUME` (a component) or `PRODUCE` (the output, one line). |
| `itemId` → Item (Restrict), `itemName`, `unitName` | Snapshots. |
| `quantity` | Decimal(14,3). Components are the recipe quantity scaled to the order quantity (section 4.2). |
| `unitCost?` | Decimal(14,4), only on the produce line, if question 2 is answered "roll up". |

**`NumberSequence`**: `docType` `PRD`, shared with T07 and T09 (already in M2).

**Guards added to existing code:**
- `deleteItem` refuses an item used in any recipe line or production order line (FK Restrict is the backup).
- Both give a friendly message. They ship with M3.
- `TENANT_MODELS` gains `Recipe`, `RecipeLine`, `ProductionOrder`, `ProductionOrderLine`.

## 4. Rules

### 4.1 Recipes

- Output item: must exist in this company, be active, and have `canBeProduced` on (question 3).
- Component items: must exist, be active, have an item type with `canBeInBom` on, and track stock (`tracksStock` on). Services or items that don't track stock are refused.
- The output item may not appear as a component of its own recipe (same item as input and output: refused).
- Circular sub-assemblies: on save, walk the graph of recipes from each component. If the output item is reached again, refuse with a message naming the item that closes the loop.
- Zero or negative quantities: refused. A component listed twice: refused (merge it into one line).
- A recipe with no component lines: refused.
- Deactivating a recipe does not affect existing orders. Deactivated recipes can't be used for new orders.
- Name checks are case-insensitive, as in other modules.

### 4.2 Orders

- **Create (draft).** Pick a recipe and an order quantity. The service copies the recipe's lines, scaled: `component quantity = recipe quantity x order quantity / recipe output quantity`. Each scaled quantity must be whole when its component's unit says so; otherwise refuse with `WHOLE_NUMBER_REQUIRED` and the item's name ("Set the order quantity so Wire needs whole metres"). The produce line is the output at the order quantity.
- **Draft edit.** Any member can change the order quantity while the order is a draft. The lines are rebuilt from the recipe copy at that moment (the recipe as it was when the order was created, not the current recipe). Changing the recipe does not touch the draft.
- **Shortage preview.** A dry run of completion. It returns, per component: on hand, needed, and short by. It writes nothing. The screen shows it before Complete is enabled.
- **Complete.** One transaction, in this order:
  1. Lock every item in the order, in id order (`lockItems`, the T06 lock order: units `FOR SHARE`, then items `FOR UPDATE`).
  2. Check the order is still a draft (or replayed; see section 5).
  3. Post every CONSUME line as an OUT movement and the PRODUCE line as an IN movement, through `postMovements`, with `refType` `PRODUCTION` and idempotency keys `PRODUCTION:<orderId>:<lineNo>`. A component short of stock refuses the whole order with `INSUFFICIENT_STOCK`, naming each short item.
  4. Assign the number `PRD/…` and set `COMPLETED`, `completedAt`, `completedById`.
  5. Write one audit row, action `COMPLETE`.
- **Cancel a completed order.** Post the reverse of each line (`PRODUCTION_CANCEL:<orderId>:<lineNo>`). The output is taken back out, so cancelling is refused if the output has already been used in a later order, sold or adjusted below zero; the message says which item is short. Set `CANCELLED`, `cancelledAt`, `cancelledById`, reason required (3 to 200 characters). Write one audit row, action `CANCEL`.
- **Cancel a draft.** Set `CANCELLED`. No stock moves and no number is used.
- Nothing is deleted. A draft that is no longer wanted is cancelled.

### 4.3 Money

- Stock moves at quantity only in V1. Costs are rolled up only if question 2 is answered yes.
- Money uses `src/backend/lib/money.ts` for anything shown; never float.

## 5. Concurrency and idempotency

- Completing an order locks the order row first, then its items (lock order: order, then items in id order, then units FOR SHARE is taken in `lockItems`). Two people completing the same order: the second waits, then reads `COMPLETED` and gets the replayed result, not a second posting.
- Every posting key is per line (`PRODUCTION:<orderId>:<lineNo>`), so a retried completion returns the same lines and posts nothing twice.
- `requestKey` makes a double click on "Create order" create one order.
- Two orders taking the last unit of a component: the second waits on the item lock and is refused with `INSUFFICIENT_STOCK`.
- A deadlock, serialization failure or timeout returns `RETRY` (as T06).

## 6. Service API (AI-ready)

Every function takes `ctx` (company, user, source, agent), a Zod-checked input, and accepts `dryRun` where it writes. Results are `{ ok, data }` or `{ ok: false, error: { code, message, field?, details? } }`.

- Recipes: `createRecipe`, `updateRecipe`, `setRecipeActive`, `listRecipes`, `getRecipe`.
- Orders: `createOrder`, `updateOrderQuantity` (draft only), `previewCompletion` (dry run, the shortage view), `completeOrder`, `cancelOrder`, `listOrders`, `getOrder`.
- New error codes beyond the stock set: `RECIPE_CYCLE`, `RECIPE_SELF_INPUT`, `NO_ACTIVE_RECIPE`, `ORDER_NOT_DRAFT`, `ORDER_NOT_COMPLETED`, `OUTPUT_IN_USE`, `WHOLE_NUMBER_REQUIRED`, `NOT_TRACKED`, `ITEM_ARCHIVED`. The shared stock codes are reused where they fit.
- `authorize` in `src/backend/lib/authorize.ts`: any member creates recipes, orders, and completes orders; cancelling a completed order and deactivating a recipe need OWNER/ADMIN (question 4 can change this). Same pattern as T07 cancel.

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
  - every test ends with `checkBalances` = no mismatches.
- **Screen tests:** the shortage message shows and disables Complete; the scaled preview matches the service; the recipe form shows the cycle and self-input errors; the Recipe changed notice appears on a draft. Needs a component test setup (Vitest with jsdom or React Testing Library), which the repo does not have yet; the owner should approve adding it, or it is done with the Tester in the browser.

## 10. Tasks, in order

Each task is one commit. Schema changes wait for owner approval first.

- **B0 Approval.** Owner answers the section 0 decisions and the section 13 questions; M3 contents approved.
- **B1 Migration M3** (recipe, order and line tables; the `canBeProduced` flag on Item; NumberSequence reuse; guards on deleteItem). Write it and test it on a Neon branch first. Do not apply it to the live database until the owner says so.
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
2. **Output flag.** The `canBeProduced` flag is decided (section 13, question 3). Until M3 is applied, outputs can't be checked by flag, so the service must not allow a production order to be created on the live database.
3. **Cancel after use.** A completed order whose output was already used cannot be cancelled cleanly. The refusal is correct, but users will ask for a way round it; the answer is a reversal of the later document, not a delete.
4. **Costs are rolled onto the order, not into item cost** (decided, question 2). An item's cost price changes only through purchases, so a finished good's cost can lag its components until the next purchase.
5. **No screen test setup.** The repo has none yet; the screen tests in section 9 depend on it.

## 13. Questions for the owner (all six decided 14 Dec 2026)

Plain-word questions, each with the answer the owner approved.

1. **Scrap and wastage.** When a component is lost in making a light (broken parts, solder waste), is that stock lost, or does it go to a scrap item? **Decided (14 Dec 2026):** leave it out of V1. Use a plain stock adjustment for the loss, and add a scrap step later.
2. **Cost of a finished good.** Should a finished light's cost price be the total cost of its components when an order is completed, and should it update the item's cost price? **Decided (14 Dec 2026):** yes. Roll up the cost of the components onto the produce line and store it on the order. Do not change the item's cost price automatically. Only purchases change cost prices (T07 rule 6).
3. **Which items can be made.** Item types have no "can be produced" flag, so the system can't tell a finished good from a raw material as an output. Adding a flag `canBeProduced` on item types is a small schema change. **Decided (14 Dec 2026):** add a `canBeProduced` flag on Item, default on for finished good and sub-assembly, so renaming a type doesn't break production. Migration M3 may be written but not applied to the live database until the owner says so.
4. **Who may cancel and change recipes.** **Decided (14 Dec 2026):** any member creates and completes orders; OWNER/ADMIN cancel completed orders and deactivate recipes, the same as cancelling a bill in T07.
5. **Recipe changes on a draft.** **Decided (14 Dec 2026):** the draft keeps its copy, with a button that rebuilds it from the current recipe.
6. **Order quantity without a recipe.** Can someone make an order with no recipe (a one-off build)? **Decided (14 Dec 2026):** no recipe-less orders in V1; a recipe is required, so the trace stays clear.

## 14. Done means

The owner can read this file and approve it, answer section 13, and the work can start at B0 without further questions.
