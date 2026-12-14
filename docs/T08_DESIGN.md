# T08 Production: screen spec

Designer, 14 Dec 2026. Built from `docs/T08_PLAN.md` with the six answers approved on 14 Dec. Frontend builds from this file. It follows `docs/UI_HANDOFF.md` (tokens, O1–O12, shared components, rules a coder must follow). Where this file differs from an earlier section, this file wins for the production screens, and section 12 lists the amendments to `UI_HANDOFF.md`. Nothing is built yet.

## 0. Choices made here

| # | Choice | Why |
|---|---|---|
| 1 | The recipe form's Save stays enabled and shows field errors, as the house rule says. The plan asked for a disabled Save. | One rule for every form. Say so if the owner wants the disabled version. |
| 2 | Words for a shopkeeper: "Parts" (components), "Item made" (output), "Add order", "Archive" (not "Deactivate"). | Plain words, as in the copy pass. "Output" and "BOM" stay in code only. |
| 3 | Production has its own pages reached from Inventory: Orders and Recipes, with two tabs at the top of both lists. | One sidebar entry, two lists that people switch between. |
| 4 | "Complete order" opens a dialog with before and after stock, like the purchase receive dialog. | Completing takes stock out; people should see it first. |
| 5 | Order statuses in tabs: All · Draft · Completed · Cancelled (the plan listed three; All is the default, as on purchases). | Matches the purchases list. |
| 6 | Owner approved "canBeProduced on Item". The plan text puts it on item types. This file puts the switch in the item type dialog (section 8). | Per type, so a new finished-good type is ready at once. Architect to confirm the wording. |
| 7 | The order page shows cost per part. This needs the cost stored on each part line, not only on the output line. | Otherwise the shop cannot see what a finished light cost after completion. Architect to confirm (section 12). |

## 1. Navigation and breadcrumbs

**Sidebar (O12 update).** Inventory: Items (`/items`), Stock (`/stock`), Production (`/production/orders`; the "Coming soon" state goes once built). Production's icon is `Factory`.

**Breadcrumbs (add to O2).** The home icon comes first on every page except `/dashboard`. Phone form after "→".

| Route | Desktop text | Phone text |
|---|---|---|
| `/production/orders` | Inventory › Production › Orders | Production › Orders |
| `/production/orders/new` | Inventory › Production › Orders › Add order | Orders › Add order |
| `/production/orders/[id]` | Inventory › Production › Orders › {number, or "Draft"} | Orders › {same} |
| `/production/recipes` | Inventory › Production › Recipes | Production › Recipes |
| `/production/recipes/new` | Inventory › Production › Recipes › Add recipe | Recipes › Add recipe |
| `/production/recipes/[id]/edit` | Inventory › Production › Recipes › {item made} › Edit | {item made} › Edit |

"Production" is plain text, not a link, because it is not a page. The tabs on the list pages do the switching.

**Tabs.** A `Tabs` bar under the page header on both list pages: "Orders" and "Recipes". Each tab is a link; the current one has `aria-current="page"`. The tabs are absent on form and order pages (the breadcrumb does the way back).

## 2. Recipes list (`/production/recipes`)

- Header: title "Production"; description "Recipes list the parts that go into each item you make." Tabs (section 1). Primary "Add recipe" (`Plus`).
- Toolbar (O4, `ListToolbar`): search `Input` "Search item made" (`w-full sm:w-72`); status `Tabs` "Active · Archived · All" (default Active); sort `Select` "Name A–Z" (default), "Name Z–A", "Newest", "Oldest"; right end: count "3 recipes", "Clear filters" when set.
- `RecordTable` (O3):

| Column | Content | Align |
|---|---|---|
| Item made | Name (first column, 14/500); the SKU under it in `text-xs text-muted-foreground`. Archived shown only under "All": "Archived" muted in the cell. | left |
| Makes | "100 pcs" (quantity and unit) | right, `tabular-nums` |
| Parts | Count, e.g. "4" | right |
| Changed | "12 Dec 2026" (muted) | left |

- Row opens the edit page. Row ⋯ menu: "Edit" (any member); "Archive" or "Restore" (OWNER and ADMIN only; the item is hidden for STAFF).
- Empty (no recipes at all): title "No recipes yet", line "A recipe lists the parts that go into one item you make.", button "Add recipe" (primary; the header primary hides).
- Filtered empty: "No recipes match these filters." + "Clear filters" (`outline`).
- Loading: 5 `Skeleton` rows (O8). Error: the shell's error screen.

## 3. Recipe form (`/production/recipes/new`, `/production/recipes/[id]/edit`)

Layout O6: cards left, sticky "Summary" card right (`top-20`); below `lg` the summary sits under the parts card.

- Title "Add recipe", or "Edit recipe" with the item made as the description. An archived recipe shows the caption "This recipe is archived."
- Edit page caption under the title: "Changes apply to new orders. Orders already made keep their own parts."

**Card "Item made".**
- "Item made" (`Combobox`, required, autofocus on new). Lists active items whose type is marked as made (section 8). Caption: "Only items whose type can be made are listed." With none: "No item types can be made yet. Mark one in Item types and units." with a link there.
- "Quantity made" (`Input` number, step any, minimum above 0, `tabular-nums`) with the unit as muted text after the value ("100 pcs"). Caption: "How much one run of this recipe makes."
- "Notes (optional)" (`Textarea`, up to 500 characters).

**Card "Parts".** Table (`md` and up); below `md`, stacked blocks (section 10).
- Columns: "#" (muted), "Part" (`Combobox`: active items whose type can be in a recipe and that track stock; name with SKU muted), "Quantity" (number with the part's unit after the value, muted), "Remove" (`Trash2` `ghost` `icon-sm`, "Remove part").
- A new recipe starts with one empty part line. "Add part" (`outline` `sm`, `Plus`) under the table focuses the new Part field.
- Service items and archived items are not offered. An item already listed in another line is refused on save.

**Card "Summary" (sticky on the right).** Plain text, as the user types: "Makes 100 pcs of LED bulb 12W." then "From:" and one line per part, "2,000 pcs Diffuser" (quantity and name). Empty: "Add the parts to see the summary."

**Footer** (O6): "Cancel" (`ghost`, back to `/production/recipes`), "Save recipe" (`default`, pending "Saving…"). On edit, "Archive recipe" (`outline`, OWNER and ADMIN only) sits left of the footer and opens the archive dialog (section 7).

**Field errors** (under the field, `text-xs text-destructive`, focus moves to the first):
- Item made empty: "Choose the item this recipe makes."
- Item made already has an active recipe: "{item} already has an active recipe. Archive that one first, or edit it." with "Open it" (link).
- Item made is archived: "This item is archived. Restore it in Items to use it."
- Quantity made empty or not above 0: "Enter a quantity above 0."
- Quantity not whole for a whole-number unit: "{unit name} can't be fractions. Enter a whole number." (e.g. "Pieces can't be fractions.")
- No part: "Add at least one part."
- Part empty on a line: "Choose a part, or remove the line."
- Part quantity empty or not above 0: "Enter a quantity above 0."
- Part is the item made: "{item} can't be a part of its own recipe."
- Same part twice: "{item} is listed twice. Merge the two lines into one."
- Loop through other recipes: "{item} needs {made item}, which already needs {item} in its recipe. Remove one of these parts." (names the item that closes the loop; line error under that part).
- Part archived or not tracking stock: "This item doesn't track stock, so it can't be a part."

**Concurrent change (`STALE`).** Same pattern as Company: the form keeps what was typed; an `Alert` above the footer, title "This recipe changed", text "Someone else saved this recipe while you were editing. Reload to see it. Your edits here will be lost.", button "Reload recipe" (`outline`). Save is disabled until reloaded.

**Leaving with changes.** Cancel or a link away with unsaved edits asks "Leave without saving?" with "Keep editing" (`outline`, initial focus) and "Leave" (`destructive`), as on purchases.

**Saving.** Toast "Recipe saved." (edit) or "Recipe added." (new), then back to the list. Refusal from the service shows at the field if it names one, otherwise as a toast "Couldn't save. Check your connection and try again." when the connection dropped.

## 4. Orders list (`/production/orders`)

- Header: title "Production"; description "Orders make items from their recipe and take the parts out of stock." Tabs (section 1). Primary "Add order" (`Plus`).
- Toolbar: search "Search item or number" (`w-full sm:w-72`); status `Tabs` "All · Draft · Completed · Cancelled" (default All); sort `Select` "Newest" (default), "Oldest"; count "12 orders", "Clear filters".
- `RecordTable`:

| Column | Content | Align |
|---|---|---|
| Item made | Name; under it "Recipe: {recipe name}" in `text-xs text-muted-foreground` | left |
| Number | "PRD/2026-27/0001", or "—" for a draft | left |
| Quantity | "100 pcs" | right |
| Status | Chip (outline Badge, O3 exception from purchases): "Draft" `text-foreground`, "Completed" `text-success`, "Cancelled" `text-muted-foreground` | left |
| Date | Completed date, or created date for a draft ("12 Dec 2026") | left |

- Row opens the order page, for drafts too. Row ⋯ menu: "Open" is the row itself; no other actions in the list.
- Empty (no orders at all): title "No orders yet", line "Start an order from a recipe. Nothing leaves stock until you complete it.", button "Add order".
- Filtered empty: "No orders match these filters." + "Clear filters".
- Loading and errors: as recipes.

## 5. Add order (`/production/orders/new`)

Layout O6: left card, sticky right card "Parts needed".

**Card "Order".**
- "Recipe" (`Combobox`, required, autofocus). Active recipes only; each option reads "LED bulb 12W" with "Makes 100 pcs" muted at the right. With none: "No recipes yet. Add a recipe first." with a link to `/production/recipes/new`.
- "Quantity to make" (number, step any, `tabular-nums`) with the item made's unit after the value. Caption: "The parts are worked out from this quantity."
- Whole-number rule: if a part's scaled quantity is not whole for its unit, the line error reads "Set the quantity so {part} needs whole {unit}." (e.g. "Set the quantity so Wire needs whole metres.") The field is not shown as invalid; the summary card marks the part.

**Card "Parts needed" (sticky right; below `lg` it sits under the order card).** A live preview, debounced as the T06 adjust dialog: table "Part", "Needed" (scaled quantity with unit), "On hand" (now, right, `tabular-nums`). Caption: "Stock is taken when the order is completed, not now." While it loads: skeleton rows. Empty until a recipe and quantity are set: "Choose a recipe and a quantity to see the parts."

**Footer:** "Cancel" (`ghost`), "Create order" (`default`, pending "Creating…"; double click makes one order). Toast "Order created as a draft." then the order page.

## 6. Order page (`/production/orders/[id]`)

Layout O5 (view) with the header actions below.

```
Title: PRD/2026-27/0001  [Completed]                 [Cancel order ⋯]
Desc:  LED bulb 12W · 100 pcs · Recipe: LED bulb 12W

┌ Parts ─────────────────────────────┐ ┌ Item made ─────────┐
│ Item        Needed  On hand  Short │ │ LED bulb 12W       │
│ Wire         20 m     14 m    6 m  │ │ 100 pcs            │
│ Cap         100 pcs  500 pcs   —   │ │ Cost per pc ₹38.40 │
│ Total cost of parts      ₹3,840.00 │ └────────────────────┘
└────────────────────────────────────┘ ┌ History ───────────┐
                                       │ Draft created      │
                                       │ Completed as …     │
                                       └────────────────────┘
```

**Header actions by status.**

| Status | Primary | Menu (⋯) |
|---|---|---|
| Draft | "Complete order" (`default`), with the shortage text beside it (below) | "Change quantity" (opens the dialog, section 7); "Cancel draft" (any member) |
| Completed | none | "Cancel order" (OWNER and ADMIN only) |
| Cancelled | none | none |

**Shortage (draft only).** While any part is short, "Complete order" is disabled, `aria-describedby` points at a line beside it: "Short of: Wire 4 m, Cap 20 pcs". An `Alert` above the cards: title "Not enough stock to complete", text "Nothing is taken until every part is in stock. Add stock or change the quantity." Links: "Go to stock" (`/stock`). Each short part's row goes red in "Short by" with the figure.

**Recipe changed (draft only).** An `Alert` (default style, `Info` icon): "Recipe changed since this order was made. Lines kept as they were." with "Rebuild from recipe" (`outline`). Rebuild replaces the lines from the current recipe and shows toast "Order rebuilt from the current recipe." The alert closes after it.

**Card "Parts".** A read-only table.
- Draft columns: Item (name, SKU under it), Needed, On hand, Short by (red when above 0, else "—"), Cost (estimate at current cost prices, `₹`).
- Completed and cancelled columns: Item, Used (the quantity taken), Cost (the cost stored on the order at completion; not recalculated later).
- Footer row "Total cost of parts" with the sum, `tabular-nums`. Caption under the table: "Item cost prices are not changed by this order."
- Item names link to `/items/[id]`; "On hand" and "Short by" on a draft link to `/stock/[itemId]` (name only, so the table stays readable).

**Card "Item made".** The output item name (link to `/items/[id]`), quantity made, and cost: "Cost per pc ₹38.40" (the total part cost divided by quantity, 2 decimals). Draft: "Cost per pc: estimate at current cost prices."

**Card "History".** Like the bill history: "Draft created", "Completed as PRD/2026-27/0001", "Cancelled: {reason}", each with "{user} · relative time" (exact time on hover). Empty: "No changes yet."

**Cancelled order.** An `Alert` at the top: for a completed order "Cancelled on 12 Dec 2026 by {name}. Reason: {reason}. Its parts were put back into stock." For a draft "Cancelled draft. It never got a number and changed no stock."

**Stock card on completed orders** is not added: the History card and the item links cover it. Stock lines are visible on each item's ledger.

## 7. Dialogs

**Complete order** (`max-w-[640px]`, like the receive dialog).
- Title "Complete this order?". Body (muted): "This takes the parts out of stock and puts {qty} {unit} of {item} in. The order gets its PRD number now."
- Table (scrolls past about 8 rows): "Item", "On hand" (before → after; the made item shows "0 → 100 pcs"), from the service's dry run. While loading: skeleton rows and "Complete order" disabled.
- Buttons: "Cancel" (`outline`, initial focus), "Complete order" (`default`).
- Refusal (`INSUFFICIENT_STOCK`): `role="alert"` above the buttons, "Not enough {item}: {qty} {unit} short. Nothing was taken." (one line per short part). The dialog stays open; the button stays disabled.
- Archived made item: "{item} is archived. Restore it in Items to complete this order."
- Dropped connection: toast "Couldn't complete the order. Check your connection and try again. If it went through, the order shows as Completed when you reload." (the retry is safe).
- Success: toast "Order PRD/2026-27/0001 completed." and the order page, now completed.
- Double click: one completion. Someone else completed it first: the page shows the number and "Completed" on reload, with no error.

**Change quantity** (draft only; `max-w-[640px]`). Title "Change quantity". "Quantity to make" (the Order card field, section 5) and the same live "Parts needed" table. Buttons "Cancel" (`outline`) and "Save quantity" (`default`). Toast "Quantity saved." Refusal for a whole-number part shows under the field, as section 5.

**Cancel draft** (`ConfirmDialog`, `max-w-[420px]`). Title "Cancel this draft?". Body: "It stays in the list as Cancelled. It never got a number and changed no stock." Buttons "Keep draft" (`outline`, initial focus), "Cancel draft" (`destructive`). Toast "Draft cancelled." Back to the list.

**Cancel order** (completed; `ConfirmDialog`, `max-w-[480px]`, OWNER and ADMIN only). Title "Cancel order PRD/2026-27/0001?". Body: "This puts the parts back and takes the finished item out. The order stays in the list as Cancelled and can't be edited." "Reason" (`Textarea`, required, 3 to 200 characters; caption "Shown on the order."). Below it the dry-run table "Item / On hand (before → after)". Buttons "Keep order" (`outline`, initial focus) and "Cancel order" (`destructive`, disabled until the reason is valid).
- Output already used: the dialog opens with `role="alert"`: "Can't cancel: only 60 of the 100 pcs of LED bulb 12W from this order are still in stock." The confirm button is disabled.
- Success: toast "Order PRD/2026-27/0001 cancelled."

**Archive recipe** (`ConfirmDialog`, OWNER and ADMIN only). Title "Archive this recipe?". Body: "Orders already made keep their parts. You can't use this recipe for new orders until you restore it." Buttons "Keep recipe" (`outline`, initial focus) and "Archive" (`default`). Toast "Recipe archived." A recipe with open drafts still archives; the drafts keep their copy.

## 8. Item types and units (amendment to O-section "Item types and units")

- Item types dialog: the toggle "Can be in a recipe (BOM)" is renamed **"Can be a part in a recipe"**; a new `Switch` **"Can be made"** (caption "Items of this type can be the item a recipe makes."). Five toggles in this order: Tracks stock, Can be bought, Can be sold, Can be a part in a recipe, Can be made. New types default "Can be made" on for finished good and sub-assembly, off for the others.
- Item types table: a column "Made in recipes" (Check or "—") next to "Used in recipes".
- Delete refusal for a type used by a recipe or order line: the existing "Delete is refused" wording, with "This type is used in recipes or production orders. Archive it instead."

## 9. States

| State | Where | Copy and behaviour |
|---|---|---|
| Empty | Recipes, orders | Sections 2 and 4 |
| No item made / no recipe | Recipe form, Add order | Sections 3 and 5 |
| Loading | Lists | 5 `Skeleton` rows (O8). Forms: skeleton cards (`h-9` fields). Order page: header and cards as skeletons. |
| Preview loading | Add order, Change quantity, Complete dialog | Skeleton rows; the confirm button disabled |
| Shortage | Order page, Complete | Section 6 |
| Refused on save | Forms | Field text under the field; toast only when the connection dropped |
| Stale | Recipe form, draft order | "This recipe changed" / "This order changed" `Alert` with Reload; Save disabled until reload |
| Not found or other company | Any page | Not-found page |
| Error | Any page | Shell error screen (no detail shown) |
| Dropped connection | Any save or complete | Toast "Couldn't save. Check your connection and try again." (complete: section 7 wording) |

## 10. Phone (375px)

- **Lists** (recipes, orders): name and status (orders: quantity too) stay on screen. Columns "Number", "Changed" and "Date" hide below `sm`; the first column is sticky (O3). Rows keep 48px height.
- **Recipe form and Add order**: one column. The Parts table becomes stacked blocks, one per line: "Part" (full width), then "Quantity" with its unit, then "Remove" (44px target). The Summary and "Parts needed" cards sit under the form.
- **Order page**: cards stack in the order Parts, Item made, History. The Parts table scrolls sideways with the Item column sticky; the footer "Total cost of parts" stays in view as the last row.
- **Complete dialog** on phone: the before and after table scrolls sideways; buttons side by side at the end.
- **Actions**: "Complete order" is full width at the bottom of the order page header block, not sticky. Controls 44px high on touch (O1 touch rule).

## 11. Copy table (words the screens use)

| Ask | Screen says |
|---|---|
| A recipe's parts | "Parts" (never "components" or "BOM") |
| The item a recipe makes | "Item made" |
| A quantity | "Quantity made", "Quantity to make" |
| An order's number before completion | "—" in the number column; "Draft" in the status chip |
| Completion | "Complete order" / "Completed" |
| Stock taken back | "Cancelled. Its parts were put back into stock." |

Errors name the item and the quantity short: "Not enough Wire: 4 m short. Nothing was taken." No "Invalid", "Error occurred" or "Something went wrong" on these screens.

## 12. Frontend handoff

**Files.** `src/app/(app)/production/orders/` (`page.tsx`, `new/page.tsx`, `[id]/page.tsx`), `src/app/(app)/production/recipes/` (`page.tsx`, `new/page.tsx`, `[id]/edit/page.tsx`), `src/frontend/features/production/` (`RecipesList`, `RecipeForm`, `OrdersList`, `AddOrderForm`, `OrderView`, `CompleteOrderDialog`, `CancelOrderDialog`, `ChangeQuantityDialog`, `PartsTable`). Each page uses `requireSession()`; archive and cancel rules use the role from the session, not from the page.

**Shared pieces.** `RecordTable`, `ListToolbar`, `ConfirmDialog`, `PageHeader`, `EmptyState`, `FormField`, `DetailList`, `Badge` (outline) for status, `Tabs`, `Combobox`, `Table`, `Alert`, `Skeleton`, `Textarea`, `Input` (`type="number"`).

**Service calls** (`src/backend`, through the T08 actions): `listRecipes`, `getRecipe`, `createRecipe`, `updateRecipe`, `setRecipeActive`; `listOrders`, `getOrder`, `createOrder`, `updateOrderQuantity`, `previewCompletion` (dry run, used by the Complete dialog, the shortage line and the Parts needed table), `completeOrder`, `cancelOrder` (dry run first, as bill cancel does), and a rebuild call for "Rebuild from recipe" (**Backend to add**: a `rebuildOrderFromRecipe` or `updateOrderQuantity` with `refreshFromRecipe: true`; route through LAL).

**Data the screens need from the service (Architect to confirm):**
- Per part on a draft and a completed order: needed, on hand, short by, cost (estimate or stored).
- Per part line on a completed order: the unit cost stored at completion (decision 7).
- A preview for Add order that returns the scaled parts without writing.

**Formats.** Money `₹` en-IN with two decimals, `tabular-nums`. Quantities show up to 3 decimals, trailing zeros dropped ("2.5 m", "100 pcs"). Dates "12 Dec 2026". Cost per pc to 2 decimals.

**UI_HANDOFF amendments (to apply with the build).**
- O2 breadcrumbs: add the six rows in section 1.
- O12: Production row href `/production/orders`; remove "soon" when built.
- Item types dialog and table: section 8.
- O11: no change.

## 13. Checks (run at 1440 and 375)

1. Recipes list: tabs, search, sort and "Archive" hidden for STAFF; archived recipes show only under All.
2. A recipe with a self-part, a duplicate, a zero quantity and a loop each shows its message and does not save.
3. A second active recipe for an item made is refused with "Open it".
4. Add order with a whole-number part scaled to 2.5 shows the whole-number line error; the Parts needed table shows scaled quantities that match the service.
5. Draft with a short part: "Complete order" disabled, shortage text beside it, Alert shown.
6. Complete: dialog shows before and after; refusal names the short part and keeps the dialog open; success shows the number and "Completed".
7. Double click on Complete makes one completion.
8. Cancel order as STAFF: no menu item. As OWNER after the output was used: refusal in the dialog, button disabled.
9. Recipe edited while a draft exists: the draft keeps its parts; the "Recipe changed" Alert appears; Rebuild updates the lines.
10. Phone: no horizontal scroll on forms; the Parts table stacks; lists keep name and status.
11. Keyboard: Tab order follows the visual order; "Remove part" reachable; dialogs take focus on the safe button.
12. Empty, loading, stale and error states render as in section 9.

`npx tsc --noEmit` and `npx eslint src` are the Frontend's checks, not this spec's.
