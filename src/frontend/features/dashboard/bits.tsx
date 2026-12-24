"use client";

import NumberFlow from "@number-flow/react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Popover } from "@base-ui/react/popover";
import { Info } from "lucide-react";
import type { Point } from "@/backend/modules/dashboard/schema";
import { chartColor } from "@/frontend/features/reports/chart-colors";
import { figureParts, rupees, wholeRupees } from "./format";

const never = () => () => {};

/** True first, then false: a figure opened from inside the app starts at 0 and rolls up.
 *  After a refresh the real figure is already on the page, so it never shows a false 0. */
function useRollUp(wanted: boolean) {
  const hydrating = useSyncExternalStore(never, () => false, () => true);
  const [zero, setZero] = useState(wanted && !hydrating);
  useEffect(() => {
    if (!zero) return;
    const frame = requestAnimationFrame(() => setZero(false));
    return () => cancelAnimationFrame(frame);
  }, [zero]);
  return zero;
}

/** The big figure. Digits roll when it changes; readers get the card's sentence instead. */
export function Figure({ money, count, fromZero = false }: { money?: string; count?: number; fromZero?: boolean }) {
  const zero = useRollUp(fromZero);
  const parts = money === undefined ? { value: count ?? 0, suffix: "", digits: 0 } : figureParts(money);
  return (
    <p aria-hidden="true" title={money === undefined ? undefined : rupees(money)} className="h-9 text-[28px] leading-9 font-semibold tracking-[-0.01em] tabular-nums">
      <NumberFlow
        locales="en-IN"
        value={zero ? 0 : parts.value}
        suffix={parts.suffix}
        format={{ ...(money !== undefined && { style: "currency", currency: "INR" }), minimumFractionDigits: parts.digits, maximumFractionDigits: parts.digits }}
        transformTiming={ROLL}
      />
    </p>
  );
}

const ROLL = { duration: 600, easing: "cubic-bezier(0.16,1,0.3,1)" };

/** A chart's total in whole rupees, rolling like the card figures. */
export function Total({ amount, fromZero }: { amount: string; fromZero: boolean }) {
  const zero = useRollUp(fromZero);
  return (
    <span className="text-xl leading-7 font-semibold tabular-nums" title={rupees(amount)}>
      <NumberFlow locales="en-IN" value={zero ? 0 : Math.round(Number(amount))} format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} transformTiming={ROLL} />
    </span>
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
                className={`block h-2 w-full origin-left rounded-sm transition-transform duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] ${draw ? "motion-safe:animate-[grow_400ms_cubic-bezier(0.16,1,0.3,1)_backwards]" : ""}`}
                style={{ transform: `scaleX(${Math.max(Number(r.amount), 0) / max})`, background: chartColor("customers") }}
              />
            </span>
            <span className="text-right tabular-nums" title={rupees(r.amount)}>{wholeRupees(r.amount)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Parts of a whole with the total in the middle; each legend row opens its page. */
export function Donut({ total, rows, draw }: { total: string; rows: { key: string; name: string; amount: string; href: string }[]; draw: boolean }) {
  // Stock amber first, then blue, then round again.
  const colour = (i: number) => chartColor((["stock", "customers", "sales", "collected"] as const)[i % 4]);
  const sum = rows.reduce((a, r) => a + Math.max(Number(r.amount), 0), 0) || 1;
  const shares = rows.map((r) => (Math.max(Number(r.amount), 0) / sum) * 100);
  return (
    <div className="flex items-center gap-8">
      <div className="relative size-36 shrink-0">
        <svg viewBox="0 0 100 100" aria-hidden="true" className={`size-full -rotate-90 ${draw ? "motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500" : ""}`}>
          {rows.map((r, i) => (
            <circle key={r.key} cx="50" cy="50" r="43" fill="none" stroke={colour(i)} strokeWidth="12" pathLength="100"
              strokeDasharray={`${Math.max(shares[i] - (rows.length > 1 ? 0.8 : 0), 0)} 100`}
              strokeDashoffset={-shares.slice(0, i).reduce((a, b) => a + b, 0)} />
          ))}
        </svg>
        <p className="absolute inset-0 flex items-center justify-center text-base font-semibold tabular-nums" title={rupees(total)}>{wholeRupees(total)}</p>
      </div>
      <ul className="min-w-0 flex-1 space-y-1">
        {rows.map((r, i) => (
          <li key={r.key}>
            <Link href={r.href} className="flex items-center gap-2 rounded-md px-1 py-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
              <span aria-hidden="true" className="size-2.5 shrink-0 rounded-xs" style={{ background: colour(i) }} />
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <span className="tabular-nums" title={rupees(r.amount)}>{wholeRupees(r.amount)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
