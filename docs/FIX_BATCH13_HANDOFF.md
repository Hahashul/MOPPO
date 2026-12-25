# Fix batch 13, frontend: purchase orders

- New screens: `/purchase-orders` (list with a Late tab), new, edit, view (ordered, received, left, bills) and print. Owner and admin only.
- "Make bill" opens the draft bill; its bill number is blank until typed. Lists and headings say "No bill no. yet" or leave it out.
- Item page shows "On order" with links to the orders (owner and admin only).
- `SupplyTypeField` is now shared by the bill and order forms; `usePreview` takes an error type.
- Checks: `check:fast` passed; `e2e/purchase-order.spec.ts` passed once. The first run failed because the spec did not wait for the cancel to finish; fixed in the spec.
- Not checked: dark mode by eye.
