import { oldRateWarning } from "@/backend/lib/gst-rates";

/** Warns, once per rate, about 12% and 28% on a paper dated after they ended. */
export function OldRates({ lines, date }: { lines: { taxRate: string }[]; date: string }) {
  const warnings = [...new Set(lines.map((l) => oldRateWarning(l.taxRate, date)).filter(Boolean))];
  return warnings.map((w) => (
    <p key={w} role="status" className="-mt-3 text-sm text-muted-foreground">
      {w}
    </p>
  ));
}
