# Moppo

**Stock, purchases, production and GST sales in one system, built for small Indian factories and traders.**

![Status](https://img.shields.io/badge/status-in%20development-orange) ![V1 progress](https://img.shields.io/badge/V1-7%20of%2013%20modules-blue) ![Made for India](https://img.shields.io/badge/GST%20%26%20INR-built%20in-green)

## The problem

Most small factories and traders in India keep their records in Excel sheets, WhatsApp messages and paper registers. Stock numbers drift and nobody knows which copy is right. Once a figure has been changed, no one can say who changed it or why. Setting up GST invoices means a separate tool or an accountant.

ERPs such as SAP are designed for large companies. They cost too much and take months to set up, and a 20-person factory has to bend its work to fit them.

## Why Moppo is different

- **It fits how your business works.** You choose your own item types and units, and you add the fields you need to contacts and items. Nothing is hard-coded for one trade. A new company gets a small starter list of item types and units, and you can change or delete any of them.
- **GST and INR are part of the base.** Every contact has a GSTIN and every item has an HSN code and a GST rate. All prices are in rupees. GST sales invoices are planned for V1.
- **You can trust the stock figures.** A stock entry is never edited or deleted. To fix a mistake, you add a new entry, so the full history stays. Every entry records who made it and why. Stock can never go below zero.
- **Clear roles.** Owners, admins and staff each have their own role. Only owners and admins can change settings (custom fields, item types and units), enter opening stock, reverse an entry or delete a record permanently.
- **Planned after V1: Moppo, an AI assistant inside the app.** It will set up your business, bring in your existing data and teach your team how to use the app. It will always work for a named person, with only that person's permissions.

Moppo is built first for an LED lighting factory that buys parts, assembles lights and sells to dealers, shops and project clients.

## What works today

As of 8 Dec 2026, seven of the 13 V1 modules are done.

- **Your own setup.** You can add custom fields to contacts and items, and change your item types and units. A unit such as pieces or boxes can be limited to whole numbers, so nobody enters 2.5 boxes.
- **Contacts.** Keep customers and suppliers in one list, with their GSTIN, segment (such as dealer, retail or project) and credit limit.
- **Items.** Each item has an SKU, an HSN code, a GST rate, a cost price and a selling price, and a reorder level. You can see the stock on hand at a glance.
- **Stock you can check.** You can enter opening stock, make adjustments with a reason, and reverse a wrong entry. Each item shows its full history, with the balance after every entry.
- **Stock warnings.** Each item is marked green (in stock), amber (at or below its reorder level) or red (out of stock).
- **Purchases.** Record a supplier's bill and its items. Receiving the bill adds the stock in the same step. Type in the GST printed on the bill and Moppo checks it against the lines, within ₹1. A regular business gets its GST back. Mark a line's GST as not claimable and it goes into cost instead.
- **Roles.** There are owner, admin and staff roles. Only owners and admins can enter opening stock or reverse an entry.
- **Finding records and keeping them safe.** Every list has search, sorting, and Active/Archived/All tabs. An old contact or item can be archived instead of deleted. Owners and admins can delete a record permanently, but not while it is still in use.

## Coming soon

These modules are planned for V1, in this order:

| Module | What you'll get | Status |
|---|---|---|
| Production | Record a recipe (bill of materials) for each product. A production order uses up the parts and adds the finished goods. | Next |
| Sales with GST | GST invoices, with the tax rate and HSN code taken from each item, and an invoice PDF | Planned |
| Payments | Money received and paid, and how much each contact still owes | Planned |
| Reports | Stock, low stock, sales, receivables and payables | Planned |
| Team roles | Settings and company details for owners and admins only, with the same rules on every screen | Planned |
| Dashboard | Today's and this month's sales, money owed, low stock and overdue bills | Planned |

### After V1

1. **The Moppo AI assistant.** It will set up your company, import your data and train your staff. The stock system already records whether a person or the assistant made each entry.
2. **More modules**, including HR: staff records, attendance, leave and later payroll.
3. **Hardware plugins**, for barcode readers, label printers and weighing scales.
4. **Editable roles**, where you choose what each person on your team can see and do.

---

## For developers

### Not production-ready yet

Moppo is still in development. These are planned before the first business runs on it:

- Limits on repeated login and signup attempts, and a stronger password rule.
- Logging out will end the session on every device.
- A separate database for development and testing.
- Signup only by invitation or with email verification.
- Database access with fewer permissions.
- An accountant will review the GST invoice rules.

### Stack

- Next.js 16 (App Router, server actions), React 19, TypeScript
- Prisma 5 and PostgreSQL on Neon
- Zod for input checks, jose for signed session cookies, bcrypt for passwords
- Tailwind CSS v4 and shadcn/ui
- Vitest for tests
- Hosting on Vercel

### How stock is built

- **Append-only.** `StockMovement` rows are never updated or deleted, and a database trigger blocks any attempt. To correct a row, add an adjustment or a reversal.
- **Balance table.** `StockBalance` stores on hand per item. It is updated in the same transaction as each new row. `npm run stock:check` compares it with the full history.
- **No negative stock.** The service refuses a posting that would go below zero, and a `CHECK` constraint in the database backs this up.
- **Idempotency keys.** Every posting has an idempotency key, so a retried request saves only one row.
- **One code path for screens and the assistant.** The services are the API. The screens and the future assistant call the same functions with the same permission checks.

### Getting started

You need Node.js 20.12 or later and a Postgres database. A free Neon project is enough.

```bash
cp .env.example .env
npm install
npx prisma migrate dev
npm run dev
```

Then open http://localhost:3000 and sign up. Each new company starts with a set of item types and units that you can change.

#### Environment variables

Set these in `.env`, and never commit that file.

| Name | Required | What it is |
|---|---|---|
| `DATABASE_URL` | Yes | Pooled Postgres connection, used by the app |
| `DIRECT_URL` | Yes | Direct connection, used by migrations |
| `AUTH_SECRET` | Yes | Key that signs session cookies, at least 32 characters |
| `DATABASE_URL_TEST` | For `test:db` | Pooled connection to a separate test database (for example a Neon branch) |
| `DIRECT_URL_TEST` | For `test:db` | Direct connection to that test database |

`npm run test:db` refuses to run if a test URL points at the same database as `DATABASE_URL` or `DIRECT_URL`.

#### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dev server |
| `npm run build` / `npm start` | Builds the app for production, then runs it |
| `npm run lint` | Runs ESLint |
| `npx tsc --noEmit` | Checks types |
| `npm test` | Runs the tests that don't need a database |
| `npm run test:db` | Runs the service tests against the test database |
| `npm run e2e` | Browser tests (Playwright, Chromium) against the test database. Starts the app on port 3101 and makes a fresh QA company with an owner and a staff user each run; passwords are random and never shown. One file per flow in `e2e/`. Run `npx playwright install chromium` once. |
| `npm run check` | Runs types, lint, unit tests, database tests and the stock check in order, stops at the first failure, prints PASS or FAIL per step and the total time. Run it before every push. `npm run check:fast` skips the two database steps (about 30 seconds). Needs `DATABASE_URL_TEST` and `DIRECT_URL_TEST` in `.env`; the database steps use only those. |
| `npm run stock:check` | Checks every stock balance against its rows on the test database. It changes nothing, and exits with code 1 if a balance doesn't match. |
| `npm run stock:check -- --fix` | Rebuilds wrong balances from the rows, with an audit entry for each one |

### Deploying to Vercel

1. Import the repo into Vercel.
2. Set the build command to `prisma generate && next build`.
3. Add `DATABASE_URL`, `DIRECT_URL` and `AUTH_SECRET` as environment variables. Enter the values without quotes, because quoted values fail the database URL check.
4. Before you deploy, run `npx prisma migrate deploy` against the production database. It uses `DIRECT_URL`.

`vercel.json` runs the servers in Singapore (`sin1`), which is close to India and to a Neon database in the same region.

### Project structure

```text
moppo/
├── .env.example            template for .env: names and placeholders only
├── .gitattributes          stores every text file with LF line endings
├── .gitignore              keeps secrets and generated files out of git
├── AGENTS.md               note for AI coding tools: read the bundled Next.js docs first
├── README.md               this file
├── components.json         shadcn/ui settings
├── eslint.config.mjs       lint rules (Next.js and TypeScript presets)
├── next.config.ts          security headers on every page (no framing, no MIME sniffing,
│                           strict referrer) and no X-Powered-By header
├── package.json            dependencies and npm scripts
├── postcss.config.mjs      connects Tailwind CSS to the build
├── tsconfig.json           TypeScript settings and the @/ alias for src/
├── vercel.json             Vercel server region (sin1)
├── vitest.config.mts       npm test: tests that don't need a database
├── vitest.db.config.mts    npm run test:db: database tests, run one file at a time
├── prisma/
│   ├── schema.prisma       tables: companies, users, contacts, items, stock lines, stock balances, audit log
│   └── migrations/         one folder per database change, applied in order
├── scripts/
│   └── stock-check.ts      the stock:check command
├── test/                   test-database setup (picks the test URLs and refuses the real
│                           database), plus a migration test
├── docs/
│   ├── PROJECT_BRIEF.md    scope, users, the 13 V1 modules and the decisions made
│   ├── ARCHITECTURE.md     technical rules: company scoping, module pattern, stock ledger, deletes
│   ├── T06_PLAN.md         the stock ledger design (built)
│   └── UI_HANDOFF.md       design system and screen rules
└── src/
    ├── app/                pages and routes; the folder path is the URL
    │   ├── (auth)/         login and signup
    │   └── (app)/          signed-in pages: dashboard, contacts, items, stock, profile, settings
    │       └── stock/      /stock list, /stock/[itemId] history, /stock/opening
    ├── backend/            runs only on the server; the only code that talks to the database
    │   ├── auth/           session cookie and role checks
    │   ├── database/       db(companyId), which limits every query to one company,
    │   │                   and the audit log writer
    │   ├── lib/            shared helpers: error text, list filters, decimals
    │   └── modules/        one folder per area: auth, contacts, custom-fields, item-setup, items, stock
    │       └── <module>/   schema.ts (input rules) · service.ts (business logic) ·
    │                       actions.ts (what the screens call: checks permission, then calls the service)
    │                       *.test.ts sits next to the code it tests
    └── frontend/           runs in the browser; never imports the database
        ├── components/ui/      shadcn/ui building blocks
        ├── components/moppo/   Moppo's shared parts: app shell, sidebar, record table, dialogs
        ├── features/           screens for each area, including stock/
        └── hooks/              small React hooks
```

These files are not in git because each machine makes its own: `.env`, `.next/`, `node_modules/`, `*.tsbuildinfo` and `next-env.d.ts`.

### Docs

- [Project brief](docs/PROJECT_BRIEF.md): who Moppo is for, the V1 modules, what is out of scope, and the decisions made
- [Architecture](docs/ARCHITECTURE.md): the rules every module follows
- [Stock ledger plan](docs/T06_PLAN.md): how stock was designed
- [UI handoff](docs/UI_HANDOFF.md): the design system and screen rules
