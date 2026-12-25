# Batch 10: architect notes (production in parts, rejects, cost)

Read with `FIX_PLAN.md`. Where the two differ, follow this file. Checked against the code at `2f4bb3e`. Nothing here has been built or tested yet.

## Where the plan is wrong

1. **The present cancel breaks with two runs.** It finds stock lines by order and reads the line number from the key, so run 2 would replace run 1. It also stops if the count of stock lines differs from the order's lines. Cancel must pick one run's stock lines and accept fewer lines than the order has.
2. **Cancelled orders need a run too.** The plan converts only completed orders. An order completed and later cancelled also moved stock, so give it one cancelled run.
3. **"Done" is not defined.** With 40 + 57 good and 3 rejected, is an order of 100 finished? Decision: **no**. It shows "97 of 100 made, 3 rejected". It finishes at 100 good, or by "Close order" with a reason.
4. **Rounding each run alone drifts.** Three runs of a third don't add up to the whole. See "Materials".
5. **Other screens read orders, not runs.** The production report counts only `COMPLETED` orders at their full ordered quantity: a short order would be overstated and a part-done one missing. Move it to active runs (good, rejected, cost, by run date). Dashboard "orders to finish" must include `PART_DONE`.

## Tables

- **First migration, alone:** add `PART_DONE` to `ProductionStatus`. Postgres can't use a new value in the transaction that adds it.
- **Second migration, `ProductionRun`:** `runNo` (unique per order, never reused), `goodQuantity`, `rejectedQuantity`, both ≥ 0 and together above 0, `materialCost`, date, note, request key (unique per company), status, who and when. Add `closeReason` and `closedAt` to the order, and extend the check so `PART_DONE` needs a number.
- **Convert** every order that has a number: run 1, good = order quantity, rejected 0, cost and date (India time) from the order, cancelled if the order is.
- **No run-lines table.** The stock ledger already holds each run's materials, quantities and costs.
- Add to `TENANT_MODELS`, and to `company/wipe.ts` before orders.

**Stock keys:** run 1 keeps `PRODUCTION:<order>:<line>`, and later runs add `:<runNo>`. The same for `PRODUCTION_CANCEL`. Old orders then cancel with no data change. `refId` stays the order id, because the stock history links by it.

## Materials

For each part: what the recipe needs for **all** good + rejected pieces so far, minus what active runs already used. For whole-number units, round the running total up. The total then matches the recipe however it is split. A part that comes to 0 in a run gets no stock line. The recipe is frozen at the first run: no quantity edit, refresh or discard after that. Check that the recipe is active at the first run only.

## Rules

- **`completeOrder` stays** as "make all that is left, none rejected" on top of the same run code, so existing callers and specs keep working.
- **Making more good pieces than ordered is refused.** Rejects are limited only by stock.
- **Number:** taken at the first run, last in the transaction. Later runs keep it.
- **Two taps:** each run needs a request key and the order version. The same key returns the first result.
- **Run date:** not in the future. It is for the report; the stock ledger keeps its real posting time.
- **Order cost** = sum of active runs, all-reject runs included.
- **Cancel run:** owner or admin, last active run only, refused if its good pieces are already used or sold. The order goes back to `PART_DONE`, also if it was closed or complete. If no active run is left, the order becomes `CANCELLED`, exactly as today. `cancelOrder` works only when one active run is left; otherwise it says "Cancel the last run first."

**Locks:** unchanged: order, recipe, units and items by id, number last. The cost update comes after `lockItems`.

## Cost

Unit cost = run's material cost ÷ good pieces: 4 decimals on the stock line, 2 on the item. Write the item's cost with a history row, as receiving a bill does. Leave it alone when any material has no cost, when nothing good was made, or when it rounds to 0.00.

Tell the owner three things. A cost typed by hand on a made item (for example with labour) is **replaced** at the next run. Cancelling a run does **not** put the old cost back, the same as bills today. Stock value will rise once made items have a cost.

## Tests that matter

The plan's tests, plus: a recipe that doesn't divide evenly, over three runs, uses the same total as one run; a whole-number part used in a fraction; cancel run 2, then run 3 gets new keys; cancel an order completed before the migration; close short, then cancel its last run; double tap; all-reject run; report quantities for a short order; staff see no costs.
