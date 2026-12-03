"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { Loader2Icon, Search } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { DEFAULT_SORT, SORT_LABELS, SORTS, type SortKey } from "./list-sort";

export type ListFilterOption = { value: string; label: string };

type ToolbarProps = {
  search: string;
  onSearch: (value: string) => void;
  searchLabel: string;
  /** null: no sort chosen yet ("Custom order"). */
  sort: SortKey | null;
  onSort: (value: SortKey) => void;
  /** e.g. "2 contacts" */
  count: string;
  /** Extra filters between the search box and the sort. */
  children?: ReactNode;
  /** Shown before the count, e.g. "Clear filters". */
  clear?: ReactNode;
  /** New rows are loading: spinner by the count; lists dim their rows via [data-pending]. */
  pending?: boolean;
};

/** The toolbar above every list: search, filters, sort, count. */
export function ListToolbar({ search, onSearch, searchLabel, sort, onSort, count, children, clear, pending }: ToolbarProps) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3" data-pending={pending || undefined} aria-busy={pending || undefined}>
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={searchLabel}
          aria-label={searchLabel}
          className="h-9 pl-9"
        />
      </div>
      {children}
      <Select value={sort} onValueChange={(v) => v && onSort(v as SortKey)}>
        <SelectTrigger className="h-9 w-36" size="default" aria-label="Sort">
          <SelectValue>{(v: string | null) => (v ? SORT_LABELS[v] : "Custom order")}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="ml-auto flex items-center gap-3">
        {clear}
        {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
        <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {count}
        </span>
      </div>
    </div>
  );
}

/** The quiet row shown inside a table when a search finds nothing. */
export function NoMatches({ search, href, onClear }: { search: string; href?: string; onClear?: () => void }) {
  const link = "text-primary underline-offset-4 hover:underline";
  return (
    <p className="px-4 py-8 text-center text-sm text-muted-foreground">
      No matches for “{search.trim()}”.{" "}
      {href ? (
        <Link href={href} className={link}>
          Clear search
        </Link>
      ) : (
        <button type="button" onClick={onClear} className={link}>
          Clear search
        </button>
      )}
    </p>
  );
}

type Props = {
  q: string;
  searchLabel: string;
  /** One extra select filter, e.g. contact type or item type. */
  filter?: {
    param: string;
    value: string;
    label: string;
    allLabel: string;
    options: ListFilterOption[];
  };
  status: string;
  sort: SortKey;
  count: string;
};

const STATUSES = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

/** ListToolbar for server-paged lists: search, one select, Active · Archived · All and sort, all kept in the URL. */
export function ListFilters({ q, searchLabel, filter, status, sort, count }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  // Show the chosen filter, status and sort at once, while the new rows load.
  const [view, setView] = useOptimistic({ filter: filter?.value ?? "", status, sort });
  const [text, setText] = useState(q);
  // The search text this box last sent to (or took from) the URL.
  const [pushed, setPushed] = useState(q);
  const [seenQ, setSeenQ] = useState(q);
  if (seenQ !== q) {
    setSeenQ(q);
    // The URL changed from outside (a link, Back): show its search text.
    if (q !== pushed) {
      setText(q);
      setPushed(q);
    }
  }

  function go(next: { q?: string; filter?: string; status?: string; sort?: SortKey }) {
    const params = new URLSearchParams();
    const nq = next.q ?? text;
    const nf = next.filter ?? view.filter;
    const ns = next.status ?? view.status;
    const nsort = next.sort ?? view.sort;
    if (nq) params.set("q", nq);
    if (filter && nf) params.set(filter.param, nf);
    if (ns !== "active") params.set("status", ns);
    if (nsort !== DEFAULT_SORT) params.set("sort", nsort);
    const query = params.toString();
    setPushed(nq);
    startTransition(() => {
      setView({ filter: nf, status: ns, sort: nsort });
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  // Search as you type, after a short pause.
  useEffect(() => {
    if (text === pushed) return;
    const t = setTimeout(() => go({ q: text }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const filtered = Boolean(q || filter?.value || status !== "active");
  const optionLabels = Object.fromEntries((filter?.options ?? []).map((o) => [o.value, o.label]));

  return (
    <ListToolbar
      search={text}
      onSearch={setText}
      searchLabel={searchLabel}
      sort={view.sort}
      onSort={(s) => go({ sort: s })}
      count={count}
      pending={pending}
      clear={
        filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setText("");
              go({ q: "", filter: "", status: "active" });
            }}
          >
            Clear filters
          </Button>
        )
      }
    >
      {filter && (
        <Select value={view.filter || "all"} onValueChange={(v) => go({ filter: v === "all" ? "" : (v ?? "") })}>
          <SelectTrigger className="h-9 w-44" size="default" aria-label={filter.label}>
            <SelectValue>{(v: string) => (v === "all" ? filter.allLabel : (optionLabels[v] ?? filter.allLabel))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{filter.allLabel}</SelectItem>
            {filter.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Tabs value={view.status} onValueChange={(v) => go({ status: v as string })}>
        <TabsList aria-label="Status">
          {STATUSES.map((s) => (
            <TabsTrigger key={s.value} value={s.value} className="px-3">
              {s.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </ListToolbar>
  );
}
