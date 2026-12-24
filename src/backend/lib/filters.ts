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

// %, _ and \ are special in LIKE and ILIKE, and Prisma doesn't escape them for its case-insensitive filters.
export const escapeLike = (v: string) => v.replace(/[\\%_]/g, "\\$&");
/** "Equal, ignoring case", for duplicate checks. */
export const sameText = (v: string) => ({ equals: escapeLike(v), mode: "insensitive" as const });
/** "Contains, ignoring case", for search boxes. */
export const containsText = (v: string) => ({ contains: escapeLike(v), mode: "insensitive" as const });

/**
 * The status filter of a document list. A discarded draft (Cancelled, no number)
 * shows only under DISCARDED (D23).
 */
export const byStatus = <S extends string>(status: S | "all" | "DISCARDED" | "CANCELLED") =>
  status === "all"
    ? { NOT: { status: "CANCELLED" as const, number: null } }
    : status === "DISCARDED"
      ? { status: "CANCELLED" as const, number: null }
      : status === "CANCELLED"
        ? { status: "CANCELLED" as const, number: { not: null } }
        : { status: status as S };
