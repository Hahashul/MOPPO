"use client";

import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { DateBox } from "@/frontend/components/moppo/date-box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { saveOpeningDuesAction } from "@/backend/modules/opening/actions";
import { MAX_ROWS } from "@/backend/modules/opening/schema";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { NOT_SAVED, searchContacts } from "@/frontend/features/payments/lookups";

type Direction = "RECEIVED" | "PAID";
type Contact = { id: string; name: string };
type Row = { key: number; contact: Contact | null; billNo: string; billDate: string; dueDate: string; amount: string };

const blank = (key: number, contact: Contact | null = null): Row => ({ key, contact, billNo: "", billDate: "", dueDate: "", amount: "" });
const SIDES: [Direction, string][] = [["RECEIVED", "They owe us"], ["PAID", "We owe them"]];

/** Bills that were unpaid on the day the company started on Moppo ERP. All filled rows save together or none do. */
export function OldBalanceEntry({ direction: first, contact }: { direction: Direction; contact: Contact | null }) {
  const router = useRouter();
  const [direction, setDirection] = useState(first);
  const [rows, setRows] = useState<Row[]>([blank(0, contact)]);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const nextKey = useRef(1);
  // One per new table, kept across retries so it is never saved twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  const edit = (key: number, change: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => Number(k) !== key)));
    setRequestId(crypto.randomUUID());
  };
  // A row with only its contact prefilled counts as blank.
  const filled = rows.filter((r) => r.billNo.trim() || r.billDate || r.amount.trim());
  const { leaveDialog } = useLeaveGuard(pending, filled.length > 0);

  function save() {
    if (sending.current || filled.length === 0) return;
    sending.current = true;
    setFormError(null);
    startTransition(async () => {
      const res = await saveOpeningDuesAction({
        requestId,
        direction,
        rows: filled.map((r) => ({ contactId: r.contact?.id ?? "", billNo: r.billNo, billDate: r.billDate, dueDate: r.dueDate, amount: r.amount })),
      }).catch(() => null);
      sending.current = false;
      if (!res) return setFormError(NOT_SAVED);
      if (!res.ok) {
        const byRow: Record<number, string> = {};
        for (const [i, message] of Object.entries(res.error.details ?? {})) {
          const row = filled[Number(i)];
          if (row) byRow[row.key] = message;
        }
        const at = /^rows\.(\d+)/.exec(res.error.field ?? "");
        const row = at && filled[Number(at[1])];
        if (row) byRow[row.key] ??= res.error.message;
        setErrors(byRow);
        if (Object.keys(byRow).length === 0) setFormError(res.error.message);
        return;
      }
      const n = res.data.rows.length;
      toast.success(`${n} old ${n === 1 ? "balance" : "balances"} saved.`);
      router.push(contact ? `/contacts/${contact.id}` : "/contacts");
    });
  }

  const box = (r: Row, field: "billNo" | "amount", label: string, props: React.ComponentProps<"input">) => (
    <FormField label={label} id={`${field}-${r.key}`}>
      <Input id={`${field}-${r.key}`} value={r[field]} onChange={(e) => edit(r.key, { [field]: e.target.value })} autoComplete="off" {...props} />
    </FormField>
  );

  const dateBox = (r: Row, field: "billDate" | "dueDate", label: string) => (
    <FormField label={label} id={`${field}-${r.key}`} optional={field === "dueDate"}>
      <DateBox id={`${field}-${r.key}`} label={label} value={r[field]} onChange={(v) => edit(r.key, { [field]: v })} />
    </FormField>
  );

  return (
    <div className="space-y-6">
      {leaveDialog}
      <PageHeader
        title="Old balances"
        caption="Unpaid bills from before you started on Moppo ERP. They don't change stock, sales or GST."
        action={
          <Button variant="outline" nativeButton={false} render={<Link href={contact ? `/contacts/${contact.id}` : "/contacts"} />}>
            Back
          </Button>
        }
      />
      <div className="flex gap-2" role="group" aria-label="Who owes">
        {SIDES.map(([d, label]) => (
          <Button
            key={d}
            variant={direction === d ? "default" : "outline"}
            aria-pressed={direction === d}
            disabled={contact !== null}
            onClick={() => {
              setDirection(d);
              setRows([blank(nextKey.current++)]);
              setErrors({});
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <ul className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.key} className="space-y-2 rounded-lg border bg-card p-4">
            <div className="grid items-end gap-3 md:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
              <FormField label={direction === "RECEIVED" ? "Customer" : "Supplier"} id={`contact-${r.key}`}>
                <SearchCombobox<Contact>
                  id={`contact-${r.key}`}
                  value={r.contact}
                  onChange={(c) => edit(r.key, { contact: c })}
                  search={searchContacts[direction]}
                  empty={() => "No contacts match."}
                  placeholder="Search"
                />
              </FormField>
              {box(r, "billNo", "Bill no.", { maxLength: 40 })}
              {dateBox(r, "billDate", "Bill date")}
              {dateBox(r, "dueDate", "Due date")}
              {box(r, "amount", "Amount still owed (₹)", { inputMode: "decimal", className: "text-right tabular-nums" })}
              <Button variant="ghost" size="icon" aria-label={`Remove row ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                <Trash2Icon />
              </Button>
            </div>
            {errors[r.key] && <p className="text-xs text-destructive">{errors[r.key]}</p>}
          </li>
        ))}
      </ul>
      <Button variant="outline" disabled={rows.length >= MAX_ROWS} onClick={() => setRows((rs) => [...rs, blank(nextKey.current++)])}>
        <PlusIcon /> Add row
      </Button>
      <div className="flex flex-col items-end gap-3 border-t pt-4">
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <Button onClick={save} disabled={pending || filled.length === 0}>
          {pending ? "Saving…" : "Save old balances"}
        </Button>
      </div>
    </div>
  );
}
