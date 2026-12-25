# Fix batch 15 handoff (frontend)

Design: `FIX_DESIGN_BATCH15.md`. No backend or schema change.

## Done
- `/stock/count` (button on Stock), review dialog, stock moved while counting handled per row.
- One date box (`components/moppo/date-box.tsx`, parsing in `date-parse.ts` with unit test) on every full date.
- Leave warning: `hooks/use-leave-guard.ts`, on the page forms, Opening stock, Old balances and Stock count.
- Enter saves in Change quantity; new items start at GST 18%; recipe search greys out unusable items with the reason; unit hint.

## Checked
`check:fast` pass. One clean run each: `stock-count`, `report-periods`, `set-off`, `opening-balances`.
`report-periods` failed first because it read the old date input value; the spec was updated.

## Not checked
- The other e2e specs after the date box change (batch 16 runs all).
- Dark mode. Calendar button popup, Alt+Down. Recipe greyed rows, Enter in Change quantity, leave warning outside Stock count.
- Leave warning does not catch the browser Back button, and small dialogs have none.
