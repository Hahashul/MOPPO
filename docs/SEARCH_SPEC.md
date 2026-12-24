# Global search

Before V1 launch. Desktop, light and dark. One box in the top bar finds a contact, item, invoice, bill or payment by name or number, and opens it.

**Not in this version:** reports, recipes, production orders, archived records, recent searches, commands, typo matching.

---

## Backend

One read action in a new module, `src/backend/modules/search/`.

**Input:** `q`, trimmed, 2 to 100 characters. Fewer than 2 returns no groups. `companyId` comes from the session, never from the input.

**Output:** the groups in this fixed order, and only those with a match.

```ts
type SearchResult = {
  groups: {
    type: "contact" | "item" | "sale" | "purchase" | "payment";
    more: boolean; // there are matches beyond the rows sent
    rows: {
      id: string;
      title: string;        // name, or document number; "Draft" when it has none
      detail: string | null; // see the table
      date: string | null;  // YYYY-MM-DD, documents only
      amount: string | null; // decimal text, documents only
      status: string | null; // documents only; the list needs it to open a draft bill's form
    }[];
  }[];
};
```

| Group | Looks in | `detail` | Order |
|---|---|---|---|
| Contacts | Same fields as the Contacts list: name, code, phone, email. Active only | Customer, Supplier or both | Name A to Z |
| Items | Same as the Items list: name, SKU, HSN. Active only | SKU | Name A to Z |
| Invoices | Same as the Sales list: number, customer name | Customer name | Newest first |
| Bills | Same as the Purchases list: number, bill no., supplier name | Supplier name, bill no. | Newest first |
| Payments | Same as the Payments list: number, contact name, reference | Contact name | Newest first |

- **At most 5 rows a group.** Read 6 to know `more`. No totals are counted.
- Matching is "contains, ignoring case", with the existing `containsText`. Reuse each list's own search condition so "See all" shows the same records.
- **Roles.** Check each group with the rule its list uses (`sale.read`, `purchase.read`, `payment.read`; contacts and items are open to any member). Leave out a group the person can't open, and don't say it was left out. Today staff can open all five. When T12 changes a rule, search follows without a change here.
- Never send a cost price, tax ID, phone or email. A match on a phone number shows the contact's name only.
- Fails as one: an error in any group returns the usual retry error, not half a result.
- No migration. If it feels slow on the largest test company, report the time before adding an index.

**Tests:** another company's records never appear. A role without `purchase.read` gets no Bills group. `%` and `_` are plain characters. The sixth match sets `more`.

---

## Frontend

### The box

- Top bar, left of the account menu. It looks like an input: search icon, "Search", and "Ctrl K" at the right in `text-xs text-muted-foreground`. Outline style, `h-9 w-64`.
- It is a button that opens a dialog. One dialog is less to build and test than a list hanging from the bar, and it leaves the breadcrumb its space.
- Ctrl+K opens it from any page, and Cmd+K on a Mac. Not while another dialog is open.

### The dialog

- Existing `Dialog`, `sm:max-w-xl`, placed near the top (`top-24`, no vertical centring) so it doesn't jump as results change. The list scrolls inside at `max-h-96`.
- Existing `Combobox` parts: `ComboboxGroup`, `ComboboxLabel`, `ComboboxItem`. No new library.
- Input placeholder: "Name or number".

```text
┌──────────────────────────────────────────────────────┐
│ 🔍 example                                            │
├──────────────────────────────────────────────────────┤
│ Contacts                                             │
│   Example Traders                          Customer  │
│ Invoices                                             │
│   INV/2026-27/0012   Example Traders                 │
│                      12 Dec 2026   ₹11,800.00        │
│   Draft              Example Traders                 │
│                      14 Dec 2026   ₹2,360.00         │
│   See all invoices for "example"                     │
└──────────────────────────────────────────────────────┘
```

*Made-up data.*

- Title in `font-medium`; detail and date in `text-muted-foreground`; amount right-aligned with `tabular-nums`. Same date and money format as the lists.
- A status chip only for Draft and Cancelled. Other states add nothing here.
- **Every row is a real link**, so Ctrl+click opens a new tab and the "Saving. Please wait a moment." guard still works. Use the address the list row uses: `/contacts/[id]`, `/items/[id]`, `/sales/[id]`, `billHref`, `/payments/[id]`.
- "See all …" shows only when `more` is true. It opens that list with `?q=`.

### Keyboard

| Key | Does |
|---|---|
| Up, Down | Moves through rows and "See all" links, across groups |
| Enter | Opens the highlighted row. The first row is highlighted when results arrive |
| Esc | Closes, and focus returns to where it was |

Closing clears the text.

### States

| State | Shows |
|---|---|
| Nothing or 1 character typed | "Find a contact, item, invoice, bill or payment." |
| First search running | "Searching…" |
| Next search running | The old results stay, at 50% opacity. Enter does nothing until the new ones arrive, so it can't open the wrong record |
| No match | `Nothing found for "example". Archived records are not searched.` |
| Failed | "Search didn't work. Check your connection and try again." and a "Try again" button |

- Wait 300 ms after typing stops, as the pickers do. Drop an answer that belongs to older text.
- `SearchCombobox` turns a failed request into an empty list. Don't copy that here: "Nothing found" would be false.
- Screen readers hear the number of results or the message above (`aria-live="polite"`).

### Light and dark

Existing tokens only: `popover` for the dialog, `muted` for the highlighted row, `border` for the lines. The highlight must be visible in both themes. No shadow or colour of its own.

---

## Done when

1. Ctrl+K, part of a customer's name, Enter opens that customer. No mouse.
2. Part of an invoice number finds the invoice. The supplier's own bill number finds the bill.
3. "See all" opens the list with the same text and the same records.
4. Staff see only groups they can open.
5. With the network off, the dialog says search failed, not that nothing was found.
6. It reads well in light and dark on desktop.
