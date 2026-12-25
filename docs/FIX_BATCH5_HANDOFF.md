# Fix batch 5 screens (Frontend)

- Receive dialog asks, per line with an opening stock date, whether the item is already counted; new bills use save-and-receive (nothing is saved until confirmed).
- New: `/contacts/old-balances` (entry table), "Old balances" card on the contact page (add, edit, cancel), owner/admin only.
- Old balances show in payments, settle lines, dashboard chase/overdue cards, and a count note on sales and bill lists.

Check: `npm run check:fast`; `npx playwright test opening-balances purchase-stock payments.spec opening-stock role-limits supplier-return visible-fixes dashboard.spec`.
