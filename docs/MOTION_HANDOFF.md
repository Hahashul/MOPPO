# Motion: batches 1 to 3 and report period buttons (branch `motion`)

Plan: `MOTION_PLAN.md`. Batch 4 is not built.

## Try it
`npm run dev` in `C:/Desktop/moppo-motion`, open http://localhost:3000 (no migration, no new package).
- Dashboard: click Last month, then This month: charts, trend lines and lists slide, figures roll. Money/Work.
- Reports, Sales register: the new Today / This month / Last month / This year buttons.
- Open any page, a list filter, a dialog, a menu.
- With Windows "Animation effects" off, everything changes at once.

## Built
- The slide uses React `ViewTransition` (`components/moppo/slide.tsx`); the trial worked, so no fallback.
- Direction comes from the loaded dates, so browser Back slides too.
- This year is the financial year (from 1 April). In April, This month and This year are the same days; only This month lights.

## Not checked
- By eye for smoothness, Edge, and a browser without view transitions.

## Before merging
`C:/Desktop/moppo` has an untracked `docs/MOTION_PLAN.md`; this branch commits it, so remove that copy before the merge.
