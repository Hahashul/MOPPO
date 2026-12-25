# Fix batch 9 frontend: cash and bank

Built: `/cash-bank` (accounts, day book, money in/out, transfer, account dialog, cancel entry),
account box on payment form, Paid now and refunds, Change account, `?noAccount=1` list, dashboard card.

Checks: check:fast passed; one clean run of cash-bank, payments, set-off, dashboard, sales, invoice-print
(38 passed, 2 skipped). Screenshots: OpenBot Shared/batch9-shots.

Open or different from the design:
- "Show cancelled" is not built: `dayBookAction` returns active rows only (Backend).
- The "goes to X" balances in the entry dialogs are a display-only sum in the browser (no dry run exists).
- Dashboard card lists each account by name instead of summing Cash and Bank in the browser.
- "Enter balance" and the opening-missing text show when any account in use has no opening balance.
- The seeded e2e company has no default Cash and Bank accounts; cash-bank.spec adds them.
- Invoice bank details were already printed in batch 7.
