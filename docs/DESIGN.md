# Moppo — Design System v1

Calm, fast, business-like. One accent used sparingly on neutral paper, like a good ledger. Crisp 1px borders, medium radii, no gradients, no heavy shadows, no emoji. Density benchmark: the shadcn documentation site. 4px grid throughout.

## 1. Type

| Token | Size / line-height | Weight | Use |
|---|---|---|---|
| text-xs | 12/16 | 400 | captions, badges |
| text-sm | 14/20 | 400 / 500 | body, labels, inputs |
| text-base | 16/24 | 400 | reading text |
| text-lg | 18/28 | 500 | section intros |
| text-xl | 20/28 | 600 | h2 section titles |
| text-2xl | 24/32 | 600 | h1 page titles |
| text-3xl | 30/36 | 600 | onboarding headlines |

Geist Sans for text, Geist Mono for money and stock figures.

## 2. Spacing

Only 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80 px. Page gaps 24; section padding 20; page padding 16 mobile / 24 desktop.

## 3. Colour (oklch, light / dark)

| Token | Light | Dark |
|---|---|---|
| background | `1 0 0` | `0.145 0 0` |
| foreground (ink) | `0.21 0 0` | `0.985 0 0` |
| primary (accent) | `0.62 0.19 262` | `0.70 0.17 262` |
| primary-foreground | `0.985 0 0` | `0.21 0 0` |
| secondary / muted | `0.965 0 0` | `0.26 0 0` |
| muted-foreground | `0.55 0 0` | `0.70 0 0` |
| border | black 12% | white 12% |
| input | black 14% | white 14% |
| destructive | `0.55 0.22 25` | `0.68 0.20 25` |
| success | `0.62 0.15 150` | `0.55 0.16 150` |
| warning | `0.72 0.18 70` | `0.68 0.16 70` |

The accent is for primary buttons, active navigation and selected badges only. Ink stays near-black for text.

Radius: sm 6, md 8, lg 12, xl 16. Borders instead of shadows; three elevations for overlays only.

## 4. Motion

Package `motion` (Framer Motion), imported from `motion/react`. Wrap in `AnimatePresence` and gate on `useReducedMotion()` — reduced motion means instant transforms and opacity only.

| Element | Trigger | Animation | Duration / easing | Reduced motion |
|---|---|---|---|---|
| Page entry | route change | opacity 0→1, y 8→0 | 160ms `cubic-bezier(0.16,1,0.3,1)` | opacity only |
| List reorder | drag / move | x/y spring | stiffness 300, damping 30, mass 1 | instant |
| Dialog | open | overlay 0→0.5; panel 0.97→1 + fade | 180ms ease-out | instant |
| Sheet / drawer | open | slide x 100%→0 + fade | 200ms ease-out | instant |
| Row hover | pointer | bg tint to muted/60 | 120ms ease-out | none |
| Toast | appear | y 12→0 + fade | 220ms ease-out | instant |
| Command palette | Ctrl+K | 0.97→1 + fade | 160ms ease-out | instant |
| Dropdown / select | open | scale-y 0.95→1 + fade | 150ms ease-out | instant |
| Badge | add | 0.95→1 | 120ms ease-out | instant |

Packages: `motion`, `lucide-react`; `clsx`, `tailwind-merge`, `class-variance-authority`, `sonner` already installed.

## 5. Components

shadcn/ui, used fully: Button, Input, Label, Select, Combobox, Dialog, Sheet, Drawer, Popover, DropdownMenu, Tabs, Table, Badge, Sonner, Command, Tooltip, Skeleton, Sidebar.

House wrappers in `ui/moppo/`, only where the default is not enough: MoppoButton, MoppoInput, MoppoSelect, MoppoSection, MoppoPage, MoppoTable, MoppoEmptyState, MoppoSidebar (+Item), MoppoToast.

Naming: shadcn primitives keep their PascalCase names in `ui/`; house wrappers are prefixed `Moppo`; feature components named by feature in `features/`; files kebab-case. Variants: size `{xs, sm, default, lg}`, variant `{default, outline, ghost, secondary, destructive, link}`. No bespoke duplicates of shadcn components, no new colours, no arbitrary spacing.

## 6. App shell

Desktop: fixed 256px sidebar. Groups: Work (Dashboard, Contacts, Items, Stock, Purchases, Production, Sales, Payments, Reports) and Settings (Company, Custom fields, Item types and units, Customer groups and pricing, Team and roles, Tax — the last four gated until built). Active item filled with the accent. Company name and sign out top right. Content `px-8 py-8`.

Mobile: 44px top bar with hamburger, page title and profile; the hamburger opens a right Sheet with the same nav. List pages full width, `px-4`.

## 7. Key screens

**Contacts list:** h1, active count, add button (inline right on desktop, full width on mobile). Filters: search, type select, status select. Compact table with name (link), type badge, phone, custom columns flagged `showInList`, credit limit right-aligned in `₹` en-IN. Row hover tint. Horizontal scroll; code column hidden below 640px. Two empty states: none yet, and no search matches. Pagination: Previous / Next + "Page X of Y".

**Contacts form:** sections Basic details, Address, Extra details (custom fields). Labels 14/500, required asterisk in destructive, inputs 36px, field-level errors 12px under the field, submit disabled with "Saving…", success toast, Cancel outline, Archive outline destructive.

**Items list:** name, type badge, unit, selling price, cost price, on hand (read-only sum of movements), low-stock badge at or below reorder level. Mobile keeps name, on hand and price; the rest scrolls.

**Items form:** Basic (name, type, SKU, unit), Pricing and tax (HSN, GST rate, both prices), Stock (reorder level; on hand read-only with the note "Updated by stock movements").

## 8. Rules a coder must follow

1. Spacing from the 4px grid only — no magic numbers.
2. One type scale; no other sizes or weights.
3. No hardcoded colours: no `text-red-500`, no hex, no `rgb()`; tokens only.
4. Every screen has empty and error states; every form has field-level errors and a success toast.
5. 375px checkpoint: no horizontal scroll except data tables, single-column forms, 44px touch targets.

## 9. Onboarding — the interview

The first run asks about the business and creates real records from the answers. Under two minutes of typing, every screen skippable, resumable from Settings, "Step X of 5" throughout.

1. **What does your business do?** Free text (e.g. LED lights). Creates the company — name, ₹, time zone.
2. **What do you buy and keep on the shelf?** Creates item types with the right flags (raw material = stock + buy + BOM; service = sell only).
3. **What do you assemble?** If yes, creates the finished-good type with the recipe flag and a placeholder finished item; the real BOM comes later.
4. **Who do you sell to and buy from?** Creates the first contact.
5. **First item to sell** — creates one item with name, unit and selling price; HSN and GST left blank for the accountant.

Done → dashboard, with a setup checklist for what remains. Real copy only.
