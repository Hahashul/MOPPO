"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { cancelEntryAction, dayBookAction, recordEntryAction, saveAccountAction } from "@/backend/modules/money/actions";
import type { AccountView, Category, MoneyKind } from "@/backend/modules/money/schema";
import { Input } from "@/frontend/components/ui/input";
import { Switch } from "@/frontend/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { formatMoney } from "@/frontend/features/items/format";
import { useChange } from "@/frontend/features/payments/payment-dialogs";
import { useDryRun } from "@/frontend/features/payments/use-dry-run";
import { indiaToday } from "@/frontend/features/stock/format";
import { Choice } from "./account-field";

export const CATEGORY_LABELS: Record<Category, string> = {
  RENT: "Rent",
  WAGES: "Wages",
  ELECTRICITY: "Electricity",
  TRANSPORT: "Transport",
  BANK_CHARGES: "Bank charges",
  OWNER: "Owner's money",
  OTHER: "Other",
};
const BEFORE_OPENING = "Not counted, it is before the opening balance.";

// Only a preview while typing: the saved balances always come from the service.
const paise = (v: string) => Math.round(Number(v) * 100) || 0;

function Preview({ account, change, date }: { account: AccountView; change: number; date: string }) {
  const early = Boolean(account.openingDate && date < account.openingDate);
  const after = paise(account.balance) + (early ? 0 : change);
  return (
    <div className="text-sm">
      <p className="tabular-nums">
        {account.name} {formatMoney(account.balance)} → <span className={after < 0 ? "text-destructive" : undefined}>{formatMoney((after / 100).toFixed(2))}</span>
      </p>
      {after < 0 && change < 0 && <p className="text-destructive">{account.name} goes below zero. Check for a missing entry.</p>}
      {early && <p className="text-muted-foreground">{BEFORE_OPENING}</p>}
    </div>
  );
}

/** Money in or out, or a transfer between two accounts. Mount it to open it. */
export function EntryDialog({ accounts, transfer, accountId: chosen, onClose }: { accounts: AccountView[]; transfer: boolean; accountId: string; onClose: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [direction, setDirection] = useState<"OUT" | "IN">("OUT");
  const [accountId, setAccountId] = useState(accounts.some((a) => a.id === chosen) ? chosen : accounts[0].id);
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(indiaToday);
  const [category, setCategory] = useState<Category | "">("");
  const [note, setNote] = useState("");
  const { error, setError, pending, run } = useChange(onClose, transfer ? "Transfer saved." : "Saved.");
  const set = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setError(null);
  };
  const from = accounts.find((a) => a.id === accountId)!;
  const others = accounts.filter((a) => a.id !== accountId);
  const to = others.find((a) => a.id === toId) ?? others[0];
  const categories: Category[] = direction === "IN" ? ["OWNER", "OTHER"] : (Object.keys(CATEGORY_LABELS) as Category[]);
  const kind = transfer ? "TRANSFER" : direction;
  const ready = paise(amount) > 0 && date && (transfer ? Boolean(to) : Boolean(category) && (category !== "OTHER" || note.trim()));

  function save() {
    run(async () => {
      const res = await recordEntryAction({ requestId, kind, accountId, toAccountId: transfer ? to.id : undefined, amount: amount.trim(), date, category: transfer ? undefined : category || undefined, note });
      if (res.ok) for (const warning of res.data.warnings) toast.warning(warning);
      return res;
    });
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={transfer ? "Transfer" : "Money in or out"}
      cancelLabel="Close"
      confirmLabel="Save"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!ready}
      onConfirm={save}
      error={error}
      className="sm:max-w-[480px]"
    >
      <div className="max-h-[60vh] space-y-3 overflow-y-auto px-1">
        {!transfer && (
          <Tabs
            value={direction}
            onValueChange={(v) => {
              set(setDirection)(v as "IN" | "OUT");
              setCategory("");
            }}
          >
            <TabsList>
              <TabsTrigger value="OUT">Money out</TabsTrigger>
              <TabsTrigger value="IN">Money in</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <FormField label={transfer ? "From" : "Account"} required id="entry-account">
          <Choice id="entry-account" value={accountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} onChange={set(setAccountId)} />
        </FormField>
        {transfer && (
          <FormField label="To" required id="entry-to">
            <Choice id="entry-to" value={to?.id ?? ""} options={others.map((a) => ({ value: a.id, label: a.name }))} onChange={set(setToId)} />
          </FormField>
        )}
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Amount (₹)" required id="entry-amount">
            <Input id="entry-amount" inputMode="decimal" value={amount} onChange={(e) => set(setAmount)(e.target.value)} />
          </FormField>
          <FormField label="Date" required id="entry-date">
            <DateBox label="Date" id="entry-date" value={date} max={indiaToday()} onChange={(v) => set(setDate)(v)} />
          </FormField>
        </div>
        {!transfer && (
          <FormField label="Category" required id="entry-category">
            <Choice id="entry-category" value={category} options={categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))} onChange={(v) => set(setCategory)(v as Category)} />
          </FormField>
        )}
        <FormField label="Note" required={category === "OTHER"} optional={category !== "OTHER"} id="entry-note">
          <Textarea id="entry-note" rows={2} maxLength={500} value={note} onChange={(e) => set(setNote)(e.target.value)} />
        </FormField>
        <Preview account={from} change={(kind === "IN" ? 1 : -1) * paise(amount)} date={date} />
        {transfer && to && <Preview account={to} change={paise(amount)} date={date} />}
        {!transfer && (
          <p className="text-xs text-muted-foreground">
            Paying a supplier or getting paid by a customer? Use{" "}
            <Link href="/payments" className="text-primary underline-offset-4 hover:underline">Payments</Link>.
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Adds or edits an account, with its opening balance. Mount it to open it. */
export function AccountDialog({ account, accounts, onClose }: { account: AccountView | null; accounts: AccountView[]; onClose: () => void }) {
  const [kind, setKind] = useState<MoneyKind>(account?.kind ?? "CASH");
  const [name, setName] = useState(account?.name ?? "");
  const [openingBalance, setOpeningBalance] = useState(account?.openingBalance ?? "");
  const [openingDate, setOpeningDate] = useState(account?.openingDate ?? "");
  const [bankName, setBankName] = useState(account?.bankName ?? "");
  const [accountNumber, setAccountNumber] = useState(account?.accountNumber ?? "");
  const [ifsc, setIfsc] = useState(account?.ifsc ?? "");
  const [showOnInvoice, setShowOnInvoice] = useState(account?.showOnInvoice ?? false);
  const { error, setError, pending, run } = useChange(onClose, account ? "Account saved." : "Account added.");
  const set = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setError(null);
  };
  const bank = kind === "BANK";
  const printed = accounts.find((a) => a.showOnInvoice && a.id !== account?.id);
  // How many entries the chosen date would leave out of the balance.
  const { result } = useDryRun(account && openingDate ? openingDate : null, async () => {
    const res = await dayBookAction({ accountId: account!.id, to: dayBefore(openingDate), page: 1 });
    return res.ok ? { ok: true as const, data: { preview: res.data.total } } : res;
  });
  const dropped = result?.ok && openingDate ? result.preview : 0;

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={account ? `Edit ${account.name}` : "Add account"}
      cancelLabel="Close"
      confirmLabel="Save"
      pendingLabel="Saving…"
      destructive={false}
      pending={pending}
      confirmDisabled={!name.trim()}
      onConfirm={() =>
        run(() =>
          saveAccountAction({ id: account?.id, version: account?.version, name, kind, openingBalance: openingBalance.trim(), openingDate, bankName, accountNumber: accountNumber.trim(), ifsc, showOnInvoice: bank && showOnInvoice })
        )
      }
      error={error}
      className="sm:max-w-[480px]"
    >
      <div className="max-h-[60vh] space-y-3 overflow-y-auto px-1">
        {!account && (
          <Tabs value={kind} onValueChange={(v) => set(setKind)(v as MoneyKind)}>
            <TabsList>
              <TabsTrigger value="CASH">Cash</TabsTrigger>
              <TabsTrigger value="BANK">Bank</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <FormField label="Name" required id="account-name">
          <Input id="account-name" maxLength={60} value={name} onChange={(e) => set(setName)(e.target.value)} />
        </FormField>
        {bank && (
          <>
            <FormField label="Bank name" optional id="account-bank">
              <Input id="account-bank" maxLength={80} value={bankName} onChange={(e) => set(setBankName)(e.target.value)} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Account number" optional id="account-number">
                <Input id="account-number" maxLength={30} value={accountNumber} onChange={(e) => set(setAccountNumber)(e.target.value)} />
              </FormField>
              <FormField label="IFSC" optional id="account-ifsc">
                <Input id="account-ifsc" maxLength={11} value={ifsc} onChange={(e) => set(setIfsc)(e.target.value.toUpperCase())} />
              </FormField>
            </div>
            <label className="flex items-center justify-between gap-3 text-sm font-medium">
              Print on invoices
              <Switch checked={showOnInvoice} onCheckedChange={set(setShowOnInvoice)} aria-label="Print on invoices" />
            </label>
            {showOnInvoice && printed && <p className="text-sm text-muted-foreground">This replaces {printed.name} on your invoices.</p>}
          </>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Opening balance</legend>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Amount (₹)" id="opening-amount">
              <Input id="opening-amount" inputMode="decimal" value={openingBalance} onChange={(e) => set(setOpeningBalance)(e.target.value)} />
            </FormField>
            <FormField label="At the start of" id="opening-date">
              <DateBox label="At the start of" id="opening-date" value={openingDate} max={indiaToday()} onChange={(v) => set(setOpeningDate)(v)} />
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">
            Count what was there before that day&apos;s first entry.{bank && " Overdrawn? Type a minus, like -50000."}
          </p>
          {dropped > 0 && <p className="text-sm">{dropped === 1 ? "1 earlier entry" : `${dropped} earlier entries`} will stop counting.</p>}
        </fieldset>
      </div>
    </ConfirmDialog>
  );
}

export function CancelEntryDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const { error, pending, run } = useChange(onClose, "Entry cancelled.");
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title="Cancel this entry?"
      description="It stops counting in the balance. A transfer is taken back from both accounts."
      cancelLabel="Keep it"
      confirmLabel="Cancel entry"
      pendingLabel="Cancelling…"
      pending={pending}
      confirmDisabled={reason.trim().length < 3}
      onConfirm={() => run(() => cancelEntryAction({ id, reason }))}
      error={error}
      className="sm:max-w-[480px]"
    >
      <FormField label="Reason" required id="entry-cancel-reason" hint="Kept in the history.">
        <Textarea id="entry-cancel-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
    </ConfirmDialog>
  );
}
