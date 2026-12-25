# Fix batch 7: invoice and print (screens)

## Done
- One print component (`src/frontend/features/print/`) for invoices, credit and debit notes and supplier returns. It replaces `PrintInvoice` and `PrintNote`. Quotations, purchase orders and challans can reuse it: build a `Paper` in `paper.ts`.
- Buyer address and phone, "Deliver to", place of supply, reverse charge, amount in words, bank details when `SaleView.bank` has them, money lines, signature block.
- Copies tick boxes (two for service-only invoices), document number as page title, A4 portrait.
- WhatsApp link on the invoice, note and statement. It only opens wa.me; nothing is sent.
- Invoice form: saved address under the customer, "Deliver to another address", warnings. Warnings also show on the invoice page.

## Choices to check
- "Your address is missing" shows only when both the street and the city are blank.
- The statement's WhatsApp message shows 0 as the balance due when the closing balance is negative.
- A phone number counts only if it is an Indian mobile. Some city landlines (for example 079...) can look like a mobile, because a leading 0 is also a normal mobile prefix.
- Supplier returns have no WhatsApp link: the design gives no message for them.

## Tests
- `src/frontend/features/print/text.test.ts`, `e2e/invoice-print.spec.ts`.
- `reports.spec.ts` passes alone (3 runs) but fails its GST summary tie by ₹50 when `credit-note.spec.ts` ran earlier in the same company. Likely the summary counts notes and the sales register does not; not changed here.
