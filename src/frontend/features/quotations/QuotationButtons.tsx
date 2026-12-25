"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { makeInvoiceFromQuotationAction, setQuotationStatusAction } from "@/backend/modules/quotations/actions";
import type { QuotationStatus, QuotationView } from "@/backend/modules/quotations/schema";
import { Button } from "@/frontend/components/ui/button";
import { failMessage, NOT_SAVED } from "@/frontend/features/sales/lookups";

const MARKS: [status: QuotationStatus, label: string][] = [
  ["SENT", "Mark sent"],
  ["ACCEPTED", "Mark accepted"],
  ["LOST", "Mark lost"],
];

/** The quotation view's header actions. */
export function QuotationButtons({ quotation }: { quotation: Pick<QuotationView, "id" | "version" | "status" | "can"> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { id, version, status, can } = quotation;

  function run(write: () => Promise<void>) {
    startTransition(async () => {
      try {
        await write();
      } catch {
        toast.error(NOT_SAVED);
      }
    });
  }

  const mark = (next: QuotationStatus) =>
    run(async () => {
      const res = await setQuotationStatusAction({ id, version, status: next });
      if (!res.ok) toast.error(failMessage(res.error));
      router.refresh();
    });

  const makeInvoice = () =>
    run(async () => {
      const res = await makeInvoiceFromQuotationAction({ id, version });
      if (!res.ok) {
        toast.error(failMessage(res.error));
        return router.refresh();
      }
      toast.success("Draft invoice made. Check it, then issue it.");
      router.push(`/sales/${res.data.saleId}`);
    });

  return (
    <>
      {can.setStatus &&
        MARKS.filter(([next]) => next !== status).map(([next, label]) => (
          <Button key={next} variant="outline" disabled={pending} onClick={() => mark(next)}>
            {label}
          </Button>
        ))}
      {can.edit && (
        <Button variant="outline" nativeButton={false} render={<Link href={`/quotations/${id}/edit`} />}>
          Edit
        </Button>
      )}
      <Button variant="outline" nativeButton={false} render={<Link href={`/quotations/${id}/print`} />}>
        Print
      </Button>
      {can.makeInvoice && (
        <Button disabled={pending} onClick={makeInvoice}>
          Make invoice
        </Button>
      )}
    </>
  );
}
