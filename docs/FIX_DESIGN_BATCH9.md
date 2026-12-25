# Design notes: fix batch 9, cash and bank

25 Dec 2026, against `608c1b8`. Read with `FIX_PLAN.md` and `FIX_ARCH_BATCH9.md`. Desktop only, dark and light, present parts. Amounts are examples.

**Where:** `/cash-bank`, menu entry "Cash and bank" on its own line after Selling. Owner and admin only; a staff link goes to the dashboard.

## The page

1. **Header:** caption "₹1,84,500.00 in all accounts". Buttons: "Money in or out" (main), "Transfer", and a menu with "Add account" and "Show archived".
2. **Account cards**, one per account: name, bank name with last 4 digits, balance. Click one to see its day book; the chosen card has the primary border. The first cash account is chosen on opening. Card menu: Edit, Archive.
3. **Day book** of the chosen account, so the running balance is always one account's. Filters: From, To (this month at first), "Show cancelled".

| Date | Details | Entry | In | Out | Balance |
|---|---|---|---|---|---|
| | Balance brought forward | | | | ₹20,000.00 |
| 5 Dec 2026 | Customer's name | RCT/2026-27/0001 | ₹5,000.00 | | ₹25,000.00 |
| 6 Dec 2026 | Rent, with the note under it | | | ₹8,000.00 | ₹17,000.00 |
| 6 Dec 2026 | To Bank | Transfer | | ₹10,000.00 | ₹7,000.00 |

Oldest first. Every page starts with the balance brought forward. A payment row opens the payment. Other rows have a menu with "Cancel entry" (reason required). Cancelled rows are muted and struck through, with no balance.

## Dialogs

**Money in or out:** Money out / Money in, Account, Amount, Date, Category, Note. Below: "Cash ₹17,000.00 → ₹9,000.00".
- Out: Rent, Wages, Electricity, Transport, Bank charges, Owner's money, Other. In: Owner's money, Other. "Other" needs a note.
- Hint: "Paying a supplier or getting paid by a customer? Use Payments." with a link.

**Transfer:** From, To, Amount, Date, Note. Shows both balances before and after. "To" leaves out the "From" account.

**Account:** Cash or Bank (fixed after saving), Name. For a bank: Bank name, Account number, IFSC, and the switch "Print on invoices". If another account has it: "This replaces *name* on your invoices."

**Opening balance**, in the account dialog: Amount and "At the start of" (date). Hint: "Count what was there before that day's first entry." When it applies: "12 earlier entries will stop counting."

## Payments

- **Payment form, "Paid now" and refunds:** after Mode, a box "Received in" or "Paid from". Changing Mode picks the usual account again: cash for Cash, bank for the rest. Everyone sees names only.
- **Payment page:** a row "Received in: Bank", and the menu item "Change account" (owner, admin): "Only the account changes. The amount and invoices stay the same."
- **Set-off:** no box; the page says "No money moved".

## Invoice and dashboard

- **Invoice:** "Bank details": company name, bank, account number, IFSC. Nothing shows until a bank account has "Print on invoices" on.
- **Dashboard card "Cash and bank":** total, then "Cash ₹17,000 · Bank ₹1,67,500", as of today. Opens the page. Place it in the lower row; the owner then has three cards there, so each takes a third.

## States

| State | What shows |
|---|---|
| No opening balance | On the card: "Opening balance not entered" and an "Enter balance" link. The total says "Opening balances missing" |
| No entries in these dates | The brought forward line, then "No money moved in these dates." |
| Date before the opening date | "Not counted, it is before the opening balance." It still saves |
| Balance below zero | Balance in red. In a dialog: "Cash goes below zero. Check for a missing entry." It still saves |
| Payments with no account | Alert "3 payments have no account" with "Show them": a list of links, each fixed with "Change account" |
| Last cash or bank account | Archive disabled: "Keep at least one cash account." (or bank) |
| Loading, not saved, changed by someone else | The present skeleton and messages |

**Colour:** In and Out are plain text. Only a balance below zero is red, and it keeps its minus sign.

## To settle while building

1. **Overdraft:** many factories run one. Let a bank's opening balance be negative: "Overdrawn? Type a minus, like -50000." Neither document says so.
2. **"3 payments have no account"** needs a list from the backend; Payments has no such filter.
