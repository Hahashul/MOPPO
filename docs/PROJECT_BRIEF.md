# Moppo — Project Brief v1.1

Owner: Harshul. Agreed 20 Nov 2026. Product notes: the original handover is the source of truth for intent; this file is the build contract.

## 1. Users

- **Owner** (uncle, first real user): sets up the company, items and contacts; buys material, assembles, sells, pays, receives. Sees everything.
- **Staff**: day-to-day contacts, items, purchases, sales, stock adjustments. No Settings, no user management.
- **V2**: editable roles with a per-module permission checklist.

## 2. V1 must-haves — 13 tasks in build order

| # | Module | State |
|---|---|---|
| T01 | Foundation: signup, login, company | Done |
| T02 | Custom fields | Done |
| T03 | Contacts: GSTIN, dealer/retail/project segment, credit limit | Done |
| T04 | Item types and units: four flags, unit rename in one transaction | Done |
| T05 | Items: SKU unique per company, HSN (optional hint, not checked), GST rate required (0–100%), both prices at 2 decimals, reorder level, on hand | In progress: backend and screens built and browser-tested; formal acceptance check to do |
| T06 | Stock ledger: append-only, on-hand = sum of movements, corrections as adjustments | Planned |
| T07 | Purchases: supplier bills, one transaction, idempotency key | Planned |
| T08 | Production: recipes and orders through the ledger | Planned |
| T09 | Sales with GST: per-item tax rate, HSN from item, one price per item | Planned |
| T10 | Payments: received and paid, manual entry, outstanding per contact | Planned |
| T11 | Reports: stock, low stock, sales, receivables, payables | Planned |
| T12 | Roles: staff blocked from Settings, owner-only company settings | Planned |
| T13 | Dashboard: today/month sales, receivables, payables, low stock, overdue, quick actions | Planned |

Each task ships as `schema.ts` + `service.ts` + `actions.ts` with company-id scoping, tests wherever money or stock moves, its screens, and one commit.

## 3. Nice-to-have (V2)

Analytics trends, customer-group pricing, batch tracking, CSV import, permanent delete outside Settings, editable roles, guided setup improvements, role-based dashboards, command palette, invoice PDF, business templates, full accounting, payroll, error monitoring, CI.

## 4. Out of scope for V1

Full accounting ledger, payroll, CRM, mobile app, plugin system, approval rules, templates for other business types, permanent delete outside Settings (see Architecture 6a), customer-group pricing, batch tracking, CSV import, analytics trends, design polish beyond the design system, CI.

## 5. Risks

1. **GST correctness** — rates, HSN and invoice layout need the accountant before the pilot.
2. **Login security** — rate limiting not built. Logout only deletes the cookie, so a copied token stays valid up to 7 days (fix: bump authVersion on logout).
3. **No tests yet** — stock, recipe and pricing logic get tests as they are built.
4. **Scope creep** — build the 13 in order; no polish until V1 runs.
5. **India-only** — GSTIN and INR; another country is an owner-approved scope change.
6. **Nothing-lost invariants** — no module deletes rows except Settings custom fields, item types and units (owner decision, see Architecture 6a), and those deletes are refused while any record still uses them; audit log on contacts, items, every settings change and permanent delete, and later purchases, sales and production.
7. **Retry safety** — stock movements carry idempotency keys so a retry never posts twice.

## 6. Owner decisions

| # | Topic | Decision |
|---|---|---|
| D1 | GST invoice format | Rate per item (editable), HSN from item, numbers `INV-2026-0001` with company prefix and yearly reset; accountant confirms before pilot. |
| D2 | Batch tracking | Not in V1. Trace is the recipe plus production order. |
| D3 | Payments | Manual entry of any amount; no UPI, bank or card integration. |
| D4 | Pilot | Factory starts only after all 13 modules, beside Excel until then. |
| D5 | Country | India and INR only. |
| D6 | Brand accent | Indigo-blue `oklch(0.62 0.19 262)` light / `oklch(0.70 0.17 262)` dark; primary buttons, active nav, selected badges only. |
| D7 | Item unit storage | Foreign key: `Item.unitId` → `Unit`, with a denormalised display name kept for listing. |
| D8 | Onboarding | Interview, not defaults: every screen asks about the business and creates real records from the answers. **Deferred (D9).** |
| D9 | Signup landing | Signup goes straight to the dashboard in V1; the 5-screen business interview is deferred, not cancelled. |
| D10 | New-company presets | A new company is seeded with a light-manufacturing set: item types (raw material, component, sub-assembly, finished good, trading item, consumable, service) and units (piece, set, box, metre, roll, kilogram, litre, sheet). Editable and deletable like any other. |
| D11 | Permanent delete | Allowed in Settings for custom fields, item types and units, behind a confirmation that names the record and says it cannot be undone. Refused while anything uses the record, and the message says what and suggests archive/hide instead. Every delete writes a `DELETE` audit row. |

## 7. Next gate

Architecture Doc and Design System are agreed (see `docs/ARCHITECTURE.md`, `docs/UI_HANDOFF.md`). T01–T04 are done and verified in the browser; T05 (Items) is the active task. Nothing is built without the owner approving the change.

## 8. Open items

- B6: a STAFF user can still archive contacts and items through the server action while the UI hides the button. Deferred by the owner to the roles module (T12); the UI stays as is until then.
