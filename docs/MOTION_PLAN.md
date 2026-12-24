# Motion plan

24 Dec 2026. For approval, nothing is built. Read from the code at `8bc8043`; the app was not run.

Goal: when something changes, you see where it went and what replaced it, on every screen. No new library: React, Base UI and CSS already installed can do all of it. Desktop, light and dark.

Once approved, this replaces the times in `T13_DASHBOARD_SPEC.md` 13.2, its rule that reports keep still charts, and the matching rows of the motion table in `UI_HANDOFF.md`. Broken links and wording stay in `UX_AUDIT.md`.

## 1. Why it feels abrupt today

| What you see | Cause in the code |
|---|---|
| Click Last month: a slight dim, then everything jumps | The highlighted button follows the loaded data, not the click (`Controls.tsx`). Trend lines, bars, donut, chart totals and the headline have no motion on a change |
| After you leave the dashboard and return, the main chart jumps too | Column motion is tied to the first visit (`drawIn={first}`) |
| Figures don't count up when the dashboard opens | The rolling digits get the final number at once, and they only roll on a change |
| Pages pop in | The page entry in `UI_HANDOFF.md` was never built |
| Reports jump | Report charts have motion switched off. Only the table rows dim, in one step |

## 2. What should happen

### Changing the dates, step by step

1. **On the click**, the highlight slides from This month to Last month. It doesn't wait for the data.
2. Range cards dim to 60% while the data loads. If it is ready at once, the dim is hardly seen.
3. **The old period leaves and the new one arrives.** For an earlier period the charts, trend lines and lists move right and the new ones come in from the left. For a later period it is the other way round. If both periods start on the same day, they cross-fade.
4. At the same time the figures roll to the new amounts, and the bars stretch or shrink.
5. "As of today" cards stay still, because their numbers don't depend on the dates.

Columns slide with their chart and do not also grow. Two movements in one chart are hard to read.

### Times

One curve everywhere: `cubic-bezier(0.16,1,0.3,1)`.

| Where | What moves | Now | Planned |
|---|---|---|---|
| Date buttons, Money/Work, all tabs | Highlight slides to the choice | Jumps | 220ms |
| Date change: charts, trend lines, lists | Old out, new in, 32px sideways with a fade | Jumps | Out 120ms, in 320ms |
| Date change: figures and chart totals | Digits roll | 600ms, card figures only | 600ms, all of them |
| Date change: customer bars | Length changes | Jumps | 400ms |
| Money/Work | New cards fade in and rise 8px | 160ms or 240ms | 240ms |
| Dashboard, first opening | Cards rise 16px one after another; digits roll up; columns, lines and bars draw in | 8px, 240ms each, 40ms apart | 400ms each, 60ms apart, all done in about 1.2 seconds |
| Every other page | Content fades in and rises 8px | None | 240ms |
| Report opens | Chart columns grow | None | 500ms |
| Report filter changes | Dates: same slide as the dashboard. Other filters: columns move to their new height, new rows fade in | Jumps | 320ms, rows 160ms |
| Lists: search, filter, sort, next page | Rows dim; rows that stay don't move, new rows fade in | Dim jumps, rows jump | Dim 120ms, rows 160ms |
| Dialogs | Fade and grow slightly | 100ms | In 180ms, out 120ms |
| Menus and dropdowns | Same | 100ms | In 150ms, out 100ms |
| Invoice, bill and recipe lines | An added line fades in with a short highlight | Jumps | 240ms |
| After a payment is saved | The amount due rolls down to the new balance, the status fades over | Jumps | 600ms |

## 3. Batches, ranked

Times are agent work including tests, before review. Each batch can ship alone.

| # | Batch | Impact | Effort | Time |
|---|---|---|---|---|
| **1** | **Dates go somewhere.** Sliding highlight on the dashboard and all tabs, sideways change of period, rolling totals, bars that stretch, stronger opening | High | Medium | 60 to 75 min |
| **2** | **Every page and list.** Page entry, row fades, smoother dim, dialog and menu times | High | Low | 25 to 35 min |
| **3** | **Reports.** Charts grow on opening, slide on a date change, move on other filters; totals and chart dim with the table | High | Low, after 1 | 30 to 40 min |
| **4** | **Saving feels finished.** Balance rolls after a payment, status fades, added lines | Medium | Medium | 35 to 50 min |

Total: about 2.5 to 3.5 hours. Recommended: approve 1 to 3 together and look at them before deciding on 4.

**One choice for the owner, not included above:** reports only have From and To boxes. Adding the dashboard's Today, This month, Last month and This year buttons would let reports switch period in one click. About 30 minutes more, with batch 3. Recommended.

## 4. Notes for the build

**Batch 1**
- Start with one trial: the main chart sliding between two periods. React 19.3 has `<ViewTransition>` and Next 16.4 needs no setting for it (see `view-transitions.md` in the installed Next docs). If it stutters or fights the rolling digits, use the fallback: only the new content slides in, with `animate-in slide-in-from-left-8` and a `key` on the period.
- Put the boundary around the chart, trend lines and lists only, never around the figures. Use `default="none"` and act only on the types `earlier` and `later`, added with `addTransitionType` inside the existing `start()` in `DashboardBody.tsx`. Compare the start dates to choose the type.
- Switch off the browser's whole-page cross-fade (`::view-transition-old(root)` and `new(root)`), or the digits show twice. Set `::view-transition { pointer-events: none }` so clicks still land.
- Highlight: add the Base UI `Tabs.Indicator` to `TabsList` once, and move the button's active background onto it. Lists, settings, stock adjustment and Stock report tabs all get it. Use the same `Tabs` in `Controls.tsx`.
- Use `useOptimistic` for the chosen dates, view and Stock report tab, as `list-filters.tsx` already does. Custom only opens the date boxes, so the highlight moves but no data changes.
- Digits roll from zero only when the dashboard is opened from inside the app. After a refresh the true figure is already there, so a false ₹0 is never shown (T13 rule 2).
- Use `NumberFlow` for the two chart totals too. The headline sentence cross-fades; rolling digits inside a sentence shift the words.

**Batch 2**
- Page entry is one CSS rule on the direct children of the content box in `app-shell.tsx`, leaving out `.skeleton-delay` and the dashboard. It plays when the real content arrives and not on a filter change. Use backwards fill, so no transform is left on the page.
- Row fade is one CSS animation on `RecordTable` rows. Rows keep their keys, so only new ones play it. Do not put a `key` on the table.
- Change dialog and menu times in the shared `components/ui` files only.

**Batch 3**
- Turn on `drawIn` for report charts, but not on a date change, where the slide does the work. Printed reports stay still.
- `ReportPage.tsx` dims only `tbody` today. Include the chart and the totals strip, with a 120ms transition.

**All batches**
- **Reduced motion:** no movement. The rule in `globals.css` covers neither delays nor `::view-transition-*`, so both need their own lines.
- Move only `transform` and `opacity`. Bars may use `scaleX`.
- Nothing waits: buttons and links work during every movement, and a second click goes to the last choice.
- Nothing bounces, loops or glows. Colours don't change, so light and dark need no separate motion.

## 5. Left out on purpose

- **A row growing into its page.** Detail pages load after the click, so the two ends can't be joined reliably.
- **Sideways slides between pages.** Every link would need marking, and the browser's Back button would not match.
- **Rows gliding when sorted.** Tiring in long lists, and it needs a library or a lot of code.
- **Rolling totals while typing an invoice.** The number has to be right at once.
- **Theme switch fade, page scroll effects, moving backgrounds.**

## 6. Done when

1. The highlight moves within 100ms of the click, also on a slow connection.
2. This month to Last month moves right, and back again moves left. The final numbers match the data.
3. Clicking four date buttons quickly ends on the last one, without a queue of animations.
4. A search that keeps five rows does not make those five rows flicker, and typing keeps its focus.
5. With reduced motion on, everything changes at once.
6. Checked at 1280 and 1440 px, light and dark, in Chrome and Edge. An older browser without `<ViewTransition>` support changes at once and still works.
7. No new package in `package.json`.
