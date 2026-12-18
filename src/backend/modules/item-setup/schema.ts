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
});
export type UnitInput = z.infer<typeof unitSchema>;