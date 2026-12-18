# Dark mode and skeleton screens

Designer, 19 Dec 2026. Design only; Frontend builds it after this is approved. Tokens and rules are in `docs/UI_HANDOFF.md` (O1, O8, the design system); this file changes only what is listed here. Contrast figures are WCAG 2.x, computed from the oklch values below.

## 1. Dark palette

The existing `.dark` block in `src/app/globals.css` is kept, with three changes: the input border, the chart steps and the warning on muted. Everything else already passes.

| Token | Dark value | On what | Contrast |
|---|---|---|---|
| `--background` | `oklch(0.16 0.004 250)` | page, sidebar | (base) |
| `--card`, `--popover` | `oklch(0.19 0.004 250)` | cards, menus, dialogs | (base) |
| `--muted`, `--secondary`, `--accent` | `oklch(0.23 0.004 250)` | row hover, selected nav, skeleton fill | (base) |
| `--foreground` | `oklch(0.96 0.003 250)` | text | 16.4 on card |
| `--muted-foreground` | `oklch(0.70 0.006 250)` | secondary text, headers | 6.9 on card, 6.3 on muted |
| `--border` | `oklch(1 0 0 / 0.09)` | hairline on cards and tables | decorative, not a control edge |
| `--input` | **`oklch(0.52 0.004 250)`** (changed) | control borders | 3.35 on card, 3.52 on page |
| `--primary`, `--ring` | `oklch(0.70 0.17 262)` | button, focus ring, links | 6.7 on card (focus ring 3:1 passes) |
| `--primary-foreground` | `oklch(0.21 0 0)` | text on primary | 6.4 |
| `--destructive` | `oklch(0.68 0.20 25)` | red text, "Out of stock", refusals | 5.9 on card, 6.1 on page |
| `--success` | `oklch(0.72 0.13 155)` | text and icons only | 7.9 on card |
| `--warning` | `oklch(0.78 0.13 75)` | "Low stock" text, shortage amber | 9.1 on card |
| `--chart-1` … `--chart-5` | **`0.92`, `0.80`, `0.68`, `0.58`, `0.52`** (changed) | chart series, lightness only | each at least 3.35 on card |

Why the changes:
- **Input border.** The current `oklch(1 0 0 / 0.14)` is 1.5:1 on the card, below the 3:1 a control edge needs. A solid `0.52` is 3.35:1. Hairlines stay translucent because cards are not controls.
- **Chart steps.** The current dark block copies the light greys, and `chart-5` is 1.2:1 on the card, so it disappears. The new steps are light to mid grey; each is at least 3:1.
- **Warning on muted** is 8.3:1, so the amber low-stock line stays readable on a selected row.

Rules that stay as they are: no gradients, no glow, no coloured page backgrounds. Accent is used only where O1 allows it.

**Open for Frontend:** `--success-foreground` and `--warning-foreground` are used by the toast spec (UI_HANDOFF "Toasts") but are not defined in `globals.css`. Define them in both themes, or change the toast spec (see section 3).

## 2. Toggle

- **Options:** Light, Dark, System. Default **System**.
- **Where:** the account menu (O2), a "Theme" item between Settings and Sign out. It opens a `DropdownMenuRadioGroup` of three items, each with an icon: `Sun`, `Moon`, `Monitor` (16px). The checked one has a check mark. Nothing else changes.
- **Remembered:** a cookie `moppo_theme` (`light`, `dark` or `system`; one year; `path=/`; no personal data). This is saved per browser. The brief says per user, so see the decision below.
- **No flash on load.** The root layout reads the cookie on the server and puts `class="dark"` on `<html>` before first paint for Light and Dark. For System, a small inline script in `<head>` reads `matchMedia("(prefers-color-scheme: dark)")` and sets the class before the body renders. `<html>` gets `suppressHydrationWarning`. `next-themes` (already installed, not wired) does this pattern; Frontend may use it if it reads the same cookie.
- **Switching** applies at once, with no transition on colours (only the existing 120ms row hover applies).

**Decision for LAL and the owner:** "remembered per user" means the choice follows the person to any computer. That needs a column on `User`, which is a schema change and must be approved first. This spec uses the cookie for V1 (no schema change), so the choice is kept per browser. If the owner wants it per account, it is one `User.theme` column plus the same cookie copy; say the word and I'll write it up.

## 3. Places that need care

| Place | Rule in dark mode |
|---|---|
| Tables | Header `text-muted-foreground` on the card; row hover `bg-muted`; `border-b` hairlines stay `--border`. Check marks use `text-foreground`. |
| Forms | Input fill `bg-card` (the same as the card), border `--input`. Focus ring unchanged. Disabled `opacity-50`. |
| Status chips | Outline `Badge`: Draft `text-foreground`, Completed `text-success`, Cancelled `text-muted-foreground`. All pass (section 1). |
| Dialogs and menus | Shadows are barely visible on dark. Add `ring-1 ring-border` to `shadow-elevation-2` and `-3` in dark, so the edge still shows. |
| Toasts | Keep O1: colour in the icon and text only, panel `bg-popover`. The spec's `bg-success text-success-foreground` fills would be bright green blocks in dark and break the text-only rule. Change the toast spec to this, in both themes. |
| Recipe and order screens | Shortage numbers `text-destructive`; "Short by" red only when above 0. "Make" amounts and cost use `tabular-nums` as usual. The Summary and "Parts needed" cards use the normal card. |
| Charts | Series use the `--chart-*` steps in section 1; legend text `text-muted-foreground`. |
| Print and PDFs | **Always light.** A `@media print` block forces the light tokens, and the bill print page sets `color-scheme: light`. A PDF is light regardless of the screen. |
| Images, logos | None in V1. If added later, show them on a light tile. |

## 4. Skeleton screens

**Which screens get one**
- Lists (`RecordTable`): 5 rows, as O8.
- Order page: header plus the Parts, Item made and History cards.
- Stock item page (`/stock/[itemId]`): header plus the ledger table, 5 rows.
- Forms: the fields of the form, as in "Loading skeletons" (O-section), per card: recipe form, order form, company form, contact and item forms.
- Preview tables (Complete dialog, Change quantity, Parts needed, Receive dialog): rows only, inside the dialog.
- Dashboard: one skeleton per card, same size as the card.

**Rules**
1. **Shape matches the real layout** at 1440 and 375: same header height, row height (`h-12`), card padding and radius. Nothing moves when data arrives. Skeleton bars use the real widths where known, and 60% width otherwise.
2. **No flash.** Show the skeleton only after 200ms. A load that finishes earlier shows nothing: no skeleton, no spinner. This is a `loading.tsx` or a delayed `Suspense` fallback, not a timer in the page.
3. **No shimmer.** Use the shadcn `Skeleton` with `animate-pulse` only (opacity, 2s). It is off under reduced motion, where the fill is static.
4. **Fill colour.** `bg-muted` in light and dark (`oklch(0.965)` and `oklch(0.23)`). It is a placeholder, not text, so no contrast target applies; check it is visible on the dark card when the skeleton is on screen.
5. **Accessibility.** The region gets `aria-busy="true"` and an `sr-only` line "Loading contacts" (or the page name) once, not one per bar. The skeleton bars are `aria-hidden`.
6. **Same in both themes.** No theme-specific skeleton. Only the fill token changes.
7. **Error or empty after loading** uses the normal empty state (O8), not a skeleton.

## 5. Checks for Frontend

1. First load in System, with the OS set to dark: no light flash on the first paint.
2. Choose Light, reload: stays light; Dark, reload: stays dark.
3. Every table, form, dialog and toast reads at 1440 and 375, in both themes.
4. Printing a bill gives a light page in either theme.
5. A list on a slow connection shows the skeleton only after 200ms, with the same layout as the loaded list.
6. With reduced motion, skeletons do not pulse and nothing animates.
7. `npx tsc --noEmit` and `npx eslint src` exit 0 (Frontend's check).

## 6. Notes for the spec owners

- UI_HANDOFF O11 says "there is no dark-mode toggle in V1". This is now out of date once the toggle ships; update it in the same change.
- O1 already lists the dark tokens. Update the `.dark` values in O1 to the table in section 1.
- **Light-mode primary fails AA.** White text on the light primary button (`oklch(0.62 0.19 262)`) is 3.58:1; body text needs 4.5:1. Primary as link text on the card is 3.74:1. The fix is a darker light primary, `oklch(0.56 0.19 262)`: 4.60:1 with white text, 4.81:1 as text on the card. This changes an accent value that O1 says is unchanged, so it needs the owner's approval. It is not applied in this doc.
