import { Prisma } from "@prisma/client";

/**
 * The company-wide recipe lock (ARCHITECTURE: lock order, first). Taken by every recipe save,
 * by switching "can be made in production" off on an item type and by moving an item to
 * another type, so those checks cannot race with each other. Released at transaction end.
 */
export async function lockRecipes(tx: Pick<Prisma.TransactionClient, "$executeRaw">, companyId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${Prisma.sql`hashtextextended(${`recipes:${companyId}`}, 0)`})`;
}
