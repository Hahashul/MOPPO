import type { ReactNode } from "react"

interface PageHeaderProps {
  title: string
  caption?: string
  action?: ReactNode
}

/** Title + one-line description on the left, actions top-aligned on the right. */
function PageHeader({ title, caption, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
        {caption ? <p className="max-w-[65ch] text-sm text-muted-foreground">{caption}</p> : null}
      </div>
      {action ? (
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row">{action}</div>
      ) : null}
    </header>
  )
}

export { PageHeader }
