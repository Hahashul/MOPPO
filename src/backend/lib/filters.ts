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

export const sortKeys = z.enum(["name_asc", "name_desc", "newest", "oldest"]);
export type SortKey = z.infer<typeof sortKeys>;

// List sort, usually from the URL; unknown means "name_asc". Ties break on id so
// paging is stable.
export function sortOrderBy<K extends string>(sort: unknown, nameField: K) {
  const s = sortKeys.catch("name_asc").parse(sort);
  const dir = s === "name_asc" || s === "oldest" ? "asc" : "desc";
  const key = s === "name_asc" || s === "name_desc" ? nameField : "createdAt";
  return [{ [key]: dir }, { id: dir }] as Partial<Record<K | "createdAt" | "id", "asc" | "desc">>[];
}

// "Equal, ignoring case" for duplicate checks. Prisma runs it as ILIKE, where %, _ and \ must be escaped.
export const sameText = (v: string) => ({ equals: v.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const });
