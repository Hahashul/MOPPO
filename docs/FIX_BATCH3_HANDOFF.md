# Fix batch 3 handoff: credit and debit note screens

Backend `f81ba9b`, design `FIX_DESIGN_BATCH3.md` (note parts only; supplier returns are batch 4).

## Screens
- `/sales/[id]/return`: return or correct an invoice (owner, admin), live check, one request id per form.
- `/notes`, `/notes/[id]`, `/notes/[id]/print`. Menu: Selling, after Sales.
- Invoice page and list: "Return or correct", returned quantities, debit notes and credit in the Payments card, notes card, the reason Edit and Cancel are missing.
- Contact balance: "Credit notes not used" apart from unmatched payments.
- Gross profit card says "Before returns" until batch 11.

## Changed behaviour
- A fully paid invoice's chip now reads "Paid" (or "Credited"). Bills still read "Paid in full". `e2e/payments.spec.ts` updated.
- `useDryRun` is now generic, shared by payments and notes.

## Checks
- `npm run check:fast`
- `npx playwright test credit-note sales.spec payments.spec visible-fixes role-limits dashboard.spec`, run in a clean worktree so unfinished backend work in the shared folder doesn't affect it.
