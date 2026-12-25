"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { createNoteAction } from "@/backend/modules/notes/actions";
import type { NoteError, NoteKindText, ReturnForm as Data } from "@/backend/modules/notes/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { Textarea } from "@/frontend/components/ui/textarea";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { formatMoney } from "@/frontend/features/items/format";
import { useDryRun } from "@/frontend/features/payments/use-dry-run";
import { KIND_LABEL, NOT_SAVED } from "./labels";

type Column = "good" | "damaged" | "amount";
type Typed = Partial<Record<Column, string>>;
type Line = Data["lines"][number];

const gone = (l: Line) => Number(l.leftQuantity) <= 0 && Number(l.leftAmount) <= 0;
// Display only: adds two service figures (good and damaged of one line) in whole paise.
const addPaise = (values: string[]) => (values.reduce((a, v) => a + Math.round(Number(v) * 100), 0) / 100).toFixed(2);

/** Return or correct an issued invoice: a credit note or a debit note. The service does every sum. */
export function ReturnForm({ data }: { data: Data }) {
  const router = useRouter();
  const noCredit = data.creditClosed ?? (data.nothingToCredit ? "Everything on this invoice is already credited." : null);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<NoteKindText>(noCredit ? "SALE_DEBIT" : "SALE_CREDIT");
  const [typed, setTyped] = useState<Record<number, Typed>>({});
  const [date, setDate] = useState(data.maxDate);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<NoteError | null>(null);
  const [pending, startTransition] = useTransition();
  const { leaveDialog } = useLeaveGuard(pending, Object.keys(typed).length > 0 || reason !== "");
  const sending = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const credit = kind === "SALE_CREDIT";
  const noGst = data.supplyType === "NONE";
  const lines = data.lines
    .map((l) => ({ lineNo: l.lineNo, ...typed[l.lineNo] }))
    .filter((l) => l.good?.trim() || l.damaged?.trim() || l.amount?.trim());
  const request = { saleId: data.saleId, saleVersion: data.saleVersion, kind, date, lines };
  const key = lines.length && date ? JSON.stringify(request) : null;
  const { result, checking } = useDryRun(key, () => createNoteAction({ ...request, dryRun: true }));
  const refusal = problem ?? (result && !result.ok ? (result.error as NoteError) : null);
  const preview = result?.ok ? result.preview : null;
  // Old figures stay, dimmed, while the next ones are checked.
  const [last, setLast] = useState(preview);
  if (preview && preview !== last) setLast(preview);
  const shown = preview ?? (checking ? last : null);

  // "lines.0.good" is about the first line sent.
  const wrong = /^lines\.(\d+)\.(good|damaged|amount)$/.exec(refusal?.field ?? "");
  const wrongBox = wrong && lines[Number(wrong[1])] ? `${wrong[2]}-${lines[Number(wrong[1])].lineNo}` : null;
  const fieldError = (name: string) => (refusal?.field === name ? refusal.message : undefined);
  const beside = refusal && !wrongBox && refusal.field !== "date" && refusal.field !== "reason" ? refusal.message : null;

  function set(lineNo: number, column: Column, value: string) {
    setProblem(null);
    setTyped((t) => ({ ...t, [lineNo]: { ...t[lineNo], [column]: value } }));
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current || !result?.ok) return;
    sending.current = true;
    setProblem(null);
    const refuse = (error: NoteError) => {
      sending.current = false;
      setProblem(error);
      // After the message is drawn, go to the first wrong box.
      setTimeout(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
    };
    startTransition(async () => {
      try {
        const res = await createNoteAction({ ...request, reason, requestId });
        if (!res.ok) {
          if (res.error.code === "KEY_REUSED") setRequestId(crypto.randomUUID());
          return refuse(res.error.code === "RETRY" ? { ...res.error, message: NOT_SAVED } : (res.error as NoteError));
        }
        if (!res.data.note) return refuse({ code: "RETRY", message: NOT_SAVED });
        toast.success(`${res.data.note.number} saved.`);
        router.push(`/notes/${res.data.note.id}`);
      } catch {
        refuse({ code: "RETRY", message: NOT_SAVED });
      }
    });
  }

  // A line takes pieces or an amount: filling one side closes the other.
  const box = (l: Line, column: Column, label: string) => {
    const t = typed[l.lineNo] ?? {};
    const other = column === "amount" ? Boolean(t.good?.trim() || t.damaged?.trim()) : Boolean(t.amount?.trim());
    const id = `${column}-${l.lineNo}`;
    return (
      <>
        <Input
          aria-label={`${label}, ${l.itemName}`}
          aria-invalid={wrongBox === id || undefined}
          aria-describedby={wrongBox === id ? `${id}-error` : undefined}
          inputMode="decimal"
          value={t[column] ?? ""}
          disabled={other}
          onChange={(e) => set(l.lineNo, column, e.target.value)}
          className="ml-auto h-9 w-24 text-right tabular-nums"
        />
        {wrongBox === id && (
          <p id={`${id}-error`} className="mt-1 max-w-40 text-xs whitespace-normal text-destructive">
            {refusal!.message}
          </p>
        )}
      </>
    );
  };
  const heading = (title: string, hint?: string) => (
    <TableHead className="text-right align-bottom">
      {title}
      {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
    </TableHead>
  );
  const choice = (value: NoteKindText, label: string, disabled: boolean) => (
    <label className={`flex items-center gap-2 text-sm ${disabled ? "text-muted-foreground" : ""}`}>
      <input
        type="radio"
        name="kind"
        className="size-4 accent-primary"
        checked={kind === value}
        disabled={disabled}
        onChange={() => {
          setKind(value);
          setTyped({});
          setProblem(null);
          setLast(null);
        }}
      />
      {label}
    </label>
  );

  return (
    <form ref={form} onSubmit={save} className="space-y-6" noValidate>
      <RecordName name={data.number} />
      <PageHeader title="Return or correct" caption={`${data.number} · ${data.buyerName}`} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>What happened?</CardTitle>
            </CardHeader>
            <CardContent>
              <fieldset className="space-y-2">
                <legend className="sr-only">What happened?</legend>
                {choice("SALE_CREDIT", "Goods came back, or we charged too much", Boolean(noCredit))}
                {noCredit && <p className="pl-6 text-xs text-muted-foreground">{noCredit}</p>}
                {choice("SALE_DEBIT", "We charged too little", false)}
              </fieldset>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-3">
                Items
                {credit && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setProblem(null);
                      setTyped(Object.fromEntries(data.lines.filter((l) => l.goods && Number(l.leftQuantity) > 0).map((l) => [l.lineNo, { good: l.leftQuantity }])));
                    }}
                  >
                    Return everything
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!credit && <p className="text-sm text-muted-foreground">Sent extra goods? Make a new invoice for them.</p>}
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="align-bottom">Item</TableHead>
                    {credit ? (
                      <>
                        {heading("Left")}
                        {heading("Good", "Back to stock")}
                        {heading("Damaged", "Not put back")}
                        {heading("No goods (₹)", "Price correction")}
                        {heading("Credit")}
                      </>
                    ) : (
                      <>
                        {heading(noGst ? "Add (₹)" : "Add, before GST (₹)")}
                        {heading("Amount")}
                      </>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {data.lines.map((l) => {
                    const mine = shown?.lines.filter((p) => p.lineNo === l.lineNo) ?? [];
                    const value = mine.length ? formatMoney(addPaise(mine.map((p) => p.total))) : "—";
                    const done = credit && gone(l);
                    const pieces = l.goods && Number(l.leftQuantity) > 0;
                    return (
                      <TableRow key={l.lineNo} className={`hover:bg-transparent ${done ? "text-muted-foreground" : ""}`}>
                        <TableCell className="min-w-32 whitespace-normal">
                          {l.itemName}
                          <span className="block text-xs text-muted-foreground">
                            {formatMoney(l.unitPrice)}
                            {!noGst && ` · GST ${l.taxRate}%`}
                          </span>
                        </TableCell>
                        {!credit ? (
                          <>
                            <TableCell className="text-right">{box(l, "amount", "Add")}</TableCell>
                            <TableCell className="text-right">{value}</TableCell>
                          </>
                        ) : done ? (
                          <TableCell colSpan={5} className="text-right">
                            All returned
                          </TableCell>
                        ) : (
                          <>
                            <TableCell className="text-right">{l.goods ? `${l.leftQuantity} ${l.unitName}` : "—"}</TableCell>
                            <TableCell className="text-right">{pieces && box(l, "good", "Good")}</TableCell>
                            <TableCell className="text-right">{pieces && box(l, "damaged", "Damaged")}</TableCell>
                            <TableCell className="text-right">{box(l, "amount", "No goods")}</TableCell>
                            <TableCell className="text-right">{value}</TableCell>
                          </>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField label="Date" required id="date" error={fieldError("date")}>
                <DateBox label="Date"
                  id="date"
                  min={data.minDate}
                  max={data.maxDate}
                  value={date}
                  onChange={(v) => {
                    setProblem(null);
                    setDate(v);
                  }}
                  aria-invalid={Boolean(fieldError("date")) || undefined}
                  className="h-9"
                />
              </FormField>
              <FormField label="Reason" required id="reason" hint="Shown on the note." error={fieldError("reason")} wide>
                <Textarea
                  id="reason"
                  rows={2}
                  maxLength={200}
                  value={reason}
                  onChange={(e) => {
                    setProblem(null);
                    setReason(e.target.value);
                  }}
                  aria-invalid={Boolean(fieldError("reason")) || undefined}
                />
              </FormField>
            </CardContent>
          </Card>
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                This {KIND_LABEL[kind].toLowerCase()}
                {checking && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />}
              </CardTitle>
            </CardHeader>
            <CardContent aria-live="polite" className={checking ? "opacity-50" : undefined}>
              {shown ? (
                <dl className="space-y-2 text-sm tabular-nums">
                  <Row label="Taxable" value={formatMoney(shown.totals.subtotal)} />
                  {data.supplyType === "INTER" && <Row label="IGST" value={formatMoney(shown.totals.igst)} />}
                  {data.supplyType === "INTRA" && (
                    <>
                      <Row label="CGST" value={formatMoney(shown.totals.cgst)} />
                      <Row label="SGST" value={formatMoney(shown.totals.sgst)} />
                    </>
                  )}
                  <Row label="Total" value={formatMoney(shown.totals.total)} strong />
                  <div className="border-t pt-2">
                    <Row label="Invoice due" value={`${formatMoney(shown.dueBefore)} → ${formatMoney(shown.dueAfter)}`} />
                  </div>
                  {Number(shown.customerCredit) > 0 && <Row label="Customer credit" value={formatMoney(shown.customerCredit)} />}
                  {shown.backToStock.length > 0 && (
                    <Row label="Back to stock" value={shown.backToStock.map((s) => `${s.quantity} ${s.unit}${shown.backToStock.length > 1 ? ` ${s.itemName}` : ""}`).join(", ")} />
                  )}
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">{credit ? "Enter what came back to see the credit." : "Enter what to add to see the debit note."}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {beside && (
        <Alert role="alert" variant="destructive">
          <AlertDescription>
            {beside}
            {refusal?.code === "STALE" && (
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => window.location.reload()}>
                Reload
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href={`/sales/${data.saleId}`} />}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || checking || !result?.ok}>
          {pending ? "Saving…" : `Save ${KIND_LABEL[kind].toLowerCase()}`}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-semibold" : ""}`}>
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
