import { z } from "zod";
import { isSlab, SLAB_MESSAGE } from "@/backend/lib/gst-rates";
import { atMostDecimals, PLAIN_DECIMAL, plainDecimal } from "@/backend/lib/numbers";

// What the form submits: every field arrives as a string from an input.
export type ItemFormValues = {
  name: string;
  sku: string;
  hsn: string;
  kindId: string;
  unitId: string;
  taxRate: string;
  salePrice: string;
  costPrice: string | null; // null: the person may not see costs
  reorderLevel: string;
};

export type ItemResult = { ok: true; id: string } | { errors: string[] };

export const itemSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120, "Name is too long"),
  sku: z.string().trim().min(1, "Enter a SKU").max(40, "SKU is too long"),
  // A hint only, not checked (owner decision).
  hsn: z.string().trim().max(20, "HSN can be at most 20 characters").default(""),
  kindId: z.string().trim().min(1, "Choose an item type"),
  unitId: z.string().trim().min(1, "Choose a unit"),
  // Required: a blank must not be saved as 0% GST.
  taxRate: z
    .string({ message: "Enter a GST rate" })
    .trim()
    .min(1, "Enter a GST rate")
    .refine((v) => v === "" || PLAIN_DECIMAL.test(v), "Enter a valid GST rate")
    .pipe(
      z.coerce
        .number<string>({ message: "Enter a valid GST rate" })
        .min(0, "GST rate cannot be negative")
        .max(100, "GST rate cannot be more than 100")
        .refine(atMostDecimals(2), "GST rate can have at most 2 decimals")
        .refine(isSlab, SLAB_MESSAGE)
    ),
  salePrice: z
    .preprocess(
      plainDecimal,
      z.coerce
        .number({ message: "Enter a valid selling price" })
        .min(0, "Selling price cannot be negative")
        .max(100000000000, "Selling price is too large")
        .refine(atMostDecimals(2), "Selling price can have at most 2 decimals")
    )
    .default(0),
  costPrice: z
    .preprocess(
      plainDecimal,
      z.coerce
        .number({ message: "Enter a valid cost price" })
        .min(0, "Cost price cannot be negative")
        .max(100000000000, "Cost price is too large")
        .refine(atMostDecimals(2), "Cost price can have at most 2 decimals")
    )
    .default(0),
  reorderLevel: z
    .preprocess(
      plainDecimal,
      z.coerce
        .number({ message: "Enter a valid reorder level" })
        .min(0, "Reorder level cannot be negative")
        .max(999999, "Reorder level is too large")
        .refine(atMostDecimals(3), "Reorder level can have at most 3 decimals")
    )
    .default(0),
});
