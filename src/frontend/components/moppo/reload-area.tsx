import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * Data that shows its skeleton while the page reloads it: any [data-reload] inside the nearest `group/data`.
 * The old content stays mounted underneath (invisible), so charts keep their size and Slide still runs.
 */
export function ReloadArea({ skeleton, className, children }: { skeleton: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] *:[grid-area:1/1]", className)}>
      <div className="min-w-0 group-has-data-reload/data:invisible">{children}</div>
      <div aria-hidden="true" data-reload-skeleton className="hidden min-w-0 group-has-data-reload/data:block">
        {skeleton}
      </div>
    </div>
  );
}
