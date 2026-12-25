"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { createSupplierReturnAction } from "@/backend/modules/notes/actions";
import type { NoteError, SupplierReturnForm as Data } from "@/backend/modules/notes/schema";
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
import { NOT_SAVED } from "@/frontend/features/notes/labels";
import { useDryRun } from "@/frontend/features/payments/use-dry-run";

type Line = Data["lines"][number];

// The smaller of what can still be sent back and what is in stock.
const most = (l: Line) => (Number(l.onHand) < Number(l.leftOnBill) ? l.onHand : l.leftOnBill);

/** Send goods on a received bill back to the supplier. The service does every sum. */
export function SupplierReturnForm({ data }: { data: Data }) {
  const router = useRouter();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [date, setDate] = useState(data.maxDate);
  const [reason, setReason] = useState("");
  const [noteNo, setNoteNo] = useState("");
  const [noteDate, setNoteDate] = useState("");
  const [problem, setProblem] = useState<NoteError | null>(null);
  const [pending, startTransition] = useTransition();
  const { leaveDialog } = useLeaveGuard(pending, Object.values(typed).some(Boolean) || Boolean(reason || noteNo || noteDate));
  const sending = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const goods = data.lines.filter((l) => l.goods);
  const lines = goods.map((l) => ({ lineNo: l.lineNo, quantity: typed[l.lineNo] ?? "" })).filter((l) => l.quantity.trim());
  const request = { purchaseId: data.purchaseId, purchaseVersion: data.purchaseVersion, date, lines };
  const key = lines.length && date ? JSON.stringify(request) : null;
  const { result, checking } = useDryRun(key, () => createSupplierReturnAction({ ...request, dryRun: true }));
  const refusal = problem ?? (result && !result.ok ? (result.error as NoteError) : null);
  const preview = result?.ok ? result.preview : null;
  // Old figures stay, dimmed, while the next ones are checked.
  const [last, setLast] = useState(preview);
  if (preview && preview !== last) setLast(preview);
  const shown = preview ?? (checking ? last : null);

  // "lines.0.quantity" is about the first line sent.
  const wrong = /^lines\.(\d+)\./.exec(refusal?.field ?? "");
  const wrongLine = wrong ? lines[Number(wrong[1])]?.lineNo : undefined;
  const fields = ["date", "reason", "supplierNoteNo", "supplierNoteDate"];
  const fieldError = (name: string) => (refusal?.field === name ? refusal.message : undefined);
  const beside = refusal && wrongLine === undefined && !fields.includes(refusal.field ?? "") ? refusal.message : null;

  const change = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    setProblem(null);
    set(e.target.value);
  };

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
        const res = await createSupplierReturnAction({ ...request, reason, supplierNoteNo: noteNo, supplierNoteDate: noteDate, requestId });
        if (!res.ok) {
          if (res.error.code === "KEY_REUSED") setRequestId(crypto.randomUUID());
          return refuse(res.error.code === "RETRY" ? { ...res.error, message: NOT_SAVED } : (res.error as NoteError));
        }
        if (!res.data.note) return refuse({ code: "RETRY", message: NOT_SAVED });
        toast.success(`${res.data.note.number} saved.`);
        router.push(`/supplier-returns/${res.data.note.id}`);
      } catch {
        refuse({ code: "RETRY", message: NOT_SAVED });
      }
    });
  }

  const field = (id: string, label: string, value: string, set: (value: string) => void, props: React.ComponentProps<typeof Input>, required = false, hint?: string) => (
    <FormField label={label} required={required} id={id} hint={hint} error={fieldError(id)}>
      <Input id={id} value={value} onChange={change(set)} aria-invalid={Boolean(fieldError(id)) || undefined} className="h-9" {...props} />
    </FormField>
  );

  const dateField = (id: string, label: string, value: string, set: (value: string) => void, min: string, required = false) => (
    <FormField label={label} required={required} id={id} error={fieldError(id)}>
      <DateBox id={id} label={label} value={value} min={min} max={data.maxDate} onChange={(v) => change(set)({ target: { value: v } })} aria-invalid={Boolean(fieldError(id)) || undefined} className="h-9" />
    </FormField>
  );

  return (
    <form ref={form} onSubmit={save} className="space-y-6" noValidate>
      <RecordName name={data.number} />
      <PageHeader title="Return to supplier" caption={`${data.number} · ${data.supplierName} · Bill ${data.billNo}`} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-3">
                Items
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setProblem(null);
                    setTyped(Object.fromEntries(goods.filter((l) => Number(most(l)) > 0).map((l) => [l.lineNo, most(l)])));
                  }}
                >
                  Return everything
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">Goods missing after you received the bill? Enter them here too. Stock goes down the same way.</p>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Left on bill</TableHead>
                    <TableHead className="text-right">On hand</TableHead>
                    <TableHead className="text-right">Send back</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {goods.map((l) => {
                    const done = Number(l.leftOnBill) <= 0;
                    const mine = shown?.lines.find((p) => p.lineNo === l.lineNo);
                    return (
                      <TableRow key={l.lineNo} className={`hover:bg-transparent ${done ? "text-muted-foreground" : ""}`}>
                        <TableCell className="min-w-32 whitespace-normal">
                          {l.itemName}
                          <span className="block text-xs text-muted-foreground">
                            {formatMoney(l.unitPrice)} · GST {l.taxRate}%
                          </span>
                        </TableCell>
                        {done ? (
                          <TableCell colSpan={4} className="text-right">
                            All returned
                          </TableCell>
                        ) : (
                          <>
                            <TableCell className="text-right">
                              {l.leftOnBill} {l.unitName}
                            </TableCell>
                            <TableCell className="text-right">
                              {l.onHand} {l.unitName}
                            </TableCell>
                            <TableCell className="text-right">
                              <Input
                                aria-label={`Send back, ${l.itemName}`}
                                aria-invalid={wrongLine === l.lineNo || undefined}
                                aria-describedby={wrongLine === l.lineNo ? `line-${l.lineNo}-error` : undefined}
                                inputMode="decimal"
                                value={typed[l.lineNo] ?? ""}
                                onChange={change((value) => setTyped((t) => ({ ...t, [l.lineNo]: value })))}
                                className="ml-auto h-9 w-24 text-right tabular-nums"
                              />
                              {wrongLine === l.lineNo && (
                                <p id={`line-${l.lineNo}-error`} className="mt-1 max-w-40 text-xs whitespace-normal text-destructive">
                                  {refusal!.message}
                                </p>
                              )}
                            </TableCell>
                            <TableCell className="text-right">{mine ? formatMoney(mine.total) : "—"}</TableCell>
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
              {dateField("date", "Date", date, setDate, data.minDate, true)}
              <FormField label="Reason" required id="reason" error={fieldError("reason")} wide>
                <Textarea id="reason" rows={2} maxLength={200} value={reason} onChange={change(setReason)} aria-invalid={Boolean(fieldError("reason")) || undefined} />
              </FormField>
              {field("supplierNoteNo", "Supplier's credit note no.", noteNo, setNoteNo, { maxLength: 40, autoComplete: "off" }, false, "Add these later if it hasn't come.")}
              {dateField("supplierNoteDate", "Supplier's credit note date", noteDate, setNoteDate, data.billDate)}
            </CardContent>
          </Card>
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                This return
                {checking && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Checking" />}
              </CardTitle>
            </CardHeader>
            <CardContent aria-live="polite" className={checking ? "opacity-50" : undefined}>
              {shown ? (
                <dl className="space-y-2 text-sm tabular-nums">
                  <Row label="Taxable" value={formatMoney(shown.totals.subtotal)} />
                  {data.supplyType === "INTER" ? (
                    <Row label="IGST" value={formatMoney(shown.totals.igst)} />
                  ) : (
                    <>
                      <Row label="CGST" value={formatMoney(shown.totals.cgst)} />
                      <Row label="SGST" value={formatMoney(shown.totals.sgst)} />
                    </>
                  )}
                  {Number(shown.totals.roundOff) !== 0 && <Row label="Round-off" value={formatMoney(shown.totals.roundOff)} />}
                  <Row label="Total" value={formatMoney(shown.totals.total)} strong />
                  <div className="border-t pt-2">
                    <Row label="You owe" value={`${formatMoney(shown.dueBefore)} → ${formatMoney(shown.dueAfter)}`} />
                  </div>
                  {Number(shown.supplierCredit) > 0 && <Row label="Supplier credit" value={formatMoney(shown.supplierCredit)} />}
                  {shown.outOfStock.length > 0 && (
                    <Row label="Out of stock" value={shown.outOfStock.map((s) => `${s.quantity} ${s.unit}${shown.outOfStock.length > 1 ? ` ${s.itemName}` : ""}`).join(", ")} />
                  )}
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">Enter what you are sending back.</p>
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
        <Button type="button" variant="ghost" nativeButton={false} render={<Link href={`/purchases/${data.purchaseId}`} />}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || checking || !result?.ok}>
          {pending ? "Saving…" : "Save return"}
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
