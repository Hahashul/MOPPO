"use client";

import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { openingStockAction } from "@/backend/modules/stock/actions";
import type { StockList } from "@/backend/modules/stock/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListFilters, NoMatches } from "@/frontend/components/moppo/list-filters";
import { DEFAULT_SORT, listHref, type SortKey } from "@/frontend/components/moppo/list-sort";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";

type Row = StockList["rows"][number];
type Entry = { quantity: string; unitCost: string };

type Props = {
  list: StockList;
  filters: { q: string; sort: SortKey };
};

/** One quantity and cost per item with no opening line; all filled rows save together or none do. */
export function OpeningStock({ list, filters }: Props) {
  const router = useRouter();
  const { rows, total, page, pageCount } = list;
  const { q, sort } = filters;
  const params = { q, sort: sort === DEFAULT_SORT ? "" : sort };
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  // Blocks repeat clicks before the re-render disables the button: one request per Save.
  const sending = useRef(false);
  const { leaveDialog } = useLeaveGuard(saving, Object.values(entries).some((e) => e.quantity.trim() !== ""));

  const entry = (r: Row): Entry => entries[r.id] ?? { quantity: "", unitCost: r.costPrice };

  function edit(r: Row, change: Partial<Entry>) {
    setEntries((prev) => ({ ...prev, [r.id]: { ...entry(r), ...change } }));
    setRowErrors((prev) => {
      const next = { ...prev };
      delete next[r.id];
      return next;
    });
  }

  function save() {
    if (sending.current) return;
    sending.current = true;
    // Every typed row is sent, even ones hidden by the search or another page; blank rows are skipped.
    const sent = Object.entries(entries)
      .filter(([, e]) => e.quantity.trim() !== "")
      .map(([id, e]) => ({ id, ...e }));
    const payload = sent.map(({ id, quantity, unitCost }) => ({
      itemId: id,
      quantity,
      ...(unitCost.trim() ? { unitCost } : {}),
    }));
    setFormError(null);
    startSave(async () => {
      const res = await openingStockAction({ rows: payload }).catch(() => null);
      sending.current = false;
      if (!res) return setFormError("Not saved. Try again.");
      if (!res.ok) {
        // details: row index -> message (refusals); field "rows.<i>.<name>" (bad input).
        const byRow: Record<string, string> = {};
        for (const [i, message] of Object.entries(res.error.details ?? {})) {
          if (sent[Number(i)]) byRow[sent[Number(i)].id] = message;
        }
        const at = /^(?:rows\.)?(\d+)/.exec(res.error.field ?? "");
        if (at && sent[Number(at[1])] && !byRow[sent[Number(at[1])].id]) byRow[sent[Number(at[1])].id] = res.error.message;
        setRowErrors(byRow);
        // A refused row may be hidden by the search or page: then say it on the form.
        if (!rows.some((r) => byRow[r.id])) setFormError(res.error.message);
        return;
      }
      const saved = res.data.rows.length;
      setEntries({});
      setRowErrors({});
      toast.success(`Opening stock saved for ${saved} ${saved === 1 ? "item" : "items"}.`);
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
          {rowErrors[r.id] && (
            <span id={`opening-${r.id}-error`} className="block max-w-72 text-xs font-normal whitespace-normal text-destructive">
              {rowErrors[r.id]}
            </span>
          )}
        </>
      ),
    },
    { key: "kind", header: "Type", hideOnMobile: true, cell: (r) => r.kind.name },
    {
      key: "quantity",
      header: "Quantity",
      cell: (r) => (
        <span className="flex items-center gap-2">
          <Input
            inputMode="decimal"
            autoComplete="off"
            className="h-8 w-24 text-right tabular-nums"
            aria-label={`Quantity of ${r.name}`}
            aria-invalid={Boolean(rowErrors[r.id]) || undefined}
            aria-describedby={rowErrors[r.id] ? `opening-${r.id}-error` : undefined}
            value={entry(r).quantity}
            onChange={(e) => edit(r, { quantity: e.target.value })}
          />
          <span className="text-muted-foreground">{r.unit}</span>
        </span>
      ),
    },
    {
      key: "cost",
      header: "Cost per unit",
      cell: (r) => (
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">₹</span>
          <Input
            inputMode="decimal"
            autoComplete="off"
            className="h-8 w-28 text-right tabular-nums"
            aria-label={`Cost per unit of ${r.name}`}
            value={entry(r).unitCost}
            onChange={(e) => edit(r, { unitCost: e.target.value })}
          />
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {leaveDialog}
      <PageHeader
        title="Opening stock"
        caption="Rows left blank are skipped."
        action={
          <Button variant="outline" nativeButton={false} render={<Link href="/stock" />}>
            <ArrowLeft className="size-4" /> Back to Stock
          </Button>
        }
      />
      <div className="has-data-pending:[&_tbody]:opacity-50">
        <ListFilters q={q} searchLabel="Search name or SKU" sort={sort} count={`${total} ${total === 1 ? "item" : "items"}`} />
        <RecordTable
          columns={columns}
          rows={rows}
          getKey={(r) => r.id}
          empty={
            q ? (
              <NoMatches search={q} href={listHref("/stock/opening", { ...params, q: "" })} />
            ) : (
              <EmptyState
                icon={Warehouse}
                title="Every active stock item has opening stock."
                description="New stock items appear here until their opening stock is set."
                action={
                  <Button variant="outline" nativeButton={false} render={<Link href="/stock" />}>
                    Go to stock
                  </Button>
                }
              />
            )
          }
        />
      </div>
      <ListPager basePath="/stock/opening" params={params} page={page} pageCount={pageCount} />
      {rows.length > 0 && (
        <div className="flex flex-col items-end gap-3 border-t pt-4">
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save opening stock"}
          </Button>
        </div>
      )}
    </div>
  );
}
