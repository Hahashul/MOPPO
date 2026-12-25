# Design notes: fix batch 7, one print layout

25 Dec 2026, against `608c1b8`. Read with `FIX_PLAN.md`. Desktop only. Amounts and numbers are examples.

**One component** replaces `PrintInvoice` and `PrintNote`. Quotation, purchase order and challan reuse it later. The paper stays white with dark text in both themes; only the buttons above it follow the theme.

## The page, top to bottom

A4 portrait, 12mm margins, the present text sizes and table.

1. **Left:** company name, GSTIN, address, phone, email. **Right:** title, copy name, number, date, due date, "Against invoice …" on notes. A bill of supply's composition line moves up here, under the title.
2. **Two columns:** "Bill to" (name, address, phone, GSTIN, state with code) and "Deliver to" (only when different). Below: "Place of supply: Gujarat (24)" and "Reverse charge: No".
3. **Items:** present columns. The heading row repeats on every page and a row never splits.
4. **Left:** "Amount in words: Rupees five thousand nine hundred only". **Right:** totals, then the money lines.
5. **Left:** bank details. **Right:** "For *company*", space to sign, "Authorised signatory".
6. Note or reason, then the company footer.

Blocks 4 and 5 stay together on one page. An empty block leaves no heading and no gap.

**Money lines (invoice only):** "Paid" when nothing is due after payments. Otherwise Received, Credited and **Amount due**, each only when above zero. Under them: "As of 25 Dec 2026", because a later print can differ.

**Bank details:** hidden until batch 9 fills them.

## What each document uses

| Document | Title | Party | Different from the invoice |
|---|---|---|---|
| Invoice | Tax invoice / Bill of supply | Bill to | |
| Credit or debit note | Credit note / Debit note | To | Reason; no money lines or bank |
| Supplier return | Supplier return | To | Reason, "Please send your credit note for these goods."; no money lines or bank |
| Quotation | Quotation, not a tax invoice | To | "Valid until"; no money lines |
| Purchase order | Purchase order | Supplier | "Expected by"; no money lines or bank |
| Challan | Delivery challan | Deliver to | Purpose, vehicle; prices can be hidden; no money lines or bank |

Cancelled papers keep the present stamp. Drafts still can't be printed.

## Buttons above the paper

Back, then "Copies", "Share on WhatsApp" (outline) and "Print or save as PDF" (main).

- **Copies**, invoice and challan only: three checkboxes, first one ticked. Invoice: Original for recipient, Duplicate for transporter, Triplicate for supplier. An invoice with only services has two: Original for recipient, Duplicate for supplier. Each ticked copy shows below the last and starts a new page. Nothing ticked: Print is disabled, "Choose a copy."
- **Page title** is the document number, so the PDF gets a useful name.

## Share on WhatsApp

On the print page of an invoice or note, and on the statement. Opens a new tab. Hint beside it: "Save the PDF first, then attach it in WhatsApp." Hidden without a valid mobile number, and on cancelled papers.

- **Invoice:** "Hello *customer*, invoice INV/2026-27/0012 dated 5 Dec 2026 from *company*. Total ₹5,900.00, due ₹2,900.00 by 4 Jan 2027." When paid: "Total ₹5,900.00, paid. Thank you."
- **Note:** "…credit note CN/2026-27/0001 dated 20 Dec 2026 for ₹1,180.00, against invoice INV/2026-27/0012."
- **Statement:** "…your statement up to 25 Dec 2026. Balance due ₹12,400.00."

## Invoice form

- Under Customer, muted: the address that will print. With none: "No address saved." and an "Edit contact" link in a new tab.
- Switch "Deliver to another address", off. On: address, city, PIN, state.
- **Warnings; they never block:** "This customer has a GSTIN but no address. Add it before you issue." / "Invoices of ₹50,000 or more need the customer's address, even without a GSTIN."

## States

| State | What shows |
|---|---|
| Invoice from before this batch | "Address not saved on this invoice" in place of the address |
| Company has no address or phone | Line left out on paper; above it, not printed: "Your address is missing. Add it in Settings, Company." (link for owner and admin only) |
| Long invoice | Items run on; totals, words and signature move together |

## To settle while building

1. **Reverse charge "Yes" should not be offered yet.** The buyer then pays the GST, so the total must leave it out, and the plan doesn't cover that. Print "No" and add no switch until the accountant answers.
2. **Delivery in another state** can change CGST + SGST to IGST. Until the accountant confirms, place of supply stays the customer's state. If the delivery state differs, warn: "Delivery is in another state. Check the GST with your accountant."
