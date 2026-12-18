import type { ReactNode } from "react";

/** Wraps a skeleton: invisible for the first 200ms, one screen-reader line, bars hidden from readers. */
export function LoadingRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div aria-busy="true" className="skeleton-delay">
      <span className="sr-only">Loading {label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}
