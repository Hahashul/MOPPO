import type { ReactNode } from "react"

interface PageHeaderProps {
  title: string
  caption?: string
  action?: ReactNode
}

function PageHeader({ title, caption, action }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
        {caption ? <p className="text-sm text-muted-foreground">{caption}</p> : null}
      </div>
      {action ? (
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">{action}</div>
      ) : null}
    </header>
  )
}

export { PageHeader }
