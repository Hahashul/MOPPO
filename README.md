# Moppo

Multi-tenant ERP for an Indian manufacturing and trading business (GST, INR).

Stack: Next.js (App Router, server actions), React, Prisma on Neon Postgres, Zod, shadcn/base-ui, Tailwind.

## Run

```bash
cp .env.example .env      # fill DATABASE_URL, DIRECT_URL, AUTH_SECRET
npm install
npx prisma migrate dev
npm run dev
```

Checks: `npx tsc --noEmit`, `npm run lint`, `npm run build`.
Deploying: `npx prisma migrate deploy` (uses `DIRECT_URL`), then `npm run build && npm start`.

## Status (2 Dec 2026)

T01–T04 are done and verified in the browser: foundation, custom fields, contacts, item types and units. T05 Items is in progress (backend done, screens being built). The database is at migration `20261202120000_schema_conventions`. There are no automated tests yet; they start with the stock and money logic in T06.

## Folders

```text
src/
  app/
    (auth)/            login, signup; layout sends signed-in users to /dashboard
    (app)/             one layout: session check + AppShell
      dashboard/
      contacts/        list, new, [id]
      items/           list, new, [id]
      settings/        custom-fields, item-setup
    layout.tsx, page.tsx, globals.css
  backend/
    auth/              session, role gates
    database/          db(companyId), audit
    lib/               errors and helpers
    modules/<name>/    schema.ts, service.ts, actions.ts
  frontend/
    components/ui/     shadcn primitives in use
    components/moppo/  house components (shell, lists, dialogs, form parts)
    features/<name>/   screens and feature components
    hooks/
prisma/                schema and migrations
docs/                  brief, architecture, UI hand-off
```

## Read first

- `docs/PROJECT_BRIEF.md`: scope and the 13 build tasks
- `docs/ARCHITECTURE.md`: tenant scoping, module pattern, ledger rules
- `docs/UI_HANDOFF.md`: design system, UI rules and screen specs
- `AGENTS.md`: this Next.js version differs from older docs; read `node_modules/next/dist/docs/` before coding
