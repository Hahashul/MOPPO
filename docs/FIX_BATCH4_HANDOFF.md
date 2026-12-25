# Fix batch 4 screens (Frontend)

- New: `/purchases/[id]/return`, `/supplier-returns`, `/supplier-returns/[id]` and its print page (Buying menu, owner/admin).
- Receive dialog takes the received quantity per line and shows the short-goods return before saving.
- Bill page shows received/returned quantities, its supplier returns, credited amount, and why it can't be cancelled.
- Stock ledger `SR/` numbers link to the supplier return.
- `NoteButtons.tsx` (cancel dialog) and `PrintNote.tsx` are now shared by notes and supplier returns.

Check: `npm run check:fast`; `npx playwright test supplier-return purchase-stock credit-note payments.spec role-limits opening-stock visible-fixes`.
