"use client"

import type { ReactNode } from "react"
import Link from "next/link"
import { motion } from "motion/react"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/frontend/components/ui/table"
import { EmptyState } from "@/frontend/components/ui/moppo/empty-state"
import { Skeleton } from "@/frontend/components/ui/skeleton"

export interface DataTableColumn<T = Record<string, unknown>> {
  key: string
  header: ReactNode
  align?: "left" | "right" | "center"
  href?: string
  cell?: (row: T) => ReactNode
}

interface DataTableProps<T = Record<string, unknown>> {
  columns: DataTableColumn<T>[]
  data: T[]
  rowKey: string
  emptyState?: ReactNode
  isLoading?: boolean
  cellRenderers?: Record<string, (row: T) => ReactNode>
}

function cellValue<T>(column: DataTableColumn<T>, row: T, cellRenderers?: Record<string, (row: T) => ReactNode>): ReactNode {
  if (column.cell) return column.cell(row)
  if (cellRenderers?.[column.key]) return cellRenderers[column.key](row)
  const value = (row as Record<string, unknown>)[column.key]
  const content =
    value === undefined || value === null || value === ""
      ? "–"
      : String(value)
  if (column.href) {
    return (
      <Link href={column.href} className="font-medium hover:underline">
        {content}
      </Link>
    )
  }
  return <>{content}</>
}

function DataTable<T>({
  columns,
  data,
  rowKey,
  emptyState,
  isLoading = false,
  cellRenderers,
}: DataTableProps<T>) {
  if (isLoading) {
    return (
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/50">
            {columns.map((column) => (
              <TableHead key={column.key} className="px-4 py-3 text-xs font-medium uppercase text-muted-foreground">
                <Skeleton className="h-4 w-20" />
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            {columns.map((column) => (
              <TableCell key={column.key}>
                <Skeleton className="h-4 w-full" />
              </TableCell>
            ))}
          </TableRow>
        </TableBody>
      </Table>
    )
  }

  if (data.length === 0) {
    return <>{emptyState ?? <EmptyState title="Nothing here yet." />}</>
  }

  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/50">
          {columns.map((column) => (
            <TableHead key={column.key} className="px-4 py-3 text-xs font-medium uppercase text-muted-foreground">
              <div className={column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : undefined}>
                {column.header}
              </div>
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((row) => (
          <motion.tr
            key={String((row as Record<string, unknown>)[rowKey])}
            whileHover={{ backgroundColor: "var(--muted)" }}
            transition={{ duration: 0.12, ease: "easeOut" }}
          >
            {columns.map((column) => (
              <TableCell key={column.key} className="px-4 py-3">
                <div className={column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : undefined}>
                  {cellValue(column, row, cellRenderers)}
                </div>
              </TableCell>
            ))}
          </motion.tr>
        ))}
      </TableBody>
    </Table>
  )
}

export { DataTable }