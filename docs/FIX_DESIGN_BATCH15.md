# Design notes: fix batch 15, stock count and date box

25 Dec 2026, against `608c1b8`. Read with `FIX_PLAN.md`. Desktop only, dark and light, present parts. Numbers are examples.

## Stock count

**Where:** `/stock/count`, button "Stock count" (outline) on the Stock page. For everyone who can adjust stock. No costs on this page.

**Layout:** copy the Opening stock page. Caption: "Type what is on the shelf. Rows left blank are skipped." Search, type filter and sort stay; typed numbers survive all three and page changes.

| Name | In Moppo | Counted | Difference |
|---|---|---|---|
| Item, SKU under it | 15 Roll | box, unit after it | −2 |
| | 40 Piece | 40 | Matches |

- 0 is a real count ("none left"); blank means not counted.
- Difference shows a sign and stays plain text. A minus is not an error.
- Enter and ↓ go to the next Counted box, ↑ to the one before. Enter never saves here.
- **Bar at the bottom, always visible:** "12 counted, 3 differ", an optional Note, "Review and save".

**Review dialog**, 640px: only the rows that differ, "Tape 15 → 13 Roll", and "9 items match and won't change." Buttons "Keep counting", "Save count". Toast: "Count saved. 3 items changed." When everything matches: "Everything matches. Nothing to change." and only a Close button.

**Item's stock history:** the entry reads "Stock count", with the note. Owner and admin can reverse it like other adjustments.

| State | What shows |
|---|---|
| Stock moved while counting | Under the row: "Stock went from 15 to 13 after you typed this. Count again, or save to keep your number." Nothing is saved until the person saves again |
| Half a piece | "Piece takes whole numbers only." |
| Minus or text | "Type a number, 0 or more." |
| A wrong row is hidden by search or page | The message on the form names the item |
| Not saved | "Not saved. Try again." Numbers stay; trying again can't save twice |
| No stock items | The Stock page's empty state |

**Leaving with typed numbers**, here and on every form: "Leave without saving? What you typed will be lost." Buttons "Stay", "Leave". Closing or reloading the tab shows the browser's own question.

## Date box

One shared part for every full date: forms, list and report filters, dashboard dates and custom Date fields. "GST filed up to" stays a month box.

**Look:** a text box with a calendar button inside its right edge. At rest it reads "5 Dec 2026"; while typing, "05/12/2026". Placeholder: "dd/mm/yyyy". The button opens the browser's own calendar, so no new library.

**It reads, day first:**

| Typed | Means |
|---|---|
| `5/12/2026`, `5-12-26`, `5.12.26`, `5 12 26` | 5 Dec 2026 |
| `05122026`, `051226` | 5 Dec 2026 |
| `5 dec`, `5 Dec 2026` | 5 Dec 2026 |
| `5/12` | 5 Dec in the year nearest to today that this box allows |

Example, typed on 25 Dec 2026: `5/1` is 5 Jan 2027 as a due date, but 5 Jan 2026 as a payment date, because that can't be in the future.

- It reads the date on Tab, Enter or a click elsewhere, never halfway through typing. A filter reloads only then.
- Alt+↓ opens the calendar, Esc closes it. The button is named "Open calendar for *label*".
- Pasting works. Clearing an optional box is allowed.

| Typed wrong | Under the box; the text stays |
|---|---|
| `32/12`, `abc` | "Type a date like 5/12 or 5/12/2026." |
| `29/2/2027` | "February 2027 has 28 days." |
| `29/2` | "Add the year for 29 February." |
| `12/25/2026` | "There is no month 25. Type the day first." |
| Outside the limits | The form's own message, such as "Can't be in the future." |

In a filter row the message goes under the row, and the list keeps its last good dates.

## To settle while building

1. **A sale during the count.** Taking the difference "at that moment" isn't enough: count 15, sell 2, save 15, and Moppo would put the 2 sold pieces back. Each row must also send the stock figure the person saw, and the service must refuse the row if it changed.
2. **How many rows per save.** Opening stock stops at 25. A shelf count needs about 100; Backend sets the limit. Over it: "Save up to 100 items at a time."
