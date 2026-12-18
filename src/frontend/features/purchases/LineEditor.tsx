"use client";

import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ItemOption } from "@/backend/modules/purchases/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/frontend/components/ui/input-group";
import { Label } from "@/frontend/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { formatMoney } from "@/frontend/features/items/format";
import { emptyLine, type DraftLine, type LineItem } from "./draft";
import { searchItems } from "./lookups";

const MAX_LINES = 100; // the service refuses more

type Props = {
  lines: DraftLine[];
  onChange: (lines: DraftLine[], changed?: string) => void;
  /** Line key → amount from the service; dimmed while it recalculates. */
  amounts: Record<string, string>;
  calculating: boolean;
  /** "<line key>.<field>" → message. */
  errors: Record<string, string>;
  /** An error about the lines as a whole, e.g. "Add at least one item." */
  error?: string;
  /** Only then can a line be marked as one whose GST can't be claimed. */
  claimsInputTax: boolean;
};

// Below 46rem of card width (not of the screen: the totals column narrows the card) each line is a block: item on its own row, then the numbers two by two.
const CELL = "px-1 align-top whitespace-normal @max-[46rem]:p-0";

function Cell({ label, wide, error, children }: { label: string; wide?: boolean; error?: string; children: ReactNode }) {
  return (
    <TableCell className={`${CELL} ${wide ? "@max-[46rem]:col-span-2" : ""}`}>
      <span className="mb-1 block text-label text-muted-foreground @[46rem]:hidden" aria-hidden="true">
        {label}
      </span>
      {children}
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </TableCell>
  );
}

function NumberInput({ label, prefix, suffix, invalid, ...props }: React.ComponentProps<"input"> & { label: string; prefix?: string; suffix?: string; invalid: boolean }) {
  return (
    <InputGroup className="h-11 @[46rem]:h-9">
      {prefix && <InputGroupAddon>{prefix}</InputGroupAddon>}
      <InputGroupInput
        aria-label={label}
        aria-invalid={invalid || undefined}
        inputMode="decimal"
        autoComplete="off"
        className="px-2 tabular-nums"
        {...props}
      />
      {suffix && (
        <InputGroupAddon align="inline-end" className="text-xs">
          {suffix}
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

export function LineEditor({ lines, onChange, amounts, calculating, errors, error, claimsInputTax }: Props) {
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const set = (key: string, patch: Partial<DraftLine>) =>
    onChange(
      lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
      key
    );

  function add() {
    const key = crypto.randomUUID();
    setFocusKey(key);
    onChange([...lines, emptyLine(key)]);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Items</CardTitle>
      </CardHeader>
      <CardContent className="@container space-y-3">
        {lines.length > 0 && (
          <Table className="@[46rem]:table-fixed @max-[46rem]:block">
            <TableHeader className="@max-[46rem]:hidden">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-7 px-1">#</TableHead>
                <TableHead className="min-w-40 px-1">Item</TableHead>
                <TableHead className="w-28 px-1">Qty</TableHead>
                <TableHead className="w-28 px-1">Rate</TableHead>
                <TableHead className="w-20 px-1">Discount %</TableHead>
                <TableHead className="w-16 px-1">GST %</TableHead>
                <TableHead className="w-28 px-1 text-right">Amount</TableHead>
                <TableHead className="w-9 px-1">
                  <span className="sr-only">Remove</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-[46rem]:block">
              {lines.map((line, i) => {
                const n = i + 1;
                const at = (field: string) => errors[`${line.key}.${field}`];
                const invalid = ["itemId", "quantity", "rate", "discountPercent", "taxRate"].some(at);
                return (
                  <TableRow
                    key={line.key}
                    aria-invalid={invalid || undefined}
                    className="hover:bg-transparent @max-[46rem]:relative @max-[46rem]:grid @max-[46rem]:grid-cols-2 @max-[46rem]:gap-3 @max-[46rem]:px-1.5 @max-[46rem]:py-3"
                  >
                    <TableCell className={`${CELL} pt-4 text-muted-foreground @max-[46rem]:col-span-2 @max-[46rem]:pt-0 @max-[46rem]:text-label`}>
                      <span className="@[46rem]:hidden">Line </span>
                      {n}
                    </TableCell>
                    <Cell label="Item" wide error={at("itemId")}>
                      <SearchCombobox<LineItem | ItemOption>
                        value={line.item}
                        onChange={(item) => set(line.key, { item, taxRate: item && "taxRate" in item ? item.taxRate : "" })}
                        search={searchItems}
                        empty={() => "No items match."}
                        option={(o) => (
                          <>
                            <span className="min-w-0 flex-1 truncate">{o.name}</span>
                            <span className="font-mono text-xs text-muted-foreground">{o.sku}</span>
                          </>
                        )}
                        placeholder="Search name or SKU"
                        aria-label={`Line ${n} item`}
                        aria-invalid={Boolean(at("itemId")) || undefined}
                        autoFocus={line.key === focusKey}
                        className="h-11 w-full @[46rem]:h-9"
                      />
                      {line.item && !line.item.tracksStock && <p className="mt-1 text-xs text-muted-foreground">Service — no stock change</p>}
                      {claimsInputTax && (
                        <Label className="mt-1 min-h-11 text-xs font-normal @[46rem]:min-h-6">
                          <Checkbox checked={line.gstNotClaimable} onCheckedChange={(c) => set(line.key, { gstNotClaimable: c === true })} />
                          GST can&apos;t be claimed
                        </Label>
                      )}
                    </Cell>
                    <Cell label="Qty" error={at("quantity")}>
                      <NumberInput
                        label={`Line ${n} quantity`}
                        type="number"
                        step={line.item?.wholeNumbers ? 1 : "any"}
                        min={0}
                        // A scroll over a focused number box would change it.
                        onWheel={(e) => e.currentTarget.blur()}
                        suffix={line.item?.unit}
                        value={line.quantity}
                        onChange={(e) => set(line.key, { quantity: e.target.value })}
                        invalid={Boolean(at("quantity"))}
                      />
                    </Cell>
                    <Cell label="Rate" error={at("rate")}>
                      <NumberInput label={`Line ${n} rate`} prefix="₹" value={line.rate} onChange={(e) => set(line.key, { rate: e.target.value })} invalid={Boolean(at("rate"))} />
                    </Cell>
                    <Cell label="Discount %" error={at("discountPercent")}>
                      <NumberInput label={`Line ${n} discount %`} value={line.discountPercent} onChange={(e) => set(line.key, { discountPercent: e.target.value })} invalid={Boolean(at("discountPercent"))} />
                    </Cell>
                    <Cell label="GST %" error={at("taxRate")}>
                      <NumberInput label={`Line ${n} GST %`} value={line.taxRate} onChange={(e) => set(line.key, { taxRate: e.target.value })} invalid={Boolean(at("taxRate"))} />
                    </Cell>
                    <TableCell className={`${CELL} pt-4 text-right tabular-nums @max-[46rem]:col-span-2 @max-[46rem]:flex @max-[46rem]:justify-between @max-[46rem]:pt-0`}>
                      <span className="text-label text-muted-foreground @[46rem]:hidden">Amount</span>
                      <span className={calculating ? "opacity-50" : undefined}>{amounts[line.key] ? formatMoney(amounts[line.key]) : "—"}</span>
                    </TableCell>
                    <TableCell className={`${CELL} pt-2.5 @max-[46rem]:absolute @max-[46rem]:top-1 @max-[46rem]:right-0`}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove line ${n}`}
                        onClick={() => onChange(lines.filter((l) => l.key !== line.key), line.key)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={add} disabled={lines.length >= MAX_LINES}>
            <Plus className="size-4" /> Add line
          </Button>
          {lines.length >= MAX_LINES && <p className="text-xs text-muted-foreground">A bill can have up to {MAX_LINES} lines.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
