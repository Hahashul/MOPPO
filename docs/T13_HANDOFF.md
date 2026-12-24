# T13 Dashboard: handoff (branch t13, not pushed)

## Done
- Contract: `src/backend/modules/dashboard/schema.ts` (types) and `cards.ts` (16 cards, roles, `cardsFor`).
- Screens in `src/frontend/features/dashboard/` on **sample figures** (`sample.ts`, banner on the page). `?sample=new` shows the new-company page.

## Waits on Backend
1. `getDashboard` action and loaders returning `Dashboard`. Then in `dashboard/page.tsx` call it, delete `sample.ts` and the banner, and wrap the body in `<Suspense>` with `DashboardSkeleton`.
2. Range and comparison dates, percentages, days late and the headline pieces come from the server (`sample.ts` only imitates them).
3. List filters `due=overdue`, `due=week`, `mine=1`, and `from`/`to` on sales and payments. Their chips on the sales and purchase lists are not built yet.
4. Gross profit needs the cost saved on invoices.

## Not checked
- No DB or e2e test ran. Owner, Admin and Staff pages were viewed in screenshots (dark, owner also light); motion, hints, hover and the date picker were not exercised.
- `check:fast` (types, lint, unit) passed.

## Known limits
- Figures roll when they change, not on first arrival.
- `loading.tsx` always shows the owner's Money skeleton for owners.

## Colours
- Chart tokens `--chart-1..4` in `globals.css` = sales violet, collected teal, customers blue, stock amber; meaning picked through `features/reports/chart-colors.ts`.
- `main` (Reports layout fixes) is merged into t13. The "Customer groups & pricing" menu row is removed from `nav.ts`.
