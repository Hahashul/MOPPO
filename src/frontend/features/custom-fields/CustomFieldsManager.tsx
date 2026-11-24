"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent } from "@/frontend/components/ui/card";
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
import {
  createFieldAction,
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
    <form onSubmit={submit} className="space-y-4 rounded-xl border bg-muted/30 p-4">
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
        <label className="flex items-center gap-2">
          <Checkbox
            checked={isRequired}
            onCheckedChange={(c) => setIsRequired(c === true)}
          />
          Required
        </label>
        <label className="flex items-center gap-2">
          <Checkbox
            checked={showInList}
            onCheckedChange={(c) => setShowInList(c === true)}
          />
          Show as a column in lists
        </label>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : editing ? "Save changes" : "Add field"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

type Props = { fields: FieldRow[] };

export function CustomFieldsManager({ fields }: Props) {
  // Local copy so clicks feel instant. It re-syncs whenever the server sends new data.
  const [list, setList] = useState<FieldRow[]>(fields);
  useEffect(() => setList(fields), [fields]);

  const [tab, setTab] = useState<Entity>("CONTACT");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<FieldRow | null>(null); // field being edited, null = new
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const mine = list.filter((f) => f.entity === tab);
  const active = mine.filter((f) => f.isActive);
  const hidden = mine.filter((f) => !f.isActive);

  // For slower actions (add, edit): wait for the server, then close the form.
  function run(fn: () => Promise<FieldResult>, done?: () => void) {
    startTransition(async () => {
      const res = await fn();
      if ("error" in res) {
        setError(res.error);
      } else {
        setError(null);
        done?.();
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
          setList(fields);
          setError(res.error);
        }
      })
      .catch(() => {
        setList(fields);
        setError("Could not save. Check your connection and try again.");
      });
  }

  function switchTab(next: Entity) {
    setTab(next);
    setDialogOpen(false);
    setEditing(null);
    setError(null);
  }

  function move(index: number, dir: -1 | 1) {
    const ids = active.map((f) => f.id);
    const target = index + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    optimistic(
      (prev) => {
        const others = prev.filter((f) => !(f.entity === tab && f.isActive));
        const reordered = ids.map((id) => prev.find((f) => f.id === id)!);
        return [...reordered, ...others];
      },
      () => reorderFieldsAction(tab, ids)
    );
  }

  function setActive(id: string, isActive: boolean) {
    optimistic(
      (prev) => prev.map((f) => (f.id === id ? { ...f, isActive } : f)),
      () => setFieldActiveAction(id, isActive)
    );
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
    <div className="space-y-5">
      <Tabs value={tab} onValueChange={(v) => switchTab(v as Entity)}>
        <TabsList>
          <TabsTrigger value="CONTACT">Contacts</TabsTrigger>
          <TabsTrigger value="ITEM">Items</TabsTrigger>
        </TabsList>
        <TabsContent value="CONTACT">
          {error && !dialogOpen && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          {active.length === 0 ? (
            <EmptyState title={`No custom fields for ${ENTITY_LABELS[tab].toLowerCase()} yet.`} />
          ) : (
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
                  <Card key={f.id}>
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <p className="font-medium">{f.label}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {TYPE_LABELS[f.type]}
                          {f.type === "SELECT" && ` · ${f.options.length} choices`}
                          {f.isRequired && " · Required"}
                          {f.showInList && " · In list"}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                          aria-label="Move up"
                        >
                          Move up
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={i === active.length - 1}
                          onClick={() => move(i, 1)}
                          aria-label="Move down"
                        >
                          Move down
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openEdit(f)}>
                          Edit
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setActive(f.id, false)}>
                          Hide
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              )}
            </div>
          )}

          <Button variant="outline" onClick={openNew}>
            + Add field
          </Button>
        </TabsContent>
        <TabsContent value="ITEM">
          {error && !dialogOpen && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          {active.length === 0 ? (
            <EmptyState title={`No custom fields for ${ENTITY_LABELS[tab].toLowerCase()} yet.`} />
          ) : (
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
                  <Card key={f.id}>
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <p className="font-medium">{f.label}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {TYPE_LABELS[f.type]}
                          {f.type === "SELECT" && ` · ${f.options.length} choices`}
                          {f.isRequired && " · Required"}
                          {f.showInList && " · In list"}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                          aria-label="Move up"
                        >
                          Move up
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={i === active.length - 1}
                          onClick={() => move(i, 1)}
                          aria-label="Move down"
                        >
                          Move down
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openEdit(f)}>
                          Edit
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setActive(f.id, false)}>
                          Hide
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )
              )}
            </div>
          )}

          <Button variant="outline" onClick={openNew}>
            + Add field
          </Button>
        </TabsContent>
      </Tabs>

      {hidden.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="cursor-pointer text-sm font-medium">
            Hidden fields ({hidden.length})
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-3 space-y-2">
              {hidden.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span className="text-muted-foreground">
                    {f.label} · {TYPE_LABELS[f.type]}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setActive(f.id, true)}>
                    Show
                  </Button>
                </div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) closeDialog(); }}>
        <DialogContent>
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
