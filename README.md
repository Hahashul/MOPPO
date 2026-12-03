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

## Read first

- `docs/PROJECT_BRIEF.md`: scope and the 13 build tasks
- `docs/ARCHITECTURE.md`: tenant scoping, module pattern, ledger rules
- `docs/DESIGN.md`, `docs/UI_HANDOFF.md`: UI rules and screen specs
- `AGENTS.md`: this Next.js version differs from older docs; read `node_modules/next/dist/docs/` before coding
