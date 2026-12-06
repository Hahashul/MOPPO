import { Prisma, type GstRegistration, type SupplyType } from "@prisma/client";
import { round2 } from "./money";

// GST rules shared by purchases (T07) and sales invoices (T09).

type Decimal = Prisma.Decimal;
const Decimal = Prisma.Decimal;

/** GST state codes, as on the GST portal (25 was merged into 26). */
export const GST_STATES: Readonly<Record<string, string>> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
  "97": "Other Territory",
};

export const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The state code a GSTIN starts with, or null when it isn't a GSTIN of a known state. */
export function stateCodeOf(gstin: string | null | undefined): string | null {
  if (!gstin || !GSTIN_FORMAT.test(gstin)) return null;
  const code = gstin.slice(0, 2);
  return code in GST_STATES ? code : null;
}

export const isGstin = (v: string | null | undefined) => stateCodeOf(v) !== null;

/** Why this GSTIN is refused for a company in `stateCode`, or null. Pass an already trimmed, uppercased GSTIN. */
export function gstinProblem(gstin: string, stateCode: string | null): string | null {
  if (!GSTIN_FORMAT.test(gstin)) return "This isn't a valid GSTIN. It has 15 characters, like 27ABCDE1234F1Z5.";
  const code = stateCodeOf(gstin);
  if (!code) return "This GSTIN starts with a state code that doesn't exist.";
  if (stateCode && stateCode !== code) {
    return `This GSTIN is from ${GST_STATES[code]} (${code}), but the state is ${GST_STATES[stateCode] ?? stateCode} (${stateCode}).`;
  }
  return null;
}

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
 * when the business can't claim that GST back (Composition, Not registered).
 */
export function costBase(l: LineAmounts, registration: GstRegistration): Decimal {
  return claimsInputTax(registration) ? l.taxable : l.taxable.plus(l.cgst).plus(l.sgst).plus(l.igst);
}
