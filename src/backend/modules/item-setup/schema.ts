import { z } from "zod";

export const kindSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(60, "Name is too long."),
  tracksStock: z.boolean(),
  canBuy: z.boolean(),
  canSell: z.boolean(),
  canBeInBom: z.boolean(),
  // Left out: off for a new type, unchanged on update.
  canBeProduced: z.boolean().optional(),
});
export type KindInput = z.infer<typeof kindSchema>;

export const unitSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(20, "Name is too long."),
  // Left out: off for a new unit, unchanged on rename.
  wholeNumbers: z.boolean().optional(),
  // Official GST unit code (NOS, DOZ...). Left out: filled from a known name, unchanged on rename. Blank clears it.
  gstCode: z.string().trim().toUpperCase().regex(/^([A-Z]{3})?$/, "A GST unit code is 3 letters, like NOS.").optional(),
});
export type UnitInput = z.infer<typeof unitSchema>;