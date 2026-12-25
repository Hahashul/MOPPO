"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setAccountActiveAction } from "@/backend/modules/money/actions";
import { BEFORE_OPENING, type AccountView, type DayBook, type DayBookRow, type MoneyOverview } from "@/backend/modules/money/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { ListPager } from "@/frontend/components/moppo/list-pager";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RowMenu } from "@/frontend/components/moppo/row-menu";
import { formatMoney } from "@/frontend/features/items/format";
import { DateFilter } from "@/frontend/features/sales/SaleFilters";
import { formatDay } from "@/frontend/features/stock/format";
import { AccountDialog, CancelEntryDialog, CATEGORY_LABELS, EntryDialog } from "./dialogs";

type Props = { overview: MoneyOverview; accountId: string; book: DayBook | null; from: string; to: string; cancelled: boolean };
type Open = { kind: "entry" | "transfer" } | { kind: "account"; account: AccountView | null } | { kind: "cancel"; id: string } | null;

const LINK = "text-primary underline-offset-4 hover:underline";

export function CashBankPage({ overview, accountId, book, from, to, cancelled }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [archived, setArchived] = useState(false);
  const { accounts, total, paymentsWithNoAccount: missing } = overview;
  const active = accounts.filter((a) => a.isActive);
  const close = () => setOpen(null);
  const filters = { account: accountId, from, to, ...(cancelled && { cancelled: "1" }) };
  const go = (change: { from?: string; to?: string; cancelled?: string }) => router.push(`/cash-bank?${new URLSearchParams({ ...filters, ...change })}`, { scroll: false });

  async function setActive(account: AccountView, next: boolean) {
    const res = await setAccountActiveAction({ id: account.id, active: next }).catch(() => null);
    if (!res?.ok) return void toast.error(res?.error.message ?? "Not saved. Try again.");
    toast.success(next ? `${account.name} restored.` : `${account.name} archived.`);
    router.refresh();
  }

  const lastOfKind = (a: AccountView) => (active.some((o) => o.id !== a.id && o.kind === a.kind) ? null : `Keep at least one ${a.kind === "CASH" ? "cash" : "bank"} account.`);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cash and bank"
        caption={active.some((a) => a.openingBalance === null) ? "Opening balances missing" : `${formatMoney(total)} in all accounts`}
        action={
          <>
            <Button onClick={() => setOpen({ kind: "entry" })}>Money in or out</Button>
            <Button variant="outline" onClick={() => setOpen({ kind: "transfer" })} disabled={active.length < 2}>
              Transfer
            </Button>
            <RowMenu
              label="More account actions"
              items={[
                { label: "Add account", onSelect: () => setOpen({ kind: "account", account: null }) },
                { label: archived ? "Hide archived" : "Show archived", onSelect: () => setArchived((v) => !v) },
              ]}
            />
          </>
        }
      />

      {missing > 0 && (
        <Alert>
          <AlertDescription>
            {missing === 1 ? "1 payment has no account." : `${missing} payments have no account.`}{" "}
            <Link href="/payments?noAccount=1" className={LINK}>Show them</Link>
          </AlertDescription>
        </Alert>
      )}

      <ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {accounts.filter((a) => a.isActive || archived).map((a) => (
          <li key={a.id} data-account={a.name} className={`relative rounded-lg border bg-card p-4 text-sm ${a.id === accountId ? "border-primary" : ""}`}>
            <Link
              href={`/cash-bank?account=${a.id}`}
              scroll={false}
              aria-current={a.id === accountId || undefined}
              aria-label={`${a.name} day book`}
              className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{a.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[a.kind === "BANK" ? a.bankName : "Cash", a.accountNumber && `ending ${a.accountNumber.slice(-4)}`, !a.isActive && "Archived"].filter(Boolean).join(" · ") || "Bank"}
                </p>
              </div>
              <div className="relative">
                <RowMenu
                  label={`Actions for ${a.name}`}
                  items={[
                    { label: "Edit", onSelect: () => setOpen({ kind: "account", account: a }) },
                    a.isActive
                      ? { label: "Archive", onSelect: () => setActive(a, false), disabledReason: lastOfKind(a) }
                      : { label: "Restore", onSelect: () => setActive(a, true) },
                  ]}
                />
              </div>
            </div>
            <p className={`mt-2 text-2xl font-semibold tabular-nums ${a.belowZero ? "text-destructive" : ""}`}>{formatMoney(a.balance)}</p>
            {a.openingBalance === null && (
              <p className="text-xs text-muted-foreground">
                Opening balance not entered.{" "}
                <button type="button" className={`relative ${LINK}`} onClick={() => setOpen({ kind: "account", account: a })}>
                  Enter balance
                </button>
              </p>
            )}
          </li>
        ))}
      </ul>

      {book && (
        <section className="space-y-3" aria-label={`Day book of ${book.account.name}`}>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="mr-auto text-base font-medium">{book.account.name} day book</h2>
            <DateFilter label="From" value={from} onChange={(v) => go({ from: v })} />
            <DateFilter label="To" value={to} onChange={(v) => go({ to: v })} />
            <label className="flex h-9 items-center gap-2 text-sm">
              <Checkbox checked={cancelled} onCheckedChange={(c) => go({ cancelled: c === true ? "1" : "" })} />
              Show cancelled
            </label>
          </div>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>Entry</TableHead>
                  <TableHead className="text-right">In</TableHead>
                  <TableHead className="text-right">Out</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="tabular-nums">
                <TableRow>
                  <TableCell />
                  <TableCell>Balance brought forward</TableCell>
                  <TableCell colSpan={3} />
                  <TableCell className={`text-right ${book.broughtForward.startsWith("-") ? "text-destructive" : ""}`}>{formatMoney(book.broughtForward)}</TableCell>
                  <TableCell />
                </TableRow>
                {book.rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-muted-foreground">No money moved in these dates.</TableCell>
                  </TableRow>
                )}
                {book.rows.map((r) => (
                  <Row key={`${r.source}-${r.id}-${r.moneyIn}`} row={r} onCancel={() => setOpen({ kind: "cancel", id: r.id })} />
                ))}
              </TableBody>
            </Table>
          </div>
          <ListPager basePath="/cash-bank" params={filters} page={book.page} pageCount={book.pageCount} />
        </section>
      )}

      {(open?.kind === "entry" || open?.kind === "transfer") && <EntryDialog accounts={active} transfer={open.kind === "transfer"} accountId={accountId} onClose={close} />}
      {open?.kind === "account" && <AccountDialog account={open.account} accounts={accounts} onClose={close} />}
      {open?.kind === "cancel" && <CancelEntryDialog id={open.id} onClose={close} />}
    </div>
  );
}

function Row({ row: r, onCancel }: { row: DayBookRow; onCancel: () => void }) {
  const payment = r.source === "PAYMENT";
  const transfer = r.type === "TRANSFER";
  const details = payment ? r.party : transfer ? `${Number(r.moneyOut) > 0 ? "To" : "From"} ${r.party}` : r.category ? CATEGORY_LABELS[r.category] : "";
  return (
    <TableRow>
      <TableCell>{formatDay(r.date)}</TableCell>
      <TableCell className="whitespace-normal">
        {details}
        {r.note && !payment && <span className="block text-xs text-muted-foreground">{r.note}</span>}
        {!r.counted && <span className="block text-xs text-muted-foreground">{r.cancelled ? "Cancelled, not counted." : BEFORE_OPENING}</span>}
      </TableCell>
      <TableCell>{payment ? <Link href={`/payments/${r.id}`} className={LINK}>{r.number}</Link> : transfer ? "Transfer" : ""}</TableCell>
      <TableCell className="text-right">{Number(r.moneyIn) > 0 && formatMoney(r.moneyIn)}</TableCell>
      <TableCell className="text-right">{Number(r.moneyOut) > 0 && formatMoney(r.moneyOut)}</TableCell>
      <TableCell className={`text-right ${r.balance.startsWith("-") ? "text-destructive" : ""}`}>{r.counted ? formatMoney(r.balance) : "—"}</TableCell>
      <TableCell>{!payment && !r.cancelled && <RowMenu label={`Actions for ${details}`} items={[{ label: "Cancel entry", onSelect: onCancel, destructive: true }]} />}</TableCell>
    </TableRow>
  );
}
