# Accountant checklist

**Gate: no real customer uses Moppo until the accountant has answered every question here.** The owner asks; the answers are written in this file. A "No" becomes a change to Moppo before launch. Nothing below is tax advice: it says what Moppo does and asks if that is right.

Status: open, 24 Dec 2026. Accountant's name and date of answers: ____

## Editing and cancelling invoices

| # | Question | Yes / No | Note |
|---|---|---|---|
| 1 | Before the month's GST return is filed, may an issued invoice be edited, keeping its number, with a reason and a full history? | | |
| 2 | After the month's GST return is filed, may an issued invoice still be edited? (Moppo does not know when a return is filed, so it does not stop this today.) | | |
| 3 | After the month's GST return is filed, may an issued invoice still be cancelled? (Same: not stopped today.) | | |
| 4 | If 2 or 3 is "No": should Moppo lock a month once the owner marks it as filed? | | |
| 5 | Paid-invoice lock. Our default: "any payment applied to an invoice, partial or full, blocks archive, delete and cancel; editing is blocked only when the invoice is fully paid; removing payments lifts the lock." Is this right? | | |
| 6 | When a payment is taken off only to correct an invoice, is it fine to put the same payment back on the corrected invoice? | | |

## Credit notes

| # | Question | Yes / No | Note |
|---|---|---|---|
| 7 | Moppo has no credit or debit notes yet. Can the business start without them? | | |
| 8 | Must goods returned after the invoice always go through a credit note, not a cancelled invoice? | | |
| 9 | Must a price or tax correction after filing always go through a credit or debit note? | | |

## HSN codes

| # | Question | Yes / No | Note |
|---|---|---|---|
| 10 | Must every invoice line show an HSN code for this business? (Today Moppo issues an invoice with a blank HSN and shows no warning.) If yes, write how many digits. | | |
| 11 | Should Moppo refuse to issue an invoice with a blank HSN code? | | |

## GST rates

| # | Question | Yes / No | Note |
|---|---|---|---|
| 12 | Invoice lines accept only these rates: 0, 0.25, 3, 5, 12, 18 and 28 percent. Is this the full and current list? (Rates reportedly changed in September 2025; we have not verified this.) If no, write the correct list and the date it applies from. | | |
| 13 | Must older invoices keep the rate they were issued with after a rate change? | | |

## Invoice numbers

| # | Question | Yes / No | Note |
|---|---|---|---|
| 14 | Is the format `INV/2026-27/0001` fine (prefix, financial year, number, restarting each 1 April)? | | |
| 15 | We read GST Rule 46 as at most 16 characters, unique within a financial year. Is that right? (So the prefix is capped at 3 characters. Number 10,000 in one year would still make 17.) | | |
| 16 | Is it fine that a cancelled invoice keeps its number, and the number is never used again? | | |

## Due date and overdue

| # | Question | Yes / No | Note |
|---|---|---|---|
| 17 | Is it fine that the due date on an invoice is optional? | | |
| 18 | With no due date, we call an invoice overdue when it is unpaid 30 days after the invoice date. Is that a sensible default? | | |

## Also open from earlier plans

| # | Question | Yes / No | Note |
|---|---|---|---|
| 19 | Is the buyer's state enough to choose CGST and SGST or IGST, with the buyer's GSTIN optional? | | |
| 20 | Is it fine to leave the invoice total exact to the paisa, with no round-off? | | |
| 21 | Is the bill of supply (for Composition and Not registered businesses) worded correctly? Show the printed page. | | |
| 22 | Are the two purchase points in `T07_PLAN.md` section 14 (a) and (b) right: rounding GST per line, and GST in stock cost by registration type? | | |
| 23 | Are the months and the input tax split in the GST summary report right? (`T11_PLAN.md`, risk 1) | | |
| 24 | Is it right to keep extra money "on account", and to enter a bounced cheque as a cancelled payment? (`T10_PLAN.md`, risk 1) | | |

## From the fix plan (planned, not built yet)

Sources and defaults are in `FIX_PLAN.md`.

| # | Question | Yes / No | Note |
|---|---|---|---|
| 25 | We plan to lock an invoice after the 10th of the next month, or sooner once the owner marks the month as filed. After that only a credit or debit note changes it. Is that right, also if the business files quarterly? Should received bills be locked the same way? | | |
| 26 | Is 18% the right rate today for each LED product sold: bulbs (HSN 8539), fittings and panels (9405), drivers and parts? Please write the rate beside each. (Online sources disagree on bulbs.) | | |
| 27 | When a registered customer returns goods, must we get proof that they reversed their input tax before we reduce our GST? If yes, what proof? | | |
| 28 | Goods sent back or received short: is it right that the supplier issues the GST credit note, and our own document only claims the money until it arrives? Is it right to reduce our input tax in the month of the supplier's credit note? | | |
| 29 | Which document should travel with goods going back to a supplier: a delivery challan, or something else? | | |
| 30 | Inside Maharashtra, is an e-way bill still not needed up to ₹1,00,000, tax included? | | |
| 31 | Is it fine to value made goods at material cost only (no labour or electricity), with the cost of rejected pieces carried by the good ones? | | |
| 32 | Is the business outside e-invoicing, also after the changes reported for 1 January 2027? | | |
| 33 | Is input tax to be reversed on goods that are scrapped, lost or given as free samples? (Moppo does not do this.) | | |
