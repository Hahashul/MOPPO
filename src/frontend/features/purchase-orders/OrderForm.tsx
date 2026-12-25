"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { savePurchaseOrderAction } from "@/backend/modules/purchase-orders/actions";
import type { OrderView, SaveOrderInput } from "@/backend/modules/purchase-orders/schema";
import type { DraftPreview, PurchaseError, SupplierOption } from "@/backend/modules/purchases/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { FormSection } from "@/frontend/components/moppo/form-layout";
import { listUrl } from "@/frontend/components/moppo/last-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { emptyLine, fieldErrors, isBlank, isComplete, lineInput, type DraftLine } from "@/frontend/features/purchases/draft";
import { LineEditor } from "@/frontend/features/purchases/LineEditor";
import { failMessage, NOT_SAVED, searchSuppliers } from "@/frontend/features/purchases/lookups";
import { SupplyTypeField } from "@/frontend/features/purchases/SupplyTypeField";
import { TotalsRows } from "@/frontend/features/purchases/Totals";
import { usePreview } from "@/frontend/features/sales/use-preview";

type Draft = {
  supplier: SupplierOption | null;
  orderDate: string;
  expectedDate: string;
  supplyType: "INTRA" | "INTER";
  note: string;
  lines: DraftLine[];
};

function toDraft(o: OrderView | null, today: string): Draft {
  if (!o) return { supplier: null, orderDate: today, expectedDate: "", supplyType: "INTRA", note: "", lines: [emptyLine("l0")] };
  const s = o.supplier;
  return {
    supplier: { id: s.id, name: s.name, gstin: s.gstin, stateCode: null, stateName: null },
    orderDate: o.orderDate,
    expectedDate: o.expectedDate ?? "",
    supplyType: o.supplyType,
    note: o.note ?? "",
    lines: o.lines.map((l) => ({
      key: `l${l.lineNo}`,
      // An order says nothing about stock; the service checks whole numbers on save.
      item: { id: l.itemId, name: l.itemName, unit: l.unitName, wholeNumbers: false, tracksStock: true },
      quantity: l.quantity,
      rate: l.rate,
      discountPercent: l.discountPercent,
      taxRate: l.taxRate,
      gstNotClaimable: l.gstNotClaimable,
    })),
  };
}

async function ask(input: SaveOrderInput) {
  const res = await savePurchaseOrderAction({ ...input, dryRun: true });
  return res.ok ? { ok: true as const, data: res.data.preview! } : res;
}

export function OrderForm({ order, today }: { order: OrderView | null; today: string }) {
  const router = useRouter();
  const [baseline] = useState(() => toDraft(order, today));
  const [draft, setDraft] = useState(baseline);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  useLeaveGuard(pending);
  // One per intended new order, kept across retries so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);

  const supplier = draft.supplier;
  const priced = draft.lines.filter(isComplete);
  const header = {
    supplierId: supplier?.id ?? "",
    orderDate: draft.orderDate,
    expectedDate: draft.expectedDate,
    supplyType: draft.supplyType,
    note: draft.note,
  };
  const { result, calculating, retry } = usePreview<SaveOrderInput, DraftPreview, PurchaseError>(
    ask,
    supplier && priced.length ? { ...header, lines: priced.map(lineInput) } : null,
    priced.map((l) => l.key)
  );
  const preview = result?.preview ?? null;
  const shown = { ...(result?.error && !calculating ? fieldErrors(result.error, result.sentKeys) : {}), ...errors };
  const totals = priced.length && preview?.lines.length ? preview.totals : null;
  const amounts = Object.fromEntries((preview?.lines ?? []).map((l, i) => [result!.sentKeys[i], l.lineTotal]));
  // The GSTINs decide the supply type when the service says so.
  const derived = preview?.supplyTypeDerived === true;
  const supplyType = derived ? preview.supplyType : draft.supplyType;

  function edit(patch: Partial<Draft>, ...cleared: string[]) {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !cleared.some((c) => key === c || key.startsWith(`${c}.`)))));
  }

  function save() {
    if (sending.current || stale) return;
    sending.current = true;
    const lines = draft.lines.filter((l) => !isBlank(l));
    startTransition(async () => {
      try {
        const self = order ? { id: order.id, version: order.version } : { requestId };
        const res = await savePurchaseOrderAction({ ...self, ...header, lines: lines.map(lineInput) });
        if (!res.ok) {
          if (res.error.code === "STALE") return setStale(true);
          toast.error(failMessage(res.error), { id: "order-form" });
          const found = fieldErrors(res.error, lines.map((l) => l.key));
          if (res.error.code !== "RETRY" && Object.keys(found).length > 0) setErrors(found);
          return;
        }
        toast.success("Purchase order saved.", { id: "order-form" });
        router.push(`/purchase-orders/${res.data.order!.id}`);
      } catch {
        toast.error(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  const back = order ? `/purchase-orders/${order.id}` : "/purchase-orders";

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {order && <RecordName name={order.number} />}
      <PageHeader title={order ? `Edit order ${order.number}` : "New purchase order"} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <FormSection title="Supplier and order">
            <FormField label="Supplier" required id="supplierId" wide error={shown.supplierId} hint={supplier ? (supplier.gstin ? `GSTIN ${supplier.gstin}` : "No GSTIN on file") : undefined}>
              <SearchCombobox<SupplierOption>
                id="supplierId"
                value={supplier}
                onChange={(s) => edit({ supplier: s }, "supplierId")}
                search={searchSuppliers}
                empty={(q) =>
                  q ? (
                    "No suppliers match."
                  ) : (
                    <span>
                      No suppliers yet.{" "}
                      <Link href="/contacts/new?type=SUPPLIER" target="_blank" className="text-primary underline-offset-4 hover:underline">
                        Add a supplier
                      </Link>
                    </span>
                  )
                }
                placeholder="Search suppliers"
                aria-invalid={Boolean(shown.supplierId) || undefined}
                autoFocus={!order}
                className="h-11 w-full sm:h-9"
              />
            </FormField>
            <FormField label="Order date" required id="orderDate" error={shown.orderDate}>
              <Input id="orderDate" type="date" value={draft.orderDate} onChange={(e) => edit({ orderDate: e.target.value }, "orderDate")} aria-invalid={Boolean(shown.orderDate) || undefined} className="h-11 sm:h-9" />
            </FormField>
            <FormField label="Expected date" optional id="expectedDate" error={shown.expectedDate} hint="When the goods should come.">
              <Input
                id="expectedDate"
                type="date"
                value={draft.expectedDate}
                min={draft.orderDate}
                onChange={(e) => edit({ expectedDate: e.target.value }, "expectedDate")}
                aria-invalid={Boolean(shown.expectedDate) || undefined}
                className="h-11 sm:h-9"
              />
            </FormField>
            <SupplyTypeField
              value={supplyType}
              onChange={(v) => edit({ supplyType: v }, "supplyType")}
              disabled={!supplier || !preview || derived}
              hint={!supplier ? "Choose a supplier first." : derived ? "Set from the GSTINs." : undefined}
              error={shown.supplyType}
            />
            <FormField label="Note" optional id="note" error={shown.note} wide hint="Printed on the order.">
              <Textarea id="note" rows={2} maxLength={500} value={draft.note} onChange={(e) => edit({ note: e.target.value }, "note")} />
            </FormField>
          </FormSection>

          <LineEditor
            lines={draft.lines}
            onChange={(lines, changed) => edit({ lines }, "lines", ...(changed ? [changed] : []))}
            amounts={priced.length ? amounts : {}}
            calculating={calculating}
            errors={shown}
            error={shown.lines}
            claimsInputTax={preview?.claimsInputTax ?? false}
          />
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Totals
                {calculating && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Working out the totals" />}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {result?.failed && !calculating ? (
                <div className="text-sm">
                  <p className="text-muted-foreground">Couldn&apos;t work out the totals.</p>
                  <Button type="button" variant="ghost" size="sm" onClick={retry}>
                    Try again
                  </Button>
                </div>
              ) : (
                <div className={calculating ? "opacity-50" : undefined} aria-live="polite">
                  <TotalsRows totals={totals} supplyType={supplyType} registration={preview?.registration ?? null} claimsInputTax={preview?.claimsInputTax ?? false} />
                </div>
              )}
              {!priced.length && <p className="text-xs text-muted-foreground">Totals appear once a supplier and a line with an item, quantity and rate are filled in.</p>}
            </CardContent>
          </Card>
        </div>
      </div>

      {stale && (
        <Alert role="alert">
          <AlertTitle>This order changed</AlertTitle>
          <AlertDescription>
            Someone else changed it while you were editing. Reload to see the changes. Your edits here will be lost.
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => window.location.reload()}>
              Reload order
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => (dirty ? setLeaving(true) : router.push(listUrl(back)))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || stale}>
          {pending ? "Saving…" : "Save order"}
        </Button>
      </div>

      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave without saving?"
        description="Your changes to this order will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Leave"
        onConfirm={() => router.push(listUrl(back))}
      />
    </form>
  );
}
