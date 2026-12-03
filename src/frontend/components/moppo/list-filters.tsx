"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/frontend/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";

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
};

/** Search, one select filter and an Active/Archived status, all kept in the URL. */
export function ListFilters({ q, searchLabel, filter, status }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(q);
  const first = useRef(true);

  function go(next: { q?: string; filter?: string; status?: string }) {
    const params = new URLSearchParams();
    const nq = next.q ?? text;
    const nf = next.filter ?? filter?.value ?? "";
    const ns = next.status ?? status;
    if (nq) params.set("q", nq);
    if (filter && nf) params.set(filter.param, nf);
    if (ns && ns !== "active") params.set("status", ns);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  // Search as you type, after a short pause.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => go({ q: text }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <div className="flex flex-wrap gap-2">
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={searchLabel}
        aria-label={searchLabel}
        className="w-full sm:w-72"
      />
      {filter && (
        <Select
          value={filter.value || "all"}
          onValueChange={(v) => go({ filter: v === "all" ? "" : (v ?? "") })}
        >
          <SelectTrigger className="w-full sm:w-72" size="default" aria-label={filter.label}>
            <SelectValue placeholder={filter.allLabel} />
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
      <Select value={status} onValueChange={(v) => go({ status: v ?? "active" })}>
        <SelectTrigger className="w-full sm:w-72" size="default" aria-label="Filter by status">
          <SelectValue placeholder="Active" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="active">Active</SelectItem>
          <SelectItem value="archived">Archived</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
