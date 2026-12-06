import type { Prisma } from "@prisma/client";

// Document numbers restart every 1 April (India's financial year), e.g.
// PUR/2026-27/0001. Shared by purchases (T07) and sales invoices (T09).

const IST_OFFSET_MS = 330 * 60_000; // India has no daylight saving

/** The financial year a moment falls in, by India's clock: 31 Mar 2027 is "2026-27", 1 Apr 2027 is "2027-28". */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${start}-${String(start + 1).slice(2)}`;
}

/** "PUR/2026-27/0001"; a 5th digit appears after 9999. */
export const formatNumber = (prefix: string, period: string, n: number) =>
  `${prefix}/${period}/${String(n).padStart(4, "0")}`;

/**
 * Takes the next number of a series. Call it as the LAST step of the writing
 * transaction: the row lock it takes is held until commit, so numbers have no
 * gaps (a rolled-back bill gives its number back) and other bills wait only
 * milliseconds.
 */
export async function takeNumber(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  companyId: string,
  docType: string,
  period: string
): Promise<number> {
  const [row] = await tx.$queryRaw<{ taken: number }[]>`
    INSERT INTO "NumberSequence" (id, "companyId", "docType", period, next, "updatedAt")
    VALUES (gen_random_uuid()::text, ${companyId}, ${docType}, ${period}, 2, now())
    ON CONFLICT ("companyId", "docType", period)
    DO UPDATE SET next = "NumberSequence".next + 1, "updatedAt" = now()
    RETURNING next - 1 AS taken`;
  return row.taken;
}
