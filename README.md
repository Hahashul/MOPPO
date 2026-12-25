# Moppo

**Stock, purchases, production, GST sales and payments in one system, built for small Indian factories and traders.**

![V1](https://img.shields.io/badge/V1-built-green) ![Made for India](https://img.shields.io/badge/GST%20%26%20INR-built%20in-green) ![Screens](https://img.shields.io/badge/screens-desktop-blue)

## The problem

Most small factories and traders in India keep their records in Excel sheets, WhatsApp messages and paper registers. Stock numbers drift and nobody knows which copy is right. Once a figure has been changed, no one can say who changed it or why.

ERPs such as SAP are designed for large companies. They cost too much and take months to set up, and a 20-person factory has to bend its work to fit them.

## Why Moppo is different

- **It fits how your business works.** You choose your own item types and units, and add the fields you need to contacts and items. A new company gets a small starter list that you can change.
- **GST and rupees are part of the base.** Invoices split CGST, SGST and IGST by state, and carry the HSN code and GST rate of each item.
- **You can trust the stock figures.** A stock entry is never edited or deleted. To fix a mistake you add a new entry, so the full history stays. Stock can never go below zero.
- **Clear roles.** Owners, admins and staff each see and do only what their role allows. Staff never see cost prices or supplier bills.

Moppo is built first for an LED lighting factory that buys parts, assembles lights and sells to dealers, shops and project clients.

## What it does today

| Area | What you get |
|---|---|
| **Setup** | Your own fields, item types and units; company and GST details; team members joined by sign-in link |
| **Contacts** | Customers and suppliers with GSTIN, credit limit, old balances from before Moppo, and a statement |
| **Items and stock** | Stock on hand, reorder warnings, opening stock, adjustments, a stock count page, and the full history of each item |
| **Buying** | Purchase orders, supplier bills, short deliveries, goods already counted in opening stock, supplier returns |
| **Production** | Recipes, and orders made in parts with rejected pieces counted and material cost worked out |
| **Selling** | Quotations, GST invoices or bills of supply, credit and debit notes, delivery challans |
| **Money** | Receipts and payments, unused credit, refunds, set-off, credit limits, and cash and bank balances with a day book |
| **Printing and sharing** | Print copies of papers, and a WhatsApp link with the message ready to send |
| **Reports** | Sales, purchases, GST summary, money owed both ways, stock, production and gross profit, with CSV files |
| **For your accountant** | B2B and B2C, HSN summary and documents issued for a month, with CSV files |
| **Dashboard and search** | Sales, money owed, overdue invoices, stock and work to finish; one search box for all main records |

It works in light and dark mode.

## What it does not do

- **Desktop only.** Phone screens come later.
- **No GST filing, e-invoice (IRN) or e-way bill creation.** Moppo says when an e-way bill may be needed and stores the number you type in.
- **WhatsApp is not automatic.** Moppo opens WhatsApp with the text. You attach the PDF and press Send.
- **No bank feed or bank reconciliation.**
- **Not full accounting.** There is no profit and loss account or balance sheet.

**Known issues**

- Forms warn before unsaved changes are lost, but the browser's Back button skips that warning.
- On a very slow load, a payment amount typed early can be replaced by the full amount due. Check the amount before saving.

**Before you rely on it for tax:** the GST rules still need an accountant's answers. The open questions are in the [accountant checklist](docs/ACCOUNTANT_CHECKLIST.md).

## Planned next

1. Phone screens.
2. The Moppo AI assistant inside the app, always with the permissions of the person it works for.
3. More modules, starting with HR.
4. Barcode readers, label printers and weighing scales.
5. Roles you can edit.

---

## For developers

Read [Architecture](docs/ARCHITECTURE.md) before changing code. It holds the rules every module follows.

### Stack

Next.js 16 (App Router, server actions), React 19, TypeScript, Prisma 5 with PostgreSQL on Neon, Zod, jose, bcrypt, Tailwind CSS v4, shadcn/ui, Vitest, Playwright. Hosted on Vercel.

### Getting started

You need Node.js 20.12 or later and a Postgres database. A free Neon project is enough.

```bash
cp .env.example .env        # then fill in the values
npm install
npx prisma migrate deploy   # creates the tables
npm run dev
```

Open http://localhost:3000 and sign up.

| Variable | Needed for | What it is |
|---|---|---|
| `DATABASE_URL` | App | Pooled Postgres connection |
| `DIRECT_URL` | Migrations | Direct connection to the same database |
| `AUTH_SECRET` | App | Signs sessions and sign-in links, at least 32 characters |
| `CRON_SECRET` | Vercel | Protects the daily job that erases companies deleted 30 days ago |
| `DATABASE_URL_TEST`, `DIRECT_URL_TEST` | Tests | A **separate** database, for example a Neon branch |

Never commit `.env`.

### Tests

| Command | What it does |
|---|---|
| `npm run check:fast` | Types, lint and unit tests. Use it while working |
| `npm run check` | The same, plus database tests and the stock check. Run it before every release |
| `npm test` / `npm run test:db` | Unit tests / database tests alone |
| `npm run e2e` | Browser tests on port 3101. Run `npx playwright install chromium` once first |
| `npm run stock:check` | Compares every stock balance with its history. Add `-- --fix` to rebuild wrong ones |

`check`, `check:fast`, `test:db`, `e2e` and `stock:check` need the two test URLs. They refuse to run if those point at the main database.

### Release

**First time, in Vercel:** import the repo, set the build command to `prisma generate && next build`, and add `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET` and `CRON_SECRET` without quotes.

**Every release:**

1. Run `npm run check` and `npm run e2e`.
2. If there are new migrations, make a Neon restore branch of the production database.
3. With `DIRECT_URL` set to production, run `npx prisma migrate deploy`.
4. Deploy the code. Migrations go first, because new code needs the new tables.
5. Sign in and open the dashboard, an invoice and a report.

If a release goes wrong after people have saved new kinds of records, fix it with a new release. Older code can misread those records.

### Not done yet

- Signing out ends the session on that device only.
- Signup is open and does not verify the email address.
- The app's database user has more rights than it needs.

### Folders

```text
prisma/            tables and migrations
scripts/  test/    check commands and the test-database guard
e2e/               browser tests, one file per flow
src/app/           routes: (auth) sign-in, (app) signed-in pages, (print) report printing, api/cron daily job
src/backend/       server only, the only code that uses the database
  modules/<name>/  schema.ts (inputs), service.ts (rules), actions.ts (called by screens)
  lib/  database/  auth/
src/frontend/      screens and components; never imports the database
```
