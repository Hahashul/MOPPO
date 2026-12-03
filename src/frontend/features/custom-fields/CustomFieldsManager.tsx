"use client";

import { useState } from "react";
import { Check, ListPlus, Plus } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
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
import { ListToolbar, NoMatches } from "@/frontend/components/moppo/list-filters";
import { matchesSearch, type SortKey } from "@/frontend/components/moppo/list-sort";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { RowMenu } from "@/frontend/components/moppo/row-menu";
import { EntityDialog } from "@/frontend/features/settings/EntityDialog";
import { useOptimisticList } from "@/frontend/features/settings/use-optimistic-list";
import {
  createFieldAction,
  deleteFieldAction,
  setFieldActiveAction,
  setFieldSortAction,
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

type Sorts = Record<Entity, SortKey | null>;

export function CustomFieldsManager({ fields, sorts }: { fields: FieldRow[]; sorts: Sorts }) {
  const { list, error, setError, pending, change, submit, remove } = useOptimisticList(fields);
  const [tab, setTab] = useState<Entity>("CONTACT");
  const [dialog, setDialog] = useState<{ open: boolean; field: FieldRow | null }>({
    open: false,
    field: null,
  });
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [deleting, setDeleting] = useState<FieldRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [search, setSearch] = useState("");
  // The saved sort per tab; null shows "Custom order".
  const [chosen, setChosen] = useState(sorts);
  const [seenSorts, setSeenSorts] = useState(sorts);
  if (seenSorts !== sorts) {
    setSeenSorts(sorts);
    setChosen(sorts);
  }

  const addButton = (
    <Button onClick={() => openDialog(null)}>
      <Plus className="size-4" /> Add field
    </Button>
  );

  const mine = list.filter((f) => f.entity === tab && matchesSearch(f.label, search));
  const hasFields = list.some((f) => f.entity === tab && f.isActive);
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
    // Keep the field so the title stays "Edit field" while the dialog animates closed.
    setDialog((d) => ({ ...d, open: false }));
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

  // Rewrites the stored order; the contact and item forms follow it.
  function chooseSort(sort: SortKey) {
    const entity = tab;
    setChosen((c) => ({ ...c, [entity]: sort }));
    submit(async () => {
      const res = await setFieldSortAction(entity, sort);
      if ("error" in res) setChosen((c) => ({ ...c, [entity]: sorts[entity] }));
      return res;
    }, "Field order saved.");
  }

  const nameColumn: RecordColumn<FieldRow> = { key: "label", header: "Name", primary: true, cell: (f) => f.label };
  const typeColumn: RecordColumn<FieldRow> = { key: "type", header: "Type", cell: (f) => TYPE_LABELS[f.type] };
  const flagColumns: RecordColumn<FieldRow>[] = [
    { key: "required", header: "Required", cell: (f) => (f.isRequired ? <Check className="size-4" aria-label="Yes" /> : null) },
    { key: "showInList", header: "Shown in list", cell: (f) => (f.showInList ? <Check className="size-4" aria-label="Yes" /> : null) },
  ];
  function rowMenu(f: FieldRow) {
    return (
      <RowMenu
        label={`Actions for ${f.label}`}
        items={[
          { label: "Edit", onSelect: () => openDialog(f) },
          f.isActive
            ? { label: "Hide", onSelect: () => setActive(f.id, false) }
            : { label: "Show", onSelect: () => setActive(f.id, true) },
          { label: "Delete", destructive: true, onSelect: () => setDeleting(f) },
        ]}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Custom fields"
        caption="Add your own fields to contact and item forms. Hidden fields keep their saved data."
        action={hasFields ? addButton : undefined}
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as Entity);
          setSearch("");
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
        <div className="mt-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            searchLabel="Search fields"
            sort={chosen[tab]}
            onSort={chooseSort}
            count={`${active.length} ${active.length === 1 ? "field" : "fields"}`}
          />
        </div>
        {ENTITIES.map((e) => (
          <TabsContent key={e.value} value={e.value} className="space-y-4">
            {error && !dialog.open && <p className="text-xs text-destructive">{error}</p>}
            <RecordTable
              columns={[nameColumn, typeColumn, ...flagColumns]}
              rows={active}
              getKey={(f) => f.id}
              onRowClick={openDialog}
              menu={rowMenu}
              empty={
                search.trim() ? (
                  <NoMatches search={search} onClear={() => setSearch("")} />
                ) : (
                  <EmptyState
                    icon={ListPlus}
                    title={`No custom fields for ${e.label.toLowerCase()} yet`}
                    description="Add a field and it appears on every form."
                    action={addButton}
                  />
                )
              }
            />
          </TabsContent>
        ))}
      </Tabs>

      {hidden.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
            Hidden fields ({hidden.length})
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3">
            <RecordTable
              columns={[nameColumn, typeColumn, ...flagColumns]}
              rows={hidden}
              getKey={(f) => f.id}
              onRowClick={openDialog}
              menu={rowMenu}
            />
          </CollapsibleContent>
        </Collapsible>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && !deletePending && setDeleting(null)}
        title={`Delete "${deleting?.label ?? ""}"?`}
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
                <SelectValue>{(v: CustomFieldType) => TYPE_LABELS[v]}</SelectValue>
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
