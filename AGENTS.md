<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Which doc wins

When docs disagree: the newest owner decision (`docs/PROJECT_BRIEF.md` section 6), then the task's contract (`T11_CONTRACT.md`), then `ARCHITECTURE.md`, then the task's plan. A newer plan beats an older one. For looks and wording, `UI_HANDOFF.md` (its overhaul spec first). A "Superseded" list at the top of a plan beats the text below it. Text marked "Legacy" describes older modules; do not copy it into new code.
