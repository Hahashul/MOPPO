"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { searchComponentItemsAction, searchProducibleItemsAction } from "@/backend/modules/production/actions";
import type { ItemOption, OrderView } from "@/backend/modules/production/schema";
import { Badge } from "@/frontend/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/frontend/components/ui/input-group";

export const NOT_SAVED = "Couldn't save. Check your connection and try again.";
export const LINK = "text-primary underline-offset-4 hover:underline";

/** The service's own sentence, except for a dropped or busy connection. */
export const failMessage = (error: { code: string; message: string }) => (error.code === "RETRY" ? NOT_SAVED : error.message);

/** "2.500" → "2.5", "100.000" → "100": text only, no arithmetic. */
export const qty = (v: string) => (v.includes(".") ? v.replace(/\.?0+$/, "") : v);

export async function searchProducible(q: string, limit = 20) {
  const res = await searchProducibleItemsAction({ q, limit });
  return res.ok ? res.data : [];
}
/** Only items that already have an active recipe can be ordered. */
export async function searchOrderable(q: string) {
  return (await searchProducible(q, 50)).filter((i) => i.hasActiveRecipe);
}
export async function searchParts(q: string) {
  const res = await searchComponentItemsAction({ q });
  return res.ok ? res.data : [];
}
export type Option = ItemOption;

const CHIPS: Record<OrderView["status"], [label: string, tone: string]> = {
  DRAFT: ["Draft", "text-foreground"],
  COMPLETED: ["Completed", "text-success"],
  CANCELLED: ["Cancelled", "text-muted-foreground"],
};
export function StatusChip({ status }: { status: OrderView["status"] }) {
  const [label, tone] = CHIPS[status];
  return <Badge className={tone}>{label}</Badge>;
}

/** Orders | Recipes: two pages, so links rather than tabs. */
export function ProductionTabs() {
  const path = usePathname();
  const tab = (href: string, label: string) => {
    const on = path.startsWith(href);
    return (
      <Link
        href={href}
        aria-current={on ? "page" : undefined}
        className={`rounded-md px-3 py-1 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
      >
        {label}
      </Link>
    );
  };
  return (
    <nav aria-label="Production" className="inline-flex w-fit gap-1 rounded-lg bg-muted p-[3px]">
      {tab("/production/orders", "Orders")}
      {tab("/production/recipes", "Recipes")}
    </nav>
  );
}

/** A number box with the unit after the value. */
export function QtyInput({ label, unit, invalid, ...props }: React.ComponentProps<"input"> & { label: string; unit?: string; invalid?: boolean }) {
  return (
    <InputGroup className="h-11 md:h-9">
      <InputGroupInput
        aria-label={label}
        aria-invalid={invalid || undefined}
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        autoComplete="off"
        onWheel={(e) => e.currentTarget.blur()}
        className="px-2 tabular-nums"
        {...props}
      />
      {unit && (
        <InputGroupAddon align="inline-end" className="text-xs">
          {unit}
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

export const OptionRow = (o: Option): ReactNode => (
  <>
    <span className="min-w-0 flex-1 truncate">{o.name}</span>
    {o.sku && <span className="font-mono text-xs text-muted-foreground">{o.sku}</span>}
  </>
);
