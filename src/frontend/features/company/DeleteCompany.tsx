"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteCompanyAction } from "@/backend/modules/company/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";

export function DeleteCompany({ name }: { name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const matches = typed.trim() === name.trim();

  function remove() {
    if (sending.current || !matches) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await deleteCompanyAction({ confirmName: typed });
        if (res.ok) return router.push(`/login?deleted=${encodeURIComponent(res.data.restoreUntil)}`);
        setError(res.error.message);
      } catch {
        setError("Couldn't delete. Check your connection and try again.");
      }
      sending.current = false;
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Delete company</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">Hides the company at once and erases it after 30 days.</p>
        <Button
          variant="outline"
          className="border-destructive text-destructive hover:text-destructive"
          onClick={() => {
            setTyped("");
            setError(null);
            setOpen(true);
          }}
        >
          Delete company
        </Button>
      </CardContent>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !pending && setOpen(o)}
        title={`Delete ${name}?`}
        description="Everyone in your company is signed out now and can't use Moppo ERP."
        confirmLabel="Delete company"
        pendingLabel="Deleting…"
        pending={pending}
        confirmDisabled={!matches}
        onConfirm={remove}
        error={error}
        className="sm:max-w-[520px]"
      >
        <div className="space-y-3 text-sm">
          <p>
            You have 30 days to undo this: sign in as an owner. After that, everything is erased for good: contacts, items, stock, purchases, production,
            invoices, payments, reports and all sign-ins.
          </p>
          <p>
            Tax rules may require you to keep invoices and bills for years. Print or export what you need first.{" "}
            <Link href="/reports" className="text-primary underline underline-offset-4">
              Reports
            </Link>
          </p>
          <FormField label={`Type ${name} to confirm`} id="confirm-name">
            <Input id="confirm-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="h-9" />
          </FormField>
        </div>
      </ConfirmDialog>
    </Card>
  );
}
