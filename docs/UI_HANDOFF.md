# Moppo — UI Hand-off v1

Complete UI/UX specs for the Moppo frontend. Frontend builds each screen from this document without asking design questions. Source of truth (binding, do not change): `docs/PROJECT_BRIEF.md`, `docs/ARCHITECTURE.md`. The former `docs/DESIGN.md` is folded into the "Design system" section below; older "DESIGN §n" references point there or are superseded by the overhaul spec.

## Overhaul spec (Dec 2026)

**Supersedes** every conflicting value below: §10.1 max widths (800/900/1000/1280), §10.2 blue-led colours, §10.5 auth split panel, §11.1 card rows, and DESIGN.md "content `px-8`" only where it conflicts. Password standard (§10.5.5) and motion table (§11.2) stay. Drag-to-reorder (§11.1) is removed: custom fields follow the sort chosen in O4.

### O1. Tokens (`src/app/globals.css`)

One neutral ramp, hue 250, chroma ≤0.005. No blue page ground. Accent unchanged.

| Variable | Light | Dark | Use |
|---|---|---|---|
| `--background` | `oklch(0.985 0.002 250)` | `oklch(0.16 0.004 250)` | page, sidebar |
| `--card`, `--popover` | `oklch(1 0 0)` | `oklch(0.19 0.004 250)` | cards, tables, menus |
| `--muted`, `--secondary`, `--accent` | `oklch(0.965 0.003 250)` | `oklch(0.23 0.004 250)` | row hover, outline-button hover, selected nav |
| `--foreground` | `oklch(0.20 0.005 250)` | `oklch(0.96 0.003 250)` | text |
| `--muted-foreground` | `oklch(0.50 0.008 250)` | `oklch(0.70 0.006 250)` | secondary text, headers |
| `--border` | `oklch(0.20 0.01 250 / 0.08)` | `oklch(1 0 0 / 0.09)` | hairlines |
| `--input` | `oklch(0.20 0.01 250 / 0.14)` | `oklch(1 0 0 / 0.14)` | control borders |
| `--primary`, `--ring` | `oklch(0.62 0.19 262)` | `oklch(0.70 0.17 262)` | unchanged |
| `--success` (new) | `oklch(0.52 0.12 155)` | `oklch(0.72 0.13 155)` | text/icon only |
| `--warning` (new) | `oklch(0.56 0.12 70)` | `oklch(0.78 0.13 75)` | low stock text |
| `--destructive` | unchanged | unchanged | |
| `--sidebar` = `--background`; `--sidebar-accent` = `--muted`; `--sidebar-border` = `--border` | | | |

Map `--color-success`/`--color-warning` in `@theme inline`.

- **Accent** appears only on: the one primary button per screen, focus ring, links, active-nav text + 2px left bar.
- **Radius:** `--radius: 0.5rem`. Controls `rounded-md` (8), cards/tables `rounded-lg` (12), dialogs `rounded-xl` (16).
- **Spacing:** 4px grid. Page `px-4 md:px-6 lg:px-8`, `py-6 lg:py-8`. Card padding `p-5`. Gaps: 24 between page sections, 20 between form rows, 12 inside toolbars.
- **Type** (Geist Sans, kept — already loaded, has tabular figures; no change): page title 20/28 600; section title 15/22 500; body 14/20 400; label 13/18 500; caption 12/16 400. No `uppercase`, no `tracking-*`. Money, quantities, counts: `tabular-nums`, right-aligned.
- **Icons:** Lucide 16 (in controls), 18 (nav, empty state).
- **Shadows:** none on cards (hairline only); `shadow-elevation-2` for popovers/menus, `-3` for dialogs.

### O2. Shell, page header, width rule

- Sidebar 256px, `bg-sidebar`, `border-r`. Active item: `bg-muted text-foreground` + 2px `bg-primary` left bar, icon `text-primary`. Collapsed (desktop) it becomes a 64px icon rail (`collapsible="icon"`): 20px icons in 44px buttons, a tooltip with the page name, active item still marked, group labels hidden, wordmark "M". Mobile: a sheet. Nav items live in `moppo/nav.ts` (also used by /settings). Grouping, collapsible groups and the rail flyout: O12.
- Top bar: a "Toggle navigation" `SidebarTrigger` at every width (opens the sheet on mobile, switches full sidebar ↔ icon rail on desktop, also Ctrl+B), then the breadcrumb. The root crumb is "Dashboard" (link); on /dashboard it is the only crumb. Examples: "Dashboard › Contacts › Example Lighting Co", "Dashboard › Settings › Custom fields" ("Settings" links to /settings).
- Account menu: name and email, then Profile (/profile) and Settings (/settings), separator, Sign out (`destructive`, red icon). Nothing is highlighted until hover or keyboard. /profile: edit name; email read-only; change password (current, new, confirm). /settings: the settings sections as a list, future ones disabled.
- Content: every page `mx-auto w-full max-w-[1440px]` with the page padding above. No per-page narrower caps. Left and right edges equal.
- `PageHeader`: title + optional one-line description (`max-w-[65ch]`, muted) left; actions right, top-aligned; `mb-6`. Max one primary (`default`) + one `outline`. Button label with `Plus` icon, never a "+" character.

### O3. `RecordTable` — one list pattern

Used by contacts, items, custom fields, item types, units.

- Wrapper `rounded-lg border bg-card`, `overflow-x-auto`.
- Header row: `h-10`, 13px 500 `text-muted-foreground`, sentence case, transparent background, `border-b`.
- Body rows: `h-12`, `border-b` (last none), hover `bg-muted`, 120ms. Whole row links to the view page (custom fields/types/units: opens edit dialog).
- Cells: first column 14/500 foreground; others 14/400. Empty value `—` muted.
- Booleans: `Check` 16 `text-foreground` or `—` muted. No Yes/No badges.
- Category values (contact type, field type, item type): plain text, no badge. Status shown only when the filter is "All": "Archived" in muted text.
- Last column 48px: `DropdownMenu` on a `ghost` `icon-sm` `MoreHorizontal` trigger (`opacity-60`, 100 on row hover/focus). Items: Edit, Archive/Restore, separator, Delete (`destructive`, only where delete is allowed). Replaces Edit/Archive/trash buttons.
- Custom fields: Name, Type, Required, Shown in list. No grip column and no drag-to-reorder.
- Mobile <768: table scrolls horizontally; first column sticky.

### O4. Filters

Toolbar above table, `flex flex-wrap items-center gap-3 mb-4`: search `Input` `w-full sm:w-72` with `Search` icon; type `Select` `w-44` (options "All types", "Customer", "Supplier"…); status `Tabs` "Active · Archived · All". Right end: count as muted text ("2 contacts"); "Clear filters" `ghost` `sm` when any filter is set. All option labels sentence case.

Every list (contacts, items, custom fields, item types, units) has the same toolbar (`ListToolbar`): search, then the list's own filters, then a sort `Select` `w-36` with "Name A–Z" (default), "Name Z–A", "Newest", "Oldest"; name sorting ignores case.

- Contacts, items: search, type and status as above; sort in the URL as `sort` (left out for Name A–Z) and sent to `listContacts`/`listItems`.
- Item types, units: search by name and sort in the browser; the lists are small and fully loaded. Archived rows follow the same search and sort.
- Custom fields: search by name in the browser, per tab. Choosing a sort calls `setFieldSortAction(entity, sort)`, which saves it and rewrites the stored order; contact and item forms show fields in that order. Until a sort is chosen the select shows "Custom order".
- While new rows load (any filter, status or sort change), the choice shows at once, a spinner sits by the count and the rows dim to 50% (`data-pending` on the toolbar). All three show on the first frame after the click; the dim has no fade, so it cannot lag behind the spinner.
- Empty search result: a quiet line inside the table wrapper, "No matches for “x”." with a "Clear search" link.

### O5. View page (`/contacts/[id]`, `/items/[id]`)

- Header: name as title; description line `Supplier · DLR-001` muted. Actions: Edit (`default`), Archive (`outline`) → confirm dialog. Archived record: banner `Alert` "This contact is archived." + Restore replaces Archive.
- Grid `lg:grid-cols-[minmax(0,1fr)_360px] gap-6`.
- Left: Cards "Details", "Address", "Custom fields" (only if any are defined). Each is a `dl` in `grid sm:grid-cols-2 gap-x-6 gap-y-4`: label 13 muted, value 14 foreground.
- Right: Card "Summary" (contacts: credit limit; items: on hand, reorder level, low stock in `text-warning`), then Card "Recent activity": last 10 audit entries for this record, each a line "Credit limit changed from ₹5,000 to ₹6,832" + caption "user · relative time". Empty: "No changes yet."
- Form moves to `/[id]/edit`.

### O6. Edit / new form

Same grid as O5. Left: Cards of fields, `grid sm:grid-cols-2 gap-x-6 gap-y-5`; full-width fields span 2. Right: sticky (`top-20`) Card "Summary" echoing the record name and type as typed. Footer bar inside content: `border-t pt-4 mt-6 flex justify-end gap-3`: Cancel (`ghost`), Save (`default`). Archive is not on this page. Optional fields: label then "Optional" caption in muted, not "(optional)".

### O7. Confirm dialog

`Dialog` `max-w-[420px] p-6`. Title 15/500 ("Archive bdf?"), body 14 muted with the consequence ("It disappears from lists. You can restore it from Archived."). Buttons right: Cancel (`outline`, initial focus), action (`destructive` for delete, `default` for archive). A server refusal shows as a `text-destructive` line (`role="alert"`) above the buttons and the dialog stays open.

**Contact and item delete (owner request, 3 Dec 2026):** OWNER/ADMIN only, from the row ⋯ menu (last item, red, after a separator) and a red `Delete` button (`destructive`) after Edit and Archive on the view page; STAFF sees neither. `ConfirmDialog` (`max-w-[480px]` when it has three buttons): title `Delete "<name>" permanently?`, body "This permanently deletes the contact (item) and all its details. It can't be undone. If you only want it out of the way, archive it instead." (the last sentence only while the record is active). Buttons: Cancel (initial focus), `Archive instead` (`outline`, active records only), `Delete permanently` (`destructive`). Success: toast "<name> deleted."; from a view page go to the list, from the list refresh it in place. Refusal (e.g. "This item has stock movements. Archive it instead.") stays in the dialog. Shared logic: `record-actions.tsx` (`RecordButtons`, `RecordRowMenu`).

### O8. Empty states

Inside the table wrapper, `py-16 text-center`: 40px `rounded-lg bg-muted` square with an 18px icon, title 14/500, one line 14 muted, one button. When the list is empty the header primary hides and the empty-state button is primary. Filtered-empty: "No contacts match these filters." + "Clear filters" (`outline`). Skeleton: 5 rows of `h-12` with `Skeleton h-4` bars, no pulse beyond shadcn default.

### O9. Login and signup

- ≥1024: two equal columns. Left `bg-muted`, `p-10`: wordmark "Moppo" 18/600 top-left; middle: "Stock, purchases, production and GST billing in one place." 24/32 600, then three lines with 20px Lucide icons in 40px card tiles: "Contacts and items", "Stock and production", "GST billing and payments". Bottom-left ~80px stays empty (Next.js dev button). No logo, no version badge, no blue fill. Right: form column centred, `w-full max-w-[360px]`, no card. <1024: left column hidden, wordmark above form.
- Login: title "Sign in to Moppo" (24/32 600, once), then fields with `gap-5`, Sign in (`default`, full width, `h-10`). Below, 14 muted: "New to Moppo? [Create an account]" as a link. No "OR" divider, no subtitle.
- Signup: identical layout; title "Create your account"; fields Your name, Company name, Email, Password; button "Create account"; footer "Already have an account? [Sign in]".
- No placeholders on email/password. Hints go under the field as captions.

### O10. Copy changes

- "+ Add contact/field/type" → "Add contact/field/type" with `Plus` icon.
- Filter values "all"/"active" → "All types"/"Active"; table headers sentence case ("Credit limit").
- Select values "SUPPLIER"/"CUSTOMER" → "Supplier"/"Customer".
- "2 active contacts" under title → count in toolbar ("2 contacts").
- Breadcrumb "Details" → record name.
- "Code (optional)" → "Code" + "Optional" caption.
- "In recipe" → "Used in recipes"; drop the "Active" and "Actions" columns.
- Custom fields description → "Add your own fields to contact and item forms. Hidden fields keep their saved data."
- Remove "Welcome back", "Enter your credentials to continue", "v1.0", "OR".

### O11. OPEN

- OPEN-48 (owner): resolved — neutral `bg-muted` auth panel, as built.
- OPEN-49 (Backend): "Recent activity" filters `AuditLog` by `entity`+`entityId`; the only index is `[companyId, createdAt]` — add `[companyId, entity, entityId, createdAt]` if slow.
- OPEN-50: dark values defined, not shipped (continues OPEN-35).

### O12. Collapsible sidebar groups (5 Dec 2026, owner-agreed grouping)

Replaces the two flat sections "Work" and "Settings" in the sidebar. Wins over O2 (nav part) and §11.4 (disabled markup) where they conflict. Mobile polish is parked: the sheet shows the same groups with the same rules, nothing more.

**Structure (exact labels and order).** One `SidebarGroup`, one `SidebarMenu`, no `SidebarGroupLabel` ("Work"/"Settings" labels go). Top-level rows are either a single link or a group heading.

| Top row | Kind | Icon (Lucide) | Pages inside, in order (href) |
|---|---|---|---|
| Dashboard | link | `LayoutDashboard` | /dashboard |
| Contacts | link | `Users` | /contacts |
| Inventory | group | `Package` | Items (/items), Stock (/stock, soon), Production (/production, soon) |
| Buying | group | `ShoppingCart` | Purchases (/purchases, soon) |
| Selling | group | `ReceiptText` | Sales (/sales, soon), Payments (/payments, soon), Customer groups & pricing (soon) |
| Reports | link | `BarChart` (as now) | /reports (soon) |
| Settings | group | `Settings` | Company (soon), Custom fields (/settings/custom-fields), Item types and units (/settings/item-setup), Team & roles (soon), Tax (soon) |

- Sub-page rows have **no icon** in the sidebar (shadcn sub-menu pattern; the guide line does the grouping). Sub-page icons stay in `nav.ts` because the /settings index page renders them.
- "Customer groups & pricing" moves out of Settings into Selling, so the /settings index lists only the five Settings pages. Its href is decided when it is built (recommendation: `/customer-groups`).
- Group ids (lowercase label: `inventory`, `buying`, `selling`, `settings`) are used for the saved state and, later, for hiding.
- Data shape in `moppo/nav.ts` (no JSX): one `NAV` array of entries, each either a `NavLink` or `{ id, label, icon, children: NavLink[] }`. `SETTINGS_NAV` stays as the Settings group's `children` for the /settings index. Adding a module later means adding one child; adding a group means adding one entry.

**Mockups** (256px sidebar, 64px rail; `■` = 2px primary bar + `bg-muted`; `·` = active marker on a closed heading, see below).

```
Expanded (on /items, Buying + Selling closed)     Collapsed group holds the current page
┌────────────────────────────┐                    (on /settings/custom-fields, Settings closed)
│ Moppo                      │                    ┌────────────────────────────┐
├────────────────────────────┤                    │ Moppo                      │
│  ▣ Dashboard               │                    ├────────────────────────────┤
│  ◎ Contacts                │                    │  ▣ Dashboard               │
│  ▤ Inventory             ⌄ │                    │  ◎ Contacts                │
│   │ ■Items                 │                    │  ▤ Inventory             › │
│   │  Stock         (muted) │                    │  ⊡ Buying                › │
│   │  Production    (muted) │                    │  ⊟ Selling               › │
│  ⊡ Buying                › │                    │  ▥ Reports        (muted)  │
│  ⊟ Selling               › │                    │■ ⚙ Settings              › │
│  ▥ Reports        (muted)  │                    └────────────────────────────┘
│  ⚙ Settings              ⌄ │
│   │  Company       (muted) │                    Icon rail, flyout open on Inventory
│   │  Custom fields         │                    ┌──────┐
│   │  Item types and units  │                    │  M   │
│   │  Team & roles  (muted) │                    ├──────┤ ┌──────────────────────┐
│   │  Tax           (muted) │                    │  ▣   │ │ Inventory            │
└────────────────────────────┘                    │  ◎   │ ├──────────────────────┤
                                                  │■ ▤  ─┼─│ ■Items               │
                                                  │  ⊡   │ │  Stock   Coming soon │
                                                  │  ⊟   │ │  Production   Coming…│
                                                  │  ▥   │ └──────────────────────┘
                                                  │  ⚙   │
                                                  └──────┘
```

**Group heading.**
- `Collapsible` wraps one `SidebarMenuItem`; the heading is `SidebarMenuButton` rendered as `CollapsibleTrigger` (a `<button>`), same height, padding, icon size and 14/20 400 text as a link row. It only opens or closes; it never navigates. /settings stays reachable from the breadcrumb ("Dashboard › Settings › …") and the account menu.
- Arrow: `ChevronRight` 16px, `ml-auto`, `text-muted-foreground`, rotates 90° when open (`data-panel-open` / `aria-expanded`), 150ms ease-out. Right side, because the left holds the group icon and a left arrow would break the icon column.
- Pages: `CollapsibleContent` → `SidebarMenuSub` → `SidebarMenuSubItem` → `SidebarMenuSubButton` rendered as `Link`, `h-8` (matches top rows; the default `h-7` is too tight), 14/20 text. Panel height animates 0 → `var(--collapsible-panel-height)` in 150ms ease-out; reduced motion: instant.
- A group whose pages are all "Coming soon" (Buying, Selling today) is still a normal, openable heading, so people can see what is coming.
- Several groups can be open at once (no accordion).

**Which row shows the current page (one rule: the visible row closest to the page is marked).**
- Open group: the sub row gets the existing active style (`bg-muted text-foreground`, 2px `bg-primary` left bar); the heading stays plain.
- Closed group that holds the current page: the heading gets the same active style (bar, `bg-muted`, icon `text-primary`). No dot or badge: it reuses the one marker people already know.
- Icon rail: the group icon gets the active style; inside the flyout the current page is `bg-muted` 14/500.
- Active match: `pathname === href` or starts with `href + "/"` (as now). /settings (index) opens Settings and marks no sub row. /profile marks nothing.
- Breadcrumbs don't include group names (groups are not pages): "Dashboard › Items", not "Dashboard › Inventory › Items".

**Open/closed state.**
- On each navigation, the group holding the new page opens (and that is saved). Closing it by hand is respected until the next navigation into that group.
- Saved per browser in a cookie `moppo_nav_groups` (comma-separated group ids, `path=/`, one year), read by the `(app)` layout on the server and passed to `AppShell`, so the first paint is already right (no groups popping open after load). It holds no personal data.
- First visit (no cookie): Inventory and Settings open (they hold the built pages), Buying and Selling closed — the owner's sketch.
- Ctrl+B and the "Toggle navigation" trigger keep switching sidebar ↔ icon rail; group state is kept across the switch.

**Unbuilt pages ("Coming soon", replaces §11.4 markup).**
- Sub row: `SidebarMenuSubButton` rendered as a `<button type="button" aria-disabled="true">` (not `disabled`, so it stays focusable and the tooltip works by keyboard), `text-muted-foreground opacity-50`, `cursor-not-allowed`, no hover or active style, click does nothing. `Tooltip` "Coming soon", side right, 100ms delay, on hover and focus. Same for the top-level Reports row.
- In the rail flyout: `DropdownMenuItem disabled`, with a 12/16 muted "Coming soon" caption at the right end (tooltips inside menus are unreliable).

**Icon rail (desktop collapsed, 64px).**
- Single links unchanged: 44px button, 20px icon, `Tooltip` with the page name.
- A group is one 44px icon button that is a `DropdownMenuTrigger` (`openOnHover`, `delay={100}`, `closeDelay={150}`; click, Enter, Space and ArrowRight open it too). No tooltip on group icons — the flyout's title names the group.
- Flyout: `DropdownMenuContent side="right" align="start" sideOffset={8}`, `min-w-56`; first a `DropdownMenuLabel` with the group name (13/18 500 muted), then one `DropdownMenuItem` per page rendered as `Link`. Choosing a page closes the flyout. Motion: the existing dropdown row in the Motion table.
- The `SidebarMenuSub` list is hidden in the rail (shadcn already does this with `group-data-[collapsible=icon]:hidden`).

**Mobile sheet (<768).** The same groups, headings, saved state and markers as the expanded sidebar. Tapping a page closes the sheet (as now); tapping a heading only opens or closes the group. No other phone work in this task.

**Keyboard and screen readers.**
- The nav list sits in `<nav aria-label="Main">`.
- Heading: a real `<button>`; Base UI `CollapsibleTrigger` sets `aria-expanded` and `aria-controls`. Its accessible name is the group name only; the chevron is `aria-hidden`.
- Tab order is visual order: each top row, then the visible pages of an open group. Pages of a closed group are not in the tab order (the panel is hidden). Enter or Space on a heading toggles it; focus stays on the heading. No arrow-key roving in the expanded sidebar (it is a list of links, not a tree).
- Active page link carries `aria-current="page"`; a closed heading that holds the current page does not (it is not the page).
- Rail flyout: arrow keys move between items, Esc closes it and returns focus to the group icon (Base UI menu behaviour).
- Focus ring: the standard `ring-2 ring-ring` on headings, sub rows and rail icons.

**Not in V1 (note only): hiding groups per company.** The group ids above make it a filter on `NAV`. Later a company setting (e.g. a trader with no production hides Production; a shop hides Buying) and the roles module (T12) can hide pages or whole groups; a group with no visible pages disappears; a group left with one page could show as a single link. No setting, schema or UI for this now.

**Acceptance checks (Tester, at 1440 and 375).**
1. Expanded sidebar shows exactly, in order: Dashboard, Contacts, Inventory, Buying, Selling, Reports, Settings; the labels "Work" and the old Settings section label are gone.
2. Opening each group shows exactly the pages and order in the table above; "Customer groups & pricing" is under Selling, not Settings, and not on the /settings index page.
3. Clicking a group heading does not change the URL; it toggles the group, and the chevron points right (closed) or down (open).
4. Open Inventory and Settings together: both stay open (no accordion).
5. With no `moppo_nav_groups` cookie, first load of /dashboard shows Inventory and Settings open, Buying and Selling closed.
6. Close Settings, reload: still closed. Open Selling, reload: still open. A different browser (or a cleared cookie) is back to the defaults.
7. Close Inventory, then go to /items from the address bar: Inventory is open on load with Items marked; there is no visible jump after the page loads.
8. On /items/<id>/edit, Items is marked active. Close Inventory while on that page: the Inventory heading shows the active bar and `bg-muted`.
9. On /settings (index) the Settings group is open and no sub row is marked; on /profile nothing is marked. Breadcrumb on /items is "Dashboard › Items".
10. "Coming soon" rows (Stock, Production, Purchases, Sales, Payments, Customer groups & pricing, Reports, Company, Team & roles, Tax) are muted, do nothing on click, and show the "Coming soon" tooltip on hover and on keyboard focus.
11. Keyboard only: Tab reaches every heading and every visible page in visual order; pages inside a closed group are skipped; Enter and Space toggle a heading and focus stays on it; a screen reader announces the heading as a button, expanded or collapsed.
12. Ctrl+B to the icon rail: seven icons, the Inventory icon marked on /items; hovering or clicking Inventory opens a flyout titled "Inventory" with Items, Stock, Production (the last two disabled with "Coming soon"); choosing Items navigates and closes it; Esc closes it and focus returns to the icon. Ctrl+B back: the groups are as they were.
13. 375px: the sheet shows the same groups and saved state; tapping a heading keeps the sheet open, tapping Items navigates and closes it.
14. With `prefers-reduced-motion: reduce`, groups and the chevron change instantly.
15. `npx tsc --noEmit` and `npx eslint src` exit 0; no horizontal scroll in the sidebar at 256px ("Customer groups & pricing" fits on one line).

**Open questions for the owner (recommended answer first).**
- OPEN-51 Buying has one page: keep it a group? **Recommend yes** — the owner chose it knowing Suppliers and Bills will join, and a heading that moves from "single link" to "group" later is more confusing than one short group now.
- OPEN-52 First-visit defaults: **recommend Inventory and Settings open**, Buying and Selling closed (as sketched). Alternative: only the current page's group open.
- OPEN-53 Payments sits under Selling, but T10 also covers paying suppliers. **Recommend keep it in Selling for V1**; revisit if a "Money" group (Payments, Bills, Expenses) makes sense once Buying grows.
- OPEN-54 Unbuilt pages shown in the nav at all? **Recommend keep showing them** ("Coming soon"), as now; the owner can ask to hide them before launch.

## Design system (folded from the former DESIGN.md)

Calm, fast, business-like. One accent used sparingly on neutral paper, like a good ledger. Crisp 1px borders, medium radii, no gradients, no heavy shadows, no emoji. Density benchmark: the shadcn documentation site. 4px grid throughout. Tokens, type, spacing, shell and widths are set by the overhaul spec above.

### Code layout

- `src/frontend/components/ui/` — shadcn primitives only, PascalCase exports, only the ones in use.
- `src/frontend/components/moppo/` — house components: `app-shell`, `record-table`, `row-menu`, `list-filters` (`ListToolbar`, `ListFilters`, `NoMatches`), `list-sort` (sort keys and helpers, no JSX), `nav` (sidebar and settings links, no JSX), `list-pager`, `confirm-dialog`, `record-actions` (archive and delete for contacts and items), `page-header`, `empty-state`, `form-field`, `form-layout`, `detail-list`, `record-name`, `password-input`. Kebab-case files.
- `src/frontend/features/<feature>/` — screens and feature components, named by feature. Shared settings pieces (`use-optimistic-list`, `EntityDialog`) live in `features/settings/`.
- Variants: size `{xs, sm, default, lg}`, variant `{default, outline, ghost, secondary, destructive, link}`. No bespoke duplicates of shadcn components, no new colours, no arbitrary spacing.

### Motion

CSS transitions and `tw-animate-css` only; the `motion` package was removed in the Dec 2026 overhaul when its last use (card rows) went. Honour `prefers-reduced-motion` — reduced motion means instant transforms and opacity only.

| Element | Trigger | Animation | Duration / easing | Reduced motion |
|---|---|---|---|---|
| Dialog | open | overlay 0→0.5; panel 0.97→1 + fade | 180ms ease-out | instant |
| Sheet | open | slide x 100%→0 + fade | 200ms ease-out | instant |
| Row hover | pointer | bg tint to muted | 120ms ease-out | none |
| Toast | appear | y 12→0 + fade | 220ms ease-out | instant |
| Dropdown / select | open | scale-y 0.95→1 + fade | 150ms ease-out | instant |

### Rules a coder must follow

1. Spacing from the 4px grid only — no magic numbers.
2. One type scale; no other sizes or weights.
3. No hardcoded colours: no `text-red-500`, no hex, no `rgb()`; tokens only.
4. Every screen has empty and error states; every form has field-level errors and a success toast.
5. 375px checkpoint: no horizontal scroll except data tables, single-column forms, 44px touch targets.

### Later screens (still valid, not built)

- **Items list / view, with stock (T06):** on hand (read-only sum of movements) and a low-stock marker at or below reorder level, in `text-warning`. Mobile keeps name, on hand and price; the rest scrolls. Items form shows on hand read-only with the note "Updated by stock movements".
- **Onboarding interview (deferred, D8/D9):** the first run asks about the business and creates real records from the answers. Under two minutes of typing, every screen skippable, resumable from Settings, "Step X of 5" throughout. 1) What does your business do? — creates the company (name, ₹, time zone). 2) What do you buy and keep on the shelf? — item types with the right flags. 3) What do you assemble? — finished-good type with the recipe flag and a placeholder finished item. 4) Who do you sell to and buy from? — the first contact. 5) First item to sell — name, unit and selling price; HSN and GST left for the accountant. Done → dashboard with a setup checklist. Real copy only.

## Stack and rules

- Next.js 16 App Router, React 19, Tailwind v4, shadcn/ui ^4.23.0 on `@base-ui/react` ^1.9.0, `lucide-react` ^1.75.0, `sonner` ^2.0.8, `zod` ^4.6.7.
- Every control must name a real shadcn/ui component with its variant and size (Button, Input, Textarea, Select, Checkbox, Switch, Label, Form, Table, Card, Dialog, Sheet, DropdownMenu, Tabs, Badge, Separator, Sonner/Toast, Command, Alert, Skeleton, Breadcrumb, Sidebar). No custom control where a shadcn one exists. Where shadcn has none (e.g. a sortable data grid), say what you extend.
- Tokens only: no hex/rgb/hsl, no `text-red-500`, no arbitrary spacing. Values from the overhaul spec (O1) only.
- Five checkable coder rules (restated in §6).
- This document contains specs and file paths only. No code changes, no package installs by the Designer. Frontend installs missing shadcn components and `motion`.

## 1. Installed shadcn/ui components

File `src/frontend/components/ui/`:

| File | Exports | Variants / sizes | Notes |
|---|---|---|---|
| `button.tsx` | `Button`, `buttonVariants` | Variants: `default`, `outline`, `ghost`, `secondary`, `destructive`, `link`. Sizes: `xs`, `sm`, `default`, `lg`, `icon`, `icon-xs`, `icon-sm`, `icon-lg`. Default: `variant="default"`, `size="default"`. | Default variant = `bg-primary text-primary-foreground`; hover `bg-primary/80`. |
| `card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`, `CardAction` | Size `default`/`sm`. | `rounded-xl`, ring border; use for form sections and empty states. |
| `input.tsx` | `Input` | No size prop; hardcoded `h-8` (32 px). | Border `border-input`, focus ring `ring-ring`. Forms should use `h-9` (36 px) via `className` or `MoppoInput` — see OPEN-5. |
| `label.tsx` | `Label` | — | `text-sm leading-none font-medium`. One per field; required fields add `*` in `destructive`. |
| `sonner.tsx` | `Toaster` | — | Wraps sonner with lucide icons; theme from `next-themes`. **Not mounted anywhere** — see OPEN-2. |

Also installed but not yet used: `next-themes` (dark mode), `cn` + `class-variance-authority` (variants), `lucide-react` (icons).

## 2. Missing shadcn/ui components — Frontend installs these

The Designer does not install packages. Final install list is at the end of this document (§9).

| Component | Parts needed | Where used |
|---|---|---|
| `Select` | `Select`, `SelectTrigger`, `SelectContent`, `SelectItem` | Contacts type/status filters; Contacts form Type field; custom-field TYPE select; item-setup? |
| `Combobox` | `Combobox`, ... | (reserved; not yet assigned to a screen) |
| `Checkbox` | `Checkbox`, ... | Custom-field BOOLEAN inputs; Required / Show-as-column toggles in FieldForm |
| `Switch` | `Switch`, ... | Item-setup flags: Tracks stock / Can buy / Can sell / In recipe (BOM) |
| `Textarea` | `Textarea` | Custom-field Dropdown choices (one per line) |
| `Table` | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption` | Contacts list, item types list, units list |
| `Badge` | `Badge` (variants `default`, `secondary`, `outline`) | Contact type badges; item-setup flag badges; low-stock (forward ref, Items module) |
| `Dialog` | `Dialog`, `DialogTrigger`, `DialogContent`, `DialogTitle`, `DialogDescription` | Add/edit field dialog; add/edit item type dialog; add/edit unit dialog; ConfirmDialog wrapper |
| `Sheet` | `Sheet`, `SheetTrigger`, `SheetContent`, `SheetHeader`, `SheetFooter` | (reserved for mobile sidebar per DESIGN §6) |
| `Drawer` | `Drawer`, ... | (reserved; Sheet preferred per DESIGN §6) |
| `DropdownMenu` | `DropdownMenu`, ... | Row action menus (deferred; inline buttons used today) |
| `Tabs` | `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Custom fields Contacts/Items tabs |
| `Command` | `Command`, ... | Command palette Ctrl+K (V2 nice-to-have; deferred) |
| `Tooltip` | `Tooltip`, ... | Icon-button labels |
| `Skeleton` | `Skeleton` | Loading states on lists and forms |
| `Separator` | `Separator` | Visual dividers in forms |
| `Form` | `Form`, `FormField`, `FormItem`, `FormLabel`, `FormControl`, `FormMessage` | Uniform field + error wrapper (basis for `FormField` house wrapper) |
| `Alert` | `Alert`, `AlertTitle`, `AlertDescription` | Error/info banners (deferred; field-level errors used today) |
| `Pagination` | `Pagination`, ... | Contacts list Previous/Next (built from `Button` ghost until `Pagination` added — OPEN-18) |
| `Breadcrumb` | `Breadcrumb`, ... | (reserved) |
| `Sidebar` | `Sidebar`, `SidebarTrigger`, `SidebarContent`, ... | App shell (DESIGN §6; built in `app-shell.tsx`) |
| `ScrollArea` | `ScrollArea` | Table containers on mobile |
| `Collapsible` | `Collapsible`, `CollapsibleTrigger`, `CollapsibleContent` | Hidden-fields section in custom fields (replaces native `<details>` — OPEN-13) |

Also missing from `package.json`: `motion` (Framer Motion, import from `motion/react`) — required for all motion per DESIGN §4.

## 3. DESIGN.md token → shadcn usage map

| Token | Light | Dark | Use in shadcn composition |
|---|---|---|---|
| `background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` | Pages, cards, popovers |
| `foreground` (ink) | `oklch(0.21 0 0)` | `oklch(0.985 0 0)` | Headings, body text |
| `primary` (accent, indigo-blue) | `oklch(0.62 0.19 262)` | `oklch(0.70 0.17 262)` | `Button` default variant, active nav, selected `Badge` only |
| `primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.21 0 0)` | Text on primary |
| `secondary` | `oklch(0.965 0 0)` | `oklch(0.26 0 0)` | Subtle fills, off-state badges |
| `muted` | `oklch(0.965 0 0)` | `oklch(0.26 0 0)` | Table row hover, empty-state fills |
| `muted-foreground` | `oklch(0.55 0 0)` | `oklch(0.70 0 0)` | Captions, helper text, codes |
| `border` | black 12% | white 12% | Table borders, input borders, dividers |
| `input` | black 14% | white 14% | Input border, focus ring |
| `destructive` | `oklch(0.55 0.22 25)` | `oklch(0.68 0.20 25)` | `Button` destructive, Archive button, required asterisk `*`, field errors |
| `success` | `oklch(0.62 0.15 150)` | `oklch(0.55 0.16 150)` | Success toasts |
| `warning` | `oklch(0.72 0.18 70)` | `oklch(0.68 0.16 70)` | Low-stock badges (forward ref, Items module T05) |

The accent is for primary buttons, active navigation and selected badges only. Ink stays near-black for text.

Type scale (only these — rule 2): `text-xs` 12/16 400 (captions, badges); `text-sm` 14/20 400/500 (body, labels, inputs); `text-base` 16/24 400 (reading text); `text-lg` 18/28 500 (section intros); `text-xl` 20/28 600 (h2); `text-2xl` 24/32 600 (h1 page titles); `text-3xl` 30/36 600 (onboarding headlines). Font: Geist Sans; Geist Mono for money and stock figures.

Spacing (rule 1): only 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80 px. Page gaps 24; section padding 20; page padding 16 mobile / 24 desktop.

Radius: `sm` 6 / `md` 8 / `lg` 12 / `xl` 16. Borders instead of shadows; three elevations for overlays only (values not given — OPEN-17).

**CSS mismatch (OPEN-1):** `src/app/globals.css` does not implement DESIGN.md (`--foreground` is `0.145 0 0` not `0.21 0 0`; `--primary` is near-black not indigo-blue; `--radius` base is 10 px). Align CSS to DESIGN.md before building.

## 4. House wrappers to create once

Path: `src/frontend/components/moppo/` (kebab-case files, PascalCase exports). No bespoke duplicates of shadcn components.

### MoppoPage
Page shell: centered content column, page padding `px-4` mobile / `px-24` desktop? DESIGN §6 shell says content `px-8 py-8`; until the shell is built, pages are standalone columns. `MoppoPage` wraps `PageHeader` + main area. Layout component, no shadcn primitive.

### PageHeader
Row: left `h1` (`text-2xl` font-semibold `text-foreground`) + caption (`text-sm` `text-muted-foreground`); right action area. Desktop: action buttons inline; mobile: caption full width, primary action as full-width `Button` default (`w-full`) stacked below. Uses shadcn `Button` only.

### DataTable
shadcn `Table` + `TableHeader`/`TableBody`/`TableRow`/`TableHead`/`TableCell`/`TableCaption`, compact (`px-4 py-3`, `text-sm`), row hover `bg-muted` via motion (120 ms ease-out; reduced motion: none). Sortable columns are not shadcn — extend with clickable header + `ArrowUpDown` icon (OPEN-19). Wraps `EmptyState` / `Skeleton` for its own states.

### EmptyState
`Card` size `sm`, `border border-dashed`, rounded-xl, `text-center`, `text-sm` `text-muted-foreground`; optional leading `Button` default. Padding exception pending grid decision (OPEN-5 covers 36 px; apply same exception logic here).

### FormField
`Label` + control slot (`Input`/`Select`/`Textarea`/`Checkbox`/`Switch`) + error text `text-xs` `text-destructive` directly under the field (12 px); required asterisk `*` in `destructive`. One wrapper for every form field so labels and errors are uniform.

### ConfirmDialog
shadcn `Dialog`: title, description, `Button` destructive ("Archive contact") + `Button` outline ("Cancel"). Keeps its last title and description while it animates closed, so callers may clear the record it names on close.

### Error screen
`src/app/(app)/error.tsx` (inside the shell) and `src/app/error.tsx` (errors in the `(app)` layout itself, e.g. the session check): `EmptyState` with a warning icon, "Something went wrong loading this page.", `Button` "Try again" (refetches the page, then `reset()`) and `Button` outline "Go to Dashboard". No error details are shown.

## 5. Variant / size matrix

| Component | Variants | Sizes | Token use | When to use |
|---|---|---|---|---|
| `Button` | `default`, `outline`, `ghost`, `secondary`, `destructive`, `link` | `xs`, `sm`, `default`, `lg`, `icon-*` | `default` → `bg-primary`; `outline` → `border-border bg-background`; `destructive` → `bg-destructive/10 text-destructive` | Primary action = `default`; secondary = `outline`; delete/archive = `destructive`; navigation = `link` or `ghost` |
| `Input` | — | repo: `h-8` (32 px); forms `h-9` (36 px) | `border-input`, `ring-ring` | All text/email/number/date inputs |
| `Label` | — | `text-sm` `font-medium` | `foreground` | Every field; `*` in `destructive` if required |
| `Card` | — | `default`, `sm` | `border`, `bg-card`, `ring-foreground/10` | Form sections, empty states, field rows |
| `Toaster` | — | — | `popover` tokens | Success/error toasts, one mounted instance |

## 6. Five checkable coder rules (from DESIGN §8)

1. Spacing grid: every margin/padding/gap/size ∈ {4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80} px. Review: grep Tailwind classes for anything else. Exception candidate: 36 px input height (not enumerated; kept for forms per DESIGN §7 — OPEN-5).
2. One type scale: only the six text sizes and weights {400, 500, 600} from §3. Review: no other `text-*` classes or `font-*` weights.
3. Tokens only: no hex/rgb/hsl, no `text-red-500`, no inline colours. Review: grep for hardcoded colours. Existing violations: `text-red-500` in `LoginForm`, `SignupForm`, `ContactForm`, `CustomFieldsManager`, `CustomFieldInputs`; inline `bg-primary px-4` add button in contacts list — clean up when those screens are re-specified.
4. States everywhere: every screen has empty and error states; every form has field-level errors (`text-xs` `text-destructive` under the field) and a success toast (`sonner`, one mounted `Toaster`).
5. 375 px checkpoint: open every screen at 375 px; no horizontal scroll except data tables; single-column forms; 44 px touch targets.

## 10. v2 Visual Direction — App Shell, Colour, Density, Interaction, Screen Diffs

**REVISION (BLUE-LED DIRECTION):** Owner review rejected the WARM SAND palette. Section 10.2 (Colour) and 10.5 (Auth screens) below are revised to a BLUE-LED tonal system. All warm-sand values are superseded — do not build to them. This revision note supersedes the warm-sand OPEN entries (OPEN-31 resolved by this revision, OPEN-35 updated).

Owner verdict: the rebuilt UI feels generic, pages do not use screen width, and need colour and interaction. Functionality stays; the look must be pilot-ready. This section supersedes layout/colour/density/interaction guidance for every screen (existing and future). Frontend applies v2 to all screens immediately.

### 10.1 Layout — Real App Shell

**Desktop (≥1024 px):** persistent left sidebar (256 px, fixed) + top bar (56 px) + content area (flex-1). Sidebar uses `Sidebar` (shadcn) with collapsible groups: Work (Dashboard, Contacts, Items, Stock, Purchases, Production, Sales, Payments, Reports), Settings (Company, Custom fields, Item types and units, Customer groups and pricing, Team and roles, Tax — last four gated until built). Active nav item: `bg-primary/10` + left border `3px solid primary` (indigo-blue), icon and label in `text-primary`. Inactive: `text-muted-foreground`, hover `bg-muted`. Company name top-left in sidebar header (`text-lg` font-semibold).

**Top bar (56 px, fixed):** left — breadcrumb (`Breadcrumb` with `BreadcrumbList`/`BreadcrumbItem`/`BreadcrumbLink`/`BreadcrumbSeparator`/`BreadcrumbPage`) showing the current section path (e.g. "Settings / Item types"); center — empty (reserved for future global search/Command palette); right — user avatar `DropdownMenu` (`DropdownMenuTrigger` with avatar + name, `DropdownMenuContent` with the user's name and email, then "Sign out"; Profile and Settings items come back when those pages exist). **No page title in the top bar** — the page title lives only in the content area as the h1.

**Content area:** max-width **1280 px** centered, horizontal padding 24 px, vertical padding 24 px. The first element is always a `PageHeader` (see §4) containing the **sole page h1** (`text-2xl` font-semibold `text-foreground`) + optional caption (`text-sm` `text-muted-foreground`) + optional trailing actions. No duplicate heading in the top bar. Page background is `background` (not a separate wrapper). Sidebar background: `sidebar` token (light `oklch(0.98 0.008 250)`, dark `oklch(0.18 0.008 250)` — BLUE-LED). Border between sidebar and content: `border-r border-border`.

**Per-screen-type h1 rule:**
- **List pages** (Contacts, Items, Stock, etc.): `PageHeader` h1 = plural noun ("Contacts", "Items") + caption with active count ("{n} active contacts").
- **Form pages** (new/edit): `PageHeader` h1 = action + noun ("Add contact", "Edit item") or entity name on edit; caption only if archived ("This contact is archived.").
- **Settings pages** (Custom fields, Item types, etc.): `PageHeader` h1 = section name ("Custom fields", "Item types and units"); caption = one-line purpose summary.

**Mobile (<1024 px):** top bar (56 px) with hamburger (`SidebarTrigger`), breadcrumb (truncated to current page), user avatar `DropdownMenu` (same items as desktop). Hamburger opens right `Sheet` (shadcn `Sheet`) containing the same nav groups. Content full-width with 16 px horizontal padding. `Sheet` backdrop `bg-black/30`, panel width 288 px max.

**Breakpoint:** 1024 px (Tailwind `lg:`). Desktop sidebar always visible; mobile uses `Sheet`.

**Shadcn components used:** `Sidebar`, `SidebarTrigger`, `SidebarContent`, `SidebarGroup`, `SidebarGroupLabel`, `SidebarMenu`, `SidebarMenuItem`, `SidebarMenuButton`, `SidebarSeparator`, `Sheet`, `SheetTrigger`, `SheetContent`, `SheetHeader`, `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuItem`, `DropdownMenuSeparator`, `Breadcrumb`, `BreadcrumbList`, `BreadcrumbItem`, `BreadcrumbLink`, `BreadcrumbSeparator`, `BreadcrumbPage`, `Avatar`, `AvatarImage`, `AvatarFallback`.

### 10.2 Colour — BLUE-LED Tonal System (maps to DESIGN.md tokens + CSS variables)

Owner decision: BLUE-LED direction. The page uses a blue tonal system — not a saturated blue page, but a family of distinguishable blue tints that give the app a cohesive "blue" feel while keeping tables/forms readable. The indigo-blue accent (`--primary`) stays unchanged. This **replaces** the warm-sand base (it does not layer on top); warm-sand values are fully superseded. Every colour has a dark-mode value in the same table (`.dark` block in `globals.css`), though only light ships now — no toggle. Update `src/app/globals.css` `:root` and `.dark` to match exactly — this resolves OPEN-1 and supersedes OPEN-31.

| Token (CSS var) | Light (blue-led) | Dark (defined, unused) | Purpose |
|---|---|---|---|
| `--background` | `oklch(0.965 0.018 250)` | `oklch(0.16 0.015 250)` | Page background — **very light blue tint**, calm and spacious |
| `--foreground` | `oklch(0.18 0.01 255)` | `oklch(0.98 0.005 255)` | Primary text (ink) — deep blue-black for readability |
| `--card` | `oklch(1 0 0)` | `oklch(0.17 0.01 255)` | Card/surface — **pure white** (light) / deep blue-grey (dark) for maximum contrast |
| `--card-foreground` | `oklch(0.18 0.01 255)` | `oklch(0.98 0.005 255)` | Text on cards |
| `--popover` | `oklch(1 0 0)` | `oklch(0.17 0.01 255)` | Popover/dialog/sheet background |
| `--popover-foreground` | `oklch(0.18 0.01 255)` | `oklch(0.98 0.005 255)` | Text on popovers |
| `--primary` | `oklch(0.62 0.19 262)` | `oklch(0.70 0.17 262)` | **Indigo-blue accent** (owner-approved, unchanged) — primary buttons, active nav, selected badges only |
| `--primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.21 0 0)` | Text on primary |
| `--secondary` | `oklch(0.94 0.022 250)` | `oklch(0.22 0.015 250)` | Subtle fills, hover on secondary buttons — **light blue tint** |
| `--secondary-foreground` | `oklch(0.25 0.04 255)` | `oklch(0.90 0.02 255)` | Text on secondary — readable blue-grey |
| `--muted` | `oklch(0.92 0.025 250)` | `oklch(0.20 0.018 250)` | Table row hover, disabled fills, empty states — **deeper blue tint** |
| `--muted-foreground` | `oklch(0.45 0.025 255)` | `oklch(0.72 0.02 255)` | Captions, helper text, placeholder — **blue-grey**, not warm |
| `--accent` | `oklch(0.94 0.022 250)` | `oklch(0.22 0.015 250)` | Accent hover (same as secondary) |
| `--accent-foreground` | `oklch(0.25 0.04 255)` | `oklch(0.90 0.02 255)` | Text on accent |
| `--border` | `oklch(0.88 0.018 250)` | `oklch(0.28 0.012 250)` | **Blue-grey** — borders, dividers, input borders |
| `--input` | `oklch(0.85 0.02 250)` | `oklch(0.30 0.015 250)` | Input border, focus ring |
| `--ring` | `oklch(0.62 0.19 262)` | `oklch(0.70 0.17 262)` | Focus ring (matches primary) |
| `--destructive` | `oklch(0.55 0.22 25)` | `oklch(0.68 0.20 25)` | Danger actions, errors (unchanged) |
| `--destructive-foreground` | `oklch(0.985 0 0)` | `oklch(0.21 0 0)` | Text on destructive |
| `--success` | `oklch(0.62 0.15 150)` | `oklch(0.55 0.16 150)` | Success toasts, positive badges (unchanged) |
| `--warning` | `oklch(0.72 0.18 70)` | `oklch(0.68 0.16 70)` | Low-stock badges, warnings (unchanged) |
| `--sidebar` | `oklch(0.98 0.008 250)` | `oklch(0.18 0.008 250)` | **Sidebar background — LIGHT blue-tinted**, distinct from card |
| `--sidebar-foreground` | `oklch(0.20 0.015 255)` | `oklch(0.97 0.005 255)` | Sidebar text |
| `--sidebar-primary` | `oklch(0.62 0.19 262)` | `oklch(0.70 0.17 262)` | Active nav accent |
| `--sidebar-primary-foreground` | `oklch(0.985 0 0)` | `oklch(0.21 0 0)` | Active nav text |
| `--sidebar-accent` | `oklch(0.93 0.02 250)` | `oklch(0.21 0.015 250)` | Sidebar hover |
| `--sidebar-accent-foreground` | `oklch(0.25 0.04 255)` | `oklch(0.90 0.02 255)` | Sidebar hover text |
| `--sidebar-border` | `oklch(0.88 0.018 250)` | `oklch(0.28 0.012 250)` | Sidebar right border |
| `--sidebar-ring` | `oklch(0.62 0.19 262)` | `oklch(0.70 0.17 262)` | Sidebar focus ring |

**Blue tint scale (for reference — 4 distinguishable steps):**
1. `--background` `oklch(0.965 0.018 250)` — page base
2. `--sidebar` `oklch(0.98 0.008 250)` — sidebar (slightly lighter/whiter)
3. `--secondary` `oklch(0.94 0.022 250)` — fills, hover
3. `--muted` `oklch(0.92 0.025 250)` — row hover, disabled (deepest tint)

**Radius:** `--radius` = 10 px (base). `--radius-sm` = 6 px, `--radius-md` = 8 px, `--radius-lg` = 12 px, `--radius-xl` = 16 px. Matches DESIGN §3.

**Shadows (three elevations for overlays only — resolves OPEN-17):**
- Elevation 1 (dropdowns, tooltips): `0 1px 3px 0 rgb(0 0 0 / 0.08), 0 1px 2px -1px rgb(0 0 0 / 0.08)`
- Elevation 2 (dialogs, sheets): `0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)`
- Elevation 3 (modal dialogs): `0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`
Applied via `shadow-[elevation]` utilities or `data-[state=open]:shadow-elevation-*` in component variants. No shadows on cards or page elements — borders only.

**Sidebar treatment:** LIGHT blue-tinted sidebar (`--sidebar`). Active item: indigo fill `bg-primary/10` + left border `3px solid primary` + icon/label `text-primary`. Inactive: `text-sidebar-foreground`, hover `bg-sidebar-accent`. Clear section grouping via `SidebarGroupLabel` in `text-xs uppercase font-medium text-sidebar-foreground/70`.

**Semantic colour usage (colour for meaning):**
- Status badges: Active → `Badge` variant `default` (`bg-primary/10 text-primary`); Archived → `Badge` variant `secondary` (`bg-secondary text-secondary-foreground`); Draft/Pending → `Badge` variant `outline` (`border-border`).
- Low stock: `Badge` variant `destructive` (`bg-destructive/10 text-destructive`) when on hand ≤ reorder level.
- Item type chips: `Badge` variant `secondary` with type icon.
- Success toast: `success` background, `success-foreground` text.
- Warning toast: `warning` background, `warning-foreground` text.
- Error toast: `destructive` background, `destructive-foreground` text.

### 10.3 Density & Hierarchy — Numbers Only

| Element | Size / Spacing | Token |
|---|---|---|
| Page title (h1) | `text-2xl` 24/32, weight 600 | `text-foreground` |
| Section title (h2) | `text-xl` 20/28, weight 600 | `text-foreground` |
| Section intro / description | `text-lg` 18/28, weight 500 | `text-muted-foreground` |
| Field label | `text-sm` 14/20, weight 500 | `text-foreground` |
| Input / Select / Textarea | `h-9` (36 px), `px-3`, `text-sm` | `border-input`, `ring-ring` |
| Button default | `h-9` (36 px), `px-4`, `text-sm` weight 500 | `bg-primary` |
| Button outline/ghost/secondary | `h-9`, `px-4`, `text-sm` | per variant |
| Button sm | `h-8` (32 px), `px-3`, `text-xs` | per variant |
| Card padding (default) | `p-5` (20 px) | `bg-card`, `border-border`, `rounded-xl` |
| Card padding (sm) | `p-4` (16 px) | |
| Table cell padding | `px-4 py-3` | `text-sm` |
| Table header | `px-4 py-3`, `text-xs` uppercase, `font-medium`, `text-muted-foreground`, `bg-muted/50` |
| Row hover | `bg-muted` via 120 ms ease-out | `muted` |
| Page gap (between sections) | 24 px (`gap-6` or `space-y-6`) | |
| Section internal gap | 16 px (`gap-4` or `space-y-4`) | |
| Content max-width | **1280 px** | `max-w-[1280px] mx-auto` |
| Sidebar width | 256 px (collapsed: 64 px — future) | |
| Top bar height | 56 px | `h-14` |
| Mobile horizontal padding | 16 px (`px-4`) | |
| Desktop horizontal padding | 24 px (`px-6`) | |

### 10.4 Interaction — Motion, Hover, Focus, States

**Motion (motion package, respects `prefers-reduced-motion`):**

| Element | Trigger | Animation | Duration / Easing | Reduced Motion |
|---|---|---|---|---|
| Page entry | route change | opacity 0→1, y 8→0 | 160 ms `cubic-bezier(0.16,1,0.3,1)` | opacity only |
| Sidebar item hover | pointer | bg `muted` | 120 ms ease-out | none |
| Sidebar active item | route match | left border 3px primary | instant | instant |
| Row hover (tables) | pointer | bg `muted` | 120 ms ease-out | none |
| Row selection (if any) | click | bg `primary/10` + left border | 120 ms ease-out | instant |
| Dialog open | trigger | overlay 0→0.5; panel scale 0.97→1 + fade | 180 ms ease-out | instant |
| Sheet open | trigger | slide x 100%→0 + fade | 200 ms ease-out | instant |
| Dropdown/Select open | click | scale-y 0.95→1 + fade | 150 ms ease-out | instant |
| Toast appear | mount | y 12→0 + fade | 220 ms ease-out | instant |
| Toast dismiss | swipe/timeout | y 0→12 + fade | 180 ms ease-out | instant |
| Button press | mousedown | scale 1→0.98 | 80 ms ease-out | instant |
| Badge add | mount | scale 0.95→1 | 120 ms ease-out | instant |
| List reorder | drag/move | x/y spring | stiffness 300, damping 30, mass 1 | instant |
| Skeleton pulse | mount | opacity 0.4→1 | 1200 ms ease-in-out infinite | none |

**Hover / Focus states:**
- All interactive elements: `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2` (ring-offset = `background`).
- `Button`: hover per variant (default `bg-primary/90`, outline `bg-muted`, ghost `bg-muted`, secondary `bg-secondary/80`, destructive `bg-destructive/90`); active `scale-[0.98]`.
- `SidebarMenuButton`: hover `bg-sidebar-accent text-sidebar-accent-foreground`; active `bg-sidebar-primary/10 text-sidebar-primary` + left border.
- `TableRow`: hover `bg-muted`; selected `bg-primary/10` + `border-l-3 border-primary`.
- `Input`/`Select`/`Textarea`: hover `border-input/80`; focus `border-ring ring-2 ring-ring/20`.
- `Badge`: no hover.

**Button variants in use:**
- Primary action (save, create, add): `variant="default" size="default"`
- Secondary action (cancel, back): `variant="outline" size="default"`
- Destructive (archive, delete): `variant="destructive" size="default"`
- Navigation / low emphasis: `variant="ghost" size="default"` or `size="sm"`
- Icon-only: `variant="ghost" size="icon"`

**Inline form validation:**
- Error: field `Input` gets `aria-invalid`, border `border-destructive`, ring `ring-destructive/20`; error text `text-xs text-destructive` directly under field (12 px gap).
- Success (async unique checks): field gets `border-success` ring `ring-success/20`; success text `text-xs text-success` (optional).
- Required asterisk: `text-destructive` inline with label.

**Loading skeletons:**
- List pages: `Skeleton` rows matching `DataTable` columns (height `h-10` for table rows, `h-8` for cells).
- Forms: `Skeleton` `h-9 w-full` for inputs, `h-9 w-48` for selects.
- Empty states while loading: `Skeleton` `h-20 w-full` for card.

**Empty states:**
- Always: `Card` size `sm`, `border-dashed`, `p-8`, centered, `text-sm text-muted-foreground`.
- With action: leading `Button` default ("Add contact", "Add item", "Add field").
- Copy: specific, not generic — "No contacts yet. Add your first customer or supplier." / "No items match your search."

**Toasts (sonner):**
- Success: green icon, `bg-success text-success-foreground`, 3000 ms.
- Error: red icon, `bg-destructive text-destructive-foreground`, 5000 ms, action "Dismiss".
- Warning: amber icon, `bg-warning text-warning-foreground`, 4000 ms.
- Loading: spinner icon, `bg-muted text-muted-foreground`, indefinite.
- Contact and item forms give their toasts one id per form (`contact-form`, `item-form`): a new error replaces the last one, and the success toast replaces any error left from an earlier try.

### 10.5 Re-spec of Four Screens — Exact Changes (BLUE-LED REVISION)

#### 10.5.1 /login — Sign in (replaces §7.1)

**Layout — two-panel symmetrical composition (desktop ≥1024 px):**
- Viewport split: left **branded panel** 48% width (min 420px, max 560px), right **card panel** 52%.
- Left panel: solid `--primary` background (`bg-primary`), vertical center content. Contains: logo/icon `Building2` size 10 (`text-primary-foreground`), headline "Welcome back" (`text-3xl` weight 600 `text-primary-foreground`), sub-headline "Sign in to your Moppo workspace" (`text-lg` `text-primary-foreground/85`), and a small illustrated accent (optional `Badge` "v1.0" `variant="outline"` `text-primary-foreground` `border-primary-foreground/20`).
- Right panel: centered card, max-w `420px`, `p-8` (32px), `bg-card` `border-border` `rounded-xl` elevation 1. Card sits vertically centered in panel with 48px top/bottom breathing room.
- Gap between panels: 0 (edge-to-edge). Page background not visible on desktop — panels fill viewport.
- Mobile (<1024 px): single centred card max-w `400px`, `p-6`, `bg-card` on `bg-background` (blue tint visible), 40px vertical padding top/bottom.

**Component checklist (shadcn primitives only):**
`Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `Form`, `FormField`, `FormItem`, `FormLabel`, `FormControl`, `FormMessage`, `Input`, `Label`, `Button` (variants: `default`, `secondary`), `Separator`, `Badge`, `Alert` (for form-level errors), `Tooltip` (for password hint if needed).

**Components (right card panel):**
- `Card` → `CardHeader`: `CardTitle` "Welcome back" (`text-2xl` weight 600), `CardDescription` "Enter your credentials to continue" (`text-sm` `text-muted-foreground`).
- `Form` with `FormField` ×2:
  - `FormLabel` "Email", `Input` `type="email"` `autoComplete="email"` required, placeholder "you@company.com".
  - `FormLabel` "Password", `Input` `type="password"` `autoComplete="current-password"` required, placeholder "••••••••".
- `Button` variant `default` size `default` `w-full` "Sign in" (loading → `Loader2` icon + "Signing in…", disabled).
- `Separator` horizontal with centered "or" (`text-xs` `text-muted-foreground`).
- `Button` variant `secondary` size `default` `w-full` "Create account" → `/signup` (uses `Button` as `asChild` with `next/link`). **Secondary button treatment:** `bg-secondary` `text-secondary-foreground` `border-border` `hover:bg-secondary/80` `active:bg-secondary` `focus-visible:ring-2 focus-visible:ring-ring` — visibly a button on the card surface, not invisible.
- `Alert` variant `destructive` (conditionally) for form-level errors: "Invalid credentials. Please try again."

**States:** field-level errors via `FormMessage` (`text-xs` `text-destructive`); form-level `Alert` on submit error; toast on network error; success → redirect to `/dashboard` (or onboarding per OPEN-6).

**Tokens:** left panel `bg-primary` `text-primary-foreground`; right card `bg-card` `border-border` `text-card-foreground`; inputs `border-input` `focus:border-ring` `focus:ring-ring/20`; primary button `bg-primary` `text-primary-foreground`; secondary button `bg-secondary` `text-secondary-foreground` `border-border`; divider `border-border`; error text `text-destructive`.

**Diff from previous:** two-panel split uses viewport (not floating card), left branded panel in primary blue, right card wider (420px) with balanced padding, secondary button uses `variant="secondary"` (visible surface), `Alert` for form errors, more shadcn primitives (`FormField`, `FormMessage`, `Badge`).

#### 10.5.2 /signup — Create account (replaces §7.2)

**Layout:** same two-panel composition as /login. Left panel: `Building2` icon size 10, headline "Welcome to Moppo" (`text-3xl`), sub-headline "Set up your business in a few minutes" (`text-lg` `text-primary-foreground/85`). Right panel: centred card max-w `420px`, `p-8`.

**Component checklist:** same as /login plus `Checkbox` (for terms), `Textarea` (not used here but reserved).

**Components (right card panel):**
- `Card` → `CardHeader`: `CardTitle` "Create your account" (`text-2xl` weight 600), `CardDescription` "Enter your details to get started" (`text-sm` `text-muted-foreground`).
- `Form` with `FormField` ×4:
  - `FormLabel` "Your name", `Input` required `autoFocus` `autoComplete="name"`.
  - `FormLabel` "Email", `Input` `type="email"` `autoComplete="email"` required.
  - `FormLabel` "Password", `Input` `type="password"` `autoComplete="new-password"` required `minLength={8}`.
  - `FormLabel` "Company name", `Input` required `autoComplete="organization"`.
- `FormField` with `Checkbox` (terms): "I agree to the Terms of Service and Privacy Policy" — `Checkbox` + `Label` inline, required.
- `Button` variant `default` size `default` `w-full` "Create account" (loading → `Loader2` + "Creating…").
- `Separator` horizontal with "or".
- `Button` variant `secondary` size `default` `w-full` "Sign in" → `/login`.

**States:** field-level Zod errors via `FormMessage`; `Checkbox` validation error inline; form-level `Alert` on submit error; toast on network error; success → redirect per OPEN-6.

**Tokens:** identical to /login. Checkbox uses `border-input` `focus:ring-ring` `data-[state=checked]:bg-primary` `data-[state=checked]:text-primary-foreground`.

**Diff from previous:** two-panel split, wider card (420px), terms checkbox with `Checkbox` primitive, secondary button `variant="secondary"`, `FormMessage` for inline errors, `Alert` for form errors.

### 10.5.5 Password Field Standard (applies to /login, /signup, and any password field)

**Show/Hide toggle:**
- Icon button inside the `Input` on the far right, **40x40 px tap target** (`size-10` wrapper, `flex items-center justify-center`), `type="button"`.
- Icon: `Eye` (show) / `EyeOff` (hide) from `lucide-react`, size 16 (`size-4`).
- States: default `text-muted-foreground/60`, hover `text-foreground`, focus-visible `ring-2 ring-ring ring-offset-2` (offset = `card`).
- `aria-label`: "Show password" / "Hide password"; `aria-pressed` mirrors visibility state.
- `Input` gets `pr-12` (48 px) so text never overlaps the icon; caret and value unchanged on toggle; focus stays in the field.
- Implementation: `Button` `variant="ghost" size="icon"` with `tabIndex={-1}` so it doesn't enter the tab order; click toggles `type` between `"password"` and `"text"`.

**Caps Lock warning:**
- When the password field is focused and Caps Lock is on, show a line **directly under the field** (12 px gap, same as field errors): `text-xs` `text-warning` "Caps Lock is on — passwords are case-sensitive." with `Warning` icon size 12 inline.
- Uses `getModifierState("CapsLock")` on `keydown`/`keyup`; updates live region (`aria-live="polite"`).
- Dismisses automatically when Caps Lock turns off or field loses focus.

**Autocomplete & input types (per field):**
| Field | `type` | `autoComplete` |
|---|---|---|
| Email (login) | `email` | `email` |
| Email (signup) | `email` | `email` |
| Password (login) | `password` | `current-password` |
| Password (signup) | `password` | `new-password` |
| Name | `text` | `name` |
| Company name | `text` | `organization` |

**Inline error text:**
- Every field with an error gets `aria-invalid="true"` and `aria-describedby` pointing to the error `FormMessage` `id`.
- Error text: `text-xs` `text-destructive`, 12 px gap under the field.
- Never rely on colour alone — icon (`AlertCircle` size 12) precedes the message.

**Submit button loading state:**
- `Button` `disabled` + `Loader2` icon (size 16, `animate-spin`) + "Signing in…" / "Creating…" text.
- Double-submit blocked: form `onSubmit` sets a `submitting` ref; early return if already submitting.

**Focus order on mount:**
- Focus lands on the **first empty required field** (email on login, name on signup).
- If all fields have values (e.g. browser autofill), focus stays on the first field.

#### 10.5.6 Small Conventions — Missing Affordances on Existing Screens

Frontend adds these to every screen (login, signup, contacts list, contact form, custom fields, item setup) in the same pass. Exact values, no mood words.

| Affordance | Where | Spec |
|---|---|---|
| **Inline help text** | Any field with a hint (e.g. SKU format, HSN digits, GST slabs) | `text-xs` `text-muted-foreground` under the field, 8 px gap, no icon. Not an error — just context. |
| **Empty state with action** | Every list page (contacts, items, custom fields, item types, units) | `Card` `size="sm"` `border-dashed` `p-8` centered; leading `Button` `variant="default"` with the primary create action ("Add contact", "Add item", "Add field"). Copy: "No {items} yet. Add your first {item}." |
| **Loading skeleton** | Every list and form while data loads | List: `Skeleton` rows matching final columns (`h-10` rows, `h-8` cells). Form: `Skeleton` `h-9 w-full` per input, `h-9 w-48` per select. Same border-radius as final. Pulse 1200 ms ease-in-out. No layout shift. |
| **Keyboard hint (power-user)** | Any screen with keyboard shortcuts (custom fields reorder: Alt+Up/Down; Command palette: Ctrl+K) | Footer of the card or page: `text-xs` `text-muted-foreground/60` "Alt+↑/↓ to reorder" / "Ctrl+K to search". Hidden on touch (`@media (hover: none)`). |
| **Focus-visible outline** | Every interactive element | `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2` (offset = `background` on page, `card` on cards). No `outline-none` without replacement. |
| **Disabled state clarity** | Buttons, inputs, selects, checkboxes | `disabled:opacity-50 disabled:cursor-not-allowed` + `aria-disabled="true"`. Inputs: `bg-input/50`. |
| **Required asterisk** | Every required field label | `<span className="text-destructive" aria-hidden="true">*</span>` inline after label text. |
| **Toast stack limit** | App-wide | Max 3 toasts visible; oldest dismissed when 4th arrives. Persistent error toasts (5000 ms) not auto-dismissed on hover. |
| **Form submit blocked on invalid** | All forms | Native `required` + `FormMessage` errors; submit button not disabled but early return in handler if any `aria-invalid`. |
| **Page title + caption rhythm** | Every `PageHeader` | h1 `text-2xl` weight 600; caption `text-sm` `text-muted-foreground`; gap 2 (8 px). Always present. |

**New OPEN items (small conventions):**

| ID | Question | Recommended default | Owner-only? |
|---|---|---|---|
| OPEN-45 | Inline help text under fields with hints — use for SKU, HSN, GST, reorder level? | Yes — as specified | No |
| OPEN-46 | Keyboard hint footer on custom fields page (Alt+↑/↓) — keep? | Yes | No |
| OPEN-47 | Toast stack limit 3 — approved? | Yes | No |

#### 10.5.3 /contacts — Contacts list (replaces §7.4)

**Layout:** full app shell (sidebar + top bar). Content area max-w 1280px, `px-6 py-6`.

**Components:**
- `PageHeader` (replaces old header): left `h1` "Contacts" + caption "{n} active contacts"; right `Button` default "+ Add contact" (`size="default"`). Mobile: caption full width, button stacked `w-full`.
- Filters row: `Input` search (`w-full sm:w-72`, placeholder "Search name, phone, email, code"), `Select` type (All / Customers / Suppliers), `Select` status (Active / Archived). Gap 2.
- `DataTable` (shadcn `Table`): columns Name (link, SKU/code under in `text-xs text-muted-foreground`), Type (`Badge` variant `default` for Customer, `secondary` for Supplier, `outline` for Both), Phone, custom columns, Credit limit (`font-mono text-right`, `₹` en-IN). Row hover `bg-muted` 120 ms. At 375 px: show Name, Type badge, Phone only — rest horizontal scroll.
- `EmptyState` card with "+ Add contact" button.
- Pagination: `Button` ghost Previous/Next + "Page X of Y".

**States:** `Skeleton` rows while loading; toast on error; empty states as above.

**Tokens:** page `bg-background`; table `border-border`; header `bg-muted/50`; row hover `bg-muted`; badges per type; credit limit `font-mono`; pagination `text-muted-foreground`.

**Diff from §7.4:** full-width in shell (not narrow column), max-w 1280px, `PageHeader` component, `Badge` for type (not plain text), tinted page background, elevated cards for empty state, proper row hover motion, pagination buttons as `Button` ghost.

#### 10.5.4 /contacts/new & /contacts/[id] — Contact form (replaces §7.5)

**Layout:** full app shell, content max-w 800px (forms narrower than lists), `px-6 py-6`.

**Components:**
- `PageHeader`: h1 "Add contact" / contact name; right: edit mode only `Button` variant `destructive` "Archive contact" (or "Restore") gated `canArchive`.
- Form sections as `Card` default `p-5` with `CardTitle` ("Basic details", "Address", "Extra details"), gap 6 between cards.
- Each field: `FormField` → `Label` + control (`Input`/`Select`/`Textarea`/`Checkbox`). Required asterisk `text-destructive`.
- Type: `Select` (Customer / Supplier / Both).
- Custom fields block: `CustomFieldInputs` (same as before).
- Buttons row (sticky bottom on mobile): `Button` default "Add contact" / "Save changes" (loading → "Saving…"), `Button` outline "Cancel" → `/items` (wait — `/contacts`), edit only: `Button` destructive "Archive contact" / "Restore contact" (gated).

**States:** field-level errors under field (12 px, `text-xs text-destructive`); submit loading disables all buttons; success toast "Contact added." / "Contact saved." / "Contact archived."; redirect to `/contacts`.

**Tokens:** page `bg-background`; cards `bg-card border-border`; inputs `h-9 border-input`; section titles `text-xl`; labels `text-sm font-medium`; button primary `bg-primary`.

**Diff from §7.5:** form in shell with max-w 800px (not full narrow column), `PageHeader` with destructive archive button on right, `Card` sections with elevation 1, `FormField` wrapper for uniform errors, proper focus rings, sticky button row on mobile.

### 10.6 One-Line Diff for Remaining Specs

- **Custom fields (§7.6):** move into app shell; content max-w 900px; `Tabs` for Contacts/Items; `Dialog` for add/edit field; `Collapsible` for hidden fields; `Badge` for type/required/in-list chips; tinted page, card elevation 1.
- **Item types/units (§7.7):** app shell; content max-w 1000px; `Tabs` for Types/Units; `DataTable` with flag `Badge` (Yes `default`, No `secondary`); `Dialog` for add/edit with `Switch` toggles; `Select` for unit rename; tinted page, card elevation 1.
- **Items (§7.8):** app shell; list max-w 1280px, form max-w 800px; low-stock `Badge` variant `destructive`; GST rate `Input` with slab chips (0/5/12/18/28) as `Badge` suggestions; on-hand read-only `font-mono text-muted-foreground` with helper text; archive/restore `Button` destructive/outline gated.

### 10.7 New OPEN Items (v2) — UPDATED FOR BLUE-LED REVISION

| ID | Question | Recommended default | Owner-only? |
|---|---|---|---|
| OPEN-28 | Content max-width: 1280 px for lists, 800 px for forms, 900 px for custom fields, 1000 px for item-setup? | Yes — as stated above | No |
| OPEN-29 | Sidebar collapsed state (64 px icons-only) — build now or defer? | Defer — full 256 px only for V1 | No |
| OPEN-30 | Auth pages (login/signup) — two-panel split on desktop, centred card on mobile? | **Supersedes** previous OPEN-30: two-panel split (left branded 48% / right card 52%) on desktop ≥1024px; centred card max-w 400px on mobile. Confirmed. | No |
| OPEN-31 | Page background: BLUE-LED `oklch(0.965 0.018 250)` light / `oklch(0.16 0.015 250)` dark? | **Supersedes** warm-sand OPEN-31: BLUE-LED tonal system, indigo-blue accent unchanged. Resolved by owner. | **Yes** — was owner-only, now resolved |
| OPEN-32 | Card elevation 1 shadow on all cards (forms, empty states, dialogs)? | Yes — per three-elevation system | No |
| OPEN-33 | Status badge variants: Active `default`, Archived `secondary`, Draft `outline` — confirmed? | Yes | No |
| OPEN-34 | GST rate slab chips as `Badge` suggestions — click fills input? | Yes — clickable chips, not enforced | No |
| OPEN-35 | Dark-mode palette fully defined in globals.css but unused (no toggle ships in V1) — keep? | Keep — defined for future dark-mode toggle; no runtime cost | No |
| OPEN-36 | Secondary button on auth cards: `variant="secondary"` with `bg-secondary` `text-secondary-foreground` `border-border` — confirmed? | Yes — visibly a button, not invisible | No |
| OPEN-37 | Auth card max-width 420px (desktop) / 400px (mobile) with p-8 / p-6 padding — confirmed? | Yes — proportions as specified | No |
| OPEN-38 | Left branded panel on auth pages: solid `bg-primary` with logo, headline, sub-headline — confirmed? | Yes — uses viewport, symmetrical composition | No |

## 7. Screen specs

Common: every page is a server component doing `getSession()` → `redirect("/login")`; data entry routes are `requireSession()` (contacts, custom fields); item-setup routes are `requireRole(["OWNER","ADMIN"])`. The DESIGN §6 app shell is built (`src/frontend/components/moppo/app-shell.tsx`): fixed 256 px sidebar with Work/Settings groups, 56 px top bar with account menu, and a right `Sheet` under 1024 px. Every page below renders inside it via the `src/app/(app)/layout.tsx` route group layout.

Existing pattern: `useActionState` with server actions; result shape `{ ok: true, id? }` / `{ errors: string[] }`.

### 7.1 /login — Sign in

**Path:** `src/app/login/page.tsx` (server), `src/frontend/features/auth/LoginForm.tsx` (client)

**Layout & grid:** `min-h-screen`, centered column `max-w-sm`, `gap-6`, `p-6`; single column at 375 px; 44 px touch targets (rule 5).

**Components:** `Label` + `Input` (email, `type="email"`, required); `Label` + `Input` (password, `type="password"`, required); `Button` variant `default` size `default` `w-full` ("Sign in", disabled + "Signing in…" while pending); `next/link` to `/signup` ("Create an account") — `next/link` is not shadcn; style as `text-primary` underline hover.

**States:** loading → `pending`: submit disabled, label "Signing in…"; error → `state.error` from action: field-level text under the field, `text-xs` `text-destructive`, plus error toast once Toaster mounted (OPEN-7); empty: n/a; no-permission: session exists → `redirect("/dashboard")` (already in page).

**Focus order:** Email input → Password input → Sign in → Create an account link.

**Copy:** h1 "Welcome back"; caption "Sign in to Moppo."; labels "Email", "Password"; button "Sign in"; footer "New to Moppo? Create an account".

**Tokens:** h1 `text-2xl` font-semibold `text-foreground`; caption `text-sm` `text-muted-foreground`; labels `text-sm` font-medium; inputs `border-input`; errors `text-xs` `text-destructive`; button `bg-primary` (default variant).

### 7.2 /signup — Create account

**Path:** `src/app/signup/page.tsx` (server), `src/frontend/features/auth/SignupForm.tsx` (client)

**Layout & grid:** same as `/login`.

**Components:** `Label` + `Input` (Your name, required, autoFocus); `Label` + `Input` (Email, email); `Label` + `Input` (Password, password, `minLength={8}`, required); `Label` + `Input` (Company name, required); `Button` default `w-full` ("Create account" / "Creating…"); `next/link` to `/login` ("Sign in").

**States:** loading → `pending`: disabled, label "Creating…"; error → Zod issues from action → field-level `text-xs` `text-destructive` list; empty: n/a; no-permission: session → `/dashboard`.

**Focus order:** Name → Email → Password → Company name → Create account → Sign in link.

**Copy:** h1 "Welcome to Moppo"; caption "Set up your business in a minute."; labels "Your name", "Email", "Password", "Company name"; button "Create account"; footer "Already have an account? Sign in".

**Tokens:** as `/login`.

**OPEN-6:** after successful signup — go straight to `/dashboard`, or start the 5-screen onboarding interview when the company has no setup? Not decided by owner; do not build onboarding screens yet.

### 7.3 /logout — Sign out

**Trigger:** `Button` variant `outline` on the dashboard header ("Sign out"), posts to `logoutAction`, then `redirect("/login")`. No confirmation today.

**OPEN-20:** wrap in `ConfirmDialog` ("Sign out of Moppo?")? Keep direct per existing behaviour; flagged.

**Tokens:** `Button` outline (`border-border`, `bg-background`, hover `bg-muted`).

### 7.4 /contacts — Contacts list

**Path:** `src/app/contacts/page.tsx` (server), `src/frontend/features/contacts/ContactsFilters.tsx` (client)

**Layout & grid (per DESIGN §7):**
- `PageHeader`: h1 "Contacts"; caption "{n} active contacts" / "{n} archived contacts"; `Button` default "+ Add contact" — inline right on desktop; full width (`w-full`) stacked below on mobile.
- Filters row (flex wrap, gap 2): `Input` search (`w-full sm:w-72`, placeholder "Search name, phone, email or code", debounce 300 ms), `Select` type ("All contacts" / "Customers" / "Suppliers"), `Select` status ("Active" / "Archived"). shadcn `Select` — missing (OPEN-4).
- `DataTable` in `overflow-x-auto` container: columns Name (link to `/contacts/[id]`, code underneath `text-xs` `text-muted-foreground`), Type (badge: "Customer" / "Supplier" / "Customer & supplier"), Phone ("–" if empty), custom columns from `showInList` fields, Credit limit (right aligned, `font-mono`, `₹` en-IN formatting; "–" for supplier). Row hover `bg-muted` via 120 ms ease-out motion; reduced motion: none. Horizontal scroll; code column hidden below 640 px (OPEN-8: which columns collapse at 375 px).
- `EmptyState`: no records → "No contacts yet. Add your first customer or supplier." with "+ Add contact" button; filtered none → "No contacts match your search."
- Pagination: "Previous" / "Next" (`Button` ghost) + "Page X of Y" (`text-sm` `text-muted-foreground`). shadcn `Pagination` missing → build from `Button` (OPEN-18).
- Loading: `Skeleton` rows — `Skeleton` missing (OPEN-4).
- Error: toast via sonner (`MoppoToast.error`) — OPEN-2, OPEN-7.
- no-permission: none (all signed-in roles can view contacts; STAFF included — data entry).

**Focus order:** "+ Add contact" → Search → Type → Status → table name links → Previous/Next.

**Copy:** button "+ Add contact"; filter options exactly "All contacts", "Customers", "Suppliers", "Active", "Archived"; placeholders as above.

**Tokens:** h1 `text-2xl` font-semibold; caption/table body `text-sm`; table headings `font-medium`; badges `text-xs`; credit limit `font-mono` `text-right`; borders `border-border`; hover `bg-muted`.

**OPEN-9:** existing code formats credit limit without `₹` (`toLocaleString("en-IN")`); DESIGN §7 says "in ₹ en-IN" — decide symbol on or off. Recommended default: `₹` en-IN (per DESIGN §7).

### 7.5 /contacts/new — Add contact (create) and /contacts/[id] — Edit contact

**Path:** `src/app/contacts/new/page.tsx`, `src/app/contacts/[id]/page.tsx` (servers), shared `src/frontend/features/contacts/ContactForm.tsx` (client)

**Layout & grid:** `space-y-6`; h1 "Add contact" / contact name; if archived, caption "This contact is archived." `text-sm` `text-muted-foreground`.

**Components:** form sections as `Card` (size `default`) with `CardTitle` `font-medium` ("Basic details", "Address", "Extra details"). Each field via `FormField`: `Type` (`Select`, default `CUSTOMER`, options Customer / Supplier / Customer & supplier); `Name` (`Input` required autoFocus); `Phone` (`Input`); `Email` (`Input` email); `GSTIN / Tax ID` (`Input`); `Code (optional)` (`Input`, placeholder "e.g. DLR-001"); `Customer group (optional)` — only when type ≠ Supplier (`Input`, placeholder "e.g. Dealer"); `Credit limit` — only when type ≠ Supplier (`Input` type number min 0); Address: `Street address`, `City`, `State`, `Pincode`. `Extra details` only when custom fields exist: `CustomFieldInputs` — `SELECT` → shadcn `Select`; `BOOLEAN` → shadcn `Checkbox`; `DATE` → `Input` type date; `NUMBER` → `Input` type number step any; `TEXT` → `Input` text; required asterisk in `destructive`.

**Buttons row:** `Button` default ("Add contact" / "Save changes", pending → "Saving…", disabled); `Button` variant `outline` ("Cancel" → `/contacts`); edit mode only: `Button` variant `destructive` ("Archive contact" / "Restore contact"); shown only when `canArchive` (role ≠ STAFF). STAFF → button not rendered (no-permission = hidden).

**States:** loading → submit disabled "Saving…"; field-level errors `text-xs` `text-destructive` under each field; success → `redirect("/contacts")` + success toast "Contact added." / "Contact saved." (OPEN-7); archive → toast "Contact archived." / "Contact restored." (OPEN-7).

**Focus order:** Type → Name → Phone → Email → GSTIN → Code → [Customer group] → [Credit limit] → Street address → City → State → Pincode → custom fields → Save → Cancel → [Archive].

**Copy:** labels exactly "Type", "Name", "Phone", "Email", "GSTIN / Tax ID", "Code (optional)", "Customer group (optional)", "Credit limit", "Street address", "City", "State", "Pincode", "Extra details"; placeholders "e.g. DLR-001", "e.g. Dealer"; buttons "Add contact", "Save changes", "Cancel", "Archive contact", "Restore contact".

**Tokens:** h1 `text-2xl` font-semibold; section titles `font-medium`; labels `text-sm` font-medium; inputs `h-9` (36 px, DESIGN §7 contacts form) `border-input`; errors `text-xs` `text-destructive`; credit limit `font-mono` `text-right`.

**OPEN-10:** contact type badge colour — `secondary` outline vs `default` filled? Not specified. Recommended default: `secondary` outline.
**OPEN-11:** STAFF user opens `/contacts/[id]` directly — archive button hidden; acceptable, or return no-permission state? Recommended default: allow view, hide archive (matches existing code).

### 7.6 /settings/custom-fields — Custom fields manager

**Path:** `src/app/settings/custom-fields/page.tsx` (server), `src/frontend/features/custom-fields/CustomFieldsManager.tsx` (client). STAFF → `redirect("/dashboard")` at page level (no-permission).

**Layout & grid:** h1 "Custom fields"; caption "Add your own boxes to contact and item forms. Hide a field to keep its saved data, or delete it to remove the field and its values for good."

**Delete (owner decision, 30 Nov / 1 Dec / 2 Dec 2026):** a field can be deleted as well as hidden. The row action is `Delete field` (trash icon, destructive on hover) and opens `ConfirmDialog` naming the field: it says the field is removed from every contact/item, that it cannot be deleted while any record has a value saved in it (hide it instead in that case), and that it cannot be undone, with `Delete field` (destructive) and `Cancel`. Confirming is refused by the server while any record holds a non-empty value — the dialog closes and the toast reads `This field has a value saved on N contact(s). Hide it instead.` — otherwise the definition is deleted and any leftover empty key is stripped from every record's `customFields` JSON in one transaction, and a `DELETE` audit row is written. Hide/Show still exists for fields the owner only wants out of the way, and keeps their values. The `+ Add field` action sits in the `PageHeader` action area and adds for the active tab, so it is always reachable and never duplicated in the empty state.

**Components:** shadcn `Tabs` (`Contacts` / `Items`) — missing (OPEN-4). Per tab: active field rows (`Card` rows: label `font-medium`, type line `text-xs` `text-muted-foreground` e.g. "Text · Required · In list"), action group `Button` size `sm` variant `outline` ("Move up" / "Move down" — replace ↑ ↓ arrows with text labels, `aria-label`), "Edit", "Hide". Hidden fields: collapsible section "Hidden fields (n)" (native `<details>` today; shadcn `Collapsible` exists in v4 — OPEN-13) with "Show" button `size="sm"` `variant="outline"`.

"Add field" `Button` variant `outline` opens `FieldForm` inside shadcn `Dialog` (missing): `Field name` (`Input` required autoFocus); `Type` (`Select`: Text / Number / Date / Dropdown / Yes / No — disabled when editing, hint "The type cannot be changed after creation."); `Dropdown choices (one per line)` (`Textarea`, only for Dropdown); `Required` (`Checkbox`); `Show as a column in lists` (`Checkbox`); `Button` default "Add field" / "Save changes", `Button` outline "Cancel".

**States:** empty → "No custom fields for contacts yet." / "…for items yet." (`EmptyState`); loading → `pending` "Saving…" on form buttons; optimistic moves (up/down/hide/show) update instantly and revert on failure with toast "Could not save. Check your connection and try again."; error → field-level + toast (OPEN-7).

**Focus order:** Tabs → field row actions → "Add field" → dialog fields in order → Save → Cancel.

**Copy:** "Field name", "Type", "Dropdown choices (one per line)", "Required", "Show as a column in lists", "Add field", "Save changes", "Cancel", "Edit", "Hide", "Show", "Move up", "Move down".

**Tokens:** h1 `text-2xl` font-semibold; captions `text-sm` `text-muted-foreground`; field labels `font-medium`; type lines `text-xs` `text-muted-foreground`.

**OPEN-12:** list reorder animation — DESIGN motion table: x/y spring, stiffness 300, damping 30, mass 1; needs `motion` (OPEN-3).

### 7.7 /settings/item-setup - Item types and units (built)

**Path:** `src/app/settings/item-setup/page.tsx` (new, server), `src/frontend/features/item-setup/` (new client feature). `requireRole(["OWNER","ADMIN"])` — STAFF → `/dashboard` (no-permission state at page level).

**Layout & grid:** h1 "Item types and units"; caption "Item types control what you can buy, sell, keep on the shelf and assemble. Units are how you measure them — pieces, boxes, metres. Renaming a unit updates every item that uses it." Tabs `Item types` / `Units` (shadcn `Tabs`, missing).

**Item types tab:** `DataTable`: columns Type | Tracks stock | Can buy | Can sell | In recipe | Active | Actions. Flags as `Badge` (shadcn `Badge` missing): "Yes" filled `variant="default"`? or text "On"/"Off" in `muted-foreground` — OPEN-15 (badge styling not specified). Actions: `Button` size `sm` variant `outline` "Edit", "Hide" / "Show" (`setKindActiveAction`).

**Delete (owner decision, 1 Dec 2026):** types and units can also be deleted for good, next to Archive/Restore. The action is a trash icon (`Delete <name>`) opening `ConfirmDialog` with the same copy rules as custom fields. Delete is refused while any item still points at the type or unit, with a message naming the count and telling the owner to archive instead. The add action (`+ Add type` / `+ Add unit`) sits in the `PageHeader` action area and follows the active tab, so there is exactly one add control per screen. Archived types and units stay in the table with an `Archived` badge and a `Restore` button, so archiving is never a one-way trip.

Add/Edit type dialog (shadcn `Dialog`): `Name` (`Input` required, max 60); four `Switch` toggles (missing): "Tracks stock", "Can be bought", "Can be sold", "Can be in a recipe (BOM)"; `Button` default "Add type" / "Save changes", `Button` outline "Cancel". Duplicate → error "An item type with this name already exists." (field-level/toast, OPEN-7). Empty → "No item types yet. Add your first item type." Loading → `Skeleton`.

**OPEN-14:** pre-seed default types/units (e.g. raw material, finished good, service, piece, box)? Do not invent — owner decision. `sortOrder` column display? OPEN-15.

**Units tab:** `DataTable`: Unit | Active | Actions. Add dialog: `Name` (`Input` required, max 20) → `createUnitAction` ("This unit already exists." on duplicate). Rename dialog (pre-filled) → `renameUnitAction` — rewrites denormalised unit name on all items (backend transaction); toast "Unit renamed." (OPEN-7). Hide/Show → `setUnitActiveAction`. Empty → "No units yet. Add your first unit."

**Shared:** toast on every successful write; errors as field-level text `text-xs` `text-destructive` plus toast.

**Focus order:** tabs → add button → dialog: Name → toggles/fields → Save → Cancel → table actions.

**Tokens:** as contacts specs; toggles `Switch` — missing (OPEN-4); no hardcoded colours.

### 7.8 Items — /items list, /items/new, /items/[id] (T05; backend landed)

Backend contract: `listItems(companyId, {q, kindId, status, page})` returns items with the item type (kind) name per row, 25 per page. Item fields: name, sku, kindId, unitId + denormalised unit name, hsn, taxRate (percent), salePrice, costPrice, reorderLevel, isActive, custom field values for entity ITEM. On hand is read-only: `SUM(quantity)` from stock movements — not stored on the item and not editable from this form until the stock ledger (T06) exists; even then it stays a read-only sum.

**Path:** `src/app/items/page.tsx` (server), `src/app/items/new/page.tsx`, `src/app/items/[id]/page.tsx` (servers), shared client feature `src/frontend/features/items/ItemForm.tsx` + list component. `requireSession()` — all signed-in roles can view; archive/restore gated like contacts (role ≠ STAFF).

#### 7.8.1 /items — Items list

**Layout & grid (per DESIGN §7 / items spec):**
- `PageHeader`: h1 "Items"; caption "{n} active items" / "{n} archived items"; `Button` default "+ Add item" — inline right on desktop; full width (`w-full`) stacked below on mobile.
- Filters row (flex wrap, gap 2): `Input` search (`w-full sm:w-72`, placeholder "Search name, SKU, HSN", debounce 300 ms), `Select` kind (item types from item-setup, "All types"), `Select` status ("Active" / "Archived"). shadcn `Select` — missing (OPEN-4).
- `DataTable` in `overflow-x-auto` container: columns Name (link to `/items/[id]`, SKU underneath `text-xs` `text-muted-foreground`), Type (kind name, `Badge`), Unit (denormalised unit name, `text-sm` `text-muted-foreground`), Selling price (`font-mono` `text-right`, `₹` en-IN), Cost price (`font-mono` `text-right`, `₹` en-IN), On hand (`font-mono` `text-right`, read-only, "–" if no movements), Low stock (`Badge` variant `warning` when on hand ≤ reorder level; resolves OPEN-16). Row hover `bg-muted` via 120 ms ease-out motion; reduced motion: none. Horizontal scroll; at 375 px show Name, On hand, Selling price only — rest hidden below 640 px (OPEN-26).
- `EmptyState`: no records → "No items yet. Add your first item." with "+ Add item" button; filtered none → "No items match your search."
- Pagination: "Previous" / "Next" (`Button` ghost) + "Page X of Y" (`text-sm` `text-muted-foreground`). shadcn `Pagination` missing → build from `Button` ghost (OPEN-18).
- Loading: `Skeleton` rows — missing (OPEN-4).
- Error: toast via sonner (`MoppoToast.error`) — OPEN-2, OPEN-7.
- Archived items: visible via status filter but not editable into active from the form — reactivation is a separate Restore action (button), never a form save side effect.
- no-permission: none for viewing (all signed-in roles).

**Focus order:** "+ Add item" → Search → Type → Status → table name links → Previous/Next.

**Copy:** button "+ Add item"; filter options exactly "All types", "Active", "Archived"; placeholders as above; table headings Name / Type / Unit / Selling price / Cost price / On hand / Low stock.

**Tokens:** h1 `text-2xl` font-semibold; body/table `text-sm`; headings `font-medium`; prices `font-mono` `text-right`; badge `text-xs`; borders `border-border`; hover `bg-muted`.

**OPEN-22:** HSN — 4-8 digit hint only, not enforced (per instruction); input `type="text"` with placeholder hint "e.g. 8539" — no length validation. Coder-decidable.
**OPEN-23:** GST rate — percent number input with Indian slab suggestions (0, 5, 12, 18, 28) as selectable chips/datalist, not enforced — any percent accepted. Coder-decidable.
**OPEN-24:** Item archive/restore — explicit `Button` variant `destructive` "Archive item" / `Button` variant `outline` "Restore item" in edit mode, gated `canArchive` (role ≠ STAFF), like contacts. Requires backend `setItemActive`-style action for items — if missing, backend team adds it. Coder-decidable default.
**OPEN-25:** On-hand copy: "Updated by stock movements — view in Stock ledger." Confirm wording; stays read-only even after T06 stock ledger lands (on hand is always a sum, never edited here). Coder-decidable.
**OPEN-26:** Items list columns below 640 px / 375 px — keep Name, On hand, Selling price at 375 px; hide Type, Unit, Cost price, low stock below 640 px. Coder-decidable.

#### 7.8.2 /items/new — Add item form

**Layout & grid:** `space-y-6`; h1 "Add item".

**Components:** form sections as `Card` (size `default`) with `CardTitle` `font-medium` ("Basic", "Pricing and tax", "Stock"). Each field via `FormField`:
- `Name` (`Input` required autoFocus)
- `Type` (`Select`, required — item types from item-setup; empty state "No item types yet. Set up item types first." links to `/settings/item-setup`)
- `SKU` (`Input` required, placeholder "e.g. LED-BULB-12W", unique per company — duplicate error from action)
- `Unit` (`Select`, required — units from item-setup; empty state "No units yet. Set up units first." links to `/settings/item-setup`)
- `HSN` (`Input` text, placeholder hint 4-8 digits, OPEN-22)
- `GST rate (%)` (`Input` type number step any, slab suggestions 0/5/12/18/28 as chips or datalist, OPEN-23)
- `Selling price` (`Input` type number step any, `font-mono`, `₹` en-IN hint)
- `Cost price` (`Input` type number step any, `font-mono`)
- `Reorder level` (`Input` type number min 0, default 0)
- Custom fields block for entity ITEM — rendered from `CustomFieldDefinition` via the same `CustomFieldInputs` component the contacts form uses (`SELECT` → shadcn `Select`, `BOOLEAN` → `Checkbox`, `DATE` → `Input` date, `NUMBER` → `Input` number, `TEXT` → `Input` text; required asterisk in `destructive`).

**Buttons row:** `Button` default "Add item" (pending → "Saving…", disabled); `Button` variant `outline` "Cancel" → `/items`.

**States:** loading → submit disabled "Saving…"; field-level errors `text-xs` `text-destructive` under each field; duplicate SKU → error "That SKU is already used by another item."; success → `redirect("/items")` + success toast "Item added." (OPEN-7).
- Empty: n/a (create form); no item types/units → inline message in the Type/Unit `Select` area linking to item-setup.
- Error: toast + field-level text.
- no-permission: n/a.

**Focus order:** Name → Type → SKU → Unit → HSN → GST rate → Selling price → Cost price → Reorder level → custom fields → Add item → Cancel.

**Copy:** labels exactly "Name", "Type", "SKU", "Unit", "HSN", "GST rate (%)", "Selling price", "Cost price", "Reorder level"; placeholders "e.g. LED-BULB-12W", "e.g. 8539"; buttons "Add item", "Cancel".

**Tokens:** h1 `text-2xl` font-semibold; section titles `font-medium`; labels `text-sm` font-medium; inputs `h-9` (36 px, OPEN-5 exception) `border-input`; prices `font-mono`; errors `text-xs` `text-destructive`.

#### 7.8.3 /items/[id] — Edit item form

**Layout & grid:** `space-y-6`; h1 item name; if archived, caption "This item is archived." `text-sm` `text-muted-foreground`.

**Components:** same three `Card` sections and `FormField` fields as /items/new, pre-filled. `SKU` remains editable but duplicate check excludes self. `Unit` rename note: changing the unit here does not rewrite other items — unit rename happens in item-setup (transaction rewrites denormalised name everywhere). On hand shown as read-only `font-mono` text-right with note "Updated by stock movements — view in Stock ledger." (never an input).

**Buttons row:** `Button` default "Save changes" (pending → "Saving…", disabled); `Button` variant `outline` "Cancel" → `/items`; `Button` variant `destructive` "Archive item" (or "Restore item" when archived), shown only when `canArchive` (role ≠ STAFF).

**States:** loading → disabled "Saving…"; field-level errors `text-xs` `text-destructive`; success → `redirect("/items")` + toast "Item saved." / "Item archived." / "Item restored." (OPEN-7); archive/restore → toast as above.
- no-permission: STAFF views form without Archive/Restore button (OPEN-24 default).

**Focus order:** Name → Type → SKU → Unit → HSN → GST rate → Selling price → Cost price → Reorder level → On hand (read-only, skip) → custom fields → Save changes → Cancel → [Archive/Restore].

**Copy:** labels as /items/new; buttons "Save changes", "Cancel", "Archive item", "Restore item"; archived caption "This item is archived."

**Tokens:** as /items/new; on hand `font-mono` `text-right` `text-muted-foreground`.

**OPEN-27:** edit form for archived item — all fields editable but save does not reactivate; only the Restore button reactivates. Confirm this is intended (no owner answer needed — coder-decidable, matches "not editable into active without an action").

## 8. OPEN register

| ID | Question | Recommended default | Owner-only? |
|---|---|---|---|
| OPEN-1 | `globals.css` tokens differ from DESIGN.md (foreground, primary indigo-blue, radius base). Align CSS before build? | Align `globals.css` to DESIGN.md (foreground `0.21 0 0`, primary indigo-blue `0.62 0.19 262` / dark `0.70 0.17 262`, radius per DESIGN §3) | No |
| OPEN-2 | sonner `Toaster` not mounted in `layout.tsx`. Mount once? | Yes, one `Toaster` in root layout so toasts appear app-wide | No |
| OPEN-3 | `motion` package not installed; required for all motion per DESIGN §4. Install? | Yes — Frontend installs (Designer does not install packages) | No |
| OPEN-4 | Many shadcn components missing (full list §2). Install all before building affected screens? | Yes, install the full §2 list | No |
| OPEN-5 | 36 px input height vs enumerated 4 px grid (36 not in grid). Keep 36 as explicit exception or change to 32/40? | Keep 36 px for form inputs (DESIGN §7 contacts form states 36 px); document as exception | No |
| OPEN-6 | Post-signup destination: `/dashboard` vs onboarding interview first when company unset? | Start the 5-screen interview (`/onboarding/1`) per owner addendum; dashboard when setup complete | **Yes** — changes first-run experience the owner controls |
| OPEN-7 | Toast copy and mechanism: who fires toasts after server actions? | Feature component fires via sonner after successful action; copy: "Contact added.", "Contact saved.", "Contact archived.", "Contact restored.", "Unit renamed.", "Item type saved." | No |
| OPEN-8 | Contacts list: which columns collapse below 640 px / 375 px? | Hide code column below 640 px; at 375 px show Name, Type, Phone only; custom columns and credit limit hidden below 640 px | No |
| OPEN-9 | Credit limit formatted with `₹` en-IN or plain `en-IN`? | `₹` en-IN (per DESIGN §7) | No |
| OPEN-10 | Contact type badge colour: `secondary` outline vs `default` filled? | `secondary` outline | No |
| OPEN-11 | STAFF opens `/contacts/[id]` directly: hidden archive button OK, or no-permission state? | Allow view, hide archive button (matches existing `canArchive` gating) | No |
| OPEN-12 | Custom-field reorder motion (spring, stiffness 300, damping 30)? | Yes, per DESIGN motion table; needs `motion` (OPEN-3) | No |
| OPEN-13 | Hidden-fields section: native `<details>` or shadcn `Collapsible`? | Use shadcn `Collapsible` (OPEN-4) | No |
| OPEN-14 | Item-setup presets: default types/units (e.g. raw material, finished good, service, piece, box)? | No presets; start empty; onboarding interview creates records per owner addendum | **Yes** — creates real setup data the owner controls |
| OPEN-15 | Item-setup flag badge styling ("Yes"/"On" filled vs text) and `sortOrder` column display? | Flags as `Badge` "Yes" default variant / "No" muted text; `sortOrder` not shown in UI (internal ordering) | No |
| OPEN-16 | Low-stock warning badge colour — forward ref to Items module (T05, not built)? | Resolved in Items spec: `Badge` variant `warning` when on hand ≤ reorder level. | No |
| OPEN-17 | Elevation values — DESIGN §3 says "three elevations for overlays only" with no numbers. Borders-only or defined shadows? | Borders only; no shadows until values agreed | No |
| OPEN-18 | Pagination: shadcn `Pagination` missing. Previous/Next from `Button` ghost for now? | Yes — `Button` ghost Previous/Next + "Page X of Y"; replace with `Pagination` when added | No |
| OPEN-19 | Sortable table: no data grid in shadcn. Extend `Table` headers with click sort + icon? | Defer sorting; clickable header + `ArrowUpDown` icon when needed | No |
| OPEN-20 | Logout confirmation dialog ("Sign out of Moppo?")? | Keep direct sign-out per current behaviour; no dialog | No |
| OPEN-21 | App shell (sidebar, mobile Sheet) per DESIGN §6 agreed but not built. Integrate these screens into shell when built? | Yes — wrap these page specs inside `MoppoPage`/shell when sidebar exists | No |
| OPEN-22 | HSN — 4-8 digit hint only, not enforced; input `type="text"` with placeholder hint? | Yes — hint text "e.g. 8539", no length validation | No |
| OPEN-23 | GST rate — percent number input with Indian slab suggestions (0, 5, 12, 18, 28) as chips/datalist, not enforced? | Yes — any percent accepted; slabs are suggestions only | No |
| OPEN-24 | Item archive/restore — explicit buttons gated `canArchive` (role ≠ STAFF); needs backend `setItemActive`-style action for items? | Yes, same pattern as contacts; backend team adds the action if missing | No |
| OPEN-25 | On-hand copy "Updated by stock movements — view in Stock ledger." stays read-only even after T06 lands? | Yes — on hand is always a read-only sum, never edited here | No |
| OPEN-26 | Items list columns below 640 px / 375 px — keep Name, On hand, Selling price at 375 px; hide Type, Unit, Cost price, low stock below 640 px? | Yes | No |
| OPEN-27 | Edit form for archived item: fields editable but save does not reactivate; only the Restore button reactivates? | Yes — matches "not editable into active without an action" | No |
| OPEN-28 | Content max-width: 1280 px for lists, 800 px for forms, 900 px for custom fields, 1000 px for item-setup? | Yes — as stated in §10.2 | No |
| OPEN-29 | Sidebar collapsed state (64 px icons-only) — build now or defer? | Defer — full 256 px only for V1 | No |
| OPEN-30 | Auth pages (login/signup) — two-panel split on desktop, centred card on mobile? | **Supersedes** previous OPEN-30: two-panel split (left branded 48% / right card 52%) on desktop ≥1024px; centred card max-w 400px on mobile. Confirmed. | No |
| OPEN-31 | Page background: BLUE-LED `oklch(0.965 0.018 250)` light / `oklch(0.16 0.015 250)` dark? | **Supersedes** warm-sand OPEN-31: BLUE-LED tonal system, indigo-blue accent unchanged. Resolved by owner. | **Yes** — was owner-only, now resolved |
| OPEN-32 | Card elevation 1 shadow on all cards (forms, empty states, dialogs)? | Yes — per three-elevation system | No |
| OPEN-33 | Status badge variants: Active `default`, Archived `secondary`, Draft `outline` — confirmed? | Yes | No |
| OPEN-34 | GST rate slab chips as `Badge` suggestions — click fills input? | Yes — clickable chips, not enforced | No |
| OPEN-35 | Dark-mode palette fully defined in globals.css but unused (no toggle ships in V1) — keep? | Keep — defined for future dark-mode toggle; no runtime cost | No |
| OPEN-36 | Secondary button on auth cards: `variant="secondary"` with `bg-secondary` `text-secondary-foreground` `border-border` — confirmed? | Yes — visibly a button, not invisible | No |
| OPEN-37 | Auth card max-width 420px (desktop) / 400px (mobile) with p-8 / p-6 padding — confirmed? | Yes — proportions as specified | No |
| OPEN-38 | Left branded panel on auth pages: solid `bg-primary` with logo, headline, sub-headline — confirmed? | Yes — uses viewport, symmetrical composition | No |
| OPEN-39 | Native HTML5 Drag-and-Drop for field reorder — acceptable, or does Frontend want a library (e.g. @dnd-kit)? | Native HTML5 DnD is acceptable; no new dependency. Frontend may swap to @dnd-kit if edge cases appear. | No |
| OPEN-40 | Live-region announcement text for reorder: "Field {label} moved to position {n} of {total}." — approved? | Yes | No |
| OPEN-41 | Touch behaviour: grip always visible, icon buttons always visible — confirmed? | Yes — as specified | No |
| OPEN-42 | Card hover elevation applies to which cards exactly? | `data-elevated="true"` on form cards, empty states, dialogs, popovers only. Not on list rows or static cards. | No |
| OPEN-43 | Top-bar avatar tap target 40x40 px with 4 px invisible padding — enforced globally? | Yes — no overlapping elements, `z-10` on trigger. | No |
| OPEN-44 | Sidebar "Coming soon" tooltip delay 100 ms — keep? | Yes — standard tooltip delay | No |
| OPEN-45 | Inline help text under fields with hints — use for SKU, HSN, GST, reorder level? | Yes — as specified | No |
| OPEN-46 | Keyboard hint footer on custom fields page (Alt+↑/↓) — keep? | Yes | No |
| OPEN-47 | Toast stack limit 3 — approved? | Yes | No |

Count: 47 OPEN items. Owner-only: OPEN-6, OPEN-14 (2 items — OPEN-31 resolved). All others coder-decidable with the recommended defaults above.

## 11. Interaction and Motion — Concrete, Buildable Spec

### 11.1 /settings/custom-fields — Drag-to-Reorder Field List

**Removed (Dec 2026).** Custom fields are ordered by the sort chosen on the screen (Overhaul spec O4). Kept below for history only.

**Drag affordance:**
- Each field row has a **grip handle** (`GripVertical` from `lucide-react`, size 16) at the far left, `pl-3`. Visible on row hover (`opacity-0 → opacity-100` 120 ms ease-out) and on keyboard focus (`focus-within`), hidden by default. On touch devices (`@media (hover: none)`), the grip is **always visible** (`opacity-100`).
- Row is draggable via the grip only (not the whole row). `draggable="true"` on the grip `<button type="button" aria-label="Drag to reorder">`.
- Cursor: `cursor: grab` on hover over grip; `cursor: grabbing` while dragging.
- **Lifted state** (while dragging): row gets elevation 2 shadow (`0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)`), `scale-[1.01]`, `opacity-90`, `z-50`, `bg-card` (solid), `border-primary/20`.
- **Drop indicator**: a horizontal line `h-px` `w-full` `bg-primary` inserted between rows at the drop target, with a small circle `size-2` `bg-primary` at the left edge aligned with the grip column. The indicator animates in/out 100 ms ease-out.
- **Sibling behaviour**: rows below the drag source collapse their gap to 0 while dragging; rows at the drop target open a 8 px gap for the indicator. No shifting animation on siblings — only the indicator moves.
- **Drag library**: native HTML5 Drag and Drop API (`dragstart`, `dragenter`, `dragover`, `drop`, `dragend`). No new dependency. DataTransfer carries the field `id`. Works with `motion` for the lifted state animation.

**Edit / Hide icon buttons (revealed on hover/focus):**
- Two icon-only `Button` `variant="ghost" size="icon-sm"` at the far right of the row, `gap-1`.
- Edit: `Edit2` icon, tooltip "Edit field" (via `Tooltip`).
- Hide: `EyeOff` icon (when active) / `Eye` icon (when hidden), tooltip "Hide field" / "Show field".
- Row idle: buttons `opacity-0`, `translate-x-2`.
- Row hover OR `focus-within`: buttons `opacity-100`, `translate-x-0` (transition 120 ms ease-out).
- Touch: buttons always visible (`opacity-100`).
- Minimum tap target: 28x28 px (icon-sm size).

**Accessibility fallback (keyboard reorder):**
- When a row is focused (`focus-within` on the row), `Alt+ArrowUp` / `Alt+ArrowDown` moves the row up/down by one position.
- A `DropdownMenu` on the row (trigger: `MoreHorizontal` icon button, `size="icon-sm"`, `variant="ghost"`) provides "Move up", "Move down", "Move to top", "Move to bottom", "Edit", "Hide/Show" — same actions as drag, fully keyboard-operable.
- On reorder (drag or keyboard), a live region (`aria-live="polite"`) announces: "Field {label} moved to position {n} of {total}."

**OPEN item resolution:** This replaces the four plain buttons (Move up, Move down, Edit, Hide) and **supersedes OPEN-12** (custom-field reorder motion). OPEN-12 is now resolved by this drag spec.

### 11.2 App-Wide Polish Set — Exact Numbers

All transitions use `motion` (Framer Motion) and respect `prefers-reduced-motion` (reduced = instant / opacity-only). Durations and easings are **not adjustable per screen** — these are the global values.

| Element / State | Trigger | Animation | Duration | Easing | Reduced Motion |
|---|---|---|---|---|---|
| **Page entry** | Route change | opacity 0→1, y 8→0 | 160 ms | `cubic-bezier(0.16,1,0.3,1)` | opacity only |
| **Row hover (tables, field lists)** | Pointer enter/leave | `bg-muted` fade | 120 ms | ease-out | none (instant) |
| **Card hover (elevated cards only)** | Pointer enter/leave | elevation 1 → elevation 2 shadow, `translate-y -1px` | 160 ms | ease-out | none |
| **Button press (all variants)** | `mousedown` / `mouseup` | `scale 1 → 0.98 → 1` | 80 ms down, 100 ms up | ease-out | instant |
| **Button focus-visible** | Keyboard focus | `ring-2 ring-ring ring-offset-2` (offset = `background`) | instant | — | instant |
| **Input/Select/Textarea focus** | Keyboard/pointer focus | `border-ring`, `ring-2 ring-ring/20` | 100 ms | ease-out | instant |
| **Input hover** | Pointer enter | `border-input/80` | 80 ms | ease-out | none |
| **Sidebar item hover** | Pointer enter | `bg-sidebar-accent` | 100 ms | ease-out | none |
| **Sidebar item active** | Route match | left border 3px `primary` | instant | — | instant |
| **DropdownMenu / Select open** | Click | scale-y 0.95→1 + fade | 150 ms | ease-out | instant |
| **Dialog open** | Trigger | overlay 0→0.5; panel scale 0.97→1 + fade | 180 ms | ease-out | instant |
| **Sheet open** | Trigger | slide x 100%→0 + fade | 200 ms | ease-out | instant |
| **Toast appear** | Mount | y 12→0 + fade | 220 ms | ease-out | instant |
| **Toast dismiss** | Swipe/timeout | y 0→12 + fade | 180 ms | ease-out | instant |
| **Badge add** | Mount | scale 0.95→1 | 120 ms | ease-out | instant |
| **Skeleton pulse** | Mount | opacity 0.4→1→0.4 | 1200 ms | ease-in-out infinite | none |
| **Drag lift (custom fields)** | Drag start | elevation 2, scale 1.01, opacity 0.9 | 100 ms | ease-out | instant |
| **Drop indicator** | Drag over | opacity 0→1, slide into position | 100 ms | ease-out | instant |
| **Grip handle reveal** | Row hover/focus | opacity 0→1, translate-x 0 | 120 ms | ease-out | none |
| **Icon button reveal (Edit/Hide)** | Row hover/focus | opacity 0→1, translate-x 2→0 | 120 ms | ease-out | none |
| **Tooltip show** | Hover/focus | opacity 0→1, scale 0.95→1 | 100 ms | ease-out | instant |

**Empty state:** `Card` size `sm`, `border-dashed`, `p-8`, centered. While data loads, show `Skeleton` `h-20 w-full` in place of the card. When empty is confirmed, fade in the empty card 160 ms ease-out.

**Skeleton behaviour:** Match the final layout exactly — same width, height, border-radius. Pulse animation as above. No layout shift when data arrives.

**Card elevation on hover:** Only cards with `data-elevated="true"` (forms, empty states, dialogs, popovers) get hover elevation. List rows, static cards, and sidebar items do not.

**Button press feel:** `active:scale-[0.98]` via CSS (not motion) for immediate response; motion handles the return to 1.

### 11.3 Top-Bar Avatar Button — Tap Target Rule

- The avatar `DropdownMenuTrigger` is a **circle 32x32 px** (`size-8`) with an **invisible hit-area padding of 4 px on all sides**, making the effective tap target **40x40 px** minimum.
- No other element (breadcrumb, page title, sidebar toggle) may overlap this 40x40 px box. The `DropdownMenuTrigger` has `z-10` and `relative` positioning; adjacent elements have `mr-2` gap.
- Rule: **The button box is the visible circle plus its 4 px padding — nothing overlapping, minimum 40x40.** Enforced by `min-w-[40px] min-h-[40px] flex items-center justify-center` on the trigger wrapper.

### 11.4 Sidebar Entry for Unbuilt Pages

> Markup superseded by O12 ("Unbuilt pages"): focusable `aria-disabled` row, not `disabled`.

- Pages in the nav that are not yet implemented (e.g. "Customer groups and pricing", "Team and roles", "Tax") render as **disabled `SidebarMenuItem`** with a muted label and a `Tooltip` "Coming soon" on the label.
- Markup: `<SidebarMenuItem disabled><SidebarMenuButton disabled>{label}</SidebarMenuButton></SidebarMenuItem>` with a `Tooltip` wrapping the label text.
- Visual: `text-muted-foreground/50`, `cursor-not-allowed`, no hover state, no active state. The `Tooltip` shows on hover/focus with the standard 100 ms delay.
- When the page is built, remove `disabled` and the tooltip, enable the normal active/hover states.

### 11.5 New OPEN Items (Interaction)

| ID | Question | Recommended default | Owner-only? |
|---|---|---|---|
| OPEN-39 | Native HTML5 Drag-and-Drop for field reorder — acceptable, or does Frontend want a library (e.g. @dnd-kit)? | Native HTML5 DnD is acceptable; no new dependency. Frontend may swap to @dnd-kit if edge cases appear. | No |
| OPEN-40 | Live-region announcement text for reorder: "Field {label} moved to position {n} of {total}." — approved? | Yes | No |
| OPEN-41 | Touch behaviour: grip always visible, icon buttons always visible — confirmed? | Yes — as specified | No |
| OPEN-42 | Card hover elevation applies to which cards exactly? | `data-elevated="true"` on form cards, empty states, dialogs, popovers only. Not on list rows or static cards. | No |
| OPEN-43 | Top-bar avatar tap target 40x40 px with 4 px invisible padding — enforced globally? | Yes — no overlapping elements, `z-10` on trigger. | No |
| OPEN-44 | Sidebar "Coming soon" tooltip delay 100 ms — keep? | Yes — standard tooltip delay | No |

## 9. Final install list for Frontend

**shadcn/ui components to add** (use `npx shadcn add` or equivalent; components live in `src/frontend/components/ui/`):

`Select`, `Checkbox`, `Switch`, `Textarea`, `Table`, `Badge`, `Dialog`, `Tabs`, `Skeleton`, `Collapsible`, `Form`, `Alert`, `Pagination`, `Sidebar`, `Sheet`, `DropdownMenu`, `Command`, `Tooltip`, `Separator`, `Breadcrumb`, `ScrollArea`, `Drawer`, `Combobox`.

Parts within multi-part components (add with the component): Table (`TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`), Dialog (`DialogTrigger`, `DialogContent`, `DialogTitle`, `DialogDescription`), Tabs (`TabsList`, `TabsTrigger`, `TabsContent`), Form (`FormField`, `FormItem`, `FormLabel`, `FormControl`, `FormMessage`), Alert (`AlertTitle`, `AlertDescription`), Collapsible (`CollapsibleTrigger`, `CollapsibleContent`), Sheet (`SheetTrigger`, `SheetContent`, `SheetHeader`, `SheetFooter`), Sidebar (`SidebarTrigger`, `SidebarContent`), DropdownMenu (trigger/content/item/checkbox/item/radio item/group/label/portal/sub/trigger/content), Command (dialog/input/list/empty/shortcut), Tooltip (provider/trigger/content), Separator, ScrollArea.

**npm package to add:** `motion` (Framer Motion; import from `motion/react`).

**Already installed, do not add:** `Button`, `Card`, `Input`, `Label`, `sonner` (Toaster wrapper), `@base-ui/react`, `class-variance-authority`, `cn`, `lucide-react`, `next-themes`, `zod`.
