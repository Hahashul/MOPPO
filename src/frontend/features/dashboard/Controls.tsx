"use client";

import { useState } from "react";
import type { Dashboard, DashboardQuery } from "@/backend/modules/dashboard/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { dateText } from "@/frontend/features/reports/format";

const RANGES = [["today", "Today"], ["month", "This month"], ["last-month", "Last month"], ["year", "This year"], ["custom", "Custom"]] as const;

function Segment({ on, ...props }: React.ComponentProps<typeof Button> & { on: boolean }) {
  return <Button size="sm" variant={on ? "secondary" : "ghost"} aria-pressed={on} {...props} />;
}

/** The Money/Work switch (owner) and the date picker. Both live in the address. */
export function Controls({ board, go }: { board: Dashboard; go: (change: DashboardQuery) => void }) {
  const [custom, setCustom] = useState(board.range.key === "custom");
  const { range, previous } = board;
  const span = (d: { from: string; to: string }) => (d.from === d.to ? dateText(d.from) : `${dateText(d.from)} to ${dateText(d.to)}`);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        {board.role === "OWNER" && (
          <div role="group" aria-label="View" className="flex gap-1 rounded-lg border p-0.5">
            <Segment on={board.view === "money"} onClick={() => go({ view: undefined })}>Money</Segment>
            <Segment on={board.view === "work"} onClick={() => go({ view: "work" })}>Work</Segment>
          </div>
        )}
        <div role="group" aria-label="Dates" className="flex gap-1 rounded-lg border p-0.5">
          {RANGES.map(([key, name]) => (
            <Segment
              key={key}
              on={custom ? key === "custom" : range.key === key}
              onClick={() => {
                setCustom(key === "custom");
                if (key !== "custom") go({ range: key, from: undefined, to: undefined });
              }}
            >
              {name}
            </Segment>
          ))}
        </div>
        {custom && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              go({ range: undefined, from: String(f.get("from")), to: String(f.get("to")) });
            }}
          >
            <Input type="date" name="from" aria-label="From" required defaultValue={range.from} className="w-40" />
            <Input type="date" name="to" aria-label="To" required defaultValue={range.to} className="w-40" />
            <Button type="submit" size="sm" variant="outline">Show</Button>
          </form>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{span(range)}, compared with {span(previous)}</p>
    </div>
  );
}
