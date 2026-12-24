import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "cn";

/** A link inside text or a table cell. Lifted above a row's stretched link, so it opens its own page. */
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      className={cn("relative z-10 inline-block rounded-sm py-0.5 text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", className)}
    />
  );
}
