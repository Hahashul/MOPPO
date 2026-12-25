"use client";

import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { listUrl } from "@/frontend/components/moppo/last-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { createOrderAction } from "@/backend/modules/production/actions";
import type { DraftLine } from "@/backend/modules/production/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { failMessage, NOT_SAVED, OptionRow, QtyInput, searchOrderable, type Option } from "./common";
import { LINK, qty } from "./format";

type Preview = { key: string; lines: DraftLine[]; error: string | null };

export function AddOrderForm() {
  const router = useRouter();
  const [item, setItem] = useState<Option | null>(null);
  const [quantity, setQuantity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  // One per intended new order, kept across retries so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const { leave, leaveDialog } = useLeaveGuard(pending, Boolean(item || quantity));
  const ready = item && Number(quantity) > 0;
  const key = ready ? `${item.id}|${quantity}` : null;

  // Live parts: the dry run of Create, 400 ms after the last change.
  useEffect(() => {
    if (!key || !item) return;
    let stale = false;
    const t = setTimeout(async () => {
      let next: Preview;
      try {
        const res = await createOrderAction({ requestId, outputItemId: item.id, quantity, dryRun: true });
        next = res.ok ? { key, lines: res.data.lines, error: null } : { key, lines: [], error: failMessage(res.error) };
      } catch {
        next = { key, lines: [], error: "Couldn't work out the parts. Check your connection and try again." };
      }
      if (!stale) setPreview(next);
    }, 400);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [key, item, quantity, requestId]);

  const calculating = key !== null && preview?.key !== key;
  const shown = key && preview ? preview : null;
  const parts = (shown?.lines ?? []).filter((l) => l.role === "CONSUME");

  const short = parts.filter((l) => Number(l.shortBy) > 0).length;

  function create() {
    if (sending.current) return;
    if (!item) return void setError("Choose what to make.");
    if (!ready) return void setError("Enter a quantity above 0.");
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await createOrderAction({ requestId, outputItemId: item.id, quantity });
        if (!res.ok) return void setError(failMessage(res.error));
        toast.success("Order created as a draft.");
        router.push(`/production/orders/${res.data.order!.id}`);
      } catch {
        setError(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  const itemError = error && !item ? error : undefined;
  const qtyError = error && item ? error : undefined;

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
    >
      <PageHeader title="Add order" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader>
            <CardTitle>Order</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <FormField label="Item made" required id="outputItemId" wide error={itemError}>
              <SearchCombobox<Option>
                id="outputItemId"
                value={item}
                onChange={(o) => {
                  setItem(o);
                  setError(null);
                }}
                search={searchOrderable}
                empty={(q) =>
                  q ? (
                    "No recipes match."
                  ) : (
                    <span>
                      No recipes yet.{" "}
                      <Link href="/production/recipes/new" className={LINK}>
                        Add a recipe first
                      </Link>
                    </span>
                  )
                }
                option={OptionRow}
                placeholder="Search item made"
                aria-invalid={Boolean(itemError) || undefined}
                autoFocus
                className="h-11 w-full sm:h-9"
              />
            </FormField>
            <FormField label="Quantity to make" required id="quantity" hint="The parts are worked out from this quantity." error={qtyError}>
              <QtyInput
                id="quantity"
                label="Quantity to make"
                unit={item?.unit}
                step={item?.wholeNumbers ? 1 : "any"}
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setError(null);
                }}
                invalid={Boolean(qtyError)}
              />
            </FormField>
          </CardContent>
        </Card>

        <Card className="lg:sticky lg:top-20 lg:self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Parts needed
              {calculating && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Working out the parts" />}
            </CardTitle>
          </CardHeader>
          <CardContent aria-live="polite">
            {shown?.error ? (
              <p className="text-sm text-destructive">{shown.error}</p>
            ) : parts.length ? (
              <div className={calculating ? "opacity-50" : undefined}>
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Part</TableHead>
                      <TableHead className="text-right">Needed</TableHead>
                      <TableHead className="text-right">On hand</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="tabular-nums">
                    {parts.map((l) => (
                      <TableRow key={l.lineNo} className="hover:bg-transparent">
                        <TableCell className="whitespace-normal">{l.itemName}</TableCell>
                        <TableCell className="text-right">
                          {qty(l.quantity)} {l.unitName}
                        </TableCell>
                        <TableCell className="text-right">
                          {l.onHand === undefined ? "—" : `${qty(l.onHand)} ${l.unitName}`}
                          {Number(l.shortBy) > 0 && <span className="block text-xs text-destructive">Short by {qty(l.shortBy!)}</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {short > 0 && (
                  <p className="mt-3 text-sm text-destructive">
                    {short === 1 ? "1 part is short." : `${short} parts are short.`} You can still create the order.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Choose the item and a quantity to see the parts.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => leave(listUrl("/production/orders"))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create order"}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}
