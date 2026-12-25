"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { discardSaleDraftAction, getSaleAction, issueInvoiceAction } from "@/backend/modules/sales/actions";
import type { OverLimit } from "@/backend/modules/sales/schema";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Switch } from "@/frontend/components/ui/switch";
import { AccountField, useAccountPick } from "@/frontend/features/money/account-field";
import { MODE_LABELS, type ModeKey } from "@/frontend/features/payments/labels";
import { formatMoney } from "@/frontend/features/items/format";
import { indiaToday } from "@/frontend/features/stock/format";
import { failMessage, NOT_SAVED } from "./lookups";

type DiscardProps = {
  id: string;
  /** The version on screen; a list row doesn't carry one, so it is read on confirm. */
  version?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscarded: () => void;
};

export function DiscardDialog({ id, version, open, onOpenChange, onDiscarded }: DiscardProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function discard() {
    setError(null);
    startTransition(async () => {
      try {
        let current = version;
        if (current === undefined) {
          const sale = await getSaleAction(id);
          if (!sale.ok) return setError(failMessage(sale.error));
          current = sale.data.version;
        }
        const res = await discardSaleDraftAction({ id, version: current });
        if (!res.ok) return setError(failMessage(res.error));
        onOpenChange(false);
        toast.success("Draft discarded.");
        onDiscarded();
      } catch {
        setError(NOT_SAVED);
      }
    });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => {
        setError(null);
        onOpenChange(o);
      }}
      title="Discard this draft?"
      description="It stays in the list as Cancelled. It never got a number and changed no stock."
      cancelLabel="Keep draft"
      confirmLabel="Discard draft"
      pendingLabel="Discarding…"
      pending={pending}
      error={error}
      onConfirm={discard}
    />
  );
}

type IssueProps = { id: string; version: number; total: string; creditLimit: OverLimit | null; open: boolean; onOpenChange: (open: boolean) => void };

/** Asks once, then issues: the invoice gets its number and the stock goes out. */
export function IssueDialog({ id, version, total, creditLimit, open, onOpenChange }: IssueProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const [paidNow, setPaidNow] = useState(false);
  const [amount, setAmount] = useState(total);
  const [mode, setMode] = useState<ModeKey>("CASH");
  const account = useAccountPick(mode);
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(indiaToday);
  // The service refused over the credit limit and this person may continue anyway.
  const [overLimit, setOverLimit] = useState(false);
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);

  function issue() {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    setFieldError(null);
    startTransition(async () => {
      try {
        const payment = paidNow ? { amount: amount.trim(), mode, accountId: account.accountId, reference: reference.trim() || undefined, paidOn: paidOn || undefined } : undefined;
        const res = await issueInvoiceAction({ id, version, payment, overLimit });
        if (!res.ok) {
          setOverLimit(res.error.code === "CREDIT_LIMIT" && res.error.details?.canOverride === "yes");
          if (res.error.field?.startsWith("payment.")) setFieldError({ field: res.error.field, message: failMessage(res.error) });
          else setError(failMessage(res.error));
          // A shortage or a stale version: the page then shows the current state.
          if (res.error.code === "INSUFFICIENT_STOCK" || res.error.code === "STALE") router.refresh();
          return;
        }
        onOpenChange(false);
        toast.success(paidNow ? `Invoice ${res.data.sale.number} issued and paid.` : `Invoice ${res.data.sale.number} issued.`);
        router.refresh();
      } catch {
        setError(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => {
        setError(null);
        setFieldError(null);
        setOverLimit(false);
        onOpenChange(o);
      }}
      title="Issue this invoice?"
      description="It gets its number and the stock goes out. After this, changes need a reason."
      cancelLabel="Not yet"
      confirmLabel={overLimit ? "Issue anyway" : paidNow ? "Issue and take payment" : "Issue invoice"}
      destructive={false}
      pendingLabel="Issuing…"
      pending={pending}
      error={error}
      onConfirm={issue}
    >
      <div className="space-y-3">
        {creditLimit && !paidNow && !error && (
          <p className="text-sm text-destructive">
            This takes the customer {formatMoney(creditLimit.over)} over their credit limit of {formatMoney(creditLimit.limit)}.
          </p>
        )}
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
          Paid now
          <Switch
            checked={paidNow}
            onCheckedChange={(v) => {
              setPaidNow(v);
              setFieldError(null);
              if (v) setAmount(total);
            }}
            aria-label="Paid now"
          />
        </label>
        {paidNow && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="paid-amount" className="text-sm font-medium">
                Amount received <span className="font-normal text-muted-foreground">(invoice total {formatMoney(total)})</span>
              </label>
              <Input id="paid-amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setFieldError(null); }} aria-invalid={fieldError?.field === "payment.amount" || undefined} className="h-11 sm:h-9" />
              {fieldError?.field === "payment.amount" && <p role="alert" className="text-sm text-destructive">{fieldError.message}</p>}
            </div>
            <div className="space-y-1">
              <label htmlFor="paid-on" className="text-sm font-medium">Payment date</label>
              <DateBox label="Payment date" id="paid-on" value={paidOn} max={indiaToday()} onChange={(v) => { setPaidOn(v); setFieldError(null); }} aria-invalid={fieldError?.field === "payment.paidOn" || undefined} className="h-11 sm:h-9" />
              {fieldError?.field === "payment.paidOn" && <p role="alert" className="text-sm text-destructive">{fieldError.message}</p>}
            </div>
            <div className="space-y-1">
              <label htmlFor="paid-mode" className="text-sm font-medium">How was it paid</label>
              <Select value={mode} onValueChange={(v) => { setMode(v as ModeKey); setFieldError(null); }}>
                <SelectTrigger id="paid-mode" className="h-11 w-full sm:h-9" size="default">
                  <SelectValue>{(v: ModeKey) => MODE_LABELS[v]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(MODE_LABELS) as ModeKey[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {MODE_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldError?.field === "payment.mode" && <p role="alert" className="text-sm text-destructive">{fieldError.message}</p>}
            </div>
            <AccountField id="paid-account" label="Received in" account={account} className="h-11 sm:h-9" />
            <div className="space-y-1">
              <label htmlFor="paid-reference" className="text-sm font-medium">Reference <span className="font-normal text-muted-foreground">(optional)</span></label>
              <Input id="paid-reference" value={reference} onChange={(e) => setReference(e.target.value)} className="h-11 sm:h-9" />
            </div>
          </div>
        )}
      </div>
    </ConfirmDialog>
  );
}
