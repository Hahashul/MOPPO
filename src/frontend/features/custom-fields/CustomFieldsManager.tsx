"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Eye, EyeOff, GripVertical, Pencil, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { CardContent } from "@/frontend/components/ui/card";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/frontend/components/ui/collapsible";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { Textarea } from "@/frontend/components/ui/textarea";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { EntityDialog } from "@/frontend/features/settings/EntityDialog";
import { useOptimisticList } from "@/frontend/features/settings/use-optimistic-list";
import {
  createFieldAction,
  deleteFieldAction,
  reorderFieldsAction,
  setFieldActiveAction,
  updateFieldAction,
} from "@/backend/modules/custom-fields/actions";
import type { CustomFieldType } from "./defs";

type Entity = "CONTACT" | "ITEM";

export type FieldRow = {
  id: string;
  entity: Entity;
  key: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  isRequired: boolean;
  showInList: boolean;
  isActive: boolean;
};

type Draft = {
  label: string;
  type: CustomFieldType;
  optionsText: string;
  isRequired: boolean;
  showInList: boolean;
};

const TYPE_LABELS: Record<CustomFieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  SELECT: "Dropdown",
  BOOLEAN: "Yes / No",
};

const ENTITIES: { value: Entity; label: string }[] = [
  { value: "CONTACT", label: "Contacts" },
  { value: "ITEM", label: "Items" },
];

const EMPTY_DRAFT: Draft = {
  label: "",
  type: "TEXT",
  optionsText: "",
  isRequired: false,
  showInList: false,
};

function parseOptions(text: string) {
  const seen = new Set<string>();
  for (const part of text.split(/[\n,]/)) {
    const s = part.trim();
    if (s) seen.add(s);
  }
  return Array.from(seen);
}

export function CustomFieldsManager({ fields }: { fields: FieldRow[] }) {
  const { list, error, setError, pending, change, submit, remove } = useOptimisticList(fields);
  const [tab, setTab] = useState<Entity>("CONTACT");
  const [dialog, setDialog] = useState<{ open: boolean; field: FieldRow | null }>({
    open: false,
    field: null,
  });
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [deleting, setDeleting] = useState<FieldRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");

  const mine = list.filter((f) => f.entity === tab);
  const active = mine.filter((f) => f.isActive);
  const hidden = mine.filter((f) => !f.isActive);

  function openDialog(field: FieldRow | null) {
    setDraft(
      field
        ? {
            label: field.label,
            type: field.type,
            optionsText: field.options.join("\n"),
            isRequired: field.isRequired,
            showInList: field.showInList,
          }
        : EMPTY_DRAFT
    );
    setDialog({ open: true, field });
    setError(null);
  }

  function closeDialog() {
    setDialog({ open: false, field: null });
    setError(null);
  }

  function save() {
    const values = {
      label: draft.label,
      options: draft.type === "SELECT" ? parseOptions(draft.optionsText) : [],
      isRequired: draft.isRequired,
      showInList: draft.showInList,
    };
    const field = dialog.field;
    if (field) {
      submit(() => updateFieldAction(field.id, values), "Field updated.", closeDialog);
    } else {
      submit(
        () => createFieldAction({ entity: tab, type: draft.type, ...values }),
        "Field added.",
        closeDialog
      );
    }
  }

  function setActive(id: string, isActive: boolean) {
    change(
      (prev) => prev.map((f) => (f.id === id ? { ...f, isActive } : f)),
      () => setFieldActiveAction(id, isActive)
    );
  }

  // Permanent: the server refuses while any record still has a value in the field.
  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    const target = deleting;
    await remove(target.id, () => deleteFieldAction(target.id), "Field deleted.");
    setDeletePending(false);
    setDeleting(null);
  }

  // Insert the moved row before the row now at `toIndex`.
  function reorderTo(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) return;
    const ids = active.map((f) => f.id);
    const [moved] = ids.splice(fromIndex, 1);
    const insertAt = fromIndex < toIndex ? toIndex - 1 : toIndex;
    ids.splice(insertAt, 0, moved);
    change(
      (prev) => {
        const others = prev.filter((f) => !(f.entity === tab && f.isActive));
        return [...ids.map((id) => prev.find((f) => f.id === id)!), ...others];
      },
      () => reorderFieldsAction(tab, ids)
    );
    const field = active.find((f) => f.id === moved);
    setAnnounce(`Field ${field?.label ?? ""} moved to position ${insertAt + 1} of ${ids.length}`);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    if (dragId !== null && overIndex !== null) {
      const from = active.findIndex((f) => f.id === dragId);
      if (from >= 0) reorderTo(from, overIndex);
    }
    setDragId(null);
    setOverIndex(null);
  }

  function handleRowKeyDown(e: React.KeyboardEvent, index: number) {
    if (!e.altKey) return;
    if (e.key === "ArrowUp" && index > 0) {
      e.preventDefault();
      reorderTo(index, index - 1);
    } else if (e.key === "ArrowDown" && index < active.length - 1) {
      e.preventDefault();
      reorderTo(index, index + 2);
    }
  }

  function renderRow(f: FieldRow, i: number) {
    const lifted = dragId === f.id;
    return (
      <motion.div
        key={f.id}
        layout
        onDragOver={(e) => {
          if (!dragId) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOverIndex(i);
        }}
        onDrop={handleDrop}
        onKeyDown={(e) => handleRowKeyDown(e, i)}
        className={cn(
          "group relative rounded-xl border bg-card shadow-elevation-1",
          lifted && "z-50 scale-[1.01] opacity-90 border-primary/20 shadow-elevation-2"
        )}
      >
        {dragId !== null && overIndex === i && dragId !== f.id && (
          <div className="pointer-events-none absolute -top-px inset-x-0 h-px bg-primary">
            <span className="absolute -left-1 top-1/2 size-2 -translate-y-1/2 rounded-full bg-primary" />
          </div>
        )}
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 pl-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              draggable
              aria-label={`Drag to reorder ${f.label}`}
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", f.id);
                e.dataTransfer.effectAllowed = "move";
                setDragId(f.id);
              }}
              onDragEnd={() => {
                setDragId(null);
                setOverIndex(null);
              }}
              className="flex size-7 cursor-grab items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity duration-150 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:cursor-grabbing group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
            >
              <GripVertical className="size-4" />
            </button>
            <div className="flex flex-col gap-1">
              <p className="font-medium">{f.label}</p>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{TYPE_LABELS[f.type]}</Badge>
                {f.isRequired && <Badge variant="destructive">Required</Badge>}
                {f.showInList && <Badge variant="secondary">In list</Badge>}
              </div>
            </div>
          </div>
          <div className="flex gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
            <Button size="icon-sm" variant="ghost" onClick={() => openDialog(f)} aria-label={`Edit ${f.label}`} title="Edit field">
              <Pencil className="size-4" />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => setActive(f.id, false)} aria-label={`Hide ${f.label}`} title="Hide field">
              <EyeOff className="size-4" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => setDeleting(f)}
              aria-label={`Delete ${f.label}`}
              title="Delete field"
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        </CardContent>
      </motion.div>
    );
  }

  return (
    <div className="space-y-6 max-w-[900px]">
      <PageHeader
        title="Custom fields"
        caption="Add your own boxes to contact and item forms. Hide a field to keep its saved data. A field can only be deleted when no record has a value in it."
        action={
          <Button onClick={() => openDialog(null)} className="w-full sm:w-auto">
            + Add field
          </Button>
        }
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as Entity);
          setError(null);
        }}
      >
        <TabsList>
          {ENTITIES.map((e) => (
            <TabsTrigger key={e.value} value={e.value}>
              {e.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {ENTITIES.map((e) => (
          <TabsContent key={e.value} value={e.value} className="space-y-5">
            {error && !dialog.open && <p className="text-xs text-destructive">{error}</p>}
            {active.length === 0 ? (
              <EmptyState title={`No custom fields for ${e.label.toLowerCase()} yet.`} />
            ) : (
              <div className="space-y-3">{active.map(renderRow)}</div>
            )}
          </TabsContent>
        ))}
      </Tabs>

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      {hidden.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
            Hidden fields ({hidden.length})
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-3 space-y-2">
              {hidden.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3 text-sm"
                >
                  <span className="text-muted-foreground">
                    {f.label} · {TYPE_LABELS[f.type]}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="outline" onClick={() => setActive(f.id, true)}>
                      <Eye className="size-4" /> Show
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setDeleting(f)}
                      aria-label={`Delete ${f.label}`}
                      title="Delete field"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && !deletePending && setDeleting(null)}
        title={`Delete "${deleting?.label ?? "this field"}"?`}
        description={`This removes the field from every ${
          deleting?.entity === "ITEM" ? "item" : "contact"
        }. It cannot be deleted while any record has a value saved in it; hide it instead in that case. This cannot be undone.`}
        confirmLabel="Delete field"
        pendingLabel="Deleting…"
        pending={deletePending}
        onConfirm={confirmDelete}
      />

      <EntityDialog
        open={dialog.open}
        title={dialog.field ? "Edit field" : "Add field"}
        submitLabel={dialog.field ? "Save changes" : "Add field"}
        pending={pending}
        error={error}
        onClose={closeDialog}
        onSubmit={save}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="field-label">Field name</Label>
            <Input
              id="field-label"
              value={draft.label}
              onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
              autoFocus
              required
              className="h-9"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="field-type">Type</Label>
            <Select
              value={draft.type}
              onValueChange={(v) => setDraft((d) => ({ ...d, type: v as CustomFieldType }))}
              disabled={dialog.field !== null}
            >
              <SelectTrigger id="field-type" className="h-9 w-full" size="default">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TYPE_LABELS) as CustomFieldType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {dialog.field && (
              <p className="text-xs text-muted-foreground">The type cannot be changed after creation.</p>
            )}
          </div>
        </div>
        {draft.type === "SELECT" && (
          <div className="space-y-2">
            <Label htmlFor="field-options">Dropdown choices (one per line)</Label>
            <Textarea
              id="field-options"
              value={draft.optionsText}
              onChange={(e) => setDraft((d) => ({ ...d, optionsText: e.target.value }))}
              rows={4}
              className="w-full"
            />
          </div>
        )}
        <div className="flex flex-wrap gap-6 text-sm">
          <Label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={draft.isRequired}
              onCheckedChange={(c) => setDraft((d) => ({ ...d, isRequired: c === true }))}
            />
            Required
          </Label>
          <Label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={draft.showInList}
              onCheckedChange={(c) => setDraft((d) => ({ ...d, showInList: c === true }))}
            />
            Show as a column in lists
          </Label>
        </div>
      </EntityDialog>
    </div>
  );
}
