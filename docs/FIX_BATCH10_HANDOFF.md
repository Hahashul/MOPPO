# Batch 10 frontend: part production

Built: Finish some, Finish the rest, Close order, Cancel last run; progress line, Parts and Runs cards, history lines;
Part done tab and "60 of 100" quantity; "Short by" on New order; Good and Rejected report columns; item-form cost hint.

Checks: check:fast passed. production-parts, recipe-order and cancel-order specs passed once (3 of 3).

Differences from the design:
- A shortage in Finish some shows the backend's sentence ("... short by N"), not a preview table: the dry run refuses.
- `ConfirmDialog` got an optional `initialFocus`.
