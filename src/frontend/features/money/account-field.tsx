"use client";

import { useEffect, useState } from "react";
import { pickAccountsAction } from "@/backend/modules/money/actions";
import type { AccountOption } from "@/backend/modules/money/schema";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { FormField } from "@/frontend/components/moppo/form-field";

/** A select over {value, label} pairs. */
export function Choice({ id, value, options, onChange, className }: { id: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as string)}>
      <SelectTrigger id={id} className={`w-full ${className ?? ""}`} size="default">
        <SelectValue>{(v: string) => options.find((o) => o.value === v)?.label ?? ""}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Which account a payment's money goes into or out of. Starts on the usual one for
 * the mode (cash for Cash, bank for the rest) and goes back to it when the mode changes.
 */
export function useAccountPick(mode: string) {
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [picked, setPicked] = useState<{ mode: string; id: string } | null>(null);
  useEffect(() => {
    let stale = false;
    pickAccountsAction()
      .then((res) => !stale && res.ok && setAccounts(res.data))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, []);
  if (picked && picked.mode !== mode) setPicked(null);
  const usual = accounts.find((a) => a.kind === (mode === "CASH" ? "CASH" : "BANK"));
  // Undefined until the list arrives: the service then picks the usual account itself.
  const accountId: string | undefined = (picked?.mode === mode ? picked.id : usual?.id) || undefined;
  return { accounts, accountId, pick: (id: string) => setPicked({ mode, id }) };
}

export function AccountField({ id, label, account, error, className }: { id: string; label: string; account: ReturnType<typeof useAccountPick>; error?: string; className?: string }) {
  return (
    <FormField label={label} id={id} error={error}>
      <Choice id={id} value={account.accountId ?? ""} options={account.accounts.map((a) => ({ value: a.id, label: a.name }))} onChange={account.pick} className={className} />
    </FormField>
  );
}
