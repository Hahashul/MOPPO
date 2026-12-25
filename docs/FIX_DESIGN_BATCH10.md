# Design notes: fix batch 10, "Finish some" and progress

25 Dec 2026, against `608c1b8`. Read with `FIX_PLAN.md` and `FIX_ARCH_BATCH10.md`. Desktop only, dark and light, present parts. Numbers are examples.

## Order page

**Progress**, in the caption and as a thin bar under the title from the first run on: "60 of 100 made, 3 rejected". The bar shows good pieces only, in the primary colour, and is hidden from screen readers because the words say it.

| Order is | Chip | Buttons | Menu |
|---|---|---|---|
| Draft | Draft | "Finish some" (outline), "Complete order" (main) | Change quantity, Cancel draft |
| Part done | Part done | "Finish the rest" (outline), "Finish some" (main) | Close order, Cancel last run |
| Completed or closed | Completed | none | Cancel last run |

- "Finish the rest" opens the present Complete dialog: "This makes the last 40, none rejected."
- With only one run left, the menu says "Cancel order" and works as today.
- **Shortage:** "Complete order" and "Finish the rest" stay disabled, but "Finish some" doesn't. The alert becomes "Not enough stock to make all of it. Finish what you can, or add stock."

**Parts card, when part done:** Item, Used so far, Still needed, On hand, Short by, Cost. When finished: Item, Used, Cost.

**Runs card**, under Parts, when there is more than one run, a reject or a closed order: Run, Date, Good, Rejected, Cost, By, with the note under the row. Cancelled runs are muted. Cost is for owner and admin only.

**After closing**, an alert: "Closed at 97 of 100 on 20 Dec 2026 by *name*. Reason: …"

## Finish some

Dialog, 640px, like Complete:

1. **Good pieces**, empty and focused. Hint: "40 left to make."
2. **Rejected pieces**, optional. Hint: "Their parts are used up. Nothing is added to stock."
3. **Date** (today) and **Note** (optional).
4. After typing: "After this: 97 of 100 made, 3 rejected", then the present table with On hand before → after.
5. Owner and admin: "Cost per piece ₹41.24, rejects included. The item's cost changes from ₹40.00 to ₹41.24."

Buttons: Cancel, "Save run". Enter saves. Toast: "40 made. 60 of 100 done." When the last good piece is made: "Order PRD/2026-27/0001 completed."

## Close order and Cancel run

- **Close order:** "97 of 100 made. The last 3 won't be made. Stock doesn't change." Reason required. Buttons "Keep open", "Close order".
- **Cancel run:** title "Cancel run 2?". "This puts its parts back and takes 40 good pieces out. The order goes back to Part done." Reason, then the stock table. Owner and admin also see: "The item's cost stays at ₹41.24."

## Other screens

- **Orders list:** new tab "Part done"; Quantity reads "60 of 100 Piece" for part done and closed orders.
- **New order:** in Parts needed, "Short by 300" in red under On hand, and below the table: "2 parts are short. You can still create the order." Create stays enabled.
- **Item form, made items**, under Cost price: "Replaced by the cost of parts each time you finish production." This is where someone who types a cost with labour in it needs to see it.
- **Remove** "Item cost prices are not changed by this order." It is no longer true.
- **History:** "Run 1: 60 made, 3 rejected", "Run 2 cancelled: *reason*", "Closed at 97 of 100: *reason*".
- **Production report:** columns Good and Rejected in place of Quantity.

## States

| State | What shows |
|---|---|
| Too many good | "Only 40 left to make." |
| Both boxes 0 or empty | Save disabled; no message until a box is typed in |
| Parts short | Under the table: "Short of: LED driver 5 Piece." Save disabled |
| Only rejects | "Nothing is added to stock. The item's cost stays the same." |
| A part has no cost | Present warning, plus "The item's cost stays the same." |
| Recipe changed after the first run | No "Recipe changed" alert and no Change quantity: the recipe is fixed |
| Can't cancel the run | "Only 12 of the 40 made in this run are still in stock." |
| Someone else saved a run | "Someone else saved a run. Check what is left." Page reloads, typed numbers stay |
| Checking, not saved | Present skeleton and "Not saved. Try again." |

## To settle while building

1. **Who may close an order** isn't written. These notes assume anyone who may complete one, because closing moves no stock.
2. **Closing after rejects only** ("0 of 100 made, 3 rejected") should be allowed, or the order can never leave the list.
