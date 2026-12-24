import { z } from "zod";
import type { ServiceError, ServiceResult } from "@/backend/lib/result";

// The search module's contract (docs/SEARCH_SPEC.md): one box, five kinds of record.

/** Anything else, a too short or too long text included, finds nothing. */
export const searchInput = z.string().trim().min(2).max(100);

export type SearchType = "contact" | "item" | "sale" | "purchase" | "payment";

export type SearchRow = {
  id: string;
  title: string; // name, or document number; "Draft" when it has none
  detail: string | null;
  date: string | null; // YYYY-MM-DD, documents only
  amount: string | null; // decimal text, documents only
  status: string | null; // documents only
};

/** `more`: there are matches beyond the rows sent. */
export type SearchGroup = { type: SearchType; more: boolean; rows: SearchRow[] };
export type SearchResult = { groups: SearchGroup[] };

export type SearchError = ServiceError & { code: "RETRY" | "FORBIDDEN" };
export type SearchResponse = ServiceResult<SearchResult, SearchError>;
