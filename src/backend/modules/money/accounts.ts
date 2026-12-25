import type { Prisma } from "@prisma/client";

// The part of Cash and bank that signup and payments share.

/** The two accounts every company starts with; signup calls it inside its own transaction. */
export const seedMoneyAccounts = (tx: Prisma.TransactionClient, companyId: string) =>
  tx.moneyAccount.createMany({ data: [{ companyId, name: "Cash", kind: "CASH" }, { companyId, name: "Bank", kind: "BANK" }] });

/**
 * The account a new payment goes to, locked against an archive until the transaction ends:
 * the chosen one, else the oldest active one of the right kind (cash for CASH, bank for the rest).
 * undefined: the chosen one is not there. null: the company has none of that kind.
 */
export async function accountFor(tx: Pick<Prisma.TransactionClient, "$queryRaw">, companyId: string, mode: string, chosen?: string) {
  const [row] = chosen
    ? await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "MoneyAccount" WHERE id = ${chosen} AND "companyId" = ${companyId} AND "isActive" FOR SHARE`
    : await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "MoneyAccount" WHERE "companyId" = ${companyId} AND "isActive" AND kind = ${mode === "CASH" ? "CASH" : "BANK"}::"MoneyKind"
        ORDER BY "createdAt", id LIMIT 1 FOR SHARE`;
  return row?.id ?? (chosen ? undefined : null);
}
