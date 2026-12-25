"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { listUrl } from "@/frontend/components/moppo/last-list";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { contactBalanceAction, listOpenDocumentsAction, recordPaymentAction } from "@/backend/modules/payments/actions";
import type { ContactBalance, OpenDocument, PaymentError } from "@/backend/modules/payments/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { Textarea } from "@/frontend/components/ui/textarea";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormSection } from "@/frontend/components/moppo/form-layout";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { formatMoney } from "@/frontend/features/items/format";
import { DIRECTION, MODE_LABELS, type ModeKey } from "./labels";
import { failMessage, NOT_SAVED, searchContacts } from "./lookups";
import { allocationsOf, SettleLines } from "./SettleLines";
import { useDryRun } from "./use-dry-run";
import { AccountField, useAccountPick } from "@/frontend/features/money/account-field";

type Contact = { id: string; name: string };

type Props = {
  direction: "RECEIVED" | "PAID";
  today: string;
  /** From a link on a contact, invoice or bill. */
  contact: Contact | null;
  /** The invoice or bill the link came from: its due is filled in once it loads. */
  documentId: string | null;
};

const CONTROL = "h-11 sm:h-9";
const OWN_FIELDS = ["amount", "paidOn", "mode", "accountId", "reference", "note", "contactId"];
type Loaded = { contactId: string; docs: OpenDocument[] | null; balance: ContactBalance | null };

/** Record money in or out, and say which invoices or bills it settles. The service does every sum. */
export function PaymentForm({ direction, today, contact: initialContact, documentId }: Props) {
  const router = useRouter();
  const d = DIRECTION[direction];
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [contact, setContact] = useState<Contact | null>(initialContact);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [mode, setMode] = useState<ModeKey>("CASH");
  const account = useAccountPick(mode);
  const { accountId } = account;
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [settle, setSettle] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<PaymentError | null>(null);
  const [touched, setTouched] = useState(false);
  const [pending, startTransition] = useTransition();
  const { leave, leaveDialog } = useLeaveGuard(pending, touched);
  const sending = useRef(false);
  const focusDoc = useRef(documentId);
  // The one pre-picked invoice whose Settle box still follows the Amount; cleared once the user edits that box.
  const follow = useRef<OpenDocument | null>(null);

  // The contact's open invoices or bills and balance, whenever the contact changes.
  const contactId = contact?.id ?? null;
  useEffect(() => {
    if (!contactId) return;
    let stale = false;
    (async () => {
      const [docs, balance] = await Promise.all([listOpenDocumentsAction({ direction, contactId }), contactBalanceAction(contactId)]);
      if (stale) return;
      const list = docs.ok ? docs.data.documents : null;
      setLoaded({ contactId, docs: list, balance: balance.ok ? balance.data : null });
      const first = list?.find((x) => x.documentId === focusDoc.current);
      focusDoc.current = null;
      follow.current = first ?? null;
      if (first) {
        setSettle({ [first.documentId]: first.due });
        setAmount((a) => a || first.due);
      }
    })().catch(() => !stale && setLoaded({ contactId, docs: null, balance: null }));
    return () => {
      stale = true;
    };
  }, [contactId, direction]);

  const docs = (loaded && loaded.contactId === contactId && loaded.docs) || [];
  // Without the list nothing can be settled, so nothing is saved: the money would all stay on account unnoticed.
  const failed = loaded?.contactId === contactId && loaded?.docs === null;
  const balance = loaded && loaded.contactId === contactId ? loaded.balance : null;
  const loading = Boolean(contactId) && loaded?.contactId !== contactId;
  const allocations = allocationsOf(settle);
  const ready = Boolean(contactId && amount.trim() && paidOn && !loading && !failed);
  const key = ready ? JSON.stringify([contactId, amount.trim(), paidOn, mode, accountId, allocations]) : null;
  const { result, checking } = useDryRun(key, () =>
    recordPaymentAction({ requestId, direction, contactId: contactId!, amount: amount.trim(), mode, accountId, paidOn, allocations, dryRun: true })
  );
  const refusal = problem ?? (result && !result.ok ? result.error : null);
  const preview = result?.ok ? result.preview : null;
  const afterById = Object.fromEntries((preview?.changes ?? []).map((c) => [c.documentId, c.dueAfter]));
  const fieldError = (name: string) => (refusal?.field === name ? refusal.message : undefined);
  const beside = refusal && !(refusal.field && OWN_FIELDS.includes(refusal.field)) ? refusal.message : null;

  function edit<T>(set: (v: T) => void) {
    return (v: T) => {
      setProblem(null);
      setTouched(true);
      set(v);
    };
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current || !contactId || !ready || !result?.ok) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const res = await recordPaymentAction({ requestId, direction, contactId, amount: amount.trim(), mode, accountId, reference, paidOn, note, allocations });
        if (!res.ok || !res.data.payment) {
          sending.current = false;
          if (!res.ok) {
            if (res.error.code === "KEY_REUSED") setRequestId(crypto.randomUUID());
            setProblem({ ...res.error, message: failMessage(res.error) });
          }
          return;
        }
        toast.success(`${res.data.payment.number} saved.`);
        router.push(`/payments/${res.data.payment.id}`);
      } catch {
        sending.current = false;
        setProblem({ code: "RETRY", message: NOT_SAVED });
      }
    });
  }

  const side = balance && (direction === "RECEIVED" ? balance.receivable : balance.payable);
  const contactHint = side && (
    <>
      {Number(side.due) > 0 ? `${d.due} ${formatMoney(side.due)} on ${side.openCount} open ${side.openCount === 1 ? d.doc : d.docs}` : `Nothing due on ${d.docs}`}
      {Number(side.onAccount) > 0 && ` · ${formatMoney(side.onAccount)} not yet matched`}
    </>
  );

  return (
    <form onSubmit={save} className="space-y-6" noValidate>
      <RecordName name={d.record} />
      <PageHeader title={d.record} caption={direction === "RECEIVED" ? "Money a customer paid you." : "Money you paid a supplier."} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <FormSection title="Payment">
            <FormField label={d.who} required id="contactId" error={fieldError("contactId")} hint={contactHint} wide>
              <SearchCombobox<Contact>
                id="contactId"
                value={contact}
                onChange={edit((c: Contact | null) => {
                  setContact(c);
                  setSettle({});
                })}
                search={searchContacts[direction]}
                empty={(q) => (q ? `No ${d.who.toLowerCase()}s match.` : `No ${d.who.toLowerCase()}s yet.`)}
                placeholder={`Search ${d.who.toLowerCase()}s`}
                autoFocus={!initialContact}
                className={`${CONTROL} w-full`}
              />
            </FormField>
            <FormField label="Amount" required id="amount" error={fieldError("amount")}>
              <Input
                id="amount"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  const v = e.target.value;
                  edit(setAmount)(v);
                  const f = follow.current;
                  if (f) setSettle({ [f.documentId]: Number(v) > Number(f.due) ? f.due : v });
                }}
                aria-invalid={Boolean(fieldError("amount")) || undefined}
                className={`${CONTROL} tabular-nums`}
              />
            </FormField>
            <FormField label="Date" required id="paidOn" error={fieldError("paidOn")}>
              <DateBox label="Payment date" id="paidOn" max={today} value={paidOn} onChange={edit(setPaidOn)} aria-invalid={Boolean(fieldError("paidOn")) || undefined} className={CONTROL} />
            </FormField>
            <FormField label="Mode" required id="mode" error={fieldError("mode")}>
              <Select value={mode} onValueChange={(v) => edit(setMode)(v as ModeKey)}>
                <SelectTrigger id="mode" className={`${CONTROL} w-full`} size="default">
                  <SelectValue>{(v: ModeKey) => MODE_LABELS[v]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(MODE_LABELS).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <AccountField id="accountId" label={direction === "RECEIVED" ? "Received in" : "Paid from"} account={account} error={fieldError("accountId")} className={CONTROL} />
            <FormField label="Reference" optional id="reference" error={fieldError("reference")} hint="Cheque number, UPI or bank ref.">
              <Input id="reference" maxLength={60} value={reference} onChange={(e) => edit(setReference)(e.target.value)} className={CONTROL} />
            </FormField>
            <FormField label="Note" optional id="note" error={fieldError("note")} wide>
              <Textarea id="note" rows={2} maxLength={500} value={note} onChange={(e) => edit(setNote)(e.target.value)} />
            </FormField>
          </FormSection>

          <Card>
            <CardHeader>
              <CardTitle>Settle {d.docs}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!contactId ? (
                <p className="text-sm text-muted-foreground">Choose a {d.who.toLowerCase()} to see their open {d.docs}.</p>
              ) : loading ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : failed ? (
                <p role="alert" className="text-sm text-destructive">Couldn&apos;t load the open {d.docs}. Check your connection and reload the page.</p>
              ) : docs.length === 0 ? (
                <p className="text-sm text-muted-foreground">No open {d.docs}. The whole amount stays on account.</p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">Oldest first. Leave a box empty to skip that {d.doc}. Whatever is left stays on account.</p>
                  <SettleLines docs={docs} values={settle} after={afterById} onChange={(id, v) => {
                      follow.current = null;
                      edit(setSettle)({ ...settle, [id]: v });
                    }} />
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                This {d.noun}
                {checking && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />}
              </CardTitle>
            </CardHeader>
            <CardContent aria-live="polite" className={checking ? "opacity-50" : undefined}>
              {preview ? (
                <dl className="space-y-2 text-sm tabular-nums">
                  <Row label="Amount" value={formatMoney(amount.trim())} />
                  <Row label="Settles" value={formatMoney(preview.allocated)} />
                  <Row label="Not yet matched" value={formatMoney(preview.onAccount)} strong />
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">Fill in who and how much to see what it settles.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {beside && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>{beside}</AlertDescription>
        </Alert>
      )}
      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => leave(listUrl("/payments" + (direction === "PAID" ? "?direction=PAID" : "")))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !ready || checking || !result?.ok}>
          {pending ? "Saving…" : `Save ${d.noun}`}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-medium" : undefined}>{value}</dd>
    </div>
  );
}
