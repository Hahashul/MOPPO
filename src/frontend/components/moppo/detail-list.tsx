import type { ReactNode } from "react";

export type Detail = { label: string; value: ReactNode | null; wide?: boolean };

/** Read-only label/value pairs; an empty value shows a muted dash. */
export function DetailList({ items }: { items: Detail[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((d) => (
        <div key={d.label} className={d.wide ? "sm:col-span-2" : undefined}>
          <dt className="text-[13px] leading-[18px] text-muted-foreground">{d.label}</dt>
          <dd className="mt-1 text-sm break-words text-foreground">
            {d.value === null || d.value === "" ? <span className="text-muted-foreground">—</span> : d.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
