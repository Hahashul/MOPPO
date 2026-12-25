"use client";

import type { OpenDocument } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";

type Props = {
  docs: OpenDocument[];
  values: Record<string, string>;
  onChange: (documentId: string, amount: string) => void;
  /** The dry run's due-after for each document it touched, by id. */
  after?: Record<string, string>;
};

/** Open invoices or bills, oldest first, each with a box for how much of it this money settles. */
export function SettleLines({ docs, values, onChange, after }: Props) {
  return (
    <ul className="divide-y">
      {docs.map((d) => (
        <li key={d.documentId} className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-medium">
              {d.documentType === "OPENING" && "Old balance "}
              {d.number}
              {d.billNo && <span className="font-normal text-muted-foreground"> · Bill {d.billNo}</span>}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatDay(d.date)} · Total {formatMoney(d.total)} · Paid {formatMoney(d.paid)}
            </p>
            <p className="tabular-nums">
              Due <span className="font-medium">{formatMoney(d.due)}</span>
              {after?.[d.documentId] !== undefined && <span className="text-muted-foreground"> → {formatMoney(after[d.documentId])} left</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input
              aria-label={`Settle ${d.number}`}
              inputMode="decimal"
              placeholder="0.00"
              value={values[d.documentId] ?? ""}
              onChange={(e) => onChange(d.documentId, e.target.value)}
              className="h-11 w-32 tabular-nums sm:h-9"
            />
            <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => onChange(d.documentId, d.due)} aria-label={`Settle ${d.number} in full`}>
              Full
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The non-blank boxes as the allocation list the actions take. */
export const allocationsOf = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([documentId, amount]) => ({ documentId, amount: amount.trim() }))
    .filter((a) => a.amount !== "");
