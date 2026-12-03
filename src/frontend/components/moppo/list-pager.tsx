import Link from "next/link";
import { Button } from "@/frontend/components/ui/button";

type Props = {
  basePath: string;
  /** Current filters, kept on every page link. Empty values are dropped. */
  params: Record<string, string>;
  page: number;
  pageCount: number;
};

export function ListPager({ basePath, params, page, pageCount }: Props) {
  if (pageCount <= 1) return null;

  function href(target: number) {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) query.set(k, v);
    query.set("page", String(target));
    return `${basePath}?${query.toString()}`;
  }

  return (
    <nav aria-label="Pages" className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">
        Page {page} of {pageCount}
      </span>
      <div className="flex gap-2">
        {page > 1 && (
          <Button variant="ghost" nativeButton={false} render={<Link href={href(page - 1)} />}>
            Previous
          </Button>
        )}
        {page < pageCount && (
          <Button variant="ghost" nativeButton={false} render={<Link href={href(page + 1)} />}>
            Next
          </Button>
        )}
      </div>
    </nav>
  );
}
