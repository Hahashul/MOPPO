# Batch 12 frontend: quotations (F-039)

- New screens under /quotations: list (search, status tabs incl. Expired), new, detail, edit, print. Sidebar: Selling > Quotations.
- Print copy says "Quotation, not a tax invoice"; WhatsApp share uses buyer.contactPhone.
- "Make invoice" opens the draft invoice. Once made, the quotation is read only and links to it.
- Reuses the sales LineEditor, totals and preview; the state picker moved to sales/StateCombobox.tsx.
- Checks: check:fast pass; e2e/quotation.spec.ts 1/1. No backend files touched.
