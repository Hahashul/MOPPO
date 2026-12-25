"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { useState } from "react";
import type { Dashboard, DashboardQuery, RangeKey } from "@/backend/modules/dashboard/schema";
import { ReloadArea } from "@/frontend/components/moppo/reload-area";
import { Button } from "@/frontend/components/ui/button";
import { Skeleton } from "@/frontend/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { dateText } from "@/frontend/features/reports/format";

const RANGES = [["today", "Today"], ["month", "This month"], ["last-month", "Last month"], ["year", "This year"], ["custom", "Custom"]] as const;

/** The Money/Work switch (owner) and the date picker. Both live in the address. */
export function Controls({ board, chosen, go, refused }: { refused: boolean; board: Dashboard; chosen: { view: Dashboard["view"]; range: RangeKey }; go: (change: DashboardQuery) => void }) {
  const [custom, setCustom] = useState(board.range.key === "custom");
  const { range, previous } = board;
  const span = (d: { from: string; to: string }) => (d.from === d.to ? dateText(d.from) : `${dateText(d.from)} to ${dateText(d.to)}`);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        {board.role === "OWNER" && (
          <Tabs value={chosen.view} onValueChange={(v) => go({ view: v === "work" ? "work" : undefined })}>
            <TabsList aria-label="View">
              <TabsTrigger value="money" className="px-3">Money</TabsTrigger>
              <TabsTrigger value="work" className="px-3">Work</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <Tabs
          value={custom ? "custom" : chosen.range}
          onValueChange={(key: RangeKey) => {
            setCustom(key === "custom");
            // Custom only opens the date boxes.
            if (key !== "custom") go({ range: key, from: undefined, to: undefined });
          }}
        >
          <TabsList aria-label="Dates">
            {RANGES.map(([key, name]) => (
              <TabsTrigger key={key} value={key} className="px-3">{name}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {custom && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              go({ range: undefined, from: String(f.get("from")), to: String(f.get("to")) });
            }}
          >
            <DateBox label="From" name="from" aria-label="From" required defaultValue={range.from} className="w-40" />
            <DateBox label="To" name="to" aria-label="To" required defaultValue={range.to} className="w-40" />
            <Button type="submit" size="sm" variant="outline">Show</Button>
          </form>
        )}
      </div>
      <ReloadArea skeleton={<Skeleton className="h-4 w-80" />}>
        {refused && (
          <p role="alert" className="mb-1 text-sm text-destructive">
            That date range isn&apos;t valid, so this shows This month. Use real dates, From on or before To, at most two years apart.
          </p>
        )}
        <p className="text-xs text-muted-foreground">{span(range)}, compared with {span(previous)}</p>
      </ReloadArea>
    </div>
  );
}
