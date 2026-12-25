-- Cash and bank: where money sits, and money that moves without a customer or supplier.
CREATE TYPE "MoneyKind" AS ENUM ('CASH', 'BANK');
CREATE TYPE "MoneyEntryKind" AS ENUM ('IN', 'OUT', 'TRANSFER');

CREATE TABLE "MoneyAccount" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "MoneyKind" NOT NULL,
  "openingBalance" DECIMAL(14,2) NOT NULL DEFAULT 0, -- below 0: an overdraft
  "openingDate" DATE,
  "bankName" TEXT,
  "accountNumber" TEXT,
  "ifsc" TEXT,
  "showOnInvoice" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MoneyAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MoneyAccount_invoice_is_bank" CHECK (NOT "showOnInvoice" OR "kind" = 'BANK'),
  CONSTRAINT "MoneyAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MoneyAccount_name_key" ON "MoneyAccount" ("companyId", lower("name"));
CREATE UNIQUE INDEX "MoneyAccount_one_on_invoice" ON "MoneyAccount" ("companyId") WHERE "showOnInvoice";

CREATE TABLE "MoneyEntry" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "kind" "MoneyEntryKind" NOT NULL,
  "accountId" TEXT NOT NULL,
  "toAccountId" TEXT,
  "amount" DECIMAL(14,2) NOT NULL,
  "date" DATE NOT NULL,
  "category" TEXT,
  "note" TEXT,
  "requestKey" TEXT NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'ACTIVE',
  "cancelledAt" TIMESTAMP(3),
  "cancelledById" TEXT,
  "cancelReason" TEXT,
  "createdById" TEXT NOT NULL,
  "source" "MovementSource" NOT NULL DEFAULT 'USER',
  "agentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MoneyEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MoneyEntry_amount_above_zero" CHECK ("amount" > 0),
  CONSTRAINT "MoneyEntry_transfer" CHECK (("kind" = 'TRANSFER') = ("toAccountId" IS NOT NULL) AND "toAccountId" IS DISTINCT FROM "accountId"),
  CONSTRAINT "MoneyEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MoneyEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MoneyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MoneyEntry_toAccountId_fkey" FOREIGN KEY ("toAccountId") REFERENCES "MoneyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MoneyEntry_companyId_requestKey_key" ON "MoneyEntry" ("companyId", "requestKey");
CREATE INDEX "MoneyEntry_companyId_accountId_date_idx" ON "MoneyEntry" ("companyId", "accountId", "date");
CREATE INDEX "MoneyEntry_companyId_toAccountId_idx" ON "MoneyEntry" ("companyId", "toAccountId");

ALTER TABLE "Payment" ADD COLUMN "accountId" TEXT;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "MoneyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Payment_companyId_accountId_paidOn_idx" ON "Payment" ("companyId", "accountId", "paidOn");

-- BACKFILL
INSERT INTO "MoneyAccount" ("id", "companyId", "name", "kind")
SELECT gen_random_uuid()::text, c."id", k.name, k.kind::"MoneyKind"
FROM "Company" c CROSS JOIN (VALUES ('Cash', 'CASH'), ('Bank', 'BANK')) AS k(name, kind)
ON CONFLICT DO NOTHING;

-- Past cash goes to Cash, everything else to Bank, cancelled ones too. A set-off moves no money.
UPDATE "Payment" p SET "accountId" = a."id"
FROM "MoneyAccount" a
WHERE a."companyId" = p."companyId" AND p."accountId" IS NULL AND p."mode" <> 'SET_OFF'
  AND a."name" = CASE WHEN p."mode" = 'CASH' THEN 'Cash' ELSE 'Bank' END;
