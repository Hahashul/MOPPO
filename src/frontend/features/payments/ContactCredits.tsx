"use client";

import Link from "next/link";
import { useState } from "react";
import type { Credit, Direction } from "@/backend/modules/payments/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { RefundDialog, SetOffDialog, UseCreditDialog } from "./credit-dialogs";

type Props = {
  contactId: string;
  credits: (Credit & { side: Direction })[];
  /** Owner or admin: may refund and set off. */
  canManage: boolean;
  /** A customer and supplier who owes us and is owed by us. */
  canSetOff: boolean;
};

/** A contact's unused credit, with what can be done with it, and set-off. */
export function ContactCredits({ contactId, credits, canManage, canSetOff }: Props) {
  const [open, setOpen] = useState<{ action: "use" | "refund"; credit: Credit & { side: Direction } } | { action: "setoff" } | null>(null);
  const close = () => setOpen(null);
  const setOff = canManage && canSetOff;
  if (credits.length === 0 && !setOff) return null;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle>Unused credit</CardTitle>
        {setOff && (
          <Button variant="outline" size="sm" onClick={() => setOpen({ action: "setoff" })}>
            Set off
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {credits.length === 0 ? (
          <p className="text-sm text-muted-foreground">No unused credit.</p>
        ) : (
          <ul className="divide-y">
            {credits.map((c) => (
              <li key={c.number} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">
                    <Link href={c.paymentId ? `/payments/${c.paymentId}` : `/${c.side === "RECEIVED" ? "notes" : "supplier-returns"}/${c.noteId}`} className="text-primary underline-offset-4 hover:underline">
                      {c.number}
                    </Link>
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatDay(c.date)} · {c.side === "RECEIVED" ? "theirs" : "ours"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums">{formatMoney(c.unused)}</span>
                  {/* Money on account is settled from the payment's own page. */}
                  {c.noteId && (
                    <Button variant="outline" size="sm" onClick={() => setOpen({ action: "use", credit: c })} aria-label={`Use credit ${c.number}`}>
                      Use
                    </Button>
                  )}
                  {canManage && (
                    <Button variant="outline" size="sm" onClick={() => setOpen({ action: "refund", credit: c })} aria-label={`Refund ${c.number}`}>
                      Refund
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {open?.action === "use" && <UseCreditDialog noteId={open.credit.noteId!} number={open.credit.number} side={open.credit.side} contactId={contactId} onClose={close} />}
      {open?.action === "refund" && <RefundDialog credit={open.credit} side={open.credit.side} onClose={close} />}
      {open?.action === "setoff" && <SetOffDialog contactId={contactId} onClose={close} />}
    </Card>
  );
}
