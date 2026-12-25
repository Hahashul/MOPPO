"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { getOnHandAction, stockCountAction } from "@/backend/modules/stock/actions";
import type { StockList } from "@/backend/modules/stock/schema";
import { Button } from "@/frontend/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/frontend/components/ui/dialog";
import { Input } from "@/frontend/components/ui/input";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters, NoMatches } from "@/frontend/components/moppo/list-filters";
import { DEFAULT_SORT, listHref, STOCK_SORTS, type StockSortKey } from "@/frontend/components/moppo/list-sort";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";

type Row = StockList["rows"][number];
/** `seen` is the figure the person was looking at when they typed; the service refuses the row if it moved. */
type Entry = { counted: string; seen: string; name: string; unit: string; wholeNumbers: boolean };

type Props = {
  list: StockList;
  kinds: { id: string; name: string }[];
  filters: { q: string; kind: string; sort: StockSortKey };
};

const MAX_ROWS = 100;

function problemWith(e: Entry) {
  const v = e.counted.trim();
  if (!v) return null;
  if (!/^\d+(\.\d{1,3})?$/.test(v)) return "Type a number, 0 or more.";
  if (e.wholeNumbers && !Number.isInteger(Number(v))) return `${e.unit} takes whole numbers only.`;
  return null;
}

/** Counted minus seen, to 3 places; zero means it matches. */
const gap = (e: Entry) => Math.round((Number(e.counted) - Number(e.seen)) * 1000) / 1000;
const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

function moveTo(box: HTMLInputElement, step: number) {
  const all = [...document.querySelectorAll<HTMLInputElement>("input[data-count]")];
  all[all.indexOf(box) + step]?.focus();
}

export function StockCount({ list, kinds, filters }: Props) {
  const router = useRouter();
  const { rows, total, page, pageCount } = list;
  const { q, kind, sort } = filters;
  const params = { q, kind, sort: sort === DEFAULT_SORT ? "" : sort };
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [saving, startSave] = useTransition();
  // One per count, kept across retries so it is never saved twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const sending = useRef(false);

  // Every typed row, also those hidden by the search or another page.
  const typed = Object.entries(entries).filter(([, e]) => e.counted.trim() !== "");
  const differ = typed.filter(([, e]) => !problemWith(e) && gap(e) !== 0);
  const matching = typed.length - differ.length;
  const { leaveDialog } = useLeaveGuard(saving, typed.length > 0);

  function type(r: Row, counted: string) {
    setEntries((prev) => ({
      ...prev,
      [r.id]: { counted, seen: prev[r.id]?.counted ? prev[r.id].seen : r.onHand, name: r.name, unit: r.unit, wholeNumbers: r.wholeNumbers },
    }));
    setFormError(null);
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[r.id];
      return next;
    });
  }

  function review() {
    const wrong = typed.find(([, e]) => problemWith(e));
    if (wrong) {
      // The row may be hidden: name the item.
      return setFormError(`${wrong[1].name}: ${problemWith(wrong[1])}`);
    }
    if (typed.length > MAX_ROWS) return setFormError(`Save up to ${MAX_ROWS} items at a time.`);
    setFormError(null);
    setReviewing(true);
  }

  function save() {
    if (sending.current) return;
    sending.current = true;
    const sent = typed.map(([itemId, e]) => ({ itemId, counted: e.counted.trim(), seen: e.seen }));
    startSave(async () => {
      const res = await stockCountAction({ rows: sent, note, requestId }).catch(() => null);
      if (!res?.ok) {
        const byRow: Record<string, string> = {};
        for (const [i, message] of Object.entries(res?.error.details ?? {})) {
          const id = sent[Number(i)]?.itemId;
          if (id) byRow[id] = message;
        }
        // Stock moved: show the new figure, so saving again keeps the number against it.
        if (res?.error.code === "STOCK_CHANGED") {
          const now = await getOnHandAction(Object.keys(byRow)).catch(() => null);
          if (now?.ok) {
            setEntries((prev) => {
              const next = { ...prev };
              for (const [id, onHand] of Object.entries(now.data)) if (next[id]) next[id] = { ...next[id], seen: onHand };
              return next;
            });
          }
        }
        sending.current = false;
        setReviewing(false);
        setRowErrors(byRow);
        // A refused row may be hidden by the search or page: then say it on the form.
        const hidden = Object.entries(byRow).find(([id]) => !rows.some((r) => r.id === id));
        if (hidden) setFormError(hidden[1]);
        else if (Object.keys(byRow).length === 0) setFormError(!res || res.error.code === "RETRY" ? "Not saved. Try again." : res.error.message);
        return;
      }
      sending.current = false;
      const { changed } = res.data;
      setEntries({});
      setRowErrors({});
      setNote("");
      setReviewing(false);
      setRequestId(crypto.randomUUID());
      toast.success(`Count saved. ${changed} ${changed === 1 ? "item" : "items"} changed.`);
      router.refresh();
    });
  }

  const columns: RecordColumn<Row>[] = [
    {
      key: "name",
      header: "Name",
      primary: true,
      cell: (r) => (
        <>
          <span className="block">{r.name}</span>
          <span className="block font-mono text-xs font-normal text-muted-foreground">{r.sku}</span>
          {(rowErrors[r.id] || (entries[r.id] && problemWith(entries[r.id]))) && (
            <span id={`count-${r.id}-error`} className="block max-w-72 text-xs font-normal whitespace-normal text-destructive">
              {rowErrors[r.id]?.replace(`${r.name}: `, "") ?? problemWith(entries[r.id])}
            </span>
          )}
        </>
      ),
    },
    {
      key: "onHand",
      header: "In Moppo ERP",
      align: "right",
      cell: (r) => `${entries[r.id]?.counted ? entries[r.id].seen : r.onHand} ${r.unit}`,
    },
    {
      key: "counted",
      header: "Counted",
      cell: (r) => {
        const bad = Boolean(rowErrors[r.id] || (entries[r.id] && problemWith(entries[r.id])));
        return (
          <span className="flex items-center gap-2">
            <Input
              data-count
              inputMode="decimal"
              autoComplete="off"
              className="h-8 w-24 text-right tabular-nums"
              aria-label={`Counted ${r.name}`}
              aria-invalid={bad || undefined}
              aria-describedby={bad ? `count-${r.id}-error` : undefined}
              value={entries[r.id]?.counted ?? ""}
              onChange={(e) => type(r, e.target.value)}
              onKeyDown={(e) => {
                const step = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                moveTo(e.currentTarget, step);
              }}
            />
            <span className="text-muted-foreground">{r.unit}</span>
          </span>
        );
      },
    },
    {
      key: "difference",
      header: "Difference",
      align: "right",
      cell: (r) => {
        const e = entries[r.id];
        if (!e?.counted.trim() || problemWith(e)) return null;
        return <span className="tabular-nums">{gap(e) === 0 ? "Matches" : signed(gap(e))}</span>;
      },
    },
  ];

  const nothing = differ.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock count"
        caption="Type what is on the shelf. Rows left blank are skipped."
        action={
          <Button variant="outline" nativeButton={false} render={<Link href="/stock" />}>
            <ArrowLeft className="size-4" /> Back to Stock
          </Button>
        }
      />
      <div className="has-data-pending:[&_tbody]:opacity-50">
        <ListFilters
          q={q}
          searchLabel="Search name or SKU"
          filter={{ param: "kind", value: kind, label: "Filter by item type", allLabel: "All types", options: kinds.map((k) => ({ value: k.id, label: k.name })) }}
          sort={sort}
          sorts={STOCK_SORTS}
          count={`${total} ${total === 1 ? "item" : "items"}`}
        />
        <RecordTable
          columns={columns}
          rows={rows}
          getKey={(r) => r.id}
          empty={
            q ? (
              <NoMatches search={q} href={listHref("/stock/count", { ...params, q: "" })} />
            ) : kind ? (
              <EmptyState
                icon={Warehouse}
                title="No items match these filters."
                action={
                  <Button variant="outline" nativeButton={false} render={<Link href="/stock/count" />}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState icon={Warehouse} title="No stock items yet." description="Items whose type tracks stock appear here." />
            )
          }
        />
      </div>
      <ListPager basePath="/stock/count" params={params} page={page} pageCount={pageCount} />
      <div className="sticky bottom-0 z-10 space-y-2 border-t bg-background py-3">
        {formError && (
          <p role="alert" className="text-right text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="flex items-center justify-end gap-4">
          <p className="mr-auto text-sm tabular-nums" aria-live="polite">
            {typed.length} counted, {differ.length} {differ.length === 1 ? "differs" : "differ"}
          </p>
          <Input aria-label="Note" placeholder="Note (optional)" maxLength={200} className="max-w-80" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button onClick={review} disabled={typed.length === 0}>
            Review and save
          </Button>
        </div>
      </div>

      <Dialog open={reviewing} onOpenChange={(o) => !o && !saving && setReviewing(false)}>
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>Review count</DialogTitle>
          </DialogHeader>
          {nothing ? (
            <p className="text-sm">Everything matches. Nothing to change.</p>
          ) : (
            <>
              <ul className="max-h-80 space-y-1 overflow-y-auto text-sm tabular-nums">
                {differ.map(([id, e]) => (
                  <li key={id} className="flex justify-between gap-4">
                    <span>{e.name}</span>
                    <span>
                      {e.seen} → {e.counted.trim()} {e.unit}
                    </span>
                  </li>
                ))}
              </ul>
              {matching > 0 && (
                <p className="text-sm text-muted-foreground">
                  {matching} {matching === 1 ? "item matches" : "items match"} and won&apos;t change.
                </p>
              )}
            </>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => setReviewing(false)}>
              {nothing ? "Close" : "Keep counting"}
            </Button>
            {!nothing && (
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save count"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {leaveDialog}
    </div>
  );
}
