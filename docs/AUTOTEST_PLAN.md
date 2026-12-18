# Automatic tests plan

Status: proposal (18 Dec 2026). No code yet. Owner approval needed before build.
Starts after T08 (Production, now live) and before dark mode and skeleton screens.

## Goal

After any change, **one command** checks the whole app. Agents run it and read the result; no agent spends tokens reasoning about whether things still work.

## Today

| Check | Command | Count | Where it runs |
|---|---|---|---|
| Unit logic | `npm test` | 125 | Pure code, no DB |
| Service tests | `npm run test:db` | 107 | Neon **test** branch |
| Stock balances | `npm run stock:check` | - | Reads `.env` (see risk R1) |
| Types | `tsc` (not in a script yet) | - | Local |
| Lint | `npm run lint` | - | Local |

Gap: no single command, no browser test, no CI. Nothing checks the screens.

## Step 1: one command, `npm run check`

Chains, in order, stopping at the first failure:

1. `tsc --noEmit`
2. `npm run lint`
3. `npm test`
4. `npm run test:db` (test branch only)
5. `npm run stock:check` (test branch only)

- **Output:** one line per step, PASS or FAIL, plus total time. Exit code 0 or 1.
- **Effort:** about 0.5 day (script wiring, a test-branch env check, one short README note).
- **Time:** about 2 to 4 minutes today.

## Step 2: browser smoke tests (Playwright)

Run against the **test branch** with a seeded test company. Each test is short and independent.

| Flow | What it proves |
|---|---|
| Login and logout | Auth works, wrong password is refused |
| Create item | Item form saves and shows in the list |
| Purchase | Bill saves, stock goes up, GST split shows |
| Recipe and complete order | Order completes, components go down, output goes up |
| Cancel order | Reversal posted, stock back to before |
| Role limits | Member cannot do owner-only actions (opening stock, reversals) |
| 360px overflow | No horizontal scroll on main screens at 360px wide |

- **Effort:** 2 to 3 days (Playwright install, seed script for the test branch, 7 flows, flaky-test fixes).
- **Time:** about 3 to 6 minutes for the suite, run headless.
- **Add to `npm run check`?** Yes, as a last step, but a separate command `npm run e2e` first, so the fast check stays fast.

## Step 3: where it runs

| Option | Cost | Time | Pros | Cons |
|---|---|---|---|---|
| A. Local `npm run check` only | Free | 2-4 min (+3-6 with e2e) | Simplest, no secrets in CI | Only runs when someone remembers |
| B. Pre-push git hook | Free | Same as A, on each push | Catches before it leaves the machine | Slows pushes; easy to skip |
| C. GitHub Actions on push and PR | Free on a public repo (standard runners) | About 5-10 min per run | Runs for every change, visible result | Needs test DB secrets in GitHub; more setup |

**Recommendation:**

1. Build Step 1 and Step 2 first; they work the same locally and in CI.
2. Run `npm run check` locally before every push (option A, with a note in the README).
3. Add GitHub Actions (option C) with two jobs:
   - **Fast job** on every PR: types, lint, unit tests. No database, no secrets.
   - **Full job** on push to `main` and manual run: DB tests, stock check, e2e, using test-branch secrets.
4. Skip the pre-push hook for now; it is easy to bypass and slows work.

Effort for step 3: about 0.5 day. Cost: free while the repo stays public.

## Step 4: rules for never touching live

- **R1. Fix `stock:check` first.** It currently reads `.env`, which holds the live database. `npm run check` must never call it with live values. It moves to test-only variables (`DATABASE_URL_TEST`) before step 1 ships.
- **R2. Test-only env.** `check` and `e2e` load only test variables. A guard refuses to run if the test URL equals the live URL (the existing `test:db` guard is extended to all DB steps).
- **R3. Seed and reset only on the test branch.** The e2e seed script refuses any URL that is not the test branch. No seed, `--fix`, or reset runs against live.
- **R4. Migrations go to test first.** Any migration is applied and tested on the test branch. Applying to live needs the owner's approval, as with M3.
- **R5. CI secrets.** Only test-branch URLs are stored as GitHub secrets. Live URLs are never stored in GitHub. Fork PRs get no secrets (GitHub default on public repos).
- **R6. No secrets in code or chat.** Values come from environment variables only. Logs must not print connection strings.

## Order and effort

| Order | Step | Effort | Depends on |
|---|---|---|---|
| 1 | R1 and R2: test-only env for stock:check and guards | 0.5 day | Owner approval |
| 2 | Step 1: `npm run check` | 0.5 day | 1 |
| 3 | Step 2: Playwright smoke tests and test-branch seed | 2-3 days | 1 |
| 4 | Step 3: GitHub Actions (fast and full jobs) | 0.5 day | 2 |

Total: about 4 to 5 days of build.

## Risks

- **R1 (live data):** `stock:check` reads live `.env` today. Fix before wiring it into `check`.
- **Flaky browser tests:** keep each flow independent; reset test data per run.
- **Test branch drift:** the test branch must get each migration; add a check that the schema matches.
- **Cost creep:** public repo keeps Actions free; a private repo would need a minutes budget.

## Open questions for the owner

1. Approve this plan and the order above?
2. Is GitHub Actions allowed to hold test-branch database secrets (repo secrets)?
3. Should the full job run on every push to `main`, or only on demand?

## Done means

- `npm run check` prints PASS for all steps on a clean checkout with test variables set.
- A deliberate break (for example a failing unit test) makes it exit 1.
- Step 2 flows pass three runs in a row with no manual reset.
- No command in this plan reads or writes the live database.
