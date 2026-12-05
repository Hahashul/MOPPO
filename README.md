# Moppo

An ERP for small and mid-size manufacturers and traders in India. It tracks contacts, items and stock today, and will cover purchases, production, GST sales invoices and payments. Prices are in INR.

Each business sets Moppo up in its own way. It chooses its item types, units and extra fields, and nothing is hard-coded for one trade. The first business to use it is an LED lighting factory. The factory buys parts, assembles lights and sells them to dealers, shops and project clients.

![Status](https://img.shields.io/badge/status-in%20development-orange) ![V1 progress](https://img.shields.io/badge/V1-6%20of%2013%20tasks-blue) ![Next.js](https://img.shields.io/badge/Next.js-16-black) ![Postgres](https://img.shields.io/badge/Postgres-Neon-336791)

## Status (5 Dec 2026)

Moppo is in development and is not ready for production. Six of the 13 V1 tasks are done.

| Task | Area | What works |
|---|---|---|
| T01 | Foundation | Signup creates a user and a company. It also has login, a profile page (name and password), and owner, admin and staff roles. |
| T02 | Custom fields | Each company adds its own fields to contacts and items: text, number, date, yes/no and drop-down. A field can be hidden, or deleted once no record uses it. |
| T03 | Contacts | Customers and suppliers with a GSTIN, a segment such as dealer, retail or project and a credit limit. |
| T04 | Item types and units | Every company can edit its own list. A unit can be set to whole numbers only, for things like pieces and boxes. |
| T05 | Items | SKU, HSN, GST rate, cost and selling price, reorder level, and on-hand stock. |
| T06 | Stock ledger | Opening stock, adjustments and reversals. Each item has a history that shows the balance after every line. |

Every list has search, sorting and Active/Archived/All tabs. You can archive or restore contacts and items. An owner or admin can also delete one permanently, after a confirmation. Moppo refuses the delete while the record is still in use, for example an item that has stock lines.

### How stock works

- **Append-only.** A stock line is never edited or deleted, and a database trigger blocks any attempt. To fix a mistake, you add an adjustment or reverse the line.
- **Fast balances.** A balance table stores on-hand per item, and it is updated in the same transaction as each line. `npm run stock:check` checks it against the full history.
- **No negative stock.** A removal that would take an item below zero is refused, and the message says how much is on hand.
- **Safe retries.** Every posting carries an idempotency key, a unique ID for that request. If the same request arrives twice, only one line is saved.
- **Who can do what.** Any member can adjust stock. Opening stock and reversals are limited to owners and admins.
- **Markers.** "Out of stock" (red) when on hand is 0 or less. "Low stock" (amber) when a reorder level is set and on hand is at or below it. "In stock" (green) otherwise.

### Not production-ready yet

These are planned before the first business uses Moppo for real work:

- Limits on repeated login and signup attempts, and a stronger password rule.
- Logging out will end the session everywhere it is in use.
- A separate database for development and testing.
- Signup by invitation or with email verification.
- Database access with fewer permissions.
- A review of GST invoice rules with an accountant.

## Stack

- Next.js 16 (App Router, server actions), React 19, TypeScript
- Prisma 5 and PostgreSQL on Neon
- Zod for input checks, jose for signed session cookies, bcrypt for passwords
- Tailwind CSS v4 and shadcn/ui
- Vitest for tests
- Hosting on Vercel

## Getting started

You need Node.js 20.12 or later and a Postgres database. A free Neon project is enough.

```bash
cp .env.example .env
npm install
npx prisma migrate dev
npm run dev
```

Then open http://localhost:3000 and sign up. Every new company comes with a starter set of item types and units, which you can change.

### Environment variables

Set these in `.env`. Never commit that file.

| Name | Required | What it is |
|---|---|---|
| `DATABASE_URL` | Yes | The pooled Postgres connection, which the app uses |
| `DIRECT_URL` | Yes | The direct connection, which migrations use |
| `AUTH_SECRET` | Yes | The key that signs session cookies. It must be at least 32 characters. |
| `DATABASE_URL_TEST` | For `test:db` | The pooled connection to a separate test database, such as a Neon branch |
| `DIRECT_URL_TEST` | For `test:db` | The direct connection to that test database |

`npm run test:db` refuses to start if either test URL points at the same database as `DATABASE_URL` or `DIRECT_URL`.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dev server |
| `npm run build` / `npm start` | Builds the app for production, then runs it |
| `npm run lint` | Runs ESLint |
| `npx tsc --noEmit` | Checks types |
| `npm test` | Runs the tests that don't need a database |
| `npm run test:db` | Runs the service tests against the test database |
| `npm run stock:check` | Checks every stock balance against its lines. It changes nothing, and it exits with code 1 if any balance is wrong. |
| `npm run stock:check -- --fix` | Rebuilds any wrong balances from the lines and writes an audit entry for each one |

## Deploying to Vercel

1. Import the repo into Vercel.
2. Set the build command to `prisma generate && next build`.
3. Add `DATABASE_URL`, `DIRECT_URL` and `AUTH_SECRET` under Environment Variables. Paste the values without quotes, because quoted values break the database URL check.
4. Before you deploy, run `npx prisma migrate deploy` against the production database. It uses `DIRECT_URL`.

`vercel.json` sets the server region to Singapore (`sin1`). That is close to India and to a Neon database in the same region.

## Project structure

```text
moppo/
├── .env.example            template for .env, with names and placeholders only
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
├── vitest.db.config.mts    npm run test:db: database tests, one file at a time
├── prisma/
│   ├── schema.prisma       tables: companies, users, contacts, items, stock lines, stock balances, audit log
│   └── migrations/         one folder per database change, applied in order
├── scripts/
│   └── stock-check.ts      the stock:check command
├── test/                   test-database setup: picks the test URLs and refuses the real
│                           database, plus a migration test
├── docs/
│   ├── PROJECT_BRIEF.md    scope, users, the 13 V1 tasks and the decisions made
│   ├── ARCHITECTURE.md     technical rules: company scoping, module pattern, stock ledger, deletes
│   ├── T06_PLAN.md         the stock ledger design (built)
│   └── UI_HANDOFF.md       the design system and the rules for each screen
└── src/
    ├── app/                pages and routes; the folder path is the URL
    │   ├── (auth)/         login and signup
    │   └── (app)/          signed-in pages: dashboard, contacts, items, stock, profile, settings
    │       └── stock/      /stock list, /stock/[itemId] history, /stock/opening
    ├── backend/            server only; the only code that talks to the database
    │   ├── auth/           session cookie and role checks
    │   ├── database/       db(companyId), which limits every query to one company,
    │   │                   and the audit log writer
    │   ├── lib/            shared helpers: error messages, list filters, decimals
    │   └── modules/        one folder per area: auth, contacts, custom-fields, item-setup, items, stock
    │       └── <module>/   schema.ts (input rules) · service.ts (business logic) ·
    │                       actions.ts (what the screens call: checks permission, then calls the service)
    │                       *.test.ts next to the code they test
    └── frontend/           runs in the browser; never imports the database
        ├── components/ui/      shadcn/ui building blocks
        ├── components/moppo/   Moppo's own shared parts: app shell, sidebar, record table, dialogs
        ├── features/           screens for each area, including stock/
        └── hooks/              small React hooks
```

These files are not in git because each machine makes its own: `.env`, `.next/`, `node_modules/`, `*.tsbuildinfo` and `next-env.d.ts`.

## Roadmap

**V1**, in build order:

| Task | Area | Status |
|---|---|---|
| T01–T06 | Foundation, custom fields, contacts, item types and units, items, stock ledger | Done |
| T07 | Purchases: supplier bills that add stock | Next |
| T08 | Production: recipes (bills of materials) and production orders | Planned |
| T09 | Sales with GST invoices | Planned |
| T10 | Payments received and paid, with what each contact still owes | Planned |
| T11 | Reports: stock, low stock, sales, receivables, payables | Planned |
| T12 | Team roles and permissions | Planned |
| T13 | Dashboard | Planned |

**After V1**, in this order:

1. **Moppo, an AI assistant inside the app.** It will set up a company, import data and show people how to use the app. It always acts for a named user and has only that user's permissions. The stock module is already built for this: every stock line records whether a person or the assistant made it.
2. **More modules**, including HR: staff records, attendance, leave, and payroll later.
3. **Hardware plugins**, for barcode readers and similar devices such as label printers and weighing scales.

## Docs

- [Project brief](docs/PROJECT_BRIEF.md): who Moppo is for, the V1 tasks, what is out of scope, and the decisions made
- [Architecture](docs/ARCHITECTURE.md): the rules every module follows
- [Stock ledger plan](docs/T06_PLAN.md): how T06 was designed
- [UI handoff](docs/UI_HANDOFF.md): the design system and screen rules
