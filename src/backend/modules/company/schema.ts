import { z } from "zod";
import { GST_STATES, gstinProblem } from "@/backend/lib/gstin";
import { Refusal, type ServiceResult } from "@/backend/lib/result";

// The company module's contract (T07 plan section 2): the business profile that
// bills read. Business name is Company.name and GSTIN is Company.taxId.

export { invalidFrom } from "@/backend/lib/result";

// ---------- Errors ----------

export const COMPANY_ERROR_CODES = ["INVALID_INPUT", "NOT_FOUND", "FORBIDDEN", "STALE", "NAME_MISMATCH", "RETRY"] as const;

export type CompanyError = {
  code: (typeof COMPANY_ERROR_CODES)[number];
  message: string;
  field?: string;
};
export type CompanyResult<T> = ServiceResult<T, CompanyError>;

export class CompanyRefusal extends Refusal<CompanyError> {}

export const refuse = {
  filedMonth: (): CompanyError => ({ code: "INVALID_INPUT", field: "gstFiledUpTo", message: "Choose a month that has already ended." }),
  nameMismatch: (): CompanyError => ({ code: "NAME_MISMATCH", field: "confirmName", message: "This doesn't match your company's name." }),
  erased: (): CompanyError => ({ code: "NOT_FOUND", message: "This company has been erased and can't be restored." }),
  notFound: (): CompanyError => ({ code: "NOT_FOUND", message: "This company doesn't exist." }),
  stale: (): CompanyError => ({
    code: "STALE",
    message: "Someone else saved changes while you were editing. Reload to see them.",
  }),
  retry: (): CompanyError => ({
    code: "RETRY",
    message: "The connection dropped before the change was saved. Try again; nothing is saved twice.",
  }),
  busy: (): CompanyError => ({
    code: "RETRY",
    message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice.",
  }),
};

// ---------- Profile ----------

export const GST_REGISTRATIONS = ["REGULAR", "COMPOSITION", "UNREGISTERED"] as const;
export type GstRegistrationValue = (typeof GST_REGISTRATIONS)[number];

/**
 * Complete enough to receive bills: a registration, a state, and a GSTIN unless
 * the business is Not registered (where it is optional).
 */
export const isProfileComplete = (c: {
  gstRegistration: GstRegistrationValue | null;
  stateCode: string | null;
  taxId: string | null;
}) => !!c.gstRegistration && !!c.stateCode && (c.gstRegistration === "UNREGISTERED" || !!c.taxId);

export const companyProfileSchema = z.object({
  name: z.string(),
  gstRegistration: z.enum(GST_REGISTRATIONS).nullable(),
  gstin: z.string().nullable(),
  stateCode: z.string().nullable(),
  stateName: z.string().nullable(),
  addressLine: z.string().nullable(),
  city: z.string().nullable(),
  pincode: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  invoicePrefix: z.string().nullable(), // null: invoices are numbered INV/...
  invoiceFooter: z.string().nullable(), // printed at the foot of an invoice
  gstFiledUpTo: z.string().nullable(), // YYYY-MM
  turnoverAbove5Cr: z.boolean(), // GST reports then need 6 HSN digits, not 4
  ewayBillLimit: z.string().nullable(), // own-state e-way limit in rupees; null: 1,00,000 in Maharashtra, else 50,000
  updatedAt: z.string(), // ISO; send it back with the next save, it is the version
  complete: z.boolean(), // enough to receive bills
  can: z.object({
    edit: z.boolean(), // owner or admin
    delete: z.boolean(), // owner
  }),
});
export type CompanyProfile = z.infer<typeof companyProfileSchema>;

export const updateResultSchema = z.object({
  profile: companyProfileSchema,
  changed: z.boolean(), // false: the same values again, nothing was written
});
export type UpdateResult = z.infer<typeof updateResultSchema>;

// ---------- Delete and restore (docs/T12_PLAN.md section 13) ----------

export const deleteCompanyInput = z.object({ confirmName: z.string({ message: "Type your company's name." }) });
export type DeleteCompanyInput = z.input<typeof deleteCompanyInput>;

export type DeleteResult = { restoreUntil: string }; // ISO
export type DeletedCompany = { name: string; deletedAt: string; restoreUntil: string }; // ISO dates

// ---------- Input ----------

const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`).default("");

export const updateCompanyInput = z
  .object({
    name: z
      .string({ message: "Enter your business name." })
      .trim()
      .min(1, "Enter your business name.")
      .max(120, "Use 120 characters or fewer."),
    gstRegistration: z.enum(GST_REGISTRATIONS, { message: "Choose a registration type." }),
    stateCode: z
      .string({ message: "Choose a state." })
      .trim()
      .refine((c) => c in GST_STATES, "Choose a state."),
    gstin: z.string().trim().toUpperCase().default(""),
    addressLine: optionalText(200),
    city: optionalText(60),
    pincode: z.string().trim().default("").refine((v) => v === "" || /^[0-9]{6}$/.test(v), "Pincode is 6 digits."),
    phone: z
      .string()
      .trim()
      .default("")
      .refine((v) => v === "" || /^[0-9 +()-]{1,20}$/.test(v), "Use digits, spaces, +, - and brackets, up to 20 characters."),
    email: z
      .string()
      .trim()
      .max(120, "Use 120 characters or fewer.")
      .default("")
      .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address."),
    // Invoice numbers start with this (stored uppercase); blank means INV. At most 3 characters: longer ones are refused.
    invoicePrefix: z.string().trim().default("").refine((v) => v === "" || /^[A-Za-z0-9]{1,3}$/.test(v), "Use 1 to 3 letters or digits."),
    invoiceFooter: optionalText(300),
    // "GST filed up to", YYYY-MM. Left out keeps the saved month; blank clears it.
    gstFiledUpTo: z.string().trim().refine((v) => v === "" || /^\d{4}-(0[1-9]|1[0-2])$/.test(v), "Choose a month.").optional(),
    // Turnover above ₹5 crore. Left out keeps the saved answer.
    turnoverAbove5Cr: z.boolean().optional(),
    // E-way bill limit inside the state, whole rupees. Left out keeps it; blank goes back to the usual one.
    ewayBillLimit: z.string().trim().refine((v) => v === "" || /^\d{1,9}$/.test(v), "Enter the limit in whole rupees.").optional(),
    // The updatedAt of the profile this form was loaded from: a mismatch means STALE.
    updatedAt: z.string({ message: "Reload the page and try again." }).refine((v) => !Number.isNaN(Date.parse(v)), "Reload the page and try again."),
    dryRun: z.boolean().default(false),
  })
  .superRefine((v, c) => {
    if (!v.gstin) {
      if (v.gstRegistration !== "UNREGISTERED") c.addIssue({ code: "custom", path: ["gstin"], message: "Enter your GSTIN." });
      return;
    }
    const problem = gstinProblem(v.gstin, v.stateCode in GST_STATES ? v.stateCode : null);
    if (problem) c.addIssue({ code: "custom", path: ["gstin"], message: problem });
  });
export type UpdateCompanyInput = z.input<typeof updateCompanyInput>;
