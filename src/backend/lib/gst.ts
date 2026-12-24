import { Prisma, type GstRegistration, type SupplyType } from "@prisma/client";
import { stateCodeOf } from "./gstin";
import { round2 } from "./money";

// GST rules shared by purchases (T07) and sales invoices (T09).

export * from "./gst-rates";

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** Only a regular business claims input tax credit on what it buys. */
export const claimsInputTax = (r: GstRegistration) => r === "REGULAR";
/** Only a regular business charges GST on what it sells (T09). */
export const chargesGst = (r: GstRegistration) => r === "REGULAR";

/**
 * Same state: CGST + SGST. Other state: IGST. A supplier with a valid GSTIN
 * decides it; for one without, returns null and the person chooses.
 */
export function supplyTypeFor(companyStateCode: string | null, supplierGstin: string | null | undefined): SupplyType | null {
  const supplierState = stateCodeOf(supplierGstin);
  if (!supplierState || !companyStateCode) return null;
  return supplierState === companyStateCode ? "INTRA" : "INTER";
}

export type LineTax = { cgst: Decimal; sgst: Decimal; igst: Decimal };

/** GST on a taxable amount: half each as CGST and SGST (same state) or all as IGST, each rounded to paise. */
export function lineTax(taxable: Decimal, taxRate: Decimal, supply: SupplyType): LineTax {
  const zero = new Decimal(0);
  if (supply === "INTER") return { cgst: zero, sgst: zero, igst: round2(taxable.mul(taxRate).div(100)) };
  const half = round2(taxable.mul(taxRate).div(2).div(100));
  return { cgst: half, sgst: half, igst: zero };
}

export type LineAmounts = LineTax & { taxable: Decimal; total: Decimal };

/** One bill line: taxable = quantity × rate less the discount, then its GST. */
export function lineAmounts(a: {
  quantity: Decimal;
  rate: Decimal;
  discountPercent: Decimal;
  taxRate: Decimal;
  supply: SupplyType;
}): LineAmounts {
  const taxable = round2(a.quantity.mul(a.rate).mul(new Decimal(100).minus(a.discountPercent)).div(100));
  const tax = lineTax(taxable, a.taxRate, a.supply);
  return { taxable, ...tax, total: taxable.plus(tax.cgst).plus(tax.sgst).plus(tax.igst) };
}

/**
 * What a purchase line costs the business: the taxable amount, plus its GST
 * when that GST can't be claimed back (Composition, Not registered, or a line
 * marked so).
 */
export function costBase(l: LineAmounts, registration: GstRegistration, notClaimable = false): Decimal {
  return claimsInputTax(registration) && !notClaimable ? l.taxable : l.taxable.plus(l.cgst).plus(l.sgst).plus(l.igst);
}
