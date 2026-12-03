"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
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

export type ListFilterOption = { value: string; label: string };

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
  /** e.g. "2 contacts" */
  count: string;
};

const STATUSES = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

/** Search, one select filter and Active · Archived · All, all kept in the URL. */
export function ListFilters({ q, searchLabel, filter, status, count }: Props) {
  const router = useRouter();
  const pathname = usePathname();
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

  function go(next: { q?: string; filter?: string; status?: string }) {
    const params = new URLSearchParams();
    const nq = next.q ?? text;
    const nf = next.filter ?? filter?.value ?? "";
    const ns = next.status ?? status;
    if (nq) params.set("q", nq);
    if (filter && nf) params.set(filter.param, nf);
    if (ns !== "active") params.set("status", ns);
    const query = params.toString();
    setPushed(nq);
    router.replace(query ? `${pathname}?${query}` : pathname);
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
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={searchLabel}
          aria-label={searchLabel}
          className="h-9 pl-9"
        />
      </div>
      {filter && (
        <Select value={filter.value || "all"} onValueChange={(v) => go({ filter: v === "all" ? "" : (v ?? "") })}>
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
      <Tabs value={status} onValueChange={(v) => go({ status: v as string })}>
        <TabsList aria-label="Status">
          {STATUSES.map((s) => (
            <TabsTrigger key={s.value} value={s.value} className="px-3">
              {s.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="ml-auto flex items-center gap-3">
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setText("");
              setPushed("");
              router.replace(pathname);
            }}
          >
            Clear filters
          </Button>
        )}
        <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {count}
        </span>
      </div>
    </div>
  );
}
