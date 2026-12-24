# Moppo — Project Brief v1.1

Agreed with the owner on 20 Nov 2026; status updated 18 Dec 2026. The original product notes set the intent; this file is the build contract.

## 1. Users

- **Owner** (at the first customer, an LED lighting factory): sets up the company, items and contacts; buys material, assembles, sells, pays, receives. Sees everything.
- **Staff**: day-to-day contacts, items, purchases, sales, stock adjustments. No Settings, no user management.
- **V2**: editable roles with a per-module permission checklist.

## 2. V1 must-haves — 13 tasks in build order

| # | Module | State |
|---|---|---|
| T01 | Foundation: signup, login, company | Done |
| T02 | Custom fields | Done |
| T03 | Contacts: GSTIN, dealer/retail/project segment, credit limit | Done |
| T04 | Item types and units: four flags, unit rename in one transaction | Done |
| T05 | Items: SKU unique per company, HSN (optional hint, not checked), GST rate required (0–100%), both prices at 2 decimals, reorder level, on hand, whole-number units | Done: tested and security-reviewed, 4 Dec 2026 |
| T06 | Stock ledger: append-only lines, a balance table kept in step, opening stock, adjustments and reversals, no stock below zero | Done: tested and security-reviewed, 5 Dec 2026 |
| T07 | Purchases: supplier bills, one transaction, idempotency key | Done: released 8 Dec 2026 (main 387b594) |
| T08 | Production: recipes and orders through the ledger | Done: tested, security-reviewed and live, 18 Dec 2026 (migration M3 applied; restore point Neon branch `pre-m3-2026-12-18`) |
| T09 | Sales with GST: per-item tax rate, HSN from item, one price per item, invoice PDF (added to V1 on 8 Dec 2026) | Built, Dec 2026 (print page with "Save as PDF") |
| T10 | Payments: received and paid, manual entry, outstanding per contact | Built, Dec 2026 |
| T11 | Reports: stock, low stock, sales, receivables, payables | Built, Dec 2026 |
| T12 | Roles: staff blocked from Settings, owner-only company settings | Planned |
| T13 | Dashboard: today/month sales, receivables, payables, low stock, overdue, quick actions | Planned |

Each task ships as `schema.ts` + `service.ts` + `actions.ts` with company-id scoping, tests wherever money or stock moves, its screens, and one commit.

Also in V1 (added by the owner, 8 Dec 2026):

- Dark mode and skeleton screens, next after the automatic tests.
- Tests: run automatically on every push (next, before dark mode), tests for each new module, screen tests, and tests for older untested parts.
- Before the pilot: plain rewrite of on-screen text, "Adjust stock" button on the opening stock page, phone layout, login and signup safety fixes.
- Before real customers: every question in `ACCOUNTANT_CHECKLIST.md` answered (gate).

Detailed documentation follows V1.

## 3. Nice-to-have (V2)

Analytics trends, customer-group pricing, customer type list and customer grouping (with per-type prices), batch tracking, CSV import, editable roles, guided setup improvements, role-based dashboards, command palette, business templates, full accounting, payroll, error monitoring.

## 4. Out of scope for V1

Full accounting ledger, payroll, CRM, mobile app, plugin system, approval rules, templates for other business types, customer-group pricing, batch tracking, CSV import, analytics trends, design polish beyond the design system.

## 5. Risks

1. **GST correctness** — rates, HSN and invoice layout need the accountant before the pilot.
2. **Login security** — login rate limiting and session revocation on logout are planned before the pilot.
3. **Test coverage** — stock has unit and database tests (T06); recipe, pricing and money logic get theirs as they are built.
4. **Scope creep** — build the 13 in order; no polish until V1 runs.
5. **India-only** — GSTIN and INR; another country is an owner-approved scope change.
6. **Nothing-lost invariants** — the only permanent deletes are custom fields, item types and units (in Settings) and contacts and items (OWNER/ADMIN only), always after a confirm and refused while anything still uses the record (see Architecture 6a); stock lines and the audit log are never deleted; audit log on contacts, items, every settings change and permanent delete, and later purchases, sales and production.
7. **Retry safety** — stock movements carry idempotency keys so a retry never posts twice.

## 6. Owner decisions

| # | Topic | Decision |
|---|---|---|
| D1 | GST invoice format | Rate per item (editable), HSN from item, numbers `INV/2026-27/0001` with company prefix, restarting each 1 April (format changed in T09; prefix cap in D12); accountant confirms before pilot. |
| D2 | Batch tracking | Not in V1. Trace is the recipe plus production order. |
| D3 | Payments | Manual entry of any amount; no UPI, bank or card integration. |
| D4 | Pilot | Factory starts only after all 13 modules, beside Excel until then. |
| D5 | Country | India and INR only. |
| D6 | Brand accent | Indigo-blue `oklch(0.62 0.19 262)` light / `oklch(0.70 0.17 262)` dark; primary buttons, active nav, selected badges only. |
| D7 | Item unit storage | Foreign key: `Item.unitId` → `Unit`, with a denormalised display name kept for listing. |
| D8 | Onboarding | Interview, not defaults: every screen asks about the business and creates real records from the answers. **Deferred (D9).** |
| D9 | Signup landing | Signup goes straight to the dashboard in V1; the 5-screen business interview is deferred, not cancelled. |
| D10 | New-company presets | A new company is seeded with a light-manufacturing set: item types (raw material, component, sub-assembly, finished good, trading item, consumable, service) and units (piece, set, box, metre, roll, kilogram, litre, sheet). Editable and deletable like any other. |
| D11 | Permanent delete | Allowed for custom fields, item types and units (in Settings) and for contacts and items (OWNER/ADMIN only, added 3 Dec), behind a confirmation that names the record and says it cannot be undone. Refused while anything uses the record, and the message says what and suggests archive/hide instead. Every delete writes a `DELETE` audit row. |
| D12 | Invoice number prefix (24 Dec) | At most 3 characters, because GST Rule 46 allows 16 in the whole number and `INV/2026-27/0001` is exactly 16. **Not built yet:** settings still accept 8. |
| D13 | Who sees costs (24 Dec) | Staff see no cost, value or purchase figure **in reports**. The full rule for other screens is settled in T12. |
| D14 | Due date and overdue (24 Dec) | An invoice may carry an optional due date. With no due date, it is overdue when unpaid 30 days after the invoice date. **Not built yet:** build before T13; it needs a migration. |
| D15 | Paid-invoice lock (24 Dec) | Default: any payment applied to an invoice, partial or full, blocks archive, delete and cancel; editing is blocked only when the invoice is fully paid; removing payments lifts the lock. The accountant confirms it (`ACCOUNTANT_CHECKLIST.md`, question 5). **Not built yet:** the edit block on fully paid invoices. Cancelling with a payment is already refused. |

## 7. Next gate

Architecture Doc and Design System are agreed (see `docs/ARCHITECTURE.md`, `docs/UI_HANDOFF.md`). T01–T08 are done (T07 Purchases released 8 Dec 2026, T08 Production live 18 Dec 2026) and T09–T11 are built. Next order: the unbuilt parts of D12, D14 and D15, then T12, then T13. Nothing is built without the owner approving the change.

## 8. Open items

- **T08 known gaps** (not blockers): the recipes list has no sort box; the Change quantity dialog has no live parts table; Add order picks an item (its active recipe is used), not a recipe.
- **Cost rules decided for V1:** a part's cost is its item cost price, or the cost entered with its opening stock when the cost price is 0. A sub-assembly's cost price stays manual (production never changes an item's cost price).
- **Demo company:** FUTURE GREEN on live is the owner's demo company. Its data was entered by hand in the browser with natural names (not prefixed): contacts Vega Copper Wire Co and Sunrise Retail Lighting; items Copper Wire 0.5 mm, Driver Housing Cap and LED Bulb Body; recipes for LED Bulb Body and 9W LED Bulb (Cool White); orders PRD/2026-27/0001 and 0002 completed, plus 2 drafts.
- **T08 security notes:** (2) A sub-assembly never gets a cost from production, so a parent order shows "no cost price" for it until a cost is typed on the item (kept manual in V1). (3) The M3 live release notes are done and closed.
- Who may archive contacts and items (staff, or only owner and admin) is decided in the roles module (T12).
