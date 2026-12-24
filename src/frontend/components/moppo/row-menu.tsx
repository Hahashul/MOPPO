"use client";

import { Fragment, useRef } from "react";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/frontend/components/ui/dropdown-menu";

export type RowMenuItem = {
  label: string;
  href?: string;
  onSelect?: () => void;
  /** Delete: red, after a separator. */
  destructive?: boolean;
  /** Set: the entry is off and says why. */
  disabledReason?: string | null;
};

/** The ⋯ menu in a RecordTable row. */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  // Run the chosen action after the menu has closed and handed focus back to
  // its trigger; a dialog opened earlier is hidden-while-focused (aria-hidden warning).
  const chosen = useRef<(() => void) | null>(null);
  return (
    <DropdownMenu
      onOpenChangeComplete={(open) => {
        if (open || !chosen.current) return;
        const run = chosen.current;
        chosen.current = null;
        setTimeout(run);
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            className="opacity-60 group-hover/row:opacity-100 group-focus-within/row:opacity-100 data-[popup-open]:opacity-100"
          />
        }
      >
        <MoreHorizontal className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={items.some((i) => i.disabledReason) ? "w-64" : "w-40"}>
        {items.map((item) => (
          <Fragment key={item.label}>
            {item.destructive && <DropdownMenuSeparator />}
            <DropdownMenuItem
              variant={item.destructive ? "destructive" : "default"}
              onClick={item.onSelect && (() => (chosen.current = item.onSelect!))}
              render={item.href ? <Link href={item.href} /> : undefined}
              disabled={Boolean(item.disabledReason)}
              className={item.disabledReason ? "flex-col items-start" : undefined}
            >
              {item.label}
              {item.disabledReason && <span className="text-xs">{item.disabledReason}</span>}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
