"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { Loader2Icon, Search, X } from "lucide-react";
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
import { DEFAULT_SORT, SORTS, type SortKey } from "./list-sort";

export type ListFilterOption = { value: string; label: string };

type ToolbarProps<S extends string> = {
  search: string;
  onSearch: (value: string) => void;
  searchLabel: string;
  /** null: no sort chosen yet ("Custom order"). */
  sort: S | null;
  onSort: (value: S) => void;
  /** The sort choices; the four name and date sorts by default. Empty: a fixed order, no sort box. */
  sorts?: { value: S; label: string }[];
  /** e.g. "2 contacts" */
  count: string;
  /** Extra filters between the search box and the sort. */
  children?: ReactNode;
  /** Shown before the count, e.g. "Clear filters". */
  clear?: ReactNode;
  /** New rows are loading: spinner by the count; lists dim their rows via [data-pending]. */
  pending?: boolean;
  /** Not typing in search: the ReloadArea below shows its skeleton. */
  reload?: boolean;
};

/** The toolbar above every list: search, filters, sort, count. */
export function ListToolbar<S extends string = SortKey>({
  search,
  onSearch,
  searchLabel,
  sort,
  onSort,
  sorts = SORTS as { value: S; label: string }[],
  count,
  children,
  clear,
  pending,
  reload,
}: ToolbarProps<S>) {
  const sortLabels: Record<string, string> = Object.fromEntries(sorts.map((s) => [s.value, s.label]));
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3" data-pending={pending || undefined} aria-busy={pending || undefined} data-reload={reload || undefined}>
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
      {sorts.length > 0 && (
        <Select value={sort} onValueChange={(v) => v && onSort(v as S)}>
          <SelectTrigger className="h-9 w-36" size="default" aria-label="Sort">
            <SelectValue>{(v: string | null) => (v ? sortLabels[v] : "Custom order")}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {sorts.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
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

/** A filter that came from a link (e.g. a dashboard card), shown with a way to remove it. */
export function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Button variant="secondary" size="sm" onClick={onRemove} aria-label={`Remove filter: ${label}`}>
      {label} <X className="size-3.5" aria-hidden="true" />
    </Button>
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
  /** One tab group before the status tabs, e.g. the stock level; its first option is the default and stays out of the URL. */
  tabs?: {
    param: string;
    value: string;
    label: string;
    options: ListFilterOption[];
  };
  /** Leave out to hide the Active · Archived · All tabs. */
  status?: string;
  sort: string;
  /** The sort choices when the list has more than the default four. */
  sorts?: { value: string; label: string }[];
  /** The sort that stays out of the URL. */
  defaultSort?: string;
  /** More URL params with their own controls, before and after the tabs. */
  extra?: {
    values: Record<string, string>;
    before?: ExtraControls;
    after?: ExtraControls;
  };
  count: string;
};

type ExtraControls = (values: Record<string, string>, set: (patch: Record<string, string>) => void) => ReactNode;

const STATUSES = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

/** ListToolbar for server-paged lists: search, one select, tabs, Active · Archived · All and sort, all kept in the URL. */
export function ListFilters({ q, searchLabel, filter, tabs, status, sort, sorts, defaultSort = DEFAULT_SORT, extra, count }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const tabsDefault = tabs?.options[0]?.value ?? "";
  // Show the chosen filter, tab, status and sort at once, while the new rows load.
  const [view, setView] = useOptimistic({ filter: filter?.value ?? "", tab: tabs?.value ?? tabsDefault, status: status ?? "active", sort, extra: extra?.values ?? {}, reload: false });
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

  function go(next: { q?: string; filter?: string; tab?: string; status?: string; sort?: string; extra?: Record<string, string> }) {
    const params = new URLSearchParams();
    const nq = next.q ?? text;
    const nf = next.filter ?? view.filter;
    const nt = next.tab ?? view.tab;
    const ns = next.status ?? view.status;
    const nsort = next.sort ?? view.sort;
    const ne = { ...view.extra, ...next.extra };
    if (nq) params.set("q", nq);
    if (filter && nf) params.set(filter.param, nf);
    if (tabs && nt !== tabsDefault) params.set(tabs.param, nt);
    if (ns !== "active") params.set("status", ns);
    if (nsort !== defaultSort) params.set("sort", nsort);
    for (const [key, value] of Object.entries(ne)) if (value) params.set(key, value);
    const query = params.toString();
    setPushed(nq);
    startTransition(() => {
      // Only the search box sends `q` alone: typing keeps the rows on screen.
      const typing = Object.keys(next).join() === "q";
      setView({ filter: nf, tab: nt, status: ns, sort: nsort, extra: ne, reload: !typing });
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

  const extraValues = Object.values(extra?.values ?? {});
  const filtered = Boolean(q || filter?.value || (tabs && tabs.value !== tabsDefault) || (status && status !== "active") || extraValues.some(Boolean));
  const optionLabels = Object.fromEntries((filter?.options ?? []).map((o) => [o.value, o.label]));

  return (
    <ListToolbar
      search={text}
      onSearch={setText}
      searchLabel={searchLabel}
      sort={view.sort}
      onSort={(s) => go({ sort: s })}
      sorts={sorts ?? SORTS}
      count={count}
      pending={pending}
      reload={pending && view.reload}
      clear={
        filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setText("");
              const cleared = Object.fromEntries(Object.keys(view.extra).map((key) => [key, ""]));
              go({ q: "", filter: "", tab: tabsDefault, status: "active", extra: cleared });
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
      {extra?.before?.(view.extra, (patch) => go({ extra: patch }))}
      {tabs && (
        <Tabs value={view.tab} onValueChange={(v) => go({ tab: v as string })} className="max-w-full overflow-x-auto">
          <TabsList aria-label={tabs.label}>
            {tabs.options.map((o) => (
              <TabsTrigger key={o.value} value={o.value} className="px-3">
                {o.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {status !== undefined && (
        <Tabs value={view.status} onValueChange={(v) => go({ status: v as string })}>
          <TabsList aria-label="Status">
            {STATUSES.map((s) => (
              <TabsTrigger key={s.value} value={s.value} className="px-3">
                {s.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {extra?.after?.(view.extra, (patch) => go({ extra: patch }))}
    </ListToolbar>
  );
}
