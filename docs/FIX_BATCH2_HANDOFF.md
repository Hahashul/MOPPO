# Fix batches 1 and 2: screens

- Sales: paid chip and Payment filter; Overdue view adds Phone and Days late; Discarded tab on Sales, Purchases and Production.
- Invoices: a closed GST month says why; staff cannot change the state on an issued invoice.
- Settings > Company: "GST filed up to"; staff are sent to the dashboard.
- Items offer the current GST rates; 12% and 28% warn (items, invoices, bills).
- Cancelling a bill in a closed month shows the service's warning.
- Fixed on the way: a disabled state box could still be typed in; five status tabs overflowed a narrow screen.
- Earlier commit 38b04ea holds the other batch 2 screen fixes.
- Checked: visible-fixes, role-limits, sales and dashboard e2e, 25 passed and 1 skipped, 3 runs in a row, on a clean copy of f81ba9b plus these files.
