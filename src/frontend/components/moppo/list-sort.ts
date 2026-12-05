// List sort and search helpers, shared by server pages and client lists.

export type SortKey = "name_asc" | "name_desc" | "newest" | "oldest";

export const DEFAULT_SORT: SortKey = "name_asc";

export const SORTS: { value: SortKey; label: string }[] = [
  { value: "name_asc", label: "Name A–Z" },
  { value: "name_desc", label: "Name Z–A" },
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
];
export const SORT_LABELS: Record<string, string> = Object.fromEntries(SORTS.map((s) => [s.value, s.label]));

/** The stock list adds a sort by on hand; the service does the sorting. */
export type StockSortKey = SortKey | "onhand_asc";
export const STOCK_SORTS: { value: StockSortKey; label: string }[] = [...SORTS, { value: "onhand_asc", label: "On hand low–high" }];

export function toStockSortKey(value: string | undefined): StockSortKey {
  return STOCK_SORTS.some((s) => s.value === value) ? (value as StockSortKey) : DEFAULT_SORT;
}

export function toSortKey(value: string | undefined): SortKey {
  return value && value in SORT_LABELS ? (value as SortKey) : DEFAULT_SORT;
}

/** Client-side sort for small, fully loaded lists. */
export function sortRows<T extends { name: string; createdAt: string }>(rows: T[], sort: SortKey) {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, "en-IN", { sensitivity: "base", numeric: true });
  const byDate = (a: T, b: T) => a.createdAt.localeCompare(b.createdAt);
  const compare = {
    name_asc: byName,
    name_desc: (a: T, b: T) => byName(b, a),
    oldest: byDate,
    newest: (a: T, b: T) => byDate(b, a),
  }[sort];
  return [...rows].sort(compare);
}

export function matchesSearch(name: string, search: string) {
  return name.toLowerCase().includes(search.trim().toLowerCase());
}

/** A list URL with only the non-empty params. */
export function listHref(base: string, params: Record<string, string>) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return query ? `${base}?${query}` : base;
}
