# Batch 6: architect notes (GST reports)

Read with `FIX_PLAN.md`. Where the two differ, follow this file. Checked against the code at `2f4bb3e`. Nothing here has been built or tested yet.

## Where the plan is wrong

1. **The GST summary is only half done.** `gstMonths` already takes off supplier returns. The sales half still reads only `Sale`, so credit and debit notes are missing and tax payable is wrong today. Add them by `Note.date`: credit minus, debit plus. Notes with supply type `NONE` go in the bill of supply column. Update the `BASIS.gst` text too.
2. **A blank HSN can't be fixed on an issued invoice.** Editing compares lines without HSN, so correcting the item and saving the invoice gives "Nothing has changed". Use the HSN frozen on the line; if it is blank, use the item's HSN today and mark the row "from the item". If both are blank or too short, list it under "needs fixing" with a link to the item. Don't change issued invoices.
3. **"Needs fixing" lines must still be counted.** Leave them out and HSN will never equal the summary. They get their own row, "No HSN".
4. **Lines have no unit link, only the unit's name.** Find the code by that name, ignoring case. If the unit was renamed, use the item's present unit. No code: "needs fixing".
5. **First and last number are not enough.** The invoice prefix can change mid-year and dates can go back. Group by everything before the last `/`, sort by the number itself, and show how many numbers between first and last belong to another month.

## Table

`Unit.gstCode` (text, optional), editable in unit settings. Fill known names, ignoring case, and set the same codes in `item-setup/defaults.ts` for new companies: Piece/Pcs PCS, Nos NOS, Set SET, Box BOX, Metre MTR, Roll ROL, Kilogram/Kg KGS, Dozen DOZ. Litre and Sheet stay blank until checked against the official list. No other table. "Turnover above ₹5 crore" goes in `Company.settings`, default no: 4 HSN digits, or 6 if yes.

## One source for every part

One query, `gstLines(company, month)`: lines of issued invoices plus lines of active sales notes, credit lines negative. Each line carries document, class, state, supply type, HSN, unit code, rate, quantity, taxable value and taxes. Every money table and the sales half of the summary add up this one source.

- **Class** comes from what is frozen on the document, never from the contact today. Has a buyer GSTIN: B2B. No GSTIN, inter-state, invoice total with tax **above** ₹1,00,000: large B2C. The rest: small B2C, grouped by state and rate.
- **A note takes the class of its invoice**, so a ₹500 credit on a large B2C invoice is still listed singly. Notes on B2B and large B2C invoices are listed singly; small B2C notes are netted.
- **Quantity:** a price-only note line (`NO_GOODS`) changes value, not quantity. Damaged goods do count.
- **Negative rows are correct** when a note is for an earlier month's invoice. Show them, never cut to zero.
- **Bill of supply** stays apart from taxable sales. 0% taxable lines stay in taxable sales.

**Documents issued** is separate, because it counts cancelled documents and the money tables don't. Include invoices, credit notes and debit notes that have a number, by document date. Discarded drafts have none, so they stay out. Supplier returns, receipts and payments are not in it.

Supplier returns still waiting for the supplier's credit note are not counted. Show how many there are.

## Access and screen

`report.full` for the page and each CSV: owner and admin only. Use the existing `Def` pattern. One calendar month at a time. If the month is still open, say "This month is still open and can change."

## Tests that matter

Hand-worked month: intra-state, inter-state, registered, exactly ₹1,00,000 and one paisa over, bill of supply, blank HSN, cancelled invoice, price-only note, and a note for last month's invoice. HSN total = B2B + B2C + bill of supply = GST summary, for value and each tax. A contact given a GSTIN later does not move old invoices. A prefix changed mid-month gives two series.

## To confirm with the accountant

The ₹1 lakh limit (from August 2024) comes from secondary sources. Also ask: does our supplier return belong in the documents list, and is filling a blank HSN from the item acceptable?
