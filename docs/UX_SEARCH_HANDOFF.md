# UX fixes and search box: handoff (branch ux-fixes)

On top of `motion`, includes branch `search` (Backend). Local commits only, no migration, no new package.

## Done
- Every "Before launch" item of UX_AUDIT.md: links between records, customer page (invoices, payments, statement), list columns, page titles, not found, way back to a list, wording.
- Top bar search box (SEARCH_SPEC.md), Ctrl+K / Cmd+K: `components/moppo/global-search.tsx`.
- Chart warning "width(-1) and height(-1)": `components/ui/chart.tsx`. It was only the first draw of every chart; also on main.

## Tests
- Types and lint pass.
- `search.spec.ts` (3 tests) and `ux-links.spec.ts` (3 tests) passed once, before the chart fix.
- Not run: the other browser specs (lists, reports and stock history changed), unit and db tests after the merge. They wait for the one full check at the end.
