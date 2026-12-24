import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "cn";
import { AlertTriangleIcon, BanIcon } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import { Card } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { TryAgain } from "./TryAgain";
import type { RecordColumn } from "@/frontend/components/moppo/record-table";

export type Detail = { label: string; value: ReactNode };

/** The totals of all filtered rows, above the table so paging never looks like a page total. */
export function SummaryStrip({ rows, items, note }: { rows: number; items: Detail[]; note?: string }) {
  return (
    <Card size="sm" className="mb-4 px-4">
      <p className="text-xs text-muted-foreground">{rows === 1 ? "Total" : `Total of all ${rows.toLocaleString("en-IN")} rows`}</p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap">
        {items.map((d) => (
          <div key={d.label}>
            <dt className="text-[13px] text-muted-foreground">{d.label}</dt>
            <dd className="text-sm tabular-nums">{d.value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </Card>
  );
}

type TableProps<R> = {
  columns: RecordColumn<R>[];
  rows: R[];
  getKey: (r: R) => string;
  /** A header row above the column names: "Output tax" over three columns. */
  groups?: { label: string; span: number }[];
  /** The totals row, last: cells by column key. */
  foot?: Record<string, ReactNode>;
  /** The print view: a plain light table with every row. */
  print?: boolean;
};

const cellValue = (v: ReactNode) => (v === null || v === undefined || v === "" ? <span className="text-muted-foreground">—</span> : v);

/** The report table where RecordTable is not enough: a two-level header (GST) and the print view. */
export function ReportTable<R>({ columns, rows, getKey, groups, foot, print }: TableProps<R>) {
  const head = print ? "border-b border-neutral-400 px-2 py-1 text-xs font-semibold" : "h-10 px-4 text-label font-medium text-muted-foreground";
  const body = print ? "border-b border-neutral-200 px-2 py-1 text-xs" : "px-4 text-sm";
  const stickyHead = (c: RecordColumn<R>) => !print && c.primary && "sticky left-0 z-20 border-r bg-card md:static md:border-r-0";
  const stickyCell = (c: RecordColumn<R>) => !print && c.primary && "sticky left-0 z-10 border-r bg-card font-medium md:static md:border-r-0 md:bg-transparent";
  const table = (
    <Table className={cn("border-collapse", print && "w-full")}>
      <TableHeader className={print ? "table-header-group" : undefined}>
        {groups && (
          <TableRow className="border-b hover:bg-transparent">
            {groups.map((g, i) => (
              <TableHead key={i} colSpan={g.span} className={cn(head, "h-8 text-center", g.label ? "border-l" : "", i === 0 && !print && "sticky left-0 z-20 bg-card md:static")}>
                {g.label}
              </TableHead>
            ))}
          </TableRow>
        )}
        <TableRow className="border-b hover:bg-transparent">
          {columns.map((c) => (
            <TableHead key={c.key} className={cn(head, c.align === "right" && "text-right", stickyHead(c), c.hideOnMobile && !print && "max-sm:hidden")}>
              {c.header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={getKey(r)} className={cn("h-12 border-b", print ? "h-auto break-inside-avoid" : "animate-[fade-in_160ms_backwards]")}>
            {columns.map((c) => (
              <TableCell key={c.key} className={cn(body, c.align === "right" && "text-right tabular-nums", stickyCell(c))}>
                {cellValue(c.cell(r))}
              </TableCell>
            ))}
          </TableRow>
        ))}
        {foot && (
          <TableRow className={cn("border-t font-semibold hover:bg-transparent", print ? "border-neutral-500" : "h-12")}>
            {columns.map((c) => (
              <TableCell key={c.key} className={cn(body, "font-semibold", c.align === "right" && "text-right tabular-nums", stickyCell(c))}>
                {foot[c.key] ?? ""}
              </TableCell>
            ))}
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
  return print ? table : <div className="overflow-x-auto rounded-lg border bg-card">{table}</div>;
}

/** A refused or failed report: a plain message and one way out. No database detail. */
export function ReportNotice({ code, backHref, backLabel }: { code: string; backHref: string; backLabel: string }) {
  const forbidden = code === "FORBIDDEN";
  const missing = code === "NOT_FOUND";
  return (
    <div className="rounded-lg border bg-card">
      <EmptyState
        icon={forbidden ? BanIcon : AlertTriangleIcon}
        title={forbidden ? "Not allowed for your role." : missing ? "This contact doesn't exist." : "Couldn't load this report."}
        action={
          forbidden || missing ? (
            <Button variant="outline" nativeButton={false} render={<Link href={backHref} />}>
              {backLabel}
            </Button>
          ) : (
            <TryAgain />
          )
        }
      />
    </div>
  );
}
