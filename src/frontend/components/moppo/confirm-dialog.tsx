"use client"

import { useRef, useState, type ReactNode, type RefObject } from "react"
import { cn } from "cn"
import { Button } from "@/frontend/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/frontend/components/ui/dialog"

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmLabel?: string
  pendingLabel?: string
  cancelLabel?: string
  pending?: boolean
  /** Red action for deletes; archive and other reversible actions use the default button. */
  destructive?: boolean
  onConfirm: () => void
  /** A refusal from the server, shown in the dialog so the user can read it before closing. */
  error?: ReactNode
  /** A milder alternative between Cancel and the confirm button, e.g. "Archive instead". */
  secondary?: { label: string; onClick: () => void }
  /** Between the description and the buttons: a preview table, a reason field. */
  children?: ReactNode
  confirmDisabled?: boolean
  /** Width override for dialogs with more in them. */
  className?: string
  /** A field to start in, instead of the safe button. */
  initialFocus?: RefObject<HTMLInputElement | null>
}

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  pendingLabel = "Working…",
  cancelLabel = "Cancel",
  pending = false,
  destructive = true,
  onConfirm,
  error,
  secondary,
  children,
  confirmDisabled = false,
  className,
  initialFocus,
}: ConfirmDialogProps) {
  // The safe button takes the initial focus, also when there are fields above it.
  const cancelButton = useRef<HTMLButtonElement>(null)
  // Keep the last text while the dialog animates closed: callers often clear what it names on close.
  const [shown, setShown] = useState({ title, description })
  if (open && (shown.title !== title || shown.description !== description)) {
    setShown({ title, description })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent initialFocus={initialFocus ?? cancelButton} className={cn("p-6", secondary ? "sm:max-w-[480px]" : "sm:max-w-[420px]", className)}>
        <DialogHeader>
          <DialogTitle>{shown.title}</DialogTitle>
          {shown.description ? <DialogDescription>{shown.description}</DialogDescription> : null}
        </DialogHeader>
        {children}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter className="-mx-6 -mb-6 px-6 py-4">
          <Button ref={cancelButton} variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {cancelLabel}
          </Button>
          {secondary ? (
            <Button variant="outline" onClick={secondary.onClick} disabled={pending}>
              {secondary.label}
            </Button>
          ) : null}
          <Button variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={pending || confirmDisabled}>
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export { ConfirmDialog }
