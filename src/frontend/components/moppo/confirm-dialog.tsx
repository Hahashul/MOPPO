"use client"

import { useState } from "react"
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
  error?: string | null
  /** A milder alternative between Cancel and the confirm button, e.g. "Archive instead". */
  secondary?: { label: string; onClick: () => void }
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
}: ConfirmDialogProps) {
  // Keep the last text while the dialog animates closed: callers often clear what it names on close.
  const [shown, setShown] = useState({ title, description })
  if (open && (shown.title !== title || shown.description !== description)) {
    setShown({ title, description })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={secondary ? "p-6 sm:max-w-[480px]" : "p-6 sm:max-w-[420px]"}>
        <DialogHeader>
          <DialogTitle>{shown.title}</DialogTitle>
          {shown.description ? <DialogDescription>{shown.description}</DialogDescription> : null}
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter className="-mx-6 -mb-6 px-6 py-4">
          {/* First in the footer, so it takes the initial focus. */}
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {cancelLabel}
          </Button>
          {secondary ? (
            <Button variant="outline" onClick={secondary.onClick} disabled={pending}>
              {secondary.label}
            </Button>
          ) : null}
          <Button variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={pending}>
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export { ConfirmDialog }
