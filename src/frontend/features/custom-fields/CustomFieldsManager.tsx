"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";
import { CardContent } from "@/frontend/components/ui/card";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/frontend/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/frontend/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/frontend/components/ui/tabs";
import { Textarea } from "@/frontend/components/ui/textarea";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/frontend/components/ui/collapsible";
import { EmptyState } from "@/frontend/components/ui/moppo/empty-state";
import { ConfirmDialog } from "@/frontend/components/ui/moppo/confirm-dialog";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";
import { Badge } from "@/frontend/components/ui/badge";
import { motion } from "motion/react";
import { GripVertical, Pencil, Trash2 } from "lucide-react";
import { cn } from "cn";
import {
  createFieldAction,
  deleteFieldAction,
  reorderFieldsAction,
  setFieldActiveAction,
  updateFieldAction,
  type FieldResult,
} from "@/backend/modules/custom-fields/actions";

type Entity = "CONTACT" | "ITEM";
type FieldType = "TEXT" | "NUMBER" | "DATE" | "SELECT" | "BOOLEAN";

export type FieldRow = {
  id: string;
  entity: Entity;
  key: string;
  label: string;
  type: FieldType;
  options: string[];
  isRequired: boolean;
  showInList: boolean;
  isActive: boolean;
};

type FormValues = {
  label: string;
  type: FieldType;
  options: string[];
  isRequired: boolean;
  showInList: boolean;
};

const TYPE_LABELS: Record<FieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  SELECT: "Dropdown",
  BOOLEAN: "Yes / No",
};

const ENTITY_LABELS: Record<Entity, string> = {
  CONTACT: "Contacts",
  ITEM: "Items",
};

function parseOptions(text: string) {
  const seen = new Set<string>();
  for (const part of text.split(/[\n,]/)) {
    const s = part.trim();
    if (s) seen.add(s);
  }
  return Array.from(seen);
}

function typeBadge(type: FieldType) {
  switch (type) {
    case "SELECT":
      return <Badge variant="secondary">{TYPE_LABELS[type]}</Badge>;
    case "BOOLEAN":
      return <Badge variant="outline">{TYPE_LABELS[type]}</Badge>;
    default:
      return <Badge variant="default">{TYPE_LABELS[type]}</Badge>;
  }
}

function FieldForm({
  initial,
  pending,
  error,
  onCancel,
  onSave,
}: {
  initial: FieldRow | null;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (values: FormValues) => void;
}) {
  const editing = initial !== null;
  const [label, setLabel] = useState(initial?.label ?? "");
  const [type, setType] = useState<FieldType>(initial?.type ?? "TEXT");
  const [optionsText, setOptionsText] = useState(
    (initial?.options ?? []).join("\n")
  );
  const [isRequired, setIsRequired] = useState(initial?.isRequired ?? false);
  const [showInList, setShowInList] = useState(initial?.showInList ?? false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    onSave({
      label,
      type,
      options: type === "SELECT" ? parseOptions(optionsText) : [],
      isRequired,
      showInList,
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="field-label">Field name</Label>
          <Input
            id="field-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Territory"
            autoFocus
            required
            className="h-9"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="field-type">Type</Label>
          <Select
            value={type}
            onValueChange={(v) => setType(v as FieldType)}
            disabled={editing}
          >
            <SelectTrigger id="field-type" className="h-9 w-full" size="default">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(TYPE_LABELS) as FieldType[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {TYPE_LABELS[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {editing && (
            <p className="text-xs text-muted-foreground">
              The type cannot be changed after creation.
            </p>
          )}
        </div>
      </div>

      {type === "SELECT" && (
        <div className="space-y-2">
          <Label htmlFor="field-options">Dropdown choices (one per line)</Label>
          <Textarea
            id="field-options"
            value={optionsText}
            onChange={(e) => setOptionsText(e.target.value)}
            rows={4}
            placeholder={"North\nSouth\nEast\nWest"}
            className="w-full"
          />
        </div>
      )}

      <div className="flex flex-wrap gap-6 text-sm">
        <Label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={isRequired}
            onCheckedChange={(c) => setIsRequired(c === true)}
          />
          Required
        </Label>
        <Label className="flex items-center gap-2 cursor-pointer">
          <Checkbox
            checked={showInList}
            onCheckedChange={(c) => setShowInList(c === true)}
          />
          Show as a column in lists
        </Label>
      </div>

      {error && <p className="text-xs text-destructive">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? "Saving…" : editing ? "Save changes" : "Add field"}
        </Button>
        <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

type Props = { fields: FieldRow[] };

export function CustomFieldsManager({ fields: initialFields }: Props) {
  // Local copy so clicks feel instant, re-synced whenever the server sends new
  // data (after a write, router.refresh() re-renders this page).
  const [list, setList] = useState<FieldRow[]>(initialFields);
  const router = useRouter();
  const [seenFields, setSeenFields] = useState(initialFields);
  if (seenFields !== initialFields) {
    setSeenFields(initialFields);
    setList(initialFields);
  }

  const [tab, setTab] = useState<Entity>("CONTACT");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FieldRow | null>(null); // field being edited, null = new
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");
  const [deleting, setDeleting] = useState<FieldRow | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePending, setDeletePending] = useState(false);

  function askDelete(field: FieldRow) {
    setDeleting(field);
    setDeleteOpen(true);
  }

  // Sync local list when server data changes (using key on parent or direct assignment)
  // We keep local list for optimistic updates; parent can force reset via key if needed.
  const mine = list.filter((f) => f.entity === tab);
  const active = mine.filter((f) => f.isActive);
  const hidden = mine.filter((f) => !f.isActive);

  // For slower actions (add, edit): wait for the server, then close the form.
  function run(fn: () => Promise<FieldResult>, done?: () => void) {
    startTransition(async () => {
      const res = await fn();
      if ("error" in res) {
        setError(res.error);
        toast.error(res.error);
      } else {
        setError(null);
        toast.success(editing ? "Field updated." : "Field added.");
        done?.();
        // Pull the saved row straight back so the list never waits for a reload.
        router.refresh();
      }
    });
  }

  // For quick actions: update the screen first, save in the background, undo on failure.
  function optimistic(
    apply: (prev: FieldRow[]) => FieldRow[],
    save: () => Promise<FieldResult>
  ) {
    setList(apply);
    setError(null);
    save()
      .then((res) => {
        if ("error" in res) {
          setList(initialFields);
          setError(res.error);
          toast.error(res.error);
        }
      })
      .catch(() => {
        setList(initialFields);
        setError("Could not save. Check your connection and try again.");
        toast.error("Could not save. Check your connection and try again.");
      });
  }

  function switchTab(next: Entity) {
    setTab(next);
    setDialogOpen(false);
    setEditing(null);
    setError(null);
  }

  function persistOrder(ids: string[]) {
    optimistic(
      (prev) => {
        const others = prev.filter((f) => !(f.entity === tab && f.isActive));
        const reordered = ids.map((id) => prev.find((f) => f.id === id)!);
        return [...reordered, ...others];
      },
      () => reorderFieldsAction(tab, ids)
    );
  }

  // Insert the dragged row at `toIndex` (before the row currently at that index).
  function reorderTo(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) return;
    const ids = active.map((f) => f.id);
    const [moved] = ids.splice(fromIndex, 1);
    const insertAt = fromIndex < toIndex ? toIndex - 1 : toIndex;
    ids.splice(insertAt, 0, moved);
    persistOrder(ids);
    const field = active.find((f) => f.id === moved);
    setAnnounce(
      `Field ${field?.label ?? ""} moved to position ${insertAt + 1} of ${ids.length}`
    );
  }

  function handleDragStart(e: React.DragEvent, id: string) {
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
    setDragId(id);
  }

  function handleDragOver(e: React.DragEvent, index: number) {
    if (!dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setOverIndex(index);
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

  function handleDragEnd() {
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
      // reorderTo inserts before the row at `toIndex`, so drop past the next row.
      reorderTo(index, index + 2);
    }
  }

  function renderFieldRow(f: FieldRow, i: number) {
    const lifted = dragId === f.id;
    return (
      <motion.div
        key={f.id}
        layout
        onDragOver={(e) => handleDragOver(e, i)}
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
              aria-label="Drag to reorder"
              onDragStart={(e) => handleDragStart(e, f.id)}
              onDragEnd={handleDragEnd}
              className="flex size-7 cursor-grab items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity duration-150 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:cursor-grabbing group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
            >
              <GripVertical className="size-4" />
            </button>
            <div className="flex flex-col gap-1">
              <p className="font-medium">{f.label}</p>
              <div className="flex items-center gap-2">
                {typeBadge(f.type)}
                {f.isRequired && (
                  <Badge variant="destructive">Required</Badge>
                )}
                {f.showInList && (
                  <Badge variant="secondary">In list</Badge>
                )}
              </div>
            </div>
          </div>
          <div className="flex gap-1 translate-x-2 opacity-0 transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-within:translate-x-0 group-focus-within:opacity-100 [@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100">
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => openEdit(f)}
              aria-label="Edit field"
              title="Edit field"
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={() => askDelete(f)}
              aria-label="Delete field"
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

  function setActive(id: string, isActive: boolean) {
    optimistic(
      (prev) => prev.map((f) => (f.id === id ? { ...f, isActive } : f)),
      () => setFieldActiveAction(id, isActive)
    );
  }

  // Permanent. Removes the definition and every saved value for it on the
  // server, so ask once, by name, before doing it.
  async function confirmDelete() {
    if (!deleting) return;
    const target = deleting;
    setDeletePending(true);
    const res = await deleteFieldAction(target.id);
    setDeletePending(false);
    if ("error" in res) {
      toast.error(res.error);
      setError(res.error);
      setDeleteOpen(false);
      return;
    }
    setList((prev) => prev.filter((f) => f.id !== target.id));
    setDeleteOpen(false);
    toast.success("Field deleted.");
    router.refresh();
  }

  function create(values: FormValues) {
    run(
      () => createFieldAction({ entity: tab, ...values }),
      () => {
        setDialogOpen(false);
        setEditing(null);
      }
    );
  }

  function update(id: string, values: FormValues) {
    run(
      () =>
        updateFieldAction(id, {
          label: values.label,
          options: values.options,
          isRequired: values.isRequired,
          showInList: values.showInList,
        }),
      () => {
        setDialogOpen(false);
        setEditing(null);
      }
    );
  }

  function openNew() {
    setEditing(null);
    setDialogOpen(true);
    setError(null);
  }

  function openEdit(field: FieldRow) {
    setEditing(field);
    setDialogOpen(true);
    setError(null);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditing(null);
    setError(null);
  }

  return (
    <div className="space-y-6 max-w-[900px]">
      <PageHeader
        title="Custom fields"
        caption="Add your own boxes to contact and item forms. Hide a field to keep its saved data. A field can only be deleted when no record has a value in it."
        action={
          <Button onClick={openNew} className="w-full sm:w-auto">
            + Add field
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={(v) => switchTab(v as Entity)}>
        <TabsList>
          <TabsTrigger value="CONTACT">Contacts</TabsTrigger>
          <TabsTrigger value="ITEM">Items</TabsTrigger>
        </TabsList>
        <TabsContent value="CONTACT" className="space-y-5">
          {error && !dialogOpen && (
            <p className="text-xs text-destructive">{error}</p>
          )}

          {active.length === 0 ? (
            <EmptyState
              title={`No custom fields for ${ENTITY_LABELS[tab].toLowerCase()} yet.`}
            />
          ) : (
            <>
              <div className="space-y-3">
                {active.map((f, i) =>
                  editing && editing.id === f.id ? (
                    <FieldForm
                      key={f.id}
                      initial={f}
                      pending={pending}
                      error={error}
                      onCancel={closeDialog}
                      onSave={(v) => update(f.id, v)}
                    />
                  ) : (
                    renderFieldRow(f, i)
                  )
                )}
              </div>
            </>
          )}
        </TabsContent>
        <TabsContent value="ITEM" className="space-y-5">
          {error && !dialogOpen && (
            <p className="text-xs text-destructive">{error}</p>
          )}

          {active.length === 0 ? (
            <EmptyState
              title={`No custom fields for ${ENTITY_LABELS[tab].toLowerCase()} yet.`}
            />
          ) : (
            <>
              <div className="space-y-3">
                {active.map((f, i) =>
                  editing && editing.id === f.id ? (
                    <FieldForm
                      key={f.id}
                      initial={f}
                      pending={pending}
                      error={error}
                      onCancel={closeDialog}
                      onSave={(v) => update(f.id, v)}
                    />
                  ) : (
                    renderFieldRow(f, i)
                  )
                )}
              </div>
            </>
          )}
        </TabsContent>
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
                <motion.div
                  key={f.id}
                  layout
                  className="flex items-center justify-between gap-3 text-sm p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">
                      {f.label} · {TYPE_LABELS[f.type]}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="outline" onClick={() => setActive(f.id, true)}>
                      Show
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => askDelete(f)}
                      aria-label="Delete field"
                      title="Delete field"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </motion.div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete "${deleting?.label ?? "this field"}"?`}
        description={`This removes the field from every ${
          deleting?.entity === "ITEM" ? "item" : "contact"
        }. It cannot be deleted while any record has a value saved in it; hide it instead in that case. This cannot be undone.`}
        confirmLabel="Delete field"
        pendingLabel="Deleting…"
        pending={deletePending}
        onConfirm={confirmDelete}
      />

      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) closeDialog(); }}>
        <DialogContent className="shadow-elevation-2 max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit field" : "Add field"}</DialogTitle>
          </DialogHeader>
          <FieldForm
            key={editing?.id ?? "new"}
            initial={editing}
            pending={pending}
            error={error}
            onCancel={closeDialog}
            onSave={(v) => (editing ? update(editing.id, v) : create(v))}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
