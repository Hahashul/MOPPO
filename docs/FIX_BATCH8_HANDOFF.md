# Fix batch 8 screens (Frontend)

- Over the credit limit: owner/admin see the amount over and can "Issue anyway" (issue dialog) or "Save anyway" (editing an issued invoice).
- "Paid now" has a payment date.
- Contact page: "Unused credit" card (Use a credit/debit note, Refund money on account) and "Set off" for a customer & supplier.
- Note and supplier-return pages: take used credit off; show what was refunded.
- Payments show refunds and set-offs; "Set-off" is a label only, not a selectable mode.

Check: `npm run check:fast`; `npx playwright test set-off payments.spec sales.spec credit-note supplier-return opening-balances role-limits visible-fixes`.
Result: 45 passed, 2 skipped, 3 runs in a row.
