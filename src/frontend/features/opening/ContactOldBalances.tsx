"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cancelOpeningDueAction, updateOpeningDueAction } from "@/backend/modules/opening/actions";
import type { OpeningDueView, OpeningList } from "@/backend/modules/opening/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { formatMoney } from "@/frontend/features/items/format";
import { NOT_SAVED } from "@/frontend/features/payments/lookups";
import { dateText } from "@/frontend/features/reports/format";

type Open = { row: OpeningDueView; what: "change" | "cancel" } | null;

/** The contact's balances from before Moppo. `addHref` is absent for people who may not add them. */
export function ContactOldBalances({ list, addHref }: { list: OpeningList; addHref?: string }) {
  const [open, setOpen] = useState<Open>(null);
  if (list.total === 0 && !addHref) return null;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>Old balances</CardTitle>
        {addHref && (
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href={addHref} />}>
            Add old balances
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {list.total === 0 ? (
          <p className="text-sm text-muted-foreground">No bills from before you started on Moppo ERP.</p>
        ) : (
          <ul className="divide-y">
            {list.rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm first:pt-0 last:pb-0">
                <div className="space-y-1">
                  <p className="font-medium">
                    Bill {r.billNo}
                    <span className="font-normal text-muted-foreground"> · {r.direction === "RECEIVED" ? "they owe us" : "we owe them"}</span>
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {dateText(r.billDate)} · Due {dateText(r.dueDay)}
                    {r.overdue && <span className="text-destructive"> · Overdue</span>}
                    {r.status === "CANCELLED" && ` · Cancelled: ${r.cancelReason}`}
                  </p>
                </div>
                <div className="flex items-center gap-3 tabular-nums">
                  <p className="text-right">
                    {formatMoney(r.amount)}
                    {r.status === "ACTIVE" && <span className="block text-xs text-muted-foreground">{formatMoney(r.due)} due</span>}
                  </p>
                  {r.can.change && (
                    <Button variant="ghost" size="sm" onClick={() => setOpen({ row: r, what: "change" })} aria-label={`Edit old balance ${r.billNo}`}>
                      Edit
                    </Button>
                  )}
                  {r.can.cancel && (
                    <Button variant="ghost" size="sm" onClick={() => setOpen({ row: r, what: "cancel" })} aria-label={`Cancel old balance ${r.billNo}`}>
                      Cancel
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.total > list.rows.length && <p className="mt-3 text-xs text-muted-foreground">Showing {list.rows.length} of {list.total}.</p>}
      </CardContent>
      {open && <OldBalanceDialog {...open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function OldBalanceDialog({ row, what, onClose }: NonNullable<Open> & { onClose: () => void }) {
  const router = useRouter();
  const [values, setValues] = useState({ billNo: row.billNo, billDate: row.billDate, dueDate: row.dueDate ?? "", amount: row.amount });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const cancelling = what === "cancel";

  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      const key = { id: row.id, version: row.version };
      const res = await (cancelling ? cancelOpeningDueAction({ ...key, reason }) : updateOpeningDueAction({ ...key, ...values })).catch(() => null);
      sending.current = false;
      if (!res?.ok) return setError(!res || res.error.code === "RETRY" ? NOT_SAVED : res.error.message);
      toast.success(cancelling ? "Old balance cancelled." : "Saved.");
      onClose();
      router.refresh();
    });
  }

  const box = (field: keyof typeof values, label: string, props: React.ComponentProps<"input">) => (
    <FormField label={label} id={`old-${field}`}>
      <Input id={`old-${field}`} value={values[field]} onChange={(e) => setValues((v) => ({ ...v, [field]: e.target.value }))} {...props} />
    </FormField>
  );

  const dateBox = (field: "billDate" | "dueDate", label: string) => (
    <FormField label={label} id={`old-${field}`}>
      <DateBox id={`old-${field}`} label={label} value={values[field]} onChange={(v) => setValues((s) => ({ ...s, [field]: v }))} />
    </FormField>
  );

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !pending && onClose()}
      title={cancelling ? `Cancel old balance ${row.billNo}?` : `Edit old balance ${row.billNo}`}
      description={cancelling ? "It stops counting in what is owed. It stays listed as cancelled." : `${row.contactName}. You can change it while no payment is on it.`}
      cancelLabel={cancelling ? "Keep it" : "Close"}
      confirmLabel={cancelling ? "Cancel old balance" : "Save"}
      pendingLabel="Saving…"
      destructive={cancelling}
      pending={pending}
      confirmDisabled={cancelling && reason.trim().length < 3}
      onConfirm={confirm}
      error={error}
      className="sm:max-w-[480px]"
    >
      {cancelling ? (
        <FormField label="Reason" required id="old-reason">
          <Textarea id="old-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {box("billNo", "Bill no.", { maxLength: 40 })}
          {box("amount", "Amount (₹)", { inputMode: "decimal" })}
          {dateBox("billDate", "Bill date")}
          {dateBox("dueDate", "Due date")}
        </div>
      )}
    </ConfirmDialog>
  );
}
