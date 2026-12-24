# Design notes: fix batches 3 and 4

25 Dec 2026, against `349371f`. Read with `FIX_PLAN.md` and `FIX_ARCH_BATCH3.md`. Desktop only, dark and light. No new components or colours. Amounts and numbers below are examples.

## Where things are

| Screen | Address | Copy from |
|---|---|---|
| Return or correct | `/sales/[id]/return` | `PaymentForm`: form left, sticky summary right, live check |
| Credit & debit notes | `/notes`, `/notes/[id]`, `/notes/[id]/print`. Menu: Selling, after Sales | Sales list, view and print |
| Return to supplier | `/purchases/[id]/return` | Return or correct |
| Supplier returns | `/supplier-returns`, `/supplier-returns/[id]`, and its print. Menu: Buying, owner and admin only | Notes screens |

## Return or correct (invoice)

**Button** "Return or correct", outline, before "Cancel invoice" and in the list row menu. Owner and admin only, on issued invoices.

**Form, top to bottom**

1. **What happened?** Two choices: "Goods came back, or we charged too much" (credit note, chosen first) and "We charged too little" (debit note). Switching clears the boxes below.
2. **Items.** Every invoice line, boxes empty. A "Return everything" button fills Good with all that is left.

   | Item | Left | Good | Damaged | No goods (₹) | Credit |
   |---|---|---|---|---|---|
   | Name, price and GST % under it | 10 pcs | quantity | quantity | amount before GST | from the service |

   - Hints under the headings: Good "Back to stock", Damaged "Not put back", No goods "Price correction".
   - One line can have Good and Damaged together. It takes pieces **or** an amount, not both: filling one side disables the other.
   - Service lines have only the amount box. A line with nothing left is muted and says "All returned".
   - Debit note: the columns are Item, "Add, before GST (₹)" and Amount. Hint: "Sent extra goods? Make a new invoice for them."
   - Bill of supply: leave out "before GST".
3. **Date** (today) and **Reason** (required, 3 to 200 characters, "Shown on the note.").

**Summary card**, "This credit note": Taxable, CGST and SGST or IGST, **Total**. Then "Invoice due" as `₹5,000.00 → ₹2,000.00`, "Customer credit" when something is left over, and "Back to stock: 2 pcs". Empty: "Enter what came back to see the credit."

**Buttons:** Cancel, "Save credit note" or "Save debit note". No second dialog, because the total is already in view. After saving: open the note, toast "CN/2026-27/0001 saved."

## What changes on the invoice page

- **Items:** under Qty, muted: "3 returned".
- **Payments card:** Debit notes, Paid, Credited, Due. Leave out Debit notes and Credited when zero.
- **Payment chip, here and in the list:** nothing due and some money paid, "Paid"; nothing due and no money paid, "Credited"; some paid and some due, "Part paid"; otherwise "Unpaid".
- **New card "Credit and debit notes"**, under Payments, only when there are some: number, date, total, "Cancelled" if so.
- **Stock and History:** "Returned, good" and "Credit note CN/2026-27/0001 saved".
- **Why Edit and Cancel are missing,** in the present alert:

| Case | Owner, admin | Staff |
|---|---|---|
| GST month closed | "GST month closed on 10 Dec. Use Return or correct to change this invoice." | "GST month closed on 10 Dec. Ask an owner or admin to correct this invoice." |
| Has an active note | "This invoice has CN/2026-27/0001, so it can't be edited or cancelled. Cancel the note first." | "This invoice has CN/2026-27/0001, so it can't be edited." |
| Fully paid | Present text, plus "Or use Return or correct." | Present text |

## Notes list and detail

- **List:** tabs All, Credit notes, Debit notes; search, customer, dates. Columns: Number, Type, Customer, Invoice, Date, Total, Credit left, Status. Empty: "No credit or debit notes yet", "Open an invoice and choose Return or correct." Staff see the list, with no costs.
- **Detail:** title is the number; chips for type and status; caption "Customer · against INV/2026-27/0012". Cards: Details (with reason), Items (with condition), Totals, Credit, Stock, History. Credit shows "Used on this invoice" and "Not used yet". Until batch 8 adds the actions, show no "Use credit" button.
- **Buttons:** Print, "Cancel note" (owner, admin). The dialog is the invoice one: reason, stock effect, "The invoice goes back to what it was before this note. The number is kept."
- **Print:** the invoice layout, titled "Credit note" or "Debit note", plus "Against invoice … dated …", reason, buyer address and a signature line. Batch 7 restyles all prints together.
- **Contact page, Balance:** split "Not yet matched" in two, because the present link opens Payments, where notes don't appear. "Payments not yet matched" keeps its link; "Credit notes not used" opens the notes list for that contact.
- **Gross profit card:** add "Before returns" until batch 11.

## Return to supplier (bill)

**Button** "Return to supplier", before "Cancel bill". Same form, without "What happened?".

- **Columns:** Item, Left on bill, On hand, Send back, Amount. "Return everything" fills the smaller of the two quantities. Leave out service lines.
- **Hint:** "Goods missing after you received the bill? Enter them here too. Stock goes down the same way."
- **Fields:** Date, Reason, and "Supplier's credit note no." and "date", both optional: "Add these later if it hasn't come."
- **Summary:** Total, "You owe" before and after, "Supplier credit" when something is left over, "Out of stock". Button "Save return".

**Bill page:** same additions as the invoice, with "96 received" and "10 returned" under Qty. With a return: "This bill has SR/2026-27/0001, so it can't be cancelled. Cancel the return first."

**Receive dialog:** add "On bill" and "Received" columns, 720px wide. Received starts at the bill quantity; 0 is allowed, more than the bill is not. When something is short, show "4 short" under the box, and below the table: "4 pcs short. A supplier return of ₹1,180.00 will be made. You will owe ₹28,320.00." Toast: "Bill received. SR/2026-27/0001 made for the short goods."

**Supplier returns list:** tabs All and "Waiting for supplier credit note". Columns: Number, Supplier, Bill, Date, Total, Supplier credit note ("Waiting" or its number), Status. Lines say "Sent back" or "Short".

**Detail:** while waiting, an alert "Waiting for the supplier's credit note. This GST isn't in your GST summary yet." and the main button "Add supplier credit note". Its dialog has number and date and shows our total, to compare. If that date is in a closed month: "November is closed, so this GST counts in December."

**Print:** "Supplier return", with "Please send your credit note for these goods."

**Cancelling a short return:** "You will owe the full bill again. Stock doesn't change. If the missing goods came, add them in Stock."

## States

| State | What shows |
|---|---|
| Loading | The sales or payment skeletons; the page title shows at once |
| Checking | Spinner in the summary title, old figures dimmed, Save disabled |
| Too many | Under the box: "Only 7 left on this invoice." or "Only 4 on hand." |
| Amount too high | "Only ₹900.00 left to credit on this line." |
| Bad date | "Can't be before the invoice date, 5 Dec 2026." or "November is closed. Use a date in December." |
| After 30 November | Credit choice disabled: "The last day for a credit note on this invoice was 30 Nov 2026. Ask your accountant." Debit note still works |
| Nothing left | Credit choice disabled: "Everything on this invoice is already credited." |
| Someone else saved first | "This invoice changed. Reload to see what is left." with Reload. Typed values stay until then |
| Not saved | "Not saved. Try again." The form stays filled; trying again can't make two notes |
| Can't cancel the note | "These goods were sold again, so stock would go below zero." / "Its credit is already used on another invoice." / "The invoice would be overpaid. Take a payment off it first." |
| Staff opens a form link | Back to the invoice, or to the dashboard for a supplier return |

**Themes:** the present chips and tokens. Only "Waiting" uses the warning colour; Damaged and Short are plain text. Prints stay white in both themes.

**Keyboard:** Tab goes along a row, then to the next. Each box is named "Good, *item name*". The summary is read out when it changes. On a refused save, focus goes to the first wrong box.

## To settle while building

1. **Debit notes are amount only here.** The architect notes also count debit note quantity. No screen fills it, so leave it at 0.
2. **Cancelling a short return** isn't covered in either document. It must be possible, or a bill received short could never be cancelled. The words above assume it moves no stock.
3. **A supplier's price correction** has no screen, because D10 covers goods only.
