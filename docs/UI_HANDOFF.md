# Moppo — UI Handoff

The design system and screen specs for the Moppo frontend: tokens, shell, shared components, interaction rules and the spec of each screen. A screen can be built from this document without further design questions. The product scope and architecture are in `docs/PROJECT_BRIEF.md` and `docs/ARCHITECTURE.md`; this document does not change them.

## Contents

1. [Overhaul spec](#overhaul-spec) — the current rules for tokens, shell, lists, filters, view and edit pages, dialogs, empty states, auth pages and the sidebar (O1–O12). Where any later section disagrees, the overhaul spec wins.
2. [Design system](#design-system) — code layout, motion and interaction, control sizes, form conventions, password field, toasts, shared components.
3. [Screen specs](#screen-specs) — login and signup, sign out, contacts, custom fields, item types and units, company, items, purchases, and screens planned for later.
4. [Stack and rules](#stack-and-rules)

## Overhaul spec

Current rules for the whole app. Password field standard, toasts and the motion table in the design system section apply alongside them. Custom fields follow the sort chosen in O4; there is no drag-to-reorder.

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
| `--input` | `oklch(0.20 0.01 250 / 0.14)` | `oklch(0.52 0.004 250)` | control borders |
| `--primary`, `--ring` | `oklch(0.56 0.19 262)` | `oklch(0.70 0.17 262)` | darker in light for AA contrast with white text |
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
- Top bar: a "Toggle navigation" `SidebarTrigger` at every width (opens the sheet on mobile, switches full sidebar ↔ icon rail on desktop, also Ctrl+B), then the breadcrumb (see "Breadcrumbs" below).
- Account menu: name and email, then Profile (/profile) and Settings (/settings), separator, Sign out (`destructive`, red icon). Nothing is highlighted until hover or keyboard. /profile: edit name; email read-only; change password (current, new, confirm). /settings: the settings sections as a list, future ones disabled.
- Content: every page `mx-auto w-full max-w-[1440px]` with the page padding above. No per-page narrower caps. Left and right edges equal.
- `PageHeader`: title + optional one-line description (`max-w-[65ch]`, muted) left; actions right, top-aligned; `mb-6`. Max one primary (`default`) + one `outline`. Button label with `Plus` icon, never a "+" character.

**Breadcrumbs.** The trail follows the sidebar: a home icon, the sidebar group (if the page is in one), the page, then the record and action.
- Home: a `House` icon (16px) linking to `/dashboard`, `aria-label="Dashboard"`, `size-8` with the hit area extended to 40px, followed by the usual separator. On `/dashboard` there is no icon; the trail is just "Dashboard".
- A group name ("Inventory", "Buying") is muted plain text, not a link, because it is not a page. "Settings" is the exception: it links to `/settings`.
- Page and record crumbs link to their page. The last crumb is the current page (`aria-current="page"`, not a link). "Edit" is only ever the last crumb.
- Below `sm`: one line, never wrapping; the home icon plus at most two crumbs. A list page shows group and page ("Buying › Purchases"); a deeper page drops the earlier crumbs and shows the parent and the current one ("Purchases › PUR/2026-27/0004"). Only the last crumb truncates with an ellipsis, except before "Edit", where the record name truncates and "Edit" stays whole. The icon, the separators and the account button never shrink.

Exact text for every page (the home icon precedes all but the first; "→" gives the phone form where it differs):
- `/dashboard`: Dashboard
- `/contacts`: Contacts
- `/contacts/new`: Contacts › Add contact
- `/contacts/[id]`: Contacts › {name}
- `/contacts/[id]/edit`: Contacts › {name} › Edit → {name} › Edit
- `/items`: Inventory › Items
- `/items/new`: Inventory › Items › Add item → Items › Add item
- `/items/[id]`: Inventory › Items › {name} → Items › {name}
- `/items/[id]/edit`: Inventory › Items › {name} › Edit → {name} › Edit
- `/stock`: Inventory › Stock
- `/stock/opening`: Inventory › Stock › Opening stock → Stock › Opening stock
- `/stock/[itemId]`: Inventory › Stock › {item name} → Stock › {item name}
- `/purchases`: Buying › Purchases
- `/purchases/new`: Buying › Purchases › Add bill → Purchases › Add bill
- `/purchases/[id]`: Buying › Purchases › {bill number, or "Draft" for a discarded draft} → Purchases › {the same}
- `/purchases/[id]/edit`: Buying › Purchases › Draft → Purchases › Draft (no "Edit": a draft has no separate view page)
- `/production/orders`: Production › Orders ("Production" is plain text, not a link)
- `/production/orders/new`: Production › Orders › Add order
- `/production/orders/[id]`: Production › Orders › {PRD number, or "Draft"}
- `/production/recipes`: Production › Recipes
- `/production/recipes/new`: Production › Recipes › Add recipe
- `/production/recipes/[id]/edit`: Production › Recipes › {item made} › Edit
- `/settings`: Settings
- `/settings/company`: Settings › Company
- `/settings/custom-fields`: Settings › Custom fields
- `/settings/item-setup`: Settings › Item types and units
- `/profile`: Profile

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
- Right: Card "Summary" (contacts: see "Contacts" under Screen specs; items: on hand, reorder level, low stock in `text-warning`), then Card "Recent activity": last 10 audit entries for this record, each a line "Credit limit changed from ₹5,000 to ₹6,832" + caption "user · relative time". Empty: "No changes yet."
- Form moves to `/[id]/edit`.

### O6. Edit / new form

Same grid as O5. Left: Cards of fields, `grid sm:grid-cols-2 gap-x-6 gap-y-5`; full-width fields span 2. Right: sticky (`top-20`) Card "Summary" echoing the record name and type as typed. Footer bar inside content: `border-t pt-4 mt-6 flex justify-end gap-3`: Cancel (`ghost`), Save (`default`). Archive is not on this page. Optional fields: label then "(optional)" in muted `text-xs`, for example "Phone (optional)".

### O7. Confirm dialog

`Dialog` `max-w-[420px] p-6`. Title 15/500 ("Archive bdf?"), body 14 muted with the consequence ("It disappears from lists. You can restore it from Archived."). Buttons right: Cancel (`outline`, initial focus), action (`destructive` for delete, `default` for archive). A server refusal shows as a `text-destructive` line (`role="alert"`) above the buttons and the dialog stays open.

**Contact and item delete:** OWNER/ADMIN only, from the row ⋯ menu (last item, red, after a separator) and a red `Delete` button (`destructive`) after Edit and Archive on the view page; STAFF sees neither. `ConfirmDialog` (`max-w-[480px]` when it has three buttons): title `Delete "<name>" permanently?`, body "This permanently deletes the contact (item) and all its details. It can't be undone. If you only want it out of the way, archive it instead." (the last sentence only while the record is active). Buttons: Cancel (initial focus), `Archive instead` (`outline`, active records only), `Delete permanently` (`destructive`). Success: toast "<name> deleted."; from a view page go to the list, from the list refresh it in place. Refusal (e.g. "This item has stock movements. Archive it instead.") stays in the dialog. Shared logic: `record-actions.tsx` (`RecordButtons`, `RecordRowMenu`).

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
- Optional fields read "Code (optional)".
- "In recipe" → "Used in recipes"; drop the "Active" and "Actions" columns.
- Custom fields description → "Add your own fields to contact and item forms. Hidden fields keep their saved data."
- Remove "Welcome back", "Enter your credentials to continue", "v1.0", "OR".

### O11. Notes

- The auth panel is the neutral `bg-muted` panel from O9.
- "Recent activity" filters `AuditLog` by `entity` + `entityId`, and the only index today is `[companyId, createdAt]`. If the query gets slow, add `[companyId, entity, entityId, createdAt]`.
- **Theme toggle:** account menu, a "Theme" row with an inline three-option switch (`role="radiogroup"`: Light, Dark, System). One click applies it and the menu stays open; arrow keys move the choice; the active option has a card-coloured chip. The choice is kept in the `moppo_theme` cookie (one year, this browser only, no database). The root layout reads it so the first paint is already right; System follows the OS. Dark tokens sit inside `@media screen`, so print and PDF are always light. In dark, control backgrounds are `--card` (not tinted), control borders use `--input`, and shadows become a 1px `--border` ring. Toasts stay text-only with a coloured icon.
- **Skeletons:** each `loading.tsx` is shaped like its page and wrapped in `LoadingRegion`. It stays invisible for the first 200ms (`.skeleton-delay`) so fast loads never flash. Screen readers get one "Loading …" line; the bars are hidden from them. Under reduced motion the bars do not pulse.

### O12. Collapsible sidebar groups

The sidebar groups pages by business flow. This replaces the two flat sections "Work" and "Settings", and wins over O2 (nav part) where they conflict. On mobile the sheet shows the same groups with the same rules; no other phone-specific work is specified.

**Structure (exact labels and order).** One `SidebarGroup`, one `SidebarMenu`, no `SidebarGroupLabel` ("Work"/"Settings" labels go). Top-level rows are either a single link or a group heading.

| Top row | Kind | Icon (Lucide) | Pages inside, in order (href) |
|---|---|---|---|
| Dashboard | link | `LayoutDashboard` | /dashboard |
| Contacts | link | `Users` | /contacts |
| Inventory | group | `Package` | Items (/items), Stock (/stock), Production (/production/orders) |
| Buying | group | `ShoppingCart` | Purchases (/purchases) |
| Selling | group | `ReceiptText` | Sales (/sales), Payments (/payments), Customer groups & pricing (soon) |
| Reports | link | `BarChart` (as now) | /reports |
| Settings | group | `Settings` | Company (/settings/company), Custom fields (/settings/custom-fields), Item types and units (/settings/item-setup), Team & roles (soon) |

- Sub-page rows have **no icon** in the sidebar (shadcn sub-menu pattern; the guide line does the grouping). Sub-page icons stay in `nav.ts` because the /settings index page renders them. Each page has its own icon, and none repeats its group's icon or suggests something else: Purchases `FileInput`, Sales `FileOutput`, Payments `Banknote` (not a truck or a card), Stock `Warehouse`, Production `Factory`, Items `Package`.
- "Customer groups & pricing" moves out of Settings into Selling, so the /settings index lists only the four Settings pages (Company, Custom fields, Item types and units, Team & roles). There is no Tax page: GST registration is set in Company and each item carries its own GST rate. Its href is decided when it is built (recommendation: `/customer-groups`).
- Group ids (lowercase label: `inventory`, `buying`, `selling`, `settings`) are used for the saved state and, later, for hiding.
- Data shape in `moppo/nav.ts` (no JSX): one `NAV` array of entries, each either a `NavLink` or `{ id, label, icon, children: NavLink[] }`. `SETTINGS_NAV` stays as the Settings group's `children` for the /settings index. Adding a module later means adding one child; adding a group means adding one entry.

**Mockups** (drawn before Stock, Production, Sales, Payments and Reports were built; those rows are now normal links) (256px sidebar, 64px rail; `■` = 2px primary bar + `bg-muted`; `·` = active marker on a closed heading, see below).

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
│   │  Company               │                    Icon rail, flyout open on Inventory
│   │  Custom fields         │                    ┌──────┐
│   │  Item types and units  │                    │  M   │
│   │  Team & roles  (muted) │                    ├──────┤ ┌──────────────────────┐
│                            │                    │  ▣   │ │ Inventory            │
└────────────────────────────┘                    │  ◎   │ ├──────────────────────┤
                                                  │■ ▤  ─┼─│ ■Items               │
                                                  │  ⊡   │ │  Stock   Coming soon │
                                                  │  ⊟   │ │  Production   Coming…│
                                                  │  ▥   │ └──────────────────────┘
                                                  │  ⚙   │
                                                  └──────┘
```

**Group heading.**
- `Collapsible` wraps one `SidebarMenuItem`; the heading is `SidebarMenuButton` rendered as `CollapsibleTrigger` (a `<button>`), same height, padding, icon size and 14/20 400 text as a link row. It only opens or closes; it never navigates. /settings stays reachable from the breadcrumb ("Settings › …") and the account menu.
- Arrow: `ChevronRight` 16px, `ml-auto`, `text-muted-foreground`, rotates 90° when open (`data-panel-open` / `aria-expanded`), 150ms ease-out. Right side, because the left holds the group icon and a left arrow would break the icon column.
- Pages: `CollapsibleContent` → `SidebarMenuSub` → `SidebarMenuSubItem` → `SidebarMenuSubButton` rendered as `Link`, `h-8` (matches top rows; the default `h-7` is too tight), 14/20 text. Panel height animates 0 → `var(--collapsible-panel-height)` in 150ms ease-out; reduced motion: instant.
- A group whose pages are all "Coming soon" (none today) is still a normal, openable heading, so people can see what is coming.
- Several groups can be open at once (no accordion).

**Which row shows the current page (one rule: the visible row closest to the page is marked).**
- Open group: the sub row gets the existing active style (`bg-muted text-foreground`, 2px `bg-primary` left bar); the heading stays plain.
- Closed group that holds the current page: the heading gets the same active style (bar, `bg-muted`, icon `text-primary`). No dot or badge: it reuses the one marker people already know.
- Icon rail: the group icon gets the active style; inside the flyout the current page is `bg-muted` 14/500.
- Active match: `pathname === href` or starts with `href + "/"` (as now). /settings (index) opens Settings and marks no sub row. /profile marks nothing.
- Breadcrumbs include the group name as plain text ("Inventory › Items"), behind the home icon; the rules and the text for every page are in O2.

**Open/closed state.**
- On each navigation, the group holding the new page opens (and that is saved). Closing it by hand is respected until the next navigation into that group.
- Saved per browser in a cookie `moppo_nav_groups` (comma-separated group ids, `path=/`, one year), read by the `(app)` layout on the server and passed to `AppShell`, so the first paint is already right (no groups popping open after load). It holds no personal data.
- First visit (no cookie): Inventory and Settings open (they hold the built pages), Buying and Selling closed.
- Ctrl+B and the "Toggle navigation" trigger keep switching sidebar ↔ icon rail; group state is kept across the switch.

**Unbuilt pages ("Coming soon").**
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

**Not in V1 (note only): hiding groups per company.** The group ids above make it a filter on `NAV`. Later a company setting (e.g. a trader with no production hides Production; a shop hides Buying) and the roles module can hide pages or whole groups; a group with no visible pages disappears; a group left with one page could show as a single link. No setting, schema or UI for this now.

**Acceptance checks (run at 1440 and 375 wide).**
1. Expanded sidebar shows exactly, in order: Dashboard, Contacts, Inventory, Buying, Selling, Reports, Settings; the labels "Work" and the old Settings section label are gone.
2. Opening each group shows exactly the pages and order in the table above; "Customer groups & pricing" is under Selling, not Settings, and not on the /settings index page.
3. Clicking a group heading does not change the URL; it toggles the group, and the chevron points right (closed) or down (open).
4. Open Inventory and Settings together: both stay open (no accordion).
5. With no `moppo_nav_groups` cookie, first load of /dashboard shows Inventory and Settings open, Buying and Selling closed.
6. Close Settings, reload: still closed. Open Selling, reload: still open. A different browser (or a cleared cookie) is back to the defaults.
7. Close Inventory, then go to /items from the address bar: Inventory is open on load with Items marked; there is no visible jump after the page loads.
8. On /items/<id>/edit, Items is marked active. Close Inventory while on that page: the Inventory heading shows the active bar and `bg-muted`.
9. On /settings (index) the Settings group is open and no sub row is marked; on /profile nothing is marked. Breadcrumb on /items is the home icon (labelled "Dashboard") then "Inventory › Items", with "Inventory" not clickable; on /dashboard it is just "Dashboard".
10. "Coming soon" rows (Customer groups & pricing, Team & roles) are muted, do nothing on click, and show the "Coming soon" tooltip on hover and on keyboard focus.
11. Keyboard only: Tab reaches every heading and every visible page in visual order; pages inside a closed group are skipped; Enter and Space toggle a heading and focus stays on it; a screen reader announces the heading as a button, expanded or collapsed.
12. Ctrl+B to the icon rail: seven icons, the Inventory icon marked on /items; hovering or clicking Inventory opens a flyout titled "Inventory" with Items, Stock, Production; choosing Items navigates and closes it; Esc closes it and focus returns to the icon. Ctrl+B back: the groups are as they were.
13. 375px: the sheet shows the same groups and saved state; tapping a heading keeps the sheet open, tapping Items navigates and closes it.
14. With `prefers-reduced-motion: reduce`, groups and the chevron change instantly.
15. `npx tsc --noEmit` and `npx eslint src` exit 0; no horizontal scroll in the sidebar at 256px ("Customer groups & pricing" fits on one line).

**Design choices.**
- Buying stays a group although it holds one page today: Suppliers and Bills will join it, and a heading that turns from a single link into a group later is more confusing than one short group now.
- First-visit defaults: Inventory and Settings open, Buying and Selling closed. The alternative, opening only the current page's group, was not chosen.
- Payments sits under Selling for V1. It also covers paying suppliers, so a "Money" group (Payments, Bills, Expenses) is worth revisiting once Buying grows.
- Unbuilt pages stay visible as "Coming soon" rather than hidden; they can be hidden before launch.

## Design system

Calm, fast, business-like. One accent used sparingly on neutral paper, like a good ledger. Crisp 1px borders, medium radii, no gradients, no heavy shadows, no emoji. Density benchmark: the shadcn documentation site. 4px grid throughout. Tokens, type, spacing, shell and widths are set by the overhaul spec above; this section holds the rules that apply on top of them.

### Code layout

- `src/frontend/components/ui/` — shadcn primitives only, PascalCase exports, only the ones in use.
- `src/frontend/components/moppo/` — house components: `app-shell`, `record-table`, `row-menu`, `list-filters` (`ListToolbar`, `ListFilters`, `NoMatches`), `list-sort` (sort keys and helpers, no JSX), `nav` (sidebar and settings links, no JSX), `list-pager`, `confirm-dialog`, `record-actions` (archive and delete for contacts and items), `page-header`, `empty-state`, `form-field`, `form-layout`, `detail-list`, `record-name`, `password-input`. Kebab-case files.
- `src/frontend/features/<feature>/` — screens and feature components, named by feature. Shared settings pieces (`use-optimistic-list`, `EntityDialog`) live in `features/settings/`.
- Pages live in `src/app/(app)/…` (inside the shell) and `src/app/(auth)/…` (login and signup).
- Variants: size `{xs, sm, default, lg}`, variant `{default, outline, ghost, secondary, destructive, link}`. No bespoke duplicates of shadcn components, no new colours, no arbitrary spacing.

### Rules a coder must follow

1. Spacing from the 4px grid only — no magic numbers. Allowed values: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80 px. The one deliberate exception is the 36px (`h-9`) input and button height. Review: grep the Tailwind classes for anything else.
2. One type scale (O1); no other sizes, and weights only 400, 500 and 600. Review: no other `text-*` sizes or `font-*` weights.
3. No hardcoded colours: no `text-red-500`, no hex, no `rgb()`/`hsl()`; tokens only. Review: grep for hardcoded colours.
4. Every screen has empty and error states; every form has field-level errors (`text-xs` `text-destructive` under the field) and a success toast (`sonner`, one mounted `Toaster`).
5. 375px checkpoint: open every screen at 375px. No horizontal scroll except data tables, single-column forms, 44px touch targets.

Every control names a real shadcn/ui component with its variant and size. No custom control where a shadcn one exists; where shadcn has none (for example a sortable data grid), the spec says what is extended.

### Control sizes

| Element | Size / spacing | Token |
|---|---|---|
| Input, Select, Textarea | `h-9` (36px), `px-3`, `text-sm` | `border-input`, `ring-ring` |
| Button `default`, `outline`, `ghost`, `secondary` | `h-9`, `px-4`, `text-sm` weight 500 | per variant |
| Button `sm` | `h-8` (32px), `px-3`, `text-xs` | per variant |
| Card padding | `p-5` (20px); size `sm`: `p-4` (16px) | `bg-card`, hairline border |
| Gap between page sections | 24px (`gap-6` or `space-y-6`) | |
| Gap inside a section | 16px (`gap-4` or `space-y-4`) | |
| Top bar | 56px (`h-14`) | |
| Mobile sheet | panel up to 288px wide, backdrop `bg-black/30` | |
| Avatar button (top bar) | 32px circle (`size-8`) inside an invisible 4px padding, so the tap target is at least 40×40px. Nothing may overlap that box; the trigger is `relative z-10`, with `mr-2` between it and its neighbour. | |

Elevation (overlays only; cards use a hairline): `shadow-elevation-2` for popovers and menus — `0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)`; `shadow-elevation-3` for dialogs — `0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`.

### Motion and interaction

CSS transitions and `tw-animate-css` only; there is no animation library. Honour `prefers-reduced-motion`: reduced motion means instant changes, and opacity-only where an effect would otherwise move. Durations and easings are global and are not adjusted per screen.

| Element | Trigger | Animation | Duration / easing | Reduced motion |
|---|---|---|---|---|
| Page entry | route change | opacity 0→1, y 8→0 | 160ms `cubic-bezier(0.16,1,0.3,1)` | opacity only |
| Row hover (tables) | pointer | `bg-muted` fade | 120ms ease-out | none |
| Sidebar item hover | pointer | `bg-sidebar-accent` | 100ms ease-out | none |
| Sidebar group chevron and panel | open / close | chevron rotates 90°; panel height 0 ↔ content height | 150ms ease-out | instant |
| Button press | mousedown / mouseup | scale 1→0.98→1 (CSS `active:scale-[0.98]`) | 80ms down, 100ms up, ease-out | instant |
| Input, Select, Textarea focus | focus | `border-ring`, `ring-2 ring-ring/20` | 100ms ease-out | instant |
| Input hover | pointer | `border-input/80` | 80ms ease-out | none |
| Dropdown / select | open | scale-y 0.95→1 + fade | 150ms ease-out | instant |
| Dialog | open | overlay 0→0.5; panel scale 0.97→1 + fade | 180ms ease-out | instant |
| Sheet | open | slide x 100%→0 + fade | 200ms ease-out | instant |
| Toast | appear | y 12→0 + fade | 220ms ease-out | instant |
| Toast | dismiss | y 0→12 + fade | 180ms ease-out | instant |
| Badge | mount | scale 0.95→1 | 120ms ease-out | instant |
| Tooltip | hover / focus | opacity 0→1, scale 0.95→1 | 100ms ease-out | instant |
| Empty state after load | confirmed empty | fade in | 160ms ease-out | instant |

Skeletons use the shadcn default pulse and match the final layout exactly (same width, height and radius), so nothing shifts when data arrives.

**Focus and hover.**
- Every interactive element: `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2` (offset colour is `background` on the page, `card` on cards). No `outline-none` without a replacement.
- `Button` hover per variant: `default` `bg-primary/90`, `outline` and `ghost` `bg-muted`, `secondary` `bg-secondary/80`, `destructive` `bg-destructive/90`.
- `SidebarMenuButton` hover: `bg-sidebar-accent text-sidebar-accent-foreground`. The active style is defined in O2.
- `TableRow` hover: `bg-muted`. `Badge` has no hover.
- Disabled controls: `disabled:opacity-50 disabled:cursor-not-allowed` plus `aria-disabled="true"`; inputs use `bg-input/50`.

**Buttons.**
- Primary action (save, create, add): `variant="default"`.
- Secondary action (cancel, back): `variant="outline"`.
- Destructive (delete, archive confirm): `variant="destructive"`.
- Navigation or low emphasis: `variant="ghost"`, `size="default"` or `"sm"`.
- Icon-only: `variant="ghost"` with `size="icon"`, `"icon-sm"` or `"icon-xs"`. Minimum tap target 28×28px.

**Inline validation.**
- Error: the field gets `aria-invalid`, border `border-destructive`, ring `ring-destructive/20`. The message is `text-xs text-destructive` directly under the field with a 12px gap, preceded by an `AlertCircle` icon (12px) so colour is never the only signal. The field's `aria-describedby` points at the message `id`.
- Success after an async unique check (optional): `border-success`, ring `ring-success/20`, text `text-xs text-success`.
- Required fields: a `text-destructive` asterisk (`aria-hidden="true"`) after the label. Optional fields show "(optional)" after the label (O6).
- The submit button stays enabled on invalid input; the handler returns early when any field is `aria-invalid`.

**Loading skeletons.** Lists: 5 rows, as in O8. Forms: `Skeleton` `h-9 w-full` per input and `h-9 w-48` per select.

**Inline help text.** A field with a hint (SKU format, HSN digits, GST slabs, reorder level) shows `text-xs text-muted-foreground` under the field, 8px gap, no icon. It is context, not an error.

**Keyboard hints.** A screen with keyboard shortcuts shows `text-xs text-muted-foreground/60` text in the footer of the card or page, for example "Ctrl+K to search" once a command palette exists. Hidden on touch (`@media (hover: none)`).

### Toasts (sonner)

- One `Toaster`, mounted once in the root layout. At most 3 toasts are visible; the oldest is dismissed when a fourth arrives. Error toasts are not auto-dismissed while hovered.
- Every toast is a `bg-popover` panel; only the icon is coloured (O11). Success: green icon, 3000ms. Error: red icon, 5000ms, action "Dismiss". Warning: amber icon, 4000ms. Loading: spinner, until finished.
- The feature component fires the toast after a successful server action. Copy examples: "Contact added.", "Contact saved.", "Contact archived.", "Contact restored.", "Unit renamed.", "Item type saved.".
- Contact and item forms give their toasts one id per form (`contact-form`, `item-form`): a new error replaces the last one, and the success toast replaces any error left from an earlier try.

### Password field standard

Applies to login, signup, the profile password change and any other password field.

**Show/hide toggle.**
- An icon button inside the `Input` on the far right, with a 40×40px tap target (`size-10` wrapper, `flex items-center justify-center`), `type="button"`.
- Icon: `Eye` (show) / `EyeOff` (hide) from `lucide-react`, 16px (`size-4`).
- Colours: default `text-muted-foreground/60`, hover `text-foreground`, focus-visible `ring-2 ring-ring ring-offset-2` (offset = `card`).
- `aria-label` "Show password" / "Hide password"; `aria-pressed` mirrors the visibility state.
- The `Input` gets `pr-12` (48px) so text never runs under the icon. Caret and value are unchanged on toggle; focus stays in the field.
- Built as a `Button` `variant="ghost" size="icon"` with `tabIndex={-1}`, so it is not in the tab order. A click switches the input `type` between `"password"` and `"text"`.

**Caps Lock warning.**
- While the password field is focused and Caps Lock is on, a line directly under the field (12px gap, same place as field errors): `text-xs text-warning` "Caps Lock is on — passwords are case-sensitive." with a 12px `Warning` icon inline.
- Read with `getModifierState("CapsLock")` on `keydown` and `keyup`; the line sits in an `aria-live="polite"` region. It disappears when Caps Lock turns off or the field loses focus.

**Input types and autocomplete.**

| Field | `type` | `autoComplete` |
|---|---|---|
| Email (login) | `email` | `email` |
| Email (signup) | `email` | `email` |
| Password (login) | `password` | `current-password` |
| Password (signup, new password) | `password` | `new-password` |
| Name | `text` | `name` |
| Company name | `text` | `organization` |

**Submit button.** While submitting: `disabled`, a `Loader2` icon (16px, `animate-spin`) and the text "Signing in…" or "Creating…". Double submit is blocked: `onSubmit` sets a `submitting` ref and returns early if it is already set.

**Focus on mount.** Focus lands on the first empty required field (email on login, name on signup). If every field already has a value (browser autofill), focus stays on the first field.

### Shared components

- **FormField** — `Label` + control slot (`Input`, `Select`, `Textarea`, `Checkbox` or `Switch`) + error text `text-xs text-destructive` directly under the field (12px gap); required asterisk `*` in `destructive`. One wrapper for every form field so labels and errors are uniform.
- **ConfirmDialog** — see O7. It keeps its last title and description while it animates closed, so callers may clear the record it names on close.
- **Error screen** — `src/app/(app)/error.tsx` (inside the shell) and `src/app/error.tsx` (errors in the `(app)` layout itself, such as the session check): `EmptyState` with a warning icon, "Something went wrong loading this page.", a "Try again" `Button` (refetches the page, then `reset()`) and an outline "Go to Dashboard" `Button`. No error details are shown.
- **Pagination** — "Previous" / "Next" (`Button` `ghost`) and "Page X of Y" (`text-sm text-muted-foreground`), in `list-pager`.

## Screen specs

Common: every page is a server component that calls `getSession()` and redirects to `/login` without one. Data-entry routes (contacts, items, custom fields) use `requireSession()`; item-setup routes use `requireRole(["OWNER","ADMIN"])`, and other roles are sent to `/dashboard`. Every page renders inside the shell through the `src/app/(app)/layout.tsx` route group. Forms use `useActionState` with server actions; the result shape is the one in `ARCHITECTURE.md` section 4 (legacy, older modules only: `{ ok: true, id? }` or `{ errors: string[] }`).

### Login and signup

Layout, titles and copy are in O9. Behaviour:

- **Login** (`src/app/(auth)/login/page.tsx`, `features/auth/LoginForm.tsx`): fields Email, Password. While pending the button is disabled and reads "Signing in…". A wrong login shows a form-level `Alert` (`destructive`) "Invalid credentials. Please try again."; field errors sit under the field. A network error shows a toast. With a session already present the page redirects to `/dashboard`. Focus order: Email → Password → Sign in → "Create an account" link.
- **Signup** (`src/app/(auth)/signup/page.tsx`, `features/auth/SignupForm.tsx`): fields Your name (autofocus), Company name, Email, Password (`minLength={8}`). While pending the button reads "Creating…". Validation issues from the action appear as field-level errors. With a session already present the page redirects to `/dashboard`. Focus order: Name → Company name → Email → Password → Create account → "Sign in" link. After signup the user lands on `/dashboard`; the onboarding interview (see "Later screens") is deferred.
- The secondary link ("Create an account", "Sign in") is a `next/link` styled `text-primary` with an underline on hover.

### Sign out

Sign out is in the account menu (O2) and signs out directly, without a confirmation dialog, then redirects to `/login`.

### Contacts

Pages: `/contacts` (list), `/contacts/new`, `/contacts/[id]` (view, O5), `/contacts/[id]/edit`. Feature components in `features/contacts/`. All signed-in roles can view and edit contacts; archive and delete follow O7 and role rules (STAFF does not see archive or delete).

**List** — `RecordTable` (O3) with the toolbar from O4.
- Header: title "Contacts"; primary "Add contact" (`Plus` icon).
- Columns: Name (the code under it in `text-xs text-muted-foreground`), Type ("Customer", "Supplier" or "Customer & supplier", plain text), Phone ("–" if empty), one column per custom field marked "Shown in list", and Credit limit (right-aligned, `tabular-nums`, `₹` with en-IN grouping, "–" for a supplier).
- Filter options: "All types", "Customer", "Supplier"; status "Active", "Archived", "All".
- Empty: "No contacts yet. Add your first customer or supplier." with the "Add contact" button. Filtered empty: "No contacts match these filters."
- Focus order: Add contact → Search → Type → Status → Sort → table name links → Previous/Next.

**Form** — `/contacts/new` and `/contacts/[id]/edit`, layout O6; shared `ContactForm`. Title "Add contact" or "Edit contact"; an archived contact shows the caption "This contact is archived."
- Cards: "Basic details", "Address", "Extra details" (only when custom fields exist).
- Fields, labels exactly: "Type" (`Select`: Customer, Supplier, Customer & supplier; default Customer), "Name" (required, autofocus), "Phone", "Email", "GSTIN / Tax ID", "Code (optional)" (placeholder "e.g. DLR-001"), "Customer group (optional)" (only when the type is not Supplier; placeholder "e.g. Dealer"), "Credit limit" (only when the type is not Supplier; plain decimals, minimum 0; `tabular-nums`, right-aligned), then Address: "Street address", "City", "State", "Pincode".
- Extra details (`CustomFieldInputs`): Dropdown → `Select`; Yes/No → `Checkbox`; Date → `Input type="date"`; Number → `Input type="number"` step any; Text → `Input`. Required fields show the asterisk.
- Buttons: "Cancel" (`ghost`) and "Add contact" / "Save changes" (`default`; pending → "Saving…" and disabled). Cancel returns to `/contacts`.
- Toasts: "Contact added.", "Contact saved.", "Contact archived.", "Contact restored."; after saving, go to `/contacts`.
- Focus order: Type → Name → Phone → Email → GSTIN → Code → [Customer group] → [Credit limit] → Street address → City → State → Pincode → custom fields → Cancel → Save.

**Summary card** — first card in the right column of the view page. Below `lg` it moves to the top, so the order is Summary, Details, Address, Custom fields, Bills, Recent activity.
- Supplier (and Customer & supplier, and a customer with bills from before), as a one-column `dl`:
  - "Bills received": how many bills are in status Received.
  - "Value received": the sum of those bills' totals, GST included (`₹`, `tabular-nums`). It is not an amount due, and is never labelled as one.
  - "Last bill": the latest bill date among received bills.
  - "Drafts": the number of drafts, linking to `/purchases` filtered to this supplier's drafts.
- A row with nothing to count is hidden: no zeros. Cancelled bills are in none of these figures.
- With no received and no draft bills: "No bills yet." (or "No received bills." when only cancelled ones exist), with an "Add bill" link to `/purchases/new` for an active supplier.
- "Credit limit" is the last row, for Customer and Customer & supplier only, and only when above 0 (0 means not set).
- A customer with no bills and no credit limit has no Summary card; "Recent activity" takes its place. No "coming soon" text.
- The four bill figures come from one service query for the supplier, not from the rows of the Bills card (which holds only the newest 25).

**Bills card** — on the view page of a supplier (type Supplier or Customer & supplier), and of a customer who has bills from before. It is the last card in the left column; below `lg` it comes after the details cards and before "Recent activity".
- Title "Bills". The newest 25, one row each, divided by hairlines; the whole row is a link (a draft opens its form, any other bill its view), with `bg-muted` on hover and the standard focus ring.
- Left: "Bill {bill no.}" (14/500, truncates), under it "{number} · {bill date}" in `text-xs text-muted-foreground`; a bill without a number shows the date only.
- Right: the total (`tabular-nums`) and the status chip (see Purchases). The chip sits in a fixed `sm:w-20` box so amounts line up; below `sm` it stacks under the amount.
- When there are more than 25: a link "All {n} bills →" to `/purchases` filtered to this supplier. Empty: "No bills yet."

### Custom fields (`/settings/custom-fields`)

Page `src/app/(app)/settings/custom-fields/page.tsx`, feature `features/custom-fields/CustomFieldsManager.tsx`. STAFF are redirected to `/dashboard`.

- Title "Custom fields"; description "Add your own fields to contact and item forms. Hidden fields keep their saved data." The "Add field" action sits in the `PageHeader` action area and adds for the active tab, so it is always reachable and is not repeated in the empty state.
- `Tabs` "Contacts" / "Items". Each tab is a `RecordTable` (O3) with columns Name, Type, Required, Shown in list, and the row ⋯ menu. The list follows the sort chosen in the toolbar (O4); forms show fields in that order.
- Hidden fields sit in a collapsible section "Hidden fields (n)" (shadcn `Collapsible`) with a "Show" action per row.
- **Add / edit dialog** (shadcn `Dialog`): "Field name" (required, autofocus); "Type" (`Select`: Text, Number, Date, Dropdown, Yes / No — disabled when editing, with the hint "The type cannot be changed after creation."); "Dropdown choices (one per line)" (`Textarea`, Dropdown only); "Required" (`Checkbox`); "Show as a column in lists" (`Checkbox`); buttons "Cancel" (`outline`) and "Add field" / "Save changes" (`default`).
- **Hide or delete.** A field can be hidden, which keeps its values, or deleted. Delete opens a `ConfirmDialog` naming the field. It says the field is removed from every contact or item, that it cannot be deleted while any record has a value saved in it (hide it instead), and that it cannot be undone; buttons "Delete field" (`destructive`) and "Cancel". The server refuses while any record holds a non-empty value: the dialog closes and the toast reads "This field has a value saved on N contact(s). Hide it instead." Otherwise the definition is deleted, any leftover empty key is stripped from every record's `customFields` JSON in one transaction, and a `DELETE` audit row is written.
- **States.** Empty: "No custom fields for contacts yet." / "…for items yet." (`EmptyState`). Pending buttons read "Saving…". Hide and show update the list at once and revert on failure with the toast "Could not save. Check your connection and try again."
- Focus order: Tabs → toolbar → row menus → "Add field" → dialog fields in order → Save → Cancel.
- Copy used: "Field name", "Type", "Dropdown choices (one per line)", "Required", "Show as a column in lists", "Add field", "Save changes", "Cancel", "Edit", "Hide", "Show".

### Item types and units (`/settings/item-setup`)

Page `src/app/(app)/settings/item-setup/page.tsx`, feature `features/item-setup/`. OWNER and ADMIN only.

- Title "Item types and units"; description "Item types control what you can buy, sell, keep on the shelf and assemble. Units are how you measure them — pieces, boxes, metres. Renaming a unit updates every item that uses it." `Tabs` "Item types" / "Units". The add action ("Add type" / "Add unit", with the `Plus` icon) sits in the `PageHeader` action area and follows the active tab, so there is exactly one add control per screen.
- **Item types tab** (`RecordTable`): columns Type, Tracks stock, Can buy, Can sell, Used in recipes, Made in recipes; flags use the Check / "—" display from O3. Row ⋯ menu: Edit, Archive / Restore, Delete. Archived types stay in the table (status shown when the filter is "All") and can be restored.
- **Add / edit type dialog** (`Dialog`): "Name" (required, max 60); five `Switch` toggles "Tracks stock", "Can be bought", "Can be sold", "Can be a part in a recipe", "Can be made in production" (hint "Items of this type can be the item a recipe makes."; field `canBeProduced`); buttons "Cancel" and "Add type" / "Save changes". Duplicate name → "An item type with this name already exists." Empty list → "No item types yet. Add your first item type." Loading → `Skeleton`.
- **Units tab** (`RecordTable`): column Unit. Add dialog: "Name" (required, max 20); a duplicate shows "This unit already exists." Rename dialog (pre-filled) rewrites the unit name on every item that uses it in one transaction; toast "Unit renamed." Empty list → "No units yet. Add your first unit."
- **Delete.** Types and units can be deleted for good, next to Archive / Restore, through a `ConfirmDialog` with the same copy rules as custom fields. Delete is refused while any item still points at the type or unit; the message names the count and says to archive instead.
- No default types or units are pre-seeded; the lists start empty. (The onboarding interview later creates real records from the user's answers.)
- Every successful write shows a toast; errors show as field-level text plus a toast.
- Focus order: Tabs → add button → dialog: Name → toggles → Save → Cancel → table actions.

### Company (`/settings/company`)

The business profile: name, GST registration, GSTIN, state, address and contact details. Bills read it. The Settings › Company entry in the sidebar and on `/settings` is enabled (no longer "Coming soon"), and the breadcrumb reads "Settings › Company" (O2). Page `src/app/(app)/settings/company/page.tsx`, feature `features/company/`.

**Who sees what.** OWNER and ADMIN get the form. STAFF see the same details read-only (no form, no buttons) under the line "Only owners and admins can change these details." Everyone signed in can open the page.

**Page.** Title "Company". Description: "Your business name, GST registration and address. Purchase bills use these details." Layout O6: cards on the left, one sticky card on the right (`lg:grid-cols-[minmax(0,1fr)_360px]`). Below `lg` it is one column and the right card sits directly under the GST card.

**Left cards and fields** (labels exactly; two columns of fields from `sm`, as in O6):
- Card "Business": "Business name" (required, up to 120 characters, autofocus), "Phone (optional)", "Email (optional)".
- Card "GST":
  - "GST registration" (`Select`: "Regular", "Composition", "Not registered"; empty until chosen, shown as "Choose a type").
  - "State" (`Combobox`, type to filter; options "Gujarat", "Maharashtra", … each with its two-digit code muted on the right; includes the union territories; required for every registration type). Caption: "Decides CGST + SGST or IGST on purchase bills."
  - "GSTIN" (`Input`, `font-mono`, uppercased and trimmed as typed; placeholder "e.g. 27ABCDE1234F1Z5"). The caption follows the registration: Regular and Composition → "Required. The first two digits are your state's code."; Not registered → "Add it only if you have one."; nothing chosen yet → "Choose a registration type first." The asterisk shows only when it is required, and the label reads "GSTIN (optional)" for Not registered. When the state is still empty and a full valid GSTIN is typed, the state fills in from its first two digits.
- Card "Address": "Address (optional)" (one line), "City (optional)", "Pincode (optional)" (6 digits).
- Card "Invoices": "Invoice prefix (optional)" (blank uses INV) and "Invoice footer (optional)". The prefix is at most 3 letters or digits, so the invoice number fits GST's 16 characters (brief D12; not built yet, the field still takes 8).

**Right card "Your registration"** changes with the chosen type, and always ends with the line "Changing it affects bills received afterwards. Earlier bills keep the registration they were filed under."
- Nothing chosen: "Choose a registration type to see what it changes."
- Regular: "GST on purchase bills is input tax credit. Item cost leaves GST out."
- Composition: "You can't claim GST on purchase bills. The GST you pay is added to item cost."
- Not registered: "You can't claim GST on purchase bills. The GST you pay is added to item cost."

**Footer** (O6): "Cancel" (`ghost`, back to `/settings`) and "Save changes" (`default`). Save is disabled until something changes; while saving it reads "Saving…".

**Saving.**
- Success: toast "Company details saved." and the page stays. The form shows the saved values, and the company name in the sidebar updates.
- A save with no change writes nothing and shows no toast.
- Field errors appear under the field (O6 and the inline validation rules), and focus moves to the first one. Messages:
  - Business name empty: "Enter your business name." Too long: "Use 120 characters or fewer."
  - Registration empty: "Choose a registration type."
  - State empty: "Choose a state."
  - GSTIN empty when required: "Enter your GSTIN."
  - GSTIN malformed: "This isn't a valid GSTIN. It has 15 characters, like 27ABCDE1234F1Z5."
  - GSTIN and state differ: "This GSTIN is from Maharashtra (27), but the state is Gujarat (24)." (state and code come from the two values)
  - Pincode: "Pincode is 6 digits." Email: "Enter a valid email address." Phone: "Use digits, spaces, + and -, up to 20 characters."
- Someone else saved first (`STALE`): the form keeps what was typed and an `Alert` (`role="alert"`) appears above the footer: title "These details changed", text "Someone else saved changes while you were editing. Reload to see them. Your edits here will be lost." with a "Reload details" button (`outline`). Save stays disabled until the reload. Reload replaces the form with the saved values.
- Role lost meanwhile (`FORBIDDEN`): toast "Only owners and admins can change company details." Busy or dropped connection (`RETRY`, or no connection): toast "Couldn't save. Check your connection and try again." and the edits stay.

**First visit (profile not filled in).** Existing companies start with empty details. An `Alert` above the cards (default style, `Info` icon, closes by itself once the profile is complete for its type):
- Admin: title "Finish your GST details", text "Choose a registration type and a state (and a GSTIN if you have one). Until then, purchase bills can be saved as drafts but not received."
- STAFF: title "GST details are missing", text "An owner or admin needs to add them before purchase bills can be received."

Read-only view shows empty values as "—" and an unset registration as "Not set". The profile is complete when a registration is chosen, a state is set, and a GSTIN is set for Regular and Composition.

**When a bill can't be received.** If the profile isn't complete, Receive is refused. Wherever that shows (see Purchases), the wording is: admins "Complete your GST details in Settings › Company before receiving bills." with "Settings › Company" linking to `/settings/company`; STAFF "GST details are missing. Ask an owner or admin to complete them in Settings › Company."

**Loading, error, mobile.** Loading: a `loading.tsx` with the page header and three cards of `Skeleton` fields (`h-9`). Error: the shell's error screen. At 375 the form is one column, fields are full width with 44px controls, and the footer buttons sit side by side at the end of the content (not sticky).

**Checks.**
1. As OWNER, enter a GSTIN with a wrong length, then one whose first two digits don't match the state: each shows its message under GSTIN and nothing saves.
2. A Regular company without a GSTIN can't save; the same company set to Not registered saves without one.
3. After a save the toast shows, the sidebar name updates, and reloading shows the saved values.
4. As STAFF, the page shows the details with no form or buttons.
5. With the same page open in two tabs, saving in one and then the other shows "These details changed" in the second and disables Save until Reload.
6. At 375 there is no horizontal scroll and the registration card sits under the GST card.

### Items

Pages: `/items` (list), `/items/new`, `/items/[id]` (view, O5), `/items/[id]/edit`. Feature components in `features/items/`. All signed-in roles can view and edit; archive and delete follow O7 and the role rules.

**Data.** `listItems(companyId, {q, kindId, status, page})` returns items with the item type (kind) name per row, 25 per page. Item fields: name, sku, kindId, unitId plus the denormalised unit name, hsn, taxRate (percent), salePrice, costPrice, reorderLevel, isActive, and the custom field values for the item entity. On hand is read-only: `SUM(quantity)` over the stock movements. It is not stored on the item and is never editable from the item form, even once the stock ledger exists.

**List** — `RecordTable` (O3) with the toolbar from O4.
- Header: title "Items"; primary "Add item" (`Plus` icon).
- Columns: Name (the SKU under it in `text-xs text-muted-foreground`), Type, Unit (`text-muted-foreground`), Selling price, Cost price, On hand (read-only; "–" if no movements), and the low-stock marker in `text-warning` (O5). Prices and quantities are right-aligned with `tabular-nums`, prices as `₹` with en-IN grouping.
- Filter options: "All types" (item types from item setup), "Active", "Archived", "All". Search placeholder "Search name, SKU, HSN".
- Empty: "No items yet. Add your first item." with the "Add item" button. Filtered empty: "No items match these filters."
- Archived items are visible through the status filter. They are not reactivated by saving the form; only the Restore action reactivates them.
- Focus order: Add item → Search → Type → Status → Sort → table name links → Previous/Next.

**Form** — `/items/new` and `/items/[id]/edit`, layout O6; shared `ItemForm`. Title "Add item", or the item name on edit; an archived item shows the caption "This item is archived."
- Cards: "Basic", "Pricing and tax", "Stock".
- Fields, labels exactly: "Name" (required, autofocus); "Type" (`Select`, required; item types from item setup; when there are none, the message "No item types yet. Set up item types first." links to `/settings/item-setup`); "SKU" (required, placeholder "e.g. LED-BULB-12W", unique per company); "Unit" (`Select`, required; when there are none, "No units yet. Set up units first." links to `/settings/item-setup`); "HSN" (text, placeholder "e.g. 8539" — a 4–8 digit hint only, never enforced); "GST rate (%)" (number, step any, with slab suggestions 0 / 5 / 12 / 18 / 28 as clickable chips that fill the input; any percent is accepted); "Selling price" and "Cost price" (number, step any, `tabular-nums`, `₹` hint); "Reorder level" (number, minimum 0, default 0).
- Custom fields for the item entity render through the same `CustomFieldInputs` component as contacts.
- On edit, "On hand" is shown read-only (`tabular-nums`, right-aligned, `text-muted-foreground`, never an input) with the note "Updated by stock movements — view in Stock ledger." SKU stays editable and the duplicate check excludes the item itself. Changing the unit here does not rewrite other items; renaming a unit happens in item setup.
- Buttons: "Cancel" (`ghost`, to `/items`) and "Add item" / "Save changes" (`default`; pending → "Saving…" and disabled). A duplicate SKU shows "That SKU is already used by another item."
- Toasts: "Item added.", "Item saved.", "Item archived.", "Item restored."; after saving, go to `/items`.
- A STAFF user opening an item sees the view page without the archive and delete actions.
- Focus order: Name → Type → SKU → Unit → HSN → GST rate → Selling price → Cost price → Reorder level → custom fields → Cancel → Save. On hand is read-only and skipped.

### Purchases

A purchase is one supplier bill. It starts as a draft, becomes a numbered bill when it is received (stock goes in and item cost prices update), and can be cancelled afterwards by an owner or admin. Nothing is deleted. Pages: `/purchases` (list), `/purchases/new`, `/purchases/[id]` (view), `/purchases/[id]/edit` (drafts only). Feature components in `features/purchases/`. Any signed-in role can enter, edit and receive bills; cancelling a received bill is OWNER and ADMIN only.

Conventions on these screens: money is `₹` with en-IN grouping and two decimals, `tabular-nums`, right-aligned; dates read "12 Dec 2026"; quantities carry their unit ("120 pcs"). All totals come from the service (its dry run); the screens add nothing up themselves. Breadcrumbs start "Buying › Purchases"; the text for each page is in O2.

**Status chip.** Where a status shows, it is a `Badge` `variant="outline"` (`text-xs`): "Draft" in `text-foreground`, "Received" in `text-success`, "Cancelled" in `text-muted-foreground`. This is a deliberate exception to O3 (status as muted text): the status is the column people scan on this list.

#### Purchases list (`/purchases`)

`RecordTable` (O3) with the toolbar (O4).
- Header: title "Purchases"; description "Bills from your suppliers."; primary "Add bill" (`Plus` icon).
- Toolbar, in order: search `Input` (placeholder "Search number, bill no. or supplier"); supplier `Combobox` `w-52` ("All suppliers", suppliers only); status `Tabs` "All · Draft · Received · Cancelled" (default "All"); date range as two `Input type="date"` `w-36` labelled "From" and "To" (they filter the bill date); sort `Select` `w-36` "Newest" (default, by bill date), "Oldest", "Highest total". Right end: count ("12 bills"), "Clear filters" when any filter is set. Filters live in the URL (`q`, `status`, `supplier`, `from`, `to`, `sort`, `page`); 25 rows a page.
- Columns: Supplier (the supplier's name; under it, "Bill 4471" in `text-xs text-muted-foreground`), Number (`PUR/2026-27/0001`, or "—" for a draft), Bill date, Due date ("—" if none), Total (right), Status (chip). On mobile the Number, Due date and Bill date columns hide; Supplier stays sticky, Total and Status stay.
- A row opens the bill; a draft opens its edit form. Row ⋯ menu: Draft → "Edit", "Discard draft"; Received → "Copy to new draft", "Cancel bill" (OWNER and ADMIN only); Cancelled → "Copy to new draft".
- Loading: 5 `Skeleton` rows (O8). Error: the shell's error screen.
- Empty (no bills at all): title "No bills yet", line "Enter a supplier's bill to put its stock on hand and set item costs.", button "Add bill". Filtered empty: "No bills match these filters." and "Clear filters".

#### Draft form (`/purchases/new`, `/purchases/[id]/edit`)

Layout O6: cards on the left, a sticky "Totals" card on the right (below `lg` it sits under the lines, above the footer). Title "Add bill", or "Edit draft" with the supplier and bill no. as the description. Header action on an existing draft: "Discard draft" (`outline`). A bill that is no longer a draft redirects to its view page.

**Card "Supplier and bill".**
- "Supplier" (`Combobox`, required; active contacts of type Supplier or Customer & supplier). Once chosen, a caption shows "GSTIN 27ABCDE1234F1Z5 · Maharashtra", or "No GSTIN on file". With no suppliers at all the list says "No suppliers yet." with an "Add a supplier" link that opens `/contacts/new` in a new tab, so the draft is not lost.
- "Bill no." (required, up to 40 characters; caption "The supplier's own number, as printed."), "Bill date" (required; today by default), "Due date (optional)".
- "Supply type" (`Select`: "Same state (CGST + SGST)", "Other state (IGST)"). When the supplier has a GSTIN it is set from the two GSTINs, shown disabled with the caption "Set from the GSTINs: supplier in Maharashtra, you in Gujarat." When the supplier has none, you choose (default "Same state") and the caption reads "This supplier has no GSTIN, so choose it yourself. An unregistered supplier usually charges no GST: set GST % to 0 on each line." Before a supplier is chosen it is disabled with "Choose a supplier first."
- "Note (optional)" (`Textarea`, up to 500 characters).

**Card "Items" (line editor).** Up to 100 lines; a new bill starts with one empty line. A shadcn `Table` from `md` up, one stacked block per line below `md` (item on its own row, then Qty, Rate, Discount % and GST % two by two, then Amount).
- Columns: "#" (muted), "Item" (`Combobox`: name with the SKU muted; only active items whose type can be bought), "Qty" (number; the unit shows muted after the value, "pcs"), "Rate" (`₹`, per unit before GST), "Discount %" (default 0), "GST %" (fills from the item and can be changed), "Amount" (read-only, from the service, "—" until it is calculated), and a `Trash2` `ghost` `icon-sm` button "Remove line".
- An item whose type doesn't keep stock shows "Service — no stock change" under its name. A unit that takes whole numbers only steps by 1.
- "Add line" (`outline` `sm`, `Plus`) sits under the table and focuses the new line's Item. At 100 lines it is disabled and the caption reads "A bill can have up to 100 lines." Completely blank lines are ignored on save; receiving with no line gives "Add at least one item."
- Line errors show under the cell and mark the row `aria-invalid`: "Enter a quantity above 0.", "Enter a rate.", "Discount is 0 to 100.", "GST is 0 to 100.", "Pieces can't be fractions. Enter a whole number." (the unit's name is used), "This item's type can't be bought. Change it in Item types and units.", "This item is archived."

**Right card "Totals".** Rows: "Subtotal"; for a same-state bill "CGST" and "SGST", for another state "IGST"; "Round-off" (only when not zero, signed); "Total" (`text-base`, 600). Under a divider, one line by the company's registration: Regular → "Input tax credit ₹X"; Composition or Not registered → "GST paid ₹X, added to cost". Under it, a hint: Composition → "Composition business: GST can't be claimed back."; Not registered → "Not GST-registered: GST can't be claimed back."; Regular has none.
- "Total on the bill (optional)" (`Input`): the total printed on the supplier's bill. Caption "Moppo records a difference of up to ₹1 as round-off." If the difference is more than ₹1 the error is "Moppo works out ₹1,182.00 but the bill says ₹1,183.50. That's more than ₹1 apart. Check quantities, rates and GST %." (both figures come from the service).
- Totals recalculate 400 ms after the last change. While they do, the figures dim to 50% and a spinner sits beside the title (as in O4). With no valid line yet: "—" and "Totals appear once a line has an item, quantity and rate." If the calculation fails: "Couldn't work out the totals." with a "Try again" `ghost` button.
- If the company's GST details are incomplete, an `Alert` tops this card with the wording from "Company" (admins get the link, STAFF the "ask" version) and "Receive" is disabled. "Save draft" still works.

**Footer** (O6): "Cancel" (`ghost`), "Save draft" (`outline`), "Receive" (`default`). Cancel with unsaved changes asks "Leave without saving?" ("Your changes to this bill will be lost." / "Keep editing", `outline`, initial focus / "Leave", `destructive`).
- Save draft: toast "Draft saved."; you stay on the draft (a new bill moves to its `/edit` address). Pending: "Saving…".
- Receive: saves any changes, then opens the receive dialog (below).
- Supplier errors: "Choose an active supplier." Duplicate: "You already entered bill 4471 from this supplier." under "Bill no."
- Someone saved first (`STALE`): the same pattern as Company: the form keeps your edits and an `Alert` "This draft changed" / "Someone else saved changes to this bill while you were editing. Reload to see them. Your edits here will be lost." with "Reload draft"; Save and Receive stay disabled until then. If the bill was received or cancelled meanwhile: "This bill is no longer a draft." with "Open bill".
- Busy or no connection: toast "Couldn't save. Check your connection and try again."
- Discard draft: `ConfirmDialog` "Discard this draft?" / "It stays in the list as Cancelled. It never got a number and changed no stock." / "Keep draft" (`outline`, initial focus), "Discard draft" (`destructive`); toast "Draft discarded." and back to the list.
- Loading: the header and three `Skeleton` cards. Mobile 375: one column, footer buttons side by side, no sticky bar.

**Receive dialog** (from the form and from the view page; `max-w-[640px]`). Title "Receive bill from {supplier}?". Body (muted): "This puts the stock below on hand and sets each item's cost price. You can cancel the bill later." A table (scrolls past about 8 rows) from the service's dry run: "Item", "On hand" (before → after, "No stock change" for a service), "Cost price" (old → new, `₹`). Buttons: "Cancel" (`outline`, initial focus), "Receive bill" (`default`). While the preview loads: `Skeleton` rows and "Receive bill" disabled. A refusal shows as `text-destructive` (`role="alert"`) above the buttons, naming the line ("Line 3: Pieces can't be fractions. Enter a whole number.") and the dialog stays open; the company-details refusal uses the wording from "Company". Success: toast "Bill PUR/2026-27/0001 received." and the view page.

**GST as on the bill, and GST that can't be claimed (8 Dec 2026).**
- On the draft form "CGST" and "SGST" (or "IGST") are boxes. Empty shows the worked-out figure as the placeholder; only a typed figure is saved. Caption "If the bill's GST differs by up to ₹1, type the bill's figure." A refused figure shows its message under that box. Changing the supplier or supply type empties the boxes.
- Regular businesses only: each line has a "GST can't be claimed" checkbox under Item, and the bill view repeats that text under the item name.
- Regular totals: "Input tax credit ₹X", plus "GST added to cost ₹Y" when above 0.

#### Bill view (`/purchases/[id]`)

Layout O5. Header: the bill number as the title (a never-received draft that was discarded: "Discarded draft"), the status chip beside it, description "{Supplier} · Bill {bill no.}". Actions: Received → "Copy to new draft" (`outline`) and "Cancel bill" (`outline`; OWNER and ADMIN only; STAFF do not see it). Cancelled → "Copy to new draft". A cancelled bill shows an `Alert`: "Cancelled on 12 Dec 2026 by {name}. Reason: {reason}. Its stock was taken back out." and a discarded draft "Discarded on 12 Dec 2026 by {name}. It never got a number and changed no stock."
- **Left, card "Bill"** (`dl`, O5): Supplier (links to the contact), Supplier GSTIN, Bill no., Bill date, Due date, Supply type ("Same state — CGST + SGST" or "Other state — IGST"), Note. Empty values "—".
- **Left, card "Items"**: a read-only table: "#", "Item" (name, HSN muted under it), "Qty", "Rate", "Discount %", "Taxable", "GST %", "Amount". On mobile the table scrolls sideways with the first column sticky (O3).
- **Right, card "Totals"**: the same rows and registration line as the form, using the registration the bill was filed under (an old bill keeps it when the company's setting changes).
- **Right, card "Stock"**: one line per stock movement the bill made, "+120 pcs · LED bulb 12W" with the unit cost beside it and a link to that item's ledger; after a cancel, the matching "−120 pcs" lines appear too. A bill with service lines adds "Service lines don't change stock." A draft or discarded bill shows "No stock changes yet." / "No stock changes."
- **Right, card "History"**: the status events as in "Recent activity" (O5): "Draft created", "Received as PUR/2026-27/0001", "Cancelled: {reason}", each with the caption "{user} · relative time" (the exact time on hover).
- **Copy to new draft:** creates a draft with the same supplier, bill no., dates, lines and note, opens it, and shows the toast "Copied into a new draft. Check the details before receiving."
- **Cancel dialog** (`ConfirmDialog`, `max-w-[480px]`): title "Cancel bill PUR/2026-27/0001?"; body "This takes the stock from this bill back out. The bill stays in the list as Cancelled and can't be edited."; a "Reason" `Textarea` (required, 3 to 200 characters; caption "Shown on the bill."); below it the dry-run table "Item / On hand (before → after)". Buttons: "Keep bill" (`outline`, initial focus), "Cancel bill" (`destructive`; disabled until the reason is valid). If some of the stock is already used, the preview opens with the refusal in `role="alert"` and "Cancel bill" is disabled: "Can't cancel: only 200 of the 500 pcs of LED bulb 12W from this bill are still in stock." (the same text if the stock goes out between opening and confirming). Success: toast "Bill PUR/2026-27/0001 cancelled."
- Loading: header plus `Skeleton` cards. A missing or other company's bill shows the not-found page. Mobile 375: the right cards stack under the left ones, in the order Totals, Stock, History.

**Checks.**
1. `/purchases` shows the columns above; the status tabs, supplier, date range, search and sort each change the rows, and "Clear filters" resets them. A draft row opens the edit form, a received row the bill.
2. With no bills the empty state shows and its button opens the form; with filters that match nothing, "No bills match these filters." shows.
3. A supplier with a GSTIN locks "Supply type" and the caption names both states; one without leaves it open with the "choose it yourself" caption.
4. A 2.5 in a whole-number unit shows the whole-number message on that line; a service item shows "Service — no stock change"; "Add line" stops at 100.
5. Totals dim with a spinner while they recalculate; the registration line reads "Input tax credit" for Regular and "GST paid ₹X, added to cost" for the other two.
6. A printed total ₹0.60 off saves with a round-off row; ₹1.50 off shows the "more than ₹1 apart" error.
7. With incomplete company details, the Alert shows and "Receive" is disabled; "Save draft" works.
8. "Receive" opens the dialog with before and after values; confirming gives the number and the view page; a double click gives one bill.
9. As STAFF, "Cancel bill" is absent; as OWNER, cancelling after the stock was used shows the refusal with the button disabled.
10. Two tabs on one draft: the second save shows "This draft changed".
11. At 375: no horizontal scroll on the form (lines are stacked blocks), the list scrolls with Supplier fixed, and the view's items table scrolls sideways.

#### Bill links in stock history (`/stock/[itemId]`)

A stock line that came from a bill, or from cancelling one, links to that bill.
- In the "Entry" column the link is two lines: "Purchase" or "Purchase cancelled", then the bill number in `text-xs`. The whole entry is one link (`text-primary`, underline on hover, standard focus ring). The number stays on one line.
- Below `sm` the "Entry" column is hidden, so every line shows its entry under the date and time (`text-xs`): bill lines as the link above, other lines ("Removed", "Reversal" and so on) as muted text. Date, Quantity and Balance stay on screen at 375 with no sideways scroll.

#### Production number in stock history

A stock line from a production order links to `/production/orders/{id}` in the same two-line "Entry" cell: "Production" or "Production cancelled", then the PRD number.

### Production (`/production/orders`, `/production/recipes`)

Feature `features/production/`; sidebar entry "Production" (Inventory group). Two link tabs, Orders and Recipes.
- **Recipes:** list (Item made, Makes, Parts), Active / Archived / All, no sort box (the list is by item name). Form: Item made, Quantity made, Notes (optional), Parts table, sticky Summary. Archive and Restore with a confirm dialog. A second active recipe for an item shows the service message.
- **Orders:** list newest first with All / Draft / Completed / Cancelled. Add order picks the item and quantity and shows the parts needed. The order page shows Parts (needed, on hand, short by), Complete order (disabled with "Short of: ..." when stock is short), a before and after dialog, Cancel order (reason, with preview) for completed orders, Change quantity, Cancel draft.
- Messages from the service are shown as they are.

### Sales, Payments and Reports (built)

Specs: Sales in `T09_PLAN.md` section 7, Payments in `T10_PLAN.md` section 7 (read the "Superseded" list at the top of each first), Reports in `T11_SCREENS.md`.

### Later screens (not built)

- **Items list and view with stock (built in T06, kept for reference):** on hand (read-only sum of movements) and a low-stock marker at or below the reorder level, in `text-warning`. Mobile keeps name, on hand and price; the rest scrolls. The item form shows on hand read-only with the note "Updated by stock movements".
- **Onboarding interview (deferred):** the first run asks about the business and creates real records from the answers. Under two minutes of typing, every screen skippable, resumable from Settings, "Step X of 5" throughout. 1) What does your business do? — creates the company (name, ₹, time zone). 2) What do you buy and keep on the shelf? — item types with the right flags. 3) What do you assemble? — finished-good type with the recipe flag and a placeholder finished item. 4) Who do you sell to and buy from? — the first contact. 5) First item to sell — name, unit and selling price; HSN and GST left for the accountant. Done → dashboard with a setup checklist. Real copy only.

## Stack and rules

- Next.js 16 App Router, React 19, Tailwind v4, shadcn/ui ^4.23.0 on `@base-ui/react` ^1.9.0, `lucide-react` ^1.75.0, `sonner` ^2.0.8, `zod` ^4.6.7.
- Tokens only: no hex/rgb/hsl, no `text-red-500`, no arbitrary spacing. Values come from the overhaul spec (O1).
- Every control is a real shadcn/ui component (Button, Input, Textarea, Select, Checkbox, Switch, Label, Form, Table, Card, Dialog, Sheet, DropdownMenu, Tabs, Badge, Separator, Sonner, Command, Alert, Skeleton, Breadcrumb, Sidebar, Collapsible, Tooltip). Missing components are added with `npx shadcn add`.
- Five checkable coder rules: see "Rules a coder must follow" above.
- This document holds specs and file paths only.
