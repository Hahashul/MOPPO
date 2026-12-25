# Fix batch 14, frontend: delivery challan and e-way bill

- New screens: `/challans` list, new, edit, view and print (three marked copies; "Hide prices" button, `?prices=0`).
- Record return takes the total that has come back so far on each line. Make invoice shows on "invoice later" only.
- `EwayBillCard` on invoice, credit/debit note and challan; the saved number prints on those papers.
- Settings: "E-way bill limit in your state" (blank uses the usual limit).
- Items that are not sold show in the challan picker; on "invoice later" the service refuses them on the line.
- Checks: `check:fast` passed; `e2e/challan.spec.ts` passed once.
- Not checked: make-invoice path, settings field, e-way card on invoice and note, and dark mode, by test or by eye.
