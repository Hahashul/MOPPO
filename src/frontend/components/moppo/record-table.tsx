import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "cn";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/frontend/components/ui/table";

export type RecordColumn<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "left" | "right";
  /** The column that names the record: 500 weight, sticky on mobile, opens the row. */
  primary?: boolean;
  /** Hidden below 640px so phones keep the key columns. */
  hideOnMobile?: boolean;
};

type Props<T> = {
  columns: RecordColumn<T>[];
  rows: T[];
  getKey: (row: T) => string;
  /** Whole row links here (lists of records). */
  rowHref?: (row: T) => string | null;
  /** Whole row runs this (settings lists open their edit dialog). */
  onRowClick?: (row: T) => void;
  /** Last 48px column: the ⋯ row menu. */
  menu?: (row: T) => ReactNode;
  /** Shown inside the wrapper instead of the table when there are no rows. */
  empty?: ReactNode;
};

/** The one list pattern: contacts, items, custom fields, item types, units. */
export function RecordTable<T>({ columns, rows, getKey, rowHref, onRowClick, menu, empty }: Props<T>) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      {rows.length === 0 && empty ? (
        empty
      ) : (
        <Table className="border-collapse">
          <TableHeader>
            <TableRow className="border-b hover:bg-transparent">
              {columns.map((c) => (
                <TableHead
                  key={c.key}
                  className={cn(
                    "h-10 px-4 text-label font-medium text-muted-foreground",
                    c.align === "right" && "text-right",
                    c.primary && "sticky left-0 z-20 bg-card md:static",
                    c.hideOnMobile && "max-sm:hidden"
                  )}
                >
                  {c.header}
                </TableHead>
              ))}
              {menu && (
                <TableHead className="w-12 px-2">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={getKey(row)}
                className="group/row relative h-12 animate-[fade-in_160ms_backwards] border-b duration-120 hover:bg-muted focus-within:bg-muted"
              >
                {columns.map((c) => {
                  const content = c.cell(row);
                  const value =
                    content === null || content === undefined || content === "" ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      content
                    );
                  const stretch = "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset";
                  return (
                    <TableCell
                      key={c.key}
                      className={cn(
                        "px-4 text-sm",
                        c.align === "right" && "text-right tabular-nums",
                        c.primary
                          ? // Below md the name cell is sticky and needs its own background; it fades with the row.
                            // From md up it is transparent, so the row's hover shows through as one.
                            "sticky left-0 z-10 bg-card font-medium text-foreground transition-colors duration-120 max-md:group-hover/row:bg-muted max-md:group-focus-within/row:bg-muted md:static md:bg-transparent"
                          : "text-foreground",
                        c.hideOnMobile && "max-sm:hidden"
                      )}
                    >
                      {c.primary && rowHref && rowHref(row) ? (
                        <Link href={rowHref(row) as string} className={stretch}>
                          {value}
                        </Link>
                      ) : c.primary && onRowClick ? (
                        <button type="button" onClick={() => onRowClick(row)} className={cn("text-left", stretch)}>
                          {value}
                        </button>
                      ) : (
                        value
                      )}
                    </TableCell>
                  );
                })}
                {menu && <TableCell className="relative z-10 w-12 px-2 text-right">{menu(row)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

export function RecordTableSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <div className="rounded-lg border bg-card">
      <div className="h-10 border-b" />
      {Array.from({ length: 5 }, (_, r) => (
        <div key={r} className="flex h-12 items-center gap-6 border-b px-4 last:border-b-0">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}
