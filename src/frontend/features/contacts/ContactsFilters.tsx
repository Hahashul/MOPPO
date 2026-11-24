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

type Props = { q: string; type: string; status: string };

export function ContactsFilters({ q, type, status }: Props) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const first = useRef(true);

  function go(next: { q?: string; type?: string; status?: string }) {
    const nq = next.q ?? text;
    const nt = next.type ?? type;
    const ns = next.status ?? status;
    const params = new URLSearchParams();
    if (nq) params.set("q", nq);
    if (nt) params.set("type", nt);
    if (ns && ns !== "active") params.set("status", ns);
    router.replace(params.toString() ? `/contacts?${params.toString()}` : "/contacts");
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
        placeholder="Search name, phone, email or code"
        className="w-full sm:w-72"
      />
      <Select value={type || "all"} onValueChange={(v) => go({ type: v === "all" ? "" : (v ?? "") })}>
        <SelectTrigger className="w-full sm:w-72" size="default">
          <SelectValue placeholder="All contacts" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All contacts</SelectItem>
          <SelectItem value="customer">Customers</SelectItem>
          <SelectItem value="supplier">Suppliers</SelectItem>
        </SelectContent>
      </Select>
      <Select value={status} onValueChange={(v) => go({ status: v ?? "active" })}>
        <SelectTrigger className="w-full sm:w-72" size="default">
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
