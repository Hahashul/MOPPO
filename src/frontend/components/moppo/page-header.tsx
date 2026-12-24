import type { ReactNode } from "react"

interface PageHeaderProps {
  title: ReactNode
  caption?: string
  action?: ReactNode
  /** Beside the title, e.g. a status chip. */
  badge?: ReactNode
}

/** Title + one-line description on the left, actions top-aligned on the right. */
function PageHeader({ title, caption, action, badge }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-foreground">{title}</h1>
          {badge}
        </div>
        {caption ? <p className="max-w-[65ch] text-sm text-muted-foreground">{caption}</p> : null}
      </div>
      {action ? (
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row">{action}</div>
      ) : null}
    </header>
  )
}

export { PageHeader }
