# UI and UX backlog

Ideas ranked by how much a small business needs them. An idea goes before the pilot only if the pilot would struggle without it; everything else waits until after the pilot, once the remaining modules and the AI assistant are in place.

How each one was judged: can a shopkeeper use it without help, does it work at 375px, does it prevent a lost entry or a wrong number, and does it avoid decoration for its own sake.

Sizes are rough: **small** is about a day, **medium** a few days, **large** more than a week. **Decision needed** marks items that change agreed scope or an earlier choice.

## Already decided (not ranked)

Both are in V1, right after the purchases module:
- Dark mode.
- Skeleton screens.

## Before the pilot

| Rank | Idea | Why | Size | Touches | Decision needed |
|---|---|---|---|---|---|
| 1 | Print-ready bills and PDF (sales invoice first) | A GST business cannot sell without handing over an invoice. | Medium | Sales | Yes: invoice PDF is listed as V2 in the project brief. A clean print page ("Save as PDF" from the browser) is enough for the pilot. |
| 2 | Excel import for opening data (items, contacts, opening stock) | The pilot moves from Excel; retyping hundreds of rows is where it would stall. | Large | Items, contacts, stock | Yes: CSV import is outside V1 today. |
| 3 | Phone-friendly layout for daily tasks | **Moved to after V1 (24 Dec).** Stock checks and bill entry happen away from a desk. Rows become cards on the lists used daily, with 44px tap targets; other tables keep scrolling. | Medium | Items, stock, purchases, sales, contacts | Yes: phone polish is currently on hold. |
| 4 | Unsaved-changes warning on every form | Losing a half-typed 30-line bill once is enough to lose trust. | Small | All forms | No |
| 5 | Clear errors with a next step, and a plain-wording pass | Each message says what is wrong and what to do; labels and descriptions lose anything vague or obvious. | Small | All | No |
| 6 | Dropped-connection message that keeps what was typed | Connections drop on a shop floor. Say "No connection. Your entry is still here." and let Save be retried safely. Not offline working. | Small | All forms | No |
| 7 | Excel export of lists and reports | The accountant and the owner will want the numbers in a sheet. | Small | Reports, all lists | No |
| 8 | Indian number and date formats, checked everywhere | Amounts already group as ₹1,25,000; one shared formatter stops screens drifting apart. | Small | All | Yes, for dates only: keep "12 Dec 2026" (recommended, cannot be misread) or switch to DD/MM/YYYY. |
| 9 | Low stock where people look | A dashboard count that opens the filtered stock list. No pop-ups or messages. | Small | Dashboard, stock | No |
| 10 | Accessibility pass | Keyboard use, visible focus, labels and contrast in light and dark. Cheapest once the screens exist. | Medium | All | No |

## After the pilot

| Rank | Idea | Why it waits | Size | Touches | Decision needed |
|---|---|---|---|---|---|
| 1 | Hindi and Marathi labels | Could matter a lot for floor staff, but wording should settle first and every string needs translating and checking. | Large | All | Yes: which languages, who checks the translations. Move it before the pilot if the people entering data do not read English comfortably. |
| 2 | Global search | **Moved before launch (24 Dec).** See `SEARCH_SPEC.md`. | Medium | Shell, all modules | No |
| 3 | Onboarding checklist and first-use hints (one idea) | The pilot gets set up with help in person; new self-serve businesses will need this. | Medium | Dashboard, settings | No |
| 4 | Barcode scanning | Worth it only if stock is labelled. A USB scanner already types into a search box. | Medium | Items, stock, sales | Yes: does the business label its stock? |
| 5 | Keyboard shortcuts | Speeds up heavy data entry; add the few that pilot users actually ask for. | Small | Bill entry, shell | No |
| 6 | Saved filters and column choices | Filters already stay in the address bar; wait for real habits. | Medium | All lists | No |
| 7 | Bulk actions | Rare at this size, and a mistake affects many records at once. | Medium | Items, contacts | No |
| 8 | Recent items and favourites | Search covers it until the catalogue is large. | Small | Shell, pickers | No |
| 9 | Small motion | The design system already defines it; extra movement does not help anyone finish a task. Always respects reduced motion. | Small | All | No |

## Dropped

- **Undo after delete.** Permanent delete is deliberate: it asks for confirmation and is refused while anything uses the record. An undo would weaken that promise. Archive already has Restore; adding "Undo" to the archive toast is a small extra that can ride along with any other work.
