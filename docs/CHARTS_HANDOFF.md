# Charts: handoff (branch charts)

On top of `ux-fixes`, includes branch `chart-data` (Backend). Local commits only, no migration, no new package.

## Done
- Lines in place of columns: dashboard Sales and collections (fill under Sales only), Sales by month, Bills by month, one item's stock in hand at month end (In and Out stay in the table). Straight lines, "so far" on the current month.
- Gross profit card: small trend line, a gap where no invoice has a cost (`dashboard/ProfitTrend.tsx`).
- Low stock, card and report: small on-hand bar (`components/moppo/stock-meter.tsx`).

## Tests
- Types and lint pass.
- Written, not run: `e2e/charts.spec.ts`, the updated `e2e/reports-charts.spec.ts`. They wait for the one full check at the end.
- Not done yet: screenshots and a look at the charts in a browser.
