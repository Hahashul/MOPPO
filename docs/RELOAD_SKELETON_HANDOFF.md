# Skeletons while data reloads

- `components/moppo/reload-area.tsx`: put a `group/data` on an ancestor, wrap the data in `<ReloadArea skeleton={…}>`, and render any `[data-reload]` inside the group while loading.
- Set by: the list toolbar (`ListFilters`, not for typing in search), report filters and stock tabs, and the dashboard (period and Money/Work).
- Not covered: Previous/Next pager links and the "Clear filters" link in an empty state.
- Test: `e2e/reload-skeleton.spec.ts` (`holdPageData` in helpers keeps a reload open). `E2E_SHOTS=<folder>` saves light and dark screenshots.
