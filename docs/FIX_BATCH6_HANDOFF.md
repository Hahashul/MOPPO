# Fix batch 6 screens (Frontend)

- New: `/reports/accountant` ("For your accountant", owner/admin): month picker (default last month), summary, needs fixing, B2B and large B2C, other B2C, HSN, documents issued, a CSV per part.
- Company settings: "Turnover above ₹5 crore". Unit settings: optional GST unit code.
- `reports.spec.ts` and `reports-charts.spec.ts` now answer batch 5's "already counted?" question.
- Note: `e2e/seed.ts` gives the QA company a GSTIN the company form refuses; `gst-reports.spec.ts` enters a valid sample one.

Check: `npm run check:fast`; `npx playwright test gst-reports reports.spec reports-charts role-limits visible-fixes`.
Result: 3 runs, gst-reports, role-limits and visible-fixes green each time; the two report specs then fixed and green once (7 passed, 1 skipped).
