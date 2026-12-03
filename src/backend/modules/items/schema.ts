import { z } from "zod";
import { atMostDecimals } from "@/backend/lib/numbers";

// What the form submits: every field arrives as a string from an input.
export type ItemFormValues = {
  name: string;
  sku: string;
  hsn: string;
  kindId: string;
  unitId: string;
  taxRate: string;
  salePrice: string;
  costPrice: string;
  reorderLevel: string;
};

export type ItemResult = { ok: true; id: string } | { errors: string[] };

export const itemSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120, "Name is too long"),
  sku: z.string().trim().min(1, "Enter a SKU").max(40, "SKU is too long"),
  hsn: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^\d{4,8}$/.test(v),
      "Enter a 4 to 8 digit HSN code"
    )
    .default(""),
  kindId: z.string().trim().min(1, "Choose an item type"),
  unitId: z.string().trim().min(1, "Choose a unit"),
  taxRate: z.coerce
    .number({ message: "Enter a valid tax rate" })
    .min(0, "Tax rate cannot be negative")
    .max(100, "Tax rate cannot be more than 100")
    .refine(atMostDecimals(2), "Tax rate can have at most 2 decimals")
    .default(0),
  salePrice: z.coerce
    .number({ message: "Enter a valid selling price" })
    .min(0, "Selling price cannot be negative")
    .max(100000000000, "Selling price is too large")
    .refine(atMostDecimals(2), "Selling price can have at most 2 decimals")
    .default(0),
  costPrice: z.coerce
    .number({ message: "Enter a valid cost price" })
    .min(0, "Cost price cannot be negative")
    .max(9999999999.9999, "Cost price is too large")
    .default(0),
  reorderLevel: z.coerce
    .number({ message: "Enter a valid reorder level" })
    .min(0, "Reorder level cannot be negative")
    .max(999999, "Reorder level is too large")
    .default(0),
});
