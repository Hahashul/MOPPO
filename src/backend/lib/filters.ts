import { z } from "zod";

// List status filter, usually from the URL. A missing or unknown value means
// "active", so a mistyped link still shows the normal list.
export const statusFilterSchema = z
  .enum(["active", "archived", "all"])
  .catch("active");

export type StatusFilter = z.infer<typeof statusFilterSchema>;

export function isActiveWhere(status: unknown): { isActive?: boolean } {
  const s = statusFilterSchema.parse(status);
  return s === "all" ? {} : { isActive: s === "active" };
}
