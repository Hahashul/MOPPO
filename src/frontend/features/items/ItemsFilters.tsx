"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/frontend/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";

type Props = {
  q: string;
  kind: string;
  status: string;
  kinds: { id: string; name: string }[];
};

export function ItemsFilters({ q, kind, status, kinds }: Props) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const first = useRef(true);

  function go(next: { q?: string; kind?: string; status?: string }) {
    const nq = next.q ?? text;
    const nk = next.kind ?? kind;
    const ns = next.status ?? status;
    const params = new URLSearchParams();
    if (nq) params.set("q", nq);
    if (nk) params.set("kind", nk);
    if (ns && ns !== "active") params.set("status", ns);
    router.replace(params.toString() ? `/items?${params.toString()}` : "/items");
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
        placeholder="Search name, SKU, HSN"
        aria-label="Search items"
        className="w-full sm:w-72"
      />
      <Select
        value={kind || "all"}
        onValueChange={(v) => go({ kind: v === "all" ? "" : (v ?? "") })}
      >
        <SelectTrigger className="w-full sm:w-72" size="default" aria-label="Filter by item type">
          <SelectValue placeholder="All types" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All types</SelectItem>
          {kinds.map((k) => (
            <SelectItem key={k.id} value={k.id}>
              {k.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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
