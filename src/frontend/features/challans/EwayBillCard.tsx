"use client";

import { DateBox } from "@/frontend/components/moppo/date-box";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setEwayBillAction } from "@/backend/modules/challans/actions";
import type { EwayBill, EwayBillInput } from "@/backend/modules/challans/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { FormField } from "@/frontend/components/moppo/form-field";
import { failMessage, NOT_SAVED } from "@/frontend/features/sales/lookups";

type Props = { doc: EwayBillInput["doc"]; id: string; ewayBill: EwayBill; mayBeNeeded?: boolean };

/** The e-way bill number typed in from the government portal, on an invoice, note or challan. */
export function EwayBillCard({ doc, id, ewayBill, mayBeNeeded }: Props) {
  const router = useRouter();
  const [number, setNumber] = useState(ewayBill.number ?? "");
  const [date, setDate] = useState(ewayBill.date ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await setEwayBillAction({ doc, id, ewayBillNo: number, ewayBillDate: date });
        if (!res.ok) return setError(failMessage(res.error));
        toast.success("E-way bill number saved.");
        router.refresh();
      } catch {
        setError(NOT_SAVED);
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>E-way bill</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {mayBeNeeded && !ewayBill.number && <p className="text-sm font-medium">E-way bill may be needed.</p>}
          <FormField label="E-way bill number" optional id="ewayBillNo" hint="12 or 14 digits.">
            <Input id="ewayBillNo" inputMode="numeric" autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} className="h-11 tabular-nums sm:h-9" />
          </FormField>
          <FormField label="E-way bill date" optional id="ewayBillDate">
            <DateBox label="E-way bill date" id="ewayBillDate" value={date} onChange={(v) => setDate(v)} className="h-11 sm:h-9" />
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" variant="outline" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save e-way bill"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
