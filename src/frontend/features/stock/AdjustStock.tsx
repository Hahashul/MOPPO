"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adjustStockAction, listStockAction } from "@/backend/modules/stock/actions";
import type { StockError } from "@/backend/modules/stock/schema";
import { Button } from "@/frontend/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/frontend/components/ui/combobox";
import { Input } from "@/frontend/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { Textarea } from "@/frontend/components/ui/textarea";
import { FormField } from "@/frontend/components/moppo/form-field";
import { EntityDialog } from "@/frontend/features/settings/EntityDialog";

export type StockPick = { id: string; name: string; sku: string; unit: string; onHand: string };

/** The "Adjust stock" button and its dialog; on a ledger page the item is preset. */
export function AdjustStockButton({ item, variant }: { item?: StockPick; variant?: "default" | "outline" }) {
  // A new id each time the dialog opens: it keys the dialog (fresh fields) and is the
  // requestId, so a retried Save of the same change can never post twice.
  const [requestId, setRequestId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant={variant}
        onClick={() => {
          setRequestId(crypto.randomUUID());
          setOpen(true);
        }}
      >
        Adjust stock
      </Button>
      {requestId && (
        <AdjustStockDialog key={requestId} requestId={requestId} preset={item} open={open} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

type Preview = { key: string; text?: string; error?: StockError };

function AdjustStockDialog({
  requestId,
  preset,
  open,
  onClose,
}: {
  requestId: string;
  preset?: StockPick;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const id = useId();
  const [item, setItem] = useState<StockPick | null>(preset ?? null);
  const [direction, setDirection] = useState<"IN" | "OUT">("IN");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<StockPick[]>(preset ? [preset] : []);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saveError, setSaveError] = useState<StockError | null>(null);
  const [saving, startSave] = useTransition();
  // Blocks repeat clicks before the re-render disables the button: one request per Save.
  const sending = useRef(false);

  // Item search: active stock items from the service, 300 ms after typing stops.
  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      const res = await listStockAction({ q: search, status: "active" });
      if (!stale && res.ok) setOptions(res.data.rows);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [search]);

  // Live preview: the same action as Save, as a dry run, 300 ms after the last change.
  const previewKey = item && quantity.trim() ? `${item.id}|${direction}|${quantity.trim()}` : null;
  useEffect(() => {
    if (!previewKey || !item) return;
    let stale = false;
    const t = setTimeout(async () => {
      const res = await adjustStockAction({
        itemId: item.id,
        direction,
        quantity,
        note,
        requestId,
        dryRun: true,
      });
      if (stale) return;
      setPreview(
        res.ok
          ? { key: previewKey, text: `On hand ${res.data.onHandBefore} ${res.data.unit} → ${res.data.onHandAfter} ${res.data.unit}` }
          : { key: previewKey, error: res.error }
      );
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
    // A dry run doesn't need the note (checked on Save), so typing it doesn't re-run the preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, requestId]);

  const current = preview && preview.key === previewKey ? preview : null;
  // A Save refusal wins; otherwise the preview's. Field errors sit under their field.
  const shownError = saveError ?? current?.error ?? null;
  const fieldError = (field: string) => (shownError?.field === field ? shownError.message : undefined);
  const otherError = shownError && !["itemId", "quantity", "note"].includes(shownError.field ?? "") ? shownError.message : null;

  function edited() {
    setSaveError(null);
  }

  function save() {
    if (sending.current) return;
    sending.current = true;
    setSaveError(null);
    startSave(async () => {
      // The same requestId goes again, so a retry cannot adjust twice.
      const res = await adjustStockAction({ itemId: item?.id ?? "", direction, quantity, note, requestId }).catch(() => null);
      if (!res?.ok) {
        sending.current = false;
        setSaveError(res?.error ?? { code: "RETRY", message: "Not saved. Try again." });
        return;
      }
      onClose();
      toast.success(`Stock updated: ${item?.name} now ${res.data.onHandAfter} ${res.data.unit}`);
      router.refresh();
    });
  }

  return (
    <EntityDialog
      open={open}
      title="Adjust stock"
      submitLabel="Save adjustment"
      pending={saving}
      error={null}
      onClose={onClose}
      onSubmit={save}
    >
      <FormField label="Item" required id={`${id}-item`} error={fieldError("itemId")}>
        <Combobox
          items={options}
          filter={null}
          value={item}
          onValueChange={(v: StockPick | null) => {
            setItem(v);
            edited();
          }}
          onInputValueChange={(v, details) => {
            // Picking an item fills the input with its name; that is not a search.
            if (details.reason !== "item-press") setSearch(v);
          }}
          itemToStringLabel={(v: StockPick) => v.name}
          isItemEqualToValue={(a: StockPick, b: StockPick) => a.id === b.id}
        >
          <ComboboxInput
            id={`${id}-item`}
            placeholder="Search name or SKU"
            className="w-full"
            aria-invalid={Boolean(fieldError("itemId")) || undefined}
            aria-describedby={fieldError("itemId") ? `${id}-item-error` : undefined}
          />
          <ComboboxContent>
            <ComboboxEmpty>No stock items match.</ComboboxEmpty>
            <ComboboxList>
              {(o: StockPick) => (
                <ComboboxItem key={o.id} value={o}>
                  <span className="min-w-0 flex-1 truncate">{o.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{o.sku}</span>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </FormField>

      <Tabs
        value={direction}
        onValueChange={(v) => {
          setDirection(v as "IN" | "OUT");
          edited();
        }}
      >
        <TabsList aria-label="Add or remove stock" className="w-full">
          <TabsTrigger value="IN">Add</TabsTrigger>
          <TabsTrigger value="OUT">Remove</TabsTrigger>
        </TabsList>
      </Tabs>

      <FormField label="Quantity" required id={`${id}-qty`} error={fieldError("quantity")}>
        <Input
          id={`${id}-qty`}
          inputMode="decimal"
          autoComplete="off"
          value={quantity}
          onChange={(e) => {
            setQuantity(e.target.value);
            edited();
          }}
          aria-invalid={Boolean(fieldError("quantity")) || undefined}
          aria-describedby={fieldError("quantity") ? `${id}-qty-error` : undefined}
        />
      </FormField>

      <FormField label="Note" required id={`${id}-note`} hint="Why the stock changed." error={fieldError("note")}>
        <Textarea
          id={`${id}-note`}
          rows={2}
          maxLength={200}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            edited();
          }}
          aria-invalid={Boolean(fieldError("note")) || undefined}
          aria-describedby={fieldError("note") ? `${id}-note-error` : undefined}
        />
      </FormField>

      <div aria-live="polite" className="min-h-5 text-sm tabular-nums">
        {otherError ? (
          <p className="text-destructive">{otherError}</p>
        ) : current?.text ? (
          <p className="font-medium text-foreground">{current.text}</p>
        ) : item ? (
          <p className="text-muted-foreground">
            On hand {item.onHand} {item.unit}
          </p>
        ) : null}
      </div>
    </EntityDialog>
  );
}
