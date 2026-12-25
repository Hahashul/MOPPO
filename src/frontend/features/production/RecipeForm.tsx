"use client";

import { useLeaveGuard } from "@/frontend/hooks/use-leave-guard";
import { listUrl } from "@/frontend/components/moppo/last-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createRecipeAction, getRecipeAction, updateRecipeAction } from "@/backend/modules/production/actions";
import type { RecipeView } from "@/backend/modules/production/schema";
import { Alert, AlertDescription, AlertTitle } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Textarea } from "@/frontend/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/frontend/components/ui/table";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { SearchCombobox } from "@/frontend/components/moppo/search-combobox";
import { failMessage, NOT_SAVED, OptionRow, QtyInput, searchParts, searchProducible, type Option } from "./common";
import { LINK, qty } from "./format";
import { ArchiveRecipeDialog, useRestoreRecipe } from "./RecipeActions";

type Line = { key: string; item: Option | null; quantity: string };
type Draft = { output: Option | null; outputQuantity: string; notes: string; lines: Line[] };

const LIST = "/production/recipes";
const MAX_LINES = 100;
const emptyLine = (): Line => ({ key: crypto.randomUUID(), item: null, quantity: "" });
const isBlank = (l: Line) => !l.item && !l.quantity.trim();

function toDraft(r: RecipeView | null): Draft {
  if (!r) return { output: null, outputQuantity: "", notes: "", lines: [emptyLine()] };
  return {
    output: { ...r.outputItem, sku: null, hasActiveRecipe: true },
    outputQuantity: qty(r.outputQuantity),
    notes: r.notes ?? "",
    lines: r.lines.map((l) => ({
      key: crypto.randomUUID(),
      item: { id: l.itemId, name: l.itemName, sku: null, unit: l.unit, wholeNumbers: l.wholeNumbers, hasActiveRecipe: false },
      quantity: qty(l.quantity),
    })),
  };
}

type Props = {
  /** The recipe being edited; null for a new one. */
  recipe: RecipeView | null;
  canArchive: boolean;
  /** Owner or admin: may open Settings. */
  canSetup: boolean;
};

export function RecipeForm({ recipe, canArchive, canSetup }: Props) {
  const router = useRouter();
  const [saved, setSaved] = useState(recipe);
  const [baseline, setBaseline] = useState(() => toDraft(recipe));
  const [draft, setDraft] = useState(baseline);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  // One per intended new recipe, kept across retries so it is never saved twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const { leave, leaveDialog } = useLeaveGuard(pending, dirty);
  const { restore } = useRestoreRecipe(() => router.refresh());
  const unit = draft.output?.unit;
  const filled = draft.lines.filter((l) => l.item);

  function edit(patch: Partial<Draft>, ...cleared: string[]) {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !cleared.some((c) => k === c || k.startsWith(`${c}.`)))));
  }
  const setLine = (key: string, patch: Partial<Line>) =>
    edit({ lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }, `line.${key}`, "lines");

  function save() {
    if (sending.current || stale) return;
    const found: Record<string, string> = {};
    const lines = draft.lines.filter((l) => !isBlank(l));
    if (!saved && !draft.output) found.outputItemId = "Choose the item this recipe makes.";
    if (!(Number(draft.outputQuantity) > 0)) found.outputQuantity = "Enter a quantity above 0.";
    if (lines.length === 0) found.lines = "Add at least one part.";
    for (const l of lines) {
      if (!l.item) found[`line.${l.key}.item`] = "Choose a part, or remove the line.";
      if (!(Number(l.quantity) > 0)) found[`line.${l.key}.quantity`] = "Enter a quantity above 0.";
    }
    if (Object.keys(found).length) {
      setErrors(found);
      document.getElementById(found.outputItemId ? "outputItemId" : found.outputQuantity ? "outputQuantity" : "parts")?.focus();
      return;
    }
    sending.current = true;
    const body = { outputQuantity: draft.outputQuantity, notes: draft.notes, lines: lines.map((l) => ({ itemId: l.item!.id, quantity: l.quantity })) };
    startTransition(async () => {
      try {
        const res = saved
          ? await updateRecipeAction({ id: saved.id, version: saved.version, ...body })
          : await createRecipeAction({ requestId, outputItemId: draft.output!.id, ...body });
        if (!res.ok) {
          const { code, field, message } = res.error;
          if (code === "STALE") return setStale(true);
          if (code === "RETRY") return void toast.error(NOT_SAVED);
          const m = /^lines\.(\d+)\.(\w+)$/.exec(field ?? "");
          if (m) return setErrors({ [`line.${lines[Number(m[1])].key}.${m[2] === "itemId" ? "item" : m[2]}`]: message });
          if (code === "RECIPE_EXISTS") {
            const id = res.error.details?.recipeId;
            setExisting(id ? `${LIST}/${id}/edit` : `${LIST}?q=${encodeURIComponent(draft.output!.name)}`);
          }
          if (field === "outputItemId" || field === "outputQuantity" || field === "lines" || field === "notes") return setErrors({ [field]: message });
          return void toast.error(failMessage(res.error));
        }
        toast.success(saved ? "Recipe saved." : "Recipe added.");
        router.push(listUrl(LIST));
      } catch {
        toast.error(NOT_SAVED);
      } finally {
        sending.current = false;
      }
    });
  }

  function reload() {
    startTransition(async () => {
      try {
        const res = await getRecipeAction(saved!.id);
        if (!res.ok) return void toast.error(failMessage(res.error));
        const values = toDraft(res.data);
        setSaved(res.data);
        setBaseline(values);
        setDraft(values);
        setErrors({});
        setStale(false);
      } catch {
        toast.error("Couldn't reload. Check your connection and try again.");
      }
    });
  }

  const invalid = (k: string) => Boolean(errors[k]) || undefined;
  const summary = draft.output && filled.length ? (
    <>
      <p>
        Makes {draft.outputQuantity ? qty(draft.outputQuantity) : "…"} {unit} of {draft.output.name}.
      </p>
      <p className="mt-3 text-muted-foreground">From:</p>
      <ul className="mt-1 space-y-1 tabular-nums">
        {filled.map((l) => (
          <li key={l.key}>
            {l.quantity || "…"} {l.item!.unit} · {l.item!.name}
          </li>
        ))}
      </ul>
    </>
  ) : (
    <p className="text-muted-foreground">Add the parts to see the summary.</p>
  );

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {saved && <RecordName name={saved.outputItem.name} />}
      <PageHeader
        title={saved ? "Edit recipe" : "Add recipe"}
        caption={saved ? "Changes apply to new orders. Orders already made keep their own parts." : undefined}
        action={
          saved && canArchive ? (
            saved.isActive ? (
              <Button type="button" variant="outline" onClick={() => setArchiving(true)}>
                Archive recipe
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => restore(saved.id)}>
                Restore recipe
              </Button>
            )
          ) : undefined
        }
      />
      {saved && !saved.isActive && (
        <Alert>
          <AlertDescription>This recipe is archived. Restore it to use it for new orders.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Item made</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <FormField
                label="Item made"
                required
                id="outputItemId"
                wide
                error={errors.outputItemId}
                hint={saved ? undefined : "Only items whose type can be made are listed."}
              >
                {saved ? (
                  <p className="text-sm">{saved.outputItem.name}</p>
                ) : (
                  <SearchCombobox<Option>
                    id="outputItemId"
                    value={draft.output}
                    onChange={(output) => {
                      setExisting(null);
                      edit({ output }, "outputItemId");
                    }}
                    search={searchProducible}
                    empty={(q) =>
                      q ? (
                        "No items match."
                      ) : (
                        <span>
                          No item types can be made yet.{" "}
                          {canSetup ? (
                            <>
                              Mark one in{" "}
                              <Link href="/settings/item-setup" target="_blank" className={LINK}>
                                Item types and units
                              </Link>
                              .
                            </>
                          ) : (
                            "Ask an owner or admin to set them up."
                          )}
                        </span>
                      )
                    }
                    option={OptionRow}
                    unusable={(o) => (o.hasActiveRecipe ? "Already has a recipe" : null)}
                    placeholder="Search name or SKU"
                    aria-invalid={invalid("outputItemId")}
                    autoFocus
                    className="h-11 w-full sm:h-9"
                  />
                )}
              </FormField>
              {existing && errors.outputItemId && (
                <p className="text-xs sm:col-span-2">
                  <Link href={existing} className={LINK}>
                    Open it
                  </Link>
                </p>
              )}
              <FormField label="Quantity made" required id="outputQuantity" hint="How much one run of this recipe makes." error={errors.outputQuantity}>
                <QtyInput
                  id="outputQuantity"
                  label="Quantity made"
                  unit={unit}
                  value={draft.outputQuantity}
                  onChange={(e) => edit({ outputQuantity: e.target.value }, "outputQuantity")}
                  invalid={Boolean(errors.outputQuantity)}
                />
              </FormField>
              <FormField label="Notes" optional id="notes" wide error={errors.notes}>
                <Textarea id="notes" rows={2} maxLength={500} value={draft.notes} onChange={(e) => edit({ notes: e.target.value }, "notes")} />
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Parts</CardTitle>
            </CardHeader>
            <CardContent className="@container space-y-3">
              {draft.lines.length > 0 && (
                <Table className="@[30rem]:table-fixed @max-[30rem]:block">
                  <TableHeader className="@max-[30rem]:hidden">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-7 px-1">#</TableHead>
                      <TableHead className="px-1">Part</TableHead>
                      <TableHead className="w-36 px-1">Quantity</TableHead>
                      <TableHead className="w-9 px-1">
                        <span className="sr-only">Remove</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="@max-[30rem]:block">
                    {draft.lines.map((line, i) => {
                      const n = i + 1;
                      const eItem = errors[`line.${line.key}.item`];
                      const eQty = errors[`line.${line.key}.quantity`];
                      return (
                        <TableRow key={line.key} className="hover:bg-transparent @max-[30rem]:relative @max-[30rem]:grid @max-[30rem]:grid-cols-2 @max-[30rem]:gap-3 @max-[30rem]:px-1.5 @max-[30rem]:py-3">
                          <TableCell className="px-1 pt-4 align-top text-muted-foreground @max-[30rem]:col-span-2 @max-[30rem]:p-0 @max-[30rem]:text-label">
                            <span className="@[30rem]:hidden">Part </span>
                            {n}
                          </TableCell>
                          <TableCell className="px-1 align-top whitespace-normal @max-[30rem]:col-span-2 @max-[30rem]:p-0">
                            <SearchCombobox<Option>
                              value={line.item}
                              onChange={(item) => setLine(line.key, { item })}
                              search={searchParts}
                              empty={() => "No parts match."}
                              option={OptionRow}
                              unusable={(o) =>
                                o.id === (saved?.outputItem.id ?? draft.output?.id)
                                  ? "This is the item being made"
                                  : draft.lines.some((l) => l.key !== line.key && l.item?.id === o.id)
                                    ? "Already in this recipe"
                                    : null
                              }
                              placeholder="Search name or SKU"
                              aria-label={`Part ${n}`}
                              aria-invalid={Boolean(eItem) || undefined}
                              autoFocus={line.key === focusKey}
                              className="h-11 w-full @[30rem]:h-9"
                            />
                            {eItem && <p className="mt-1 text-xs text-destructive">{eItem}</p>}
                          </TableCell>
                          <TableCell className="px-1 align-top whitespace-normal @max-[30rem]:col-span-2 @max-[30rem]:p-0">
                            <QtyInput
                              label={`Part ${n} quantity`}
                              unit={line.item?.unit}
                              step={line.item?.wholeNumbers ? 1 : "any"}
                              value={line.quantity}
                              onChange={(e) => setLine(line.key, { quantity: e.target.value })}
                              invalid={Boolean(eQty)}
                            />
                            {eQty && <p className="mt-1 text-xs text-destructive">{eQty}</p>}
                          </TableCell>
                          <TableCell className="px-1 pt-2.5 align-top @max-[30rem]:absolute @max-[30rem]:top-1 @max-[30rem]:right-0 @max-[30rem]:p-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Remove part"
                              onClick={() => edit({ lines: draft.lines.filter((l) => l.key !== line.key) }, `line.${line.key}`)}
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
              {errors.lines && (
                <p id="parts" tabIndex={-1} role="alert" className="text-xs text-destructive">
                  {errors.lines}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={draft.lines.length >= MAX_LINES}
                onClick={() => {
                  const line = emptyLine();
                  setFocusKey(line.key);
                  edit({ lines: [...draft.lines, line] }, "lines");
                }}
              >
                <Plus className="size-4" /> Add part
              </Button>
            </CardContent>
          </Card>
        </div>

        <div>
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent className="text-sm" aria-live="polite">
              {summary}
            </CardContent>
          </Card>
        </div>
      </div>

      {stale && (
        <Alert role="alert">
          <AlertTitle>This recipe changed</AlertTitle>
          <AlertDescription>
            Someone else saved changes to this recipe while you were editing. Reload to see them. Your edits here will be lost.
            <Button type="button" variant="outline" size="sm" className="mt-3" disabled={pending} onClick={reload}>
              Reload recipe
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex justify-end gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => leave(listUrl(LIST))}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || stale}>
          {pending ? "Saving…" : "Save recipe"}
        </Button>
      </div>

      {saved && (
        <ArchiveRecipeDialog id={saved.id} name={saved.outputItem.name} open={archiving} onOpenChange={setArchiving} onDone={() => router.push(listUrl(LIST))} />
      )}
      {leaveDialog}
    </form>
  );
}
