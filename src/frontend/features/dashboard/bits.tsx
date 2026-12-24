"use client";

import NumberFlow from "@number-flow/react";
import Link from "next/link";
import { Popover } from "@base-ui/react/popover";
import { Info } from "lucide-react";
import type { Point } from "@/backend/modules/dashboard/schema";
import { figureParts, rupees, wholeRupees } from "./format";

/** The big figure. Digits roll when it changes; readers get the card's sentence instead. */
export function Figure({ money, count }: { money?: string; count?: number }) {
  const parts = money === undefined ? { value: count ?? 0, suffix: "", digits: 0 } : figureParts(money);
  return (
    <p aria-hidden="true" title={money === undefined ? undefined : rupees(money)} className="h-9 text-[28px] leading-9 font-semibold tracking-[-0.01em] tabular-nums">
      <NumberFlow
        locales="en-IN"
        value={parts.value}
        suffix={parts.suffix}
        format={{ ...(money !== undefined && { style: "currency", currency: "INR" }), minimumFractionDigits: parts.digits, maximumFractionDigits: parts.digits }}
        transformTiming={{ duration: 600, easing: "cubic-bezier(0.16,1,0.3,1)" }}
      />
    </p>
  );
}

export function TrendLine({ points, colour, active, draw }: { points: Point[]; colour: string; active: number | null; draw: boolean }) {
  const values = points.map((p) => Number(p.value));
  const max = Math.max(...values, 1);
  const x = (i: number) => (points.length < 2 ? 50 : (i / (points.length - 1)) * 100);
  const y = (v: number) => 38 - (v / max) * 36;
  const dot = active != null && active < values.length;
  return (
    <div aria-hidden="true" className="relative mt-4 h-10">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className={`size-full ${draw ? "motion-safe:animate-[reveal_500ms_cubic-bezier(0.16,1,0.3,1)_backwards]" : ""}`}>
        <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={colour} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      {dot && <span className="absolute size-1.5 -translate-1/2 rounded-full" style={{ left: `${x(active)}%`, top: y(values[active]), background: colour }} />}
    </div>
  );
}

export function Hint({ terms }: { terms: [term: string, text: string][] }) {
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover aria-label={`What is ${terms.map(([term]) => term).join(" and ")}?`} className="relative z-10 rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Info className="size-3.5" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} className="z-50">
          <Popover.Popup className="max-w-60 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">
            {terms.map(([term, text]) => (
              <p key={term}>
                <span className="font-medium">{term}: </span>
                {text}
              </p>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Name, bar, amount; each row opens its page. */
export function BarRows({ rows, draw }: { rows: { key: string; name: string; amount: string; href: string }[]; draw: boolean }) {
  const max = Math.max(...rows.map((r) => Number(r.amount)), 1);
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={r.href} className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_6rem] items-center gap-3 rounded-md px-1 py-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <span className="truncate">{r.name}</span>
            <span aria-hidden="true">
              <span
                className={`block h-2 origin-left rounded-sm bg-[var(--chart-1)] ${draw ? "motion-safe:animate-[grow_400ms_cubic-bezier(0.16,1,0.3,1)_backwards]" : ""}`}
                style={{ width: `${(Number(r.amount) / max) * 100}%` }}
              />
            </span>
            <span className="text-right tabular-nums" title={rupees(r.amount)}>{wholeRupees(r.amount)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
