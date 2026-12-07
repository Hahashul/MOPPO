import type { ComponentProps } from "react"
import { cn } from "cn"

// shadcn's Badge, outline variant only: the one the design uses (purchase status).
function Badge({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex h-5 w-fit shrink-0 items-center rounded-4xl border border-border px-2 text-xs font-medium whitespace-nowrap",
        className
      )}
      {...props}
    />
  )
}

export { Badge }
