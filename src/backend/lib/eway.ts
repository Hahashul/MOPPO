import { Prisma } from "@prisma/client";

// Batch 14 (D18): Moppo only says an e-way bill "may be needed" and keeps the number typed in.
// Rule 138: over ₹50,000 between states; inside a state, over the company's own limit;
// any value for job work sent to another state. Value includes tax; services don't move.

const INTER_LIMIT = 50_000;

/** The inside-the-state limit: what the company saved, else ₹1,00,000 in Maharashtra and ₹50,000 elsewhere. */
export function ewayLimit(settings: unknown, companyStateCode: string | null): number {
  const saved = (settings as Record<string, unknown> | null)?.ewayBillLimit;
  return typeof saved === "string" && saved ? Number(saved) : companyStateCode === "27" ? 100_000 : INTER_LIMIT;
}

export function ewayMayBeNeeded(o: {
  lines: { hsn: string | null; lineTotal: Prisma.Decimal }[];
  companyStateCode: string | null;
  placeStateCode: string | null; // where the goods go
  limit: number; // inside the state
  jobWork?: boolean;
}): boolean {
  const value = o.lines.reduce((sum, l) => (l.hsn?.startsWith("99") ? sum : sum.plus(l.lineTotal)), new Prisma.Decimal(0));
  if (value.lte(0)) return false;
  const inter = !!o.companyStateCode && !!o.placeStateCode && o.companyStateCode !== o.placeStateCode;
  if (inter && o.jobWork) return true;
  return value.gt(inter ? INTER_LIMIT : o.limit);
}
