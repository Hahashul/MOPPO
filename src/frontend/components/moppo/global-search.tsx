"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SearchIcon } from "lucide-react";
import { searchAction } from "@/backend/modules/search/actions";
import type { SearchGroup, SearchRow, SearchType } from "@/backend/modules/search/schema";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Combobox, ComboboxCollection, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from "@/frontend/components/ui/combobox";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/frontend/components/ui/dialog";
import { formatMoney } from "@/frontend/features/items/format";
import { billHref } from "@/frontend/features/purchases/PurchasesList";
import { formatDay } from "@/frontend/features/stock/format";

const GROUPS: Record<SearchType, { label: string; list: string; href: (r: SearchRow) => string }> = {
  contact: { label: "Contacts", list: "/contacts", href: (r) => `/contacts/${r.id}` },
  item: { label: "Items", list: "/items", href: (r) => `/items/${r.id}` },
  sale: { label: "Invoices", list: "/sales", href: (r) => `/sales/${r.id}` },
  purchase: { label: "Bills", list: "/purchases", href: (r) => billHref({ id: r.id, status: r.status as "DRAFT" }) },
  payment: { label: "Payments", list: "/payments", href: (r) => `/payments/${r.id}` },
};
const CHIPS: Record<string, string> = { DRAFT: "Draft", CANCELLED: "Cancelled" };

/** One option: a record, or the group's "See all" link. */
type Option = { key: string; href: string; row: SearchRow | null; label: string };
type Group = { label: string; items: Option[] };

function toGroups(found: SearchGroup[], q: string): Group[] {
  return found.map((g) => {
    const { label, list, href } = GROUPS[g.type];
    const items: Option[] = g.rows.map((row) => ({ key: `${g.type}-${row.id}`, href: href(row), row, label: row.title }));
    if (g.more) items.push({ key: `${g.type}-all`, href: `${list}?${new URLSearchParams({ q })}`, row: null, label: `See all ${label.toLowerCase()}` });
    return { label, items };
  });
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="px-3 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/** The dialog's inside. It is only mounted while open, so closing clears the text. */
function SearchPanel({ close }: { close: () => void }) {
  const [text, setText] = useState("");
  const [attempt, setAttempt] = useState(0);
  // The last answer, and what it was asked. groups null: the search failed.
  const [answer, setAnswer] = useState<{ q: string; attempt: number; groups: Group[] | null } | null>(null);
  const q = text.trim();
  const short = q.length < 2;
  const waiting = !short && (answer?.q !== q || answer.attempt !== attempt);

  useEffect(() => {
    if (q.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      const res = await searchAction(q).catch(() => null);
      if (!stale) setAnswer({ q, attempt, groups: res?.ok ? toGroups(res.data.groups, q) : null });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, attempt]);

  const groups = short ? [] : (answer?.groups ?? []);
  const failed = !short && !waiting && answer?.groups === null;

  return (
    <Combobox
      inline
      open
      autoHighlight
      items={groups}
      filter={null}
      value={null}
      itemToStringLabel={(o: Option) => o.label}
      inputValue={text}
      onInputValueChange={(v, details) => details.reason === "input-change" && setText(v)}
    >
      <ComboboxInput
        autoFocus
        showTrigger={false}
        maxLength={100}
        placeholder="Name or number"
        aria-label="Search"
        className="w-full"
        // The rows on screen are still the last search's: Enter must not open one of them.
        onKeyDownCapture={(e) => {
          if (e.key === "Enter" && waiting) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      />
      <div aria-live="polite">
        {short && <Note>Find a contact, item, invoice, bill or payment.</Note>}
        {waiting && !groups.length && <Note>Searching…</Note>}
        {!short && !waiting && answer?.groups?.length === 0 && <Note>Nothing found for &quot;{q}&quot;. Archived records are not searched.</Note>}
        {failed && (
          <div className="space-y-3 pb-3 text-center">
            <Note>Search didn&apos;t work. Check your connection and try again.</Note>
            <Button variant="outline" size="sm" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </Button>
          </div>
        )}
      </div>
      <ComboboxList className={`max-h-96 ${waiting ? "opacity-50" : ""}`}>
        {(group: Group) => (
          <ComboboxGroup key={group.label} items={group.items}>
            <ComboboxLabel>{group.label}</ComboboxLabel>
            <ComboboxCollection>
              {(o: Option) => (
                <ComboboxItem key={o.key} value={o} className="cursor-pointer gap-3 pr-2" render={<Link href={o.href} />} onClick={close}>
                  {o.row ? <Result row={o.row} /> : <span className="text-primary">{o.label} →</span>}
                </ComboboxItem>
              )}
            </ComboboxCollection>
          </ComboboxGroup>
        )}
      </ComboboxList>
    </Combobox>
  );
}

function Result({ row }: { row: SearchRow }) {
  const chip = row.status ? CHIPS[row.status] : undefined;
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{row.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{[row.detail, row.date && formatDay(row.date)].filter(Boolean).join(" · ")}</span>
      </span>
      {chip && <Badge className="text-muted-foreground">{chip}</Badge>}
      {row.amount !== null && <span className="shrink-0 text-right tabular-nums">{formatMoney(row.amount)}</span>}
    </>
  );
}

/** The top bar's search box: a button that looks like an input, and Ctrl+K / Cmd+K. */
export function GlobalSearch() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      e.preventDefault();
      // Not on top of another dialog.
      if (!document.querySelector('[role="dialog"], [role="alertdialog"]')) setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" className="h-9 w-64 justify-start gap-2 font-normal text-muted-foreground max-sm:w-9 max-sm:justify-center max-sm:px-0">
            <SearchIcon className="size-4" aria-hidden="true" />
            <span className="max-sm:sr-only">Search</span>
            <span className="ml-auto text-xs max-sm:hidden" aria-hidden="true">Ctrl K</span>
          </Button>
        }
      />
      <DialogContent showCloseButton={false} className="top-24 translate-y-0 gap-2 p-3 sm:max-w-xl">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <SearchPanel close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
