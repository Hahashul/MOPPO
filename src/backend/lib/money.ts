import { Prisma } from "@prisma/client";

// Money is Decimal everywhere, never float. Rounding is half-up (away from zero
// at the half), here and nowhere else.

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

export const round2 = (v: Prisma.Decimal.Value): Decimal => new Decimal(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const round4 = (v: Prisma.Decimal.Value): Decimal => new Decimal(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

/** Price per unit: an amount spread over a quantity, rounded to 2 (item cost price) or 4 (stock unit cost) places. */
export const perUnit = (amount: Decimal, quantity: Decimal, places: 2 | 4): Decimal =>
  (places === 2 ? round2 : round4)(amount.div(quantity));

export const MAX_ROUND_OFF = new Decimal(1);

/**
 * The round-off that makes a computed bill total match the printed one:
 * printed − computed, when it is within ±₹1.00; otherwise null (the figures
 * don't match and the bill is refused).
 */
export function roundOffFor(printed: Decimal, computed: Decimal): Decimal | null {
  const diff = printed.minus(computed);
  return diff.abs().lte(MAX_ROUND_OFF) ? diff : null;
}
